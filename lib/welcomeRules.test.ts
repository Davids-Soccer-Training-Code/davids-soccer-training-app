import { test } from "node:test";
import assert from "node:assert/strict";

import { cleanWelcomePlayer, isValidBirthdate } from "./welcomeRules";

const TODAY = "2026-12-20";

const good = {
  crmPlayerId: 7,
  birthdate: "",
  position: "  CM ",
  secondaryPosition: "",
  dominantFoot: "Right",
  shirtSize: " Youth M ",
  location: " Gilbert ",
  photoUrl: null,
};

test("a complete card is cleaned and trimmed", () => {
  assert.deepEqual(cleanWelcomePlayer(good, TODAY), {
    ok: true,
    value: {
      crmPlayerId: 7,
      birthdate: null,
      position: "CM",
      secondaryPosition: null,
      dominantFoot: "Right",
      shirtSize: "Youth M",
      location: "Gilbert",
      team: null,
      gender: null,
      photoUrl: null,
    },
  });
});

test("shirt size and location are required", () => {
  assert.deepEqual(cleanWelcomePlayer({ ...good, shirtSize: " " }, TODAY), {
    ok: false,
    error: "Add a shirt size for each player.",
  });
  assert.deepEqual(cleanWelcomePlayer({ ...good, location: undefined }, TODAY), {
    ok: false,
    error: "Add a city for each player.",
  });
});

test("team and gender are optional and checked", () => {
  const r = cleanWelcomePlayer({ ...good, team: " Rush 11B ", gender: "female" }, TODAY);
  assert.equal(r.ok && r.value.team, "Rush 11B");
  assert.equal(r.ok && r.value.gender, "female");
  assert.equal(cleanWelcomePlayer({ ...good, gender: "girl" }, TODAY).ok, false);
});

test("shirt size and location have length limits", () => {
  assert.equal(cleanWelcomePlayer({ ...good, shirtSize: "x".repeat(21) }, TODAY).ok, false);
  assert.equal(cleanWelcomePlayer({ ...good, shirtSize: "x".repeat(20) }, TODAY).ok, true);
  assert.equal(cleanWelcomePlayer({ ...good, location: "x".repeat(121) }, TODAY).ok, false);
  assert.equal(cleanWelcomePlayer({ ...good, location: "x".repeat(120) }, TODAY).ok, true);
});

test("birthday, secondary position and photo are kept when valid", () => {
  const r = cleanWelcomePlayer(
    { ...good, birthdate: "2015-06-01", secondaryPosition: " LW ", dominantFoot: "Both", photoUrl: "https://x.public.blob.vercel-storage.com/a.jpg" },
    TODAY
  );
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.birthdate, "2015-06-01");
    assert.equal(r.value.secondaryPosition, "LW");
    assert.equal(r.value.dominantFoot, "Both");
    assert.equal(r.value.photoUrl, "https://x.public.blob.vercel-storage.com/a.jpg");
  }
});

test("the player id must be a positive integer", () => {
  assert.deepEqual(cleanWelcomePlayer({ ...good, crmPlayerId: "7" }, TODAY), { ok: false, error: "Unknown player." });
  assert.deepEqual(cleanWelcomePlayer({ ...good, crmPlayerId: 0 }, TODAY), { ok: false, error: "Unknown player." });
  assert.deepEqual(cleanWelcomePlayer(null, TODAY), { ok: false, error: "Unknown player." });
});

test("position is required and capped at 40 characters", () => {
  assert.deepEqual(cleanWelcomePlayer({ ...good, position: "  " }, TODAY), {
    ok: false,
    error: "Add a position for each player (up to 40 characters).",
  });
  assert.equal(cleanWelcomePlayer({ ...good, position: "x".repeat(41) }, TODAY).ok, false);
  assert.equal(cleanWelcomePlayer({ ...good, secondaryPosition: "x".repeat(41) }, TODAY).ok, false);
});

test("dominant foot must be Right, Left or Both", () => {
  assert.deepEqual(cleanWelcomePlayer({ ...good, dominantFoot: "Sideways" }, TODAY), {
    ok: false,
    error: "Pick a dominant foot for each player.",
  });
  assert.equal(cleanWelcomePlayer({ ...good, dominantFoot: "" }, TODAY).ok, false);
});

test("a bad birthday is refused", () => {
  for (const b of ["2015-02-30", "2027-01-01", "1980-05-05", "06/01/2015"]) {
    assert.deepEqual(cleanWelcomePlayer({ ...good, birthdate: b }, TODAY), { ok: false, error: "Enter a valid birthday." }, b);
  }
});

test("a non-https photo url is refused", () => {
  assert.deepEqual(cleanWelcomePlayer({ ...good, photoUrl: "http://x/a.jpg" }, TODAY), {
    ok: false,
    error: "Photo upload failed. Try again.",
  });
});

test("isValidBirthdate bounds", () => {
  assert.equal(isValidBirthdate("1990-01-01", TODAY), true);
  assert.equal(isValidBirthdate(TODAY, TODAY), true);
  assert.equal(isValidBirthdate("1989-12-31", TODAY), false);
});
