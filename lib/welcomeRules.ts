// Validation for the kid-details step of /welcome. No imports; tested with
// node:test and shared by the form and the API.

export const DOMINANT_FEET = ["Right", "Left", "Both"] as const;
const MAX_POSITION_LENGTH = 40;
const EARLIEST_BIRTHDATE = "1990-01-01";

export type WelcomePlayerInput = {
  crmPlayerId: number;
  birthdate: string | null;
  position: string;
  secondaryPosition: string | null;
  dominantFoot: string;
  photoUrl: string | null;
};

export function isValidBirthdate(value: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return false;
  return value >= EARLIEST_BIRTHDATE && value <= today;
}

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

// today is YYYY-MM-DD.
export function cleanWelcomePlayer(
  raw: unknown,
  today: string
): { ok: true; value: WelcomePlayerInput } | { ok: false; error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;

  const crmPlayerId = r.crmPlayerId;
  if (typeof crmPlayerId !== "number" || !Number.isInteger(crmPlayerId) || crmPlayerId <= 0) {
    return { ok: false, error: "Unknown player." };
  }

  const position = text(r.position);
  if (!position || position.length > MAX_POSITION_LENGTH) {
    return { ok: false, error: "Add a position for each player (up to 40 characters)." };
  }

  const secondary = text(r.secondaryPosition);
  if (secondary.length > MAX_POSITION_LENGTH) {
    return { ok: false, error: "Secondary position can be up to 40 characters." };
  }

  const dominantFoot = text(r.dominantFoot);
  if (!(DOMINANT_FEET as readonly string[]).includes(dominantFoot)) {
    return { ok: false, error: "Pick a dominant foot for each player." };
  }

  const birth = text(r.birthdate);
  if (birth && !isValidBirthdate(birth, today)) {
    return { ok: false, error: "Enter a valid birthday." };
  }

  const photo = r.photoUrl;
  let photoUrl: string | null = null;
  if (photo !== null && photo !== undefined && photo !== "") {
    if (typeof photo !== "string" || !photo.startsWith("https://") || photo.length > 500) {
      return { ok: false, error: "Photo upload failed. Try again." };
    }
    photoUrl = photo;
  }

  return {
    ok: true,
    value: {
      crmPlayerId,
      birthdate: birth || null,
      position,
      secondaryPosition: secondary || null,
      dominantFoot,
      photoUrl,
    },
  };
}
