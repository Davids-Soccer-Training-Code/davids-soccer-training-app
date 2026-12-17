import "server-only";
import nodemailer from "nodemailer";

const GROUP_TIME_ZONE = "America/Phoenix";
export const PLAYER_DASHBOARD_URL =
  process.env.NEXT_PUBLIC_PLAYER_DASHBOARD_URL ||
  "https://app.davidssoccertraining.com";

function addMinutes(input: string | Date, minutes: number) {
  return new Date(new Date(input).getTime() + minutes * 60_000);
}

function formatSessionDate(input: string) {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: GROUP_TIME_ZONE,
  }).format(new Date(input));
}

function formatSessionTimeRange(startInput: string, endInput: string | null) {
  const start = new Date(startInput);
  const end = endInput ? new Date(endInput) : addMinutes(start, 75);
  const format = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: GROUP_TIME_ZONE,
  });
  return `${format.format(start)} - ${format.format(end)}`;
}

function getGroupsMailer() {
  const gmailUser = process.env.GMAIL_USER_GROUPS;
  const gmailPass = process.env.GMAIL_PASS_GROUPS;
  if (!gmailUser || !gmailPass) return null;

  return {
    gmailUser,
    transporter: nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: gmailUser,
        pass: gmailPass,
      },
    }),
  };
}

export async function sendGroupSignupConfirmationEmail(params: {
  to: string;
  firstName: string;
  playerNames: string[];
  sessionTitle: string;
  sessionDate: string;
  sessionDateEnd: string | null;
  location: string | null;
  receiptUrl: string | null;
}) {
  const mailer = getGroupsMailer();
  if (!mailer) return;

  const dateLabel = formatSessionDate(params.sessionDate);
  const timeLabel = formatSessionTimeRange(params.sessionDate, params.sessionDateEnd);

  await mailer.transporter.sendMail({
    from: mailer.gmailUser,
    to: params.to,
    subject: `You're signed up: ${params.sessionTitle}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto; padding: 20px; border: 2px solid #10b981; border-radius: 12px;">
        <h2 style="margin: 0 0 12px; color: #065f46;">Group Session Signup Confirmed</h2>
        <p style="margin: 0 0 16px; color: #1f2937;">Hi ${params.firstName || "there"}, your signup is confirmed.</p>
        <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; padding: 14px;">
          <p style="margin: 0 0 8px;"><strong>Players:</strong> ${params.playerNames.join(", ")}</p>
          <p style="margin: 0 0 8px;"><strong>Session:</strong> ${params.sessionTitle}</p>
          <p style="margin: 0 0 8px;"><strong>Date:</strong> ${dateLabel}</p>
          <p style="margin: 0 0 8px;"><strong>Time:</strong> ${timeLabel}</p>
          <p style="margin: 0;"><strong>Location:</strong> ${params.location || "TBD"}</p>
        </div>
        <p style="margin: 14px 0 0; color: #374151;">Coach David will send you app access after your first session.</p>
        ${
          params.receiptUrl
            ? `<p style="margin: 16px 0 0;"><a href="${params.receiptUrl}" style="color: #047857;">View Stripe receipt</a></p>`
            : ""
        }
      </div>
    `,
  });
}

export async function sendGroupSignupOwnerNotificationEmail(params: {
  to: string;
  playerNames: string[];
  emergencyContact: string;
  contactPhone: string | null;
  contactEmail: string;
  sessionTitle: string;
  sessionDate: string;
  sessionDateEnd: string | null;
  location: string | null;
  receiptUrl: string | null;
}) {
  const mailer = getGroupsMailer();
  if (!mailer) return;

  const dateLabel = formatSessionDate(params.sessionDate);
  const timeLabel = formatSessionTimeRange(params.sessionDate, params.sessionDateEnd);

  await mailer.transporter.sendMail({
    from: mailer.gmailUser,
    to: params.to,
    subject: `New group signup: ${params.sessionTitle}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto; padding: 20px; border: 2px solid #10b981; border-radius: 12px;">
        <h2 style="margin: 0 0 12px; color: #065f46;">New Group Session Signup</h2>
        <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; padding: 14px; margin-bottom: 14px;">
          <p style="margin: 0 0 8px;"><strong>Session:</strong> ${params.sessionTitle}</p>
          <p style="margin: 0 0 8px;"><strong>Date:</strong> ${dateLabel}</p>
          <p style="margin: 0 0 8px;"><strong>Time:</strong> ${timeLabel}</p>
          <p style="margin: 0;"><strong>Location:</strong> ${params.location || "TBD"}</p>
        </div>
        <div style="background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 10px; padding: 14px;">
          <p style="margin: 0 0 8px;"><strong>Players:</strong> ${params.playerNames.join(", ")}</p>
          <p style="margin: 0 0 8px;"><strong>Emergency contact:</strong> ${params.emergencyContact}</p>
          <p style="margin: 0 0 8px;"><strong>Contact phone:</strong> ${params.contactPhone || "N/A"}</p>
          <p style="margin: 0;"><strong>Contact email:</strong> ${params.contactEmail}</p>
        </div>
        ${
          params.receiptUrl
            ? `<p style="margin: 16px 0 0;"><a href="${params.receiptUrl}" style="color: #047857;">View Stripe receipt</a></p>`
            : ""
        }
      </div>
    `,
  });
}
