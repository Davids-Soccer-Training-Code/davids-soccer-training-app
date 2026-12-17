import { NextRequest, NextResponse } from "next/server";
import type Stripe from "stripe";

import { sql } from "@/db";
import {
  createPlayerSignup,
  getGroupSessionById,
  provisionParentAndPlayerForGroupSignup,
  updatePlayerSignupsCheckout,
} from "@/lib/groupSessions";
import { getGroupSessionSignupPrice } from "@/lib/groupSessionPricing";
import { normalizePhoneForLookup, normalizePhoneForStorage } from "@/lib/phone";
import { listPlayersForParent } from "@/lib/playerIdentity";
import { getStripe } from "@/lib/stripe";
import { getViewerFromRequest } from "@/lib/viewer";

export const dynamic = "force-dynamic";
const GROUP_TIME_ZONE = "America/Phoenix";

type GuestPlayerInput = {
  firstName?: string;
  lastName?: string;
  birthday?: string;
  preferredFoot?: string;
  team?: string;
  notes?: string;
};

type CheckoutBody = {
  groupSessionId?: number | string;
  playerIds?: string[];
  emergencyContact?: string;
  contactPhone?: string;
  contactEmail?: string;
  parentName?: string;
  termsAccepted?: boolean;
  players?: GuestPlayerInput[];
};

type ParentRow = {
  email: string | null;
  phone: string | null;
  name: string | null;
};

type CheckoutPlayer = {
  crmPlayerId: number | null;
  name: string;
  firstName: string;
  lastName: string;
  birthdate: string | null;
  age: number;
  dominantFoot: string | null;
  teamLevel: string | null;
  notes: string | null;
  inPrivates: boolean;
};

function cleanText(input: unknown) {
  return (input || "").toString().trim();
}

function cleanNullable(input: unknown) {
  const value = cleanText(input);
  return value || null;
}

function isValidEmail(input: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input);
}

function getSessionIdFromPath(pathname: string) {
  const match = pathname.match(/\/group-sessions\/(\d+)(?:\/)?$/);
  if (!match) return null;
  return Number(match[1]);
}

function parseGroupSessionInput(input: unknown) {
  const raw = cleanText(input);
  if (!raw) return null;

  const fromRaw = Number(raw);
  if (Number.isInteger(fromRaw) && fromRaw > 0) {
    return fromRaw;
  }

  try {
    const url = new URL(raw);
    return getSessionIdFromPath(url.pathname);
  } catch {
    return null;
  }
}

function splitPlayerName(name: string) {
  const cleaned = name.trim().replace(/\s+/g, " ");
  if (!cleaned) return { firstName: "", lastName: "" };
  const [firstName, ...rest] = cleaned.split(" ");
  return { firstName, lastName: rest.join(" ") };
}

function calculateAgeFromBirthdate(birthdate: string | null) {
  if (!birthdate) return null;

  const parsed = new Date(`${birthdate}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return null;

  const now = new Date();
  let age = now.getUTCFullYear() - parsed.getUTCFullYear();
  const monthDelta = now.getUTCMonth() - parsed.getUTCMonth();
  if (
    monthDelta < 0 ||
    (monthDelta === 0 && now.getUTCDate() < parsed.getUTCDate())
  ) {
    age -= 1;
  }

  if (!Number.isInteger(age) || age < 1 || age > 99) return null;
  return age;
}

function addMinutes(input: string | Date, minutes: number) {
  return new Date(new Date(input).getTime() + minutes * 60_000);
}

function formatTimeRange(startInput: string, endInput: string | null) {
  const start = new Date(startInput);
  const end = endInput ? new Date(endInput) : addMinutes(start, 75);
  const format = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: GROUP_TIME_ZONE,
  });
  return `${format.format(start)} - ${format.format(end)}`;
}

export async function POST(request: NextRequest) {
  try {
    const viewer = await getViewerFromRequest(request);
    const signedInCrmParentId = viewer?.kind === "parent" ? viewer.crmParentId : null;

    if (!process.env.STRIPE_SECRET_KEY) {
      return NextResponse.json(
        { error: "Stripe is not configured" },
        { status: 500 }
      );
    }
    const stripe = getStripe();

    const body = (await request.json()) as CheckoutBody;
    if (body.termsAccepted !== true) {
      return NextResponse.json(
        { error: "You must agree to the Group Training Terms and Conditions." },
        { status: 400 }
      );
    }
    const groupSessionId = parseGroupSessionInput(body.groupSessionId);

    if (groupSessionId === null || !Number.isInteger(groupSessionId) || groupSessionId <= 0) {
      return NextResponse.json(
        { error: "Invalid group session id" },
        { status: 400 }
      );
    }

    const session = await getGroupSessionById(groupSessionId);
    if (!session) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    if (new Date(session.session_date).getTime() < Date.now()) {
      return NextResponse.json(
        { error: "Session has already passed" },
        { status: 400 }
      );
    }

    if (session.spots_left <= 0) {
      return NextResponse.json(
        { error: "This session is fully booked" },
        { status: 400 }
      );
    }

    let emergencyContact = "";
    let contactPhone = "";
    let contactEmail = "";
    let selectedPlayers: CheckoutPlayer[] = [];

    if (signedInCrmParentId) {
      const rawPlayerIds = Array.isArray(body.playerIds) ? body.playerIds : [];
      const playerIds = Array.from(
        new Set(rawPlayerIds.map((id) => cleanText(id)).filter(Boolean))
      );

      if (playerIds.length === 0) {
        return NextResponse.json(
          { error: "Select at least one player for signup" },
          { status: 400 }
        );
      }

      const parentRows = (await sql`
        SELECT email, phone, name
        FROM crm_parents
        WHERE id = ${signedInCrmParentId}
        LIMIT 1
      `) as unknown as ParentRow[];

      const parent = parentRows[0];
      if (!parent) {
        return NextResponse.json(
          { error: "Parent account not found" },
          { status: 404 }
        );
      }

      emergencyContact = cleanText(body.emergencyContact || parent.name || "Parent");
      contactPhone = cleanText(body.contactPhone || parent.phone || "");
      contactEmail = cleanText(body.contactEmail || parent.email || "").toLowerCase();
      const contactPhoneLookup = normalizePhoneForLookup(contactPhone);

      if (!emergencyContact || !contactEmail) {
        return NextResponse.json(
          { error: "Emergency contact and contact email are required" },
          { status: 400 }
        );
      }
      if (!isValidEmail(contactEmail)) {
        return NextResponse.json(
          { error: "A valid contact email is required" },
          { status: 400 }
        );
      }

      if (contactPhone && contactPhoneLookup?.length !== 10) {
        return NextResponse.json(
          { error: "Please enter a 10-digit contact phone number." },
          { status: 400 }
        );
      }

      contactPhone = normalizePhoneForStorage(contactPhone) || "";

      const allPlayers = await listPlayersForParent(signedInCrmParentId);

      const playerIdSet = new Set(playerIds);
      const selectedProfilePlayers = allPlayers.filter((player) =>
        playerIdSet.has(String(player.id))
      );

      if (selectedProfilePlayers.length !== playerIds.length) {
        return NextResponse.json(
          { error: "One or more selected players could not be found" },
          { status: 400 }
        );
      }

      const playersMissingAge = selectedProfilePlayers
        .filter((player) => {
          const ageFromBirthdate = calculateAgeFromBirthdate(player.birthdate);
          const ageFromField =
            Number.isInteger(player.age) && player.age !== null && player.age > 0
              ? player.age
              : null;
          return ageFromBirthdate === null && ageFromField === null;
        })
        .map((player) => player.name);

      if (playersMissingAge.length > 0) {
        return NextResponse.json(
          {
            error: `Missing birthday/age for: ${playersMissingAge.join(", ")}. Update player profile first.`,
          },
          { status: 400 }
        );
      }

      selectedPlayers = selectedProfilePlayers.map((player) => {
        const split = splitPlayerName(player.name);
        return {
          crmPlayerId: player.id,
          name: player.name,
          firstName: split.firstName,
          lastName: split.lastName,
          birthdate: player.birthdate,
          age: calculateAgeFromBirthdate(player.birthdate) ?? player.age ?? 0,
          dominantFoot: cleanNullable(player.dominantFoot),
          teamLevel: cleanNullable(player.team),
          notes: cleanNullable(player.focusAreas || player.notes || ""),
          inPrivates: player.inPrivates,
        };
      });

    } else {
      const parentName = cleanText(body.parentName || body.emergencyContact);
      const rawEmail = cleanText(body.contactEmail).toLowerCase();
      const rawPhone = cleanText(body.contactPhone);
      const guestPlayers = Array.isArray(body.players) ? body.players : [];

      if (!parentName || !rawEmail || !rawPhone) {
        return NextResponse.json(
          {
            error: "Parent name, email, and phone are required to sign up.",
          },
          { status: 400 }
        );
      }

      if (!isValidEmail(rawEmail)) {
        return NextResponse.json(
          { error: "A valid parent email is required" },
          { status: 400 }
        );
      }

      const normalizedPhone = normalizePhoneForStorage(rawPhone);
      const phoneLookup = normalizePhoneForLookup(rawPhone);
      if (!normalizedPhone || !phoneLookup) {
        return NextResponse.json(
          { error: "A valid parent phone is required" },
          { status: 400 }
        );
      }

      if (phoneLookup.length !== 10) {
        return NextResponse.json(
          { error: "Please enter a 10-digit parent phone number." },
          { status: 400 }
        );
      }

      if (guestPlayers.length === 0) {
        return NextResponse.json(
          { error: "Add at least one player for signup" },
          { status: 400 }
        );
      }

      selectedPlayers = guestPlayers.map((player, index) => {
        const firstName = cleanText(player.firstName);
        const lastName = cleanText(player.lastName);
        const birthday = cleanText(player.birthday);

        if (!firstName || !lastName) {
          throw new Error(`Player ${index + 1}: first and last name are required.`);
        }

        if (!birthday) {
          throw new Error(`Player ${index + 1}: birthday is required.`);
        }

        const age = calculateAgeFromBirthdate(birthday);
        if (age === null) {
          throw new Error(
            `Player ${index + 1}: please enter a valid birthday (age 1-99).`
          );
        }

        return {
          crmPlayerId: null,
          name: `${firstName} ${lastName}`.trim(),
          firstName,
          lastName,
          birthdate: birthday,
          age,
          dominantFoot: cleanNullable(player.preferredFoot),
          teamLevel: cleanNullable(player.team),
          notes: cleanNullable(player.notes),
          inPrivates: false,
        };
      });

      emergencyContact = parentName;
      contactEmail = rawEmail;
      contactPhone = normalizedPhone;
    }

    if (selectedPlayers.length === 0) {
      return NextResponse.json(
        { error: "Select at least one player for signup" },
        { status: 400 }
      );
    }

    if (selectedPlayers.length > session.spots_left) {
      return NextResponse.json(
        {
          error: `Only ${session.spots_left} ${
            session.spots_left === 1 ? "spot is" : "spots are"
          } left for this session`,
        },
        { status: 400 }
      );
    }

    const crmContextNote = `Session booked via group checkout (${session.title} on ${new Date(
      session.session_date
    ).toLocaleString("en-US", {
      dateStyle: "full",
      timeStyle: "short",
      timeZone: GROUP_TIME_ZONE,
    })})`;

    for (const player of selectedPlayers) {
      if (!player.firstName) {
        return NextResponse.json(
          { error: `Player name is required for ${player.name || "signup"}` },
          { status: 400 }
        );
      }
      if (!player.age || player.age < 1 || player.age > 99) {
        return NextResponse.json(
          { error: `A valid age is required for ${player.name}` },
          { status: 400 }
        );
      }
    }

    // CRM contacts only: no app login is created here. Matching is idempotent,
    // so a retry finds the same parent and kid.
    let crmParentId: number | null = signedInCrmParentId;
    for (const player of selectedPlayers) {
      const provisioned = await provisionParentAndPlayerForGroupSignup({
        crmParentId,
        crmPlayerId: player.crmPlayerId,
        contactEmail,
        contactPhone: contactPhone || null,
        parentName: emergencyContact || null,
        firstName: player.firstName,
        lastName: player.lastName,
        playerAge: player.age,
        playerBirthdate: player.birthdate,
        foot: player.dominantFoot,
        team: player.teamLevel,
        notes: player.notes,
        crmContextNote,
      });

      crmParentId = provisioned.crmParentId;
      player.crmPlayerId = provisioned.crmPlayerId;
    }

    const paidRows = (await sql`
      SELECT crm_player_id::int AS crm_player_id
      FROM player_signups
      WHERE group_session_id = ${groupSessionId}
        AND has_paid = true
        AND crm_player_id IS NOT NULL
    `) as unknown as Array<{ crm_player_id: number }>;
    const paidIds = new Set(paidRows.map((row) => row.crm_player_id));
    const alreadyPaidPlayerNames = selectedPlayers
      .filter((player) => paidIds.has(player.crmPlayerId as number))
      .map((player) => player.name);

    if (alreadyPaidPlayerNames.length > 0) {
      return NextResponse.json(
        {
          error: `Already signed up: ${alreadyPaidPlayerNames.join(
            ", "
          )}. Email davidfalesct@gmail.com to cancel/reschedule.`,
        },
        { status: 409 }
      );
    }

    const signupIds: number[] = [];
    const playerNames: string[] = [];

    for (const player of selectedPlayers) {
      const signup = await createPlayerSignup({
        group_session_id: groupSessionId,
        crm_player_id: player.crmPlayerId as number,
        first_name: player.firstName,
        last_name: player.lastName,
        emergency_contact: emergencyContact,
        contact_phone: contactPhone || null,
        contact_email: contactEmail,
        birthday: player.birthdate,
        foot: player.dominantFoot,
        team: player.teamLevel,
        notes: player.notes,
        signup_price: getGroupSessionSignupPrice(player.inPrivates, session.price),
      });

      signupIds.push(signup.id);
      playerNames.push(player.name);
    }

    const siteUrl =
      process.env.NEXT_PUBLIC_SITE_URL ||
      request.headers.get("origin") ||
      "http://localhost:3000";
    const standardSignupPrice = getGroupSessionSignupPrice(false, session.price);
    const privateSignupPrice = getGroupSessionSignupPrice(true, session.price);
    const standardPlayerCount = selectedPlayers.filter(
      (player) => !player.inPrivates
    ).length;
    const privatePlayerCount = selectedPlayers.length - standardPlayerCount;
    const sessionDescription = `${new Date(session.session_date).toLocaleString("en-US", {
      dateStyle: "full",
      timeStyle: "short",
      timeZone: GROUP_TIME_ZONE,
    })} (${formatTimeRange(session.session_date, session.session_date_end)})${
      session.location ? ` • ${session.location}` : ""
    }`;
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [];

    if (standardPlayerCount > 0) {
      lineItems.push({
        quantity: standardPlayerCount,
        price_data: {
          currency: "usd",
          unit_amount: Math.round(standardSignupPrice * 100),
          product_data: {
            name: `${session.title} (Standard Signup)`,
            description: sessionDescription,
          },
        },
      });
    }

    if (privatePlayerCount > 0) {
      lineItems.push({
        quantity: privatePlayerCount,
        price_data: {
          currency: "usd",
          unit_amount: Math.round(privateSignupPrice * 100),
          product_data: {
            name: `${session.title} (Private Package Discount)`,
            description: sessionDescription,
          },
        },
      });
    }

    const checkoutSession = await stripe.checkout.sessions.create({
      mode: "payment",
      success_url: `${siteUrl}/group-sessions/${session.id}?checkout=success`,
      cancel_url: `${siteUrl}/group-sessions/${session.id}?checkout=cancelled`,
      customer_email: contactEmail,
      line_items: lineItems,
      metadata: {
        group_session_id: String(session.id),
        player_signup_ids: signupIds.join(","),
        player_count: String(selectedPlayers.length),
        standard_player_count: String(standardPlayerCount),
        private_player_count: String(privatePlayerCount),
        terms_accepted: "true",
      },
    });

    await updatePlayerSignupsCheckout(
      signupIds,
      checkoutSession.id,
      typeof checkoutSession.payment_intent === "string"
        ? checkoutSession.payment_intent
        : null
    );

    if (!checkoutSession.url) {
      return NextResponse.json(
        { error: "Failed to create checkout URL" },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        checkoutUrl: checkoutSession.url,
        signupCount: selectedPlayers.length,
        playerNames,
      },
      { status: 200 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to start checkout";
    console.error("Failed to create checkout session", error);

    if (message.startsWith("Player ")) {
      return NextResponse.json({ error: message }, { status: 400 });
    }

    if (message.includes("already exists")) {
      return NextResponse.json({ error: message }, { status: 409 });
    }

    return NextResponse.json({ error: "Failed to start checkout" }, { status: 500 });
  }
}
