"use client";

import { SessionProvider, useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { MIN_PASSWORD_LENGTH, newPasswordProblem, type WelcomeStep } from "@/lib/loginRules";
import { DOMINANT_FEET, MAX_LOCATION_LENGTH, MAX_SHIRT_SIZE_LENGTH } from "@/lib/welcomeRules";

export type WelcomePlayer = {
  id: number;
  name: string;
  birthdate: string | null; // YYYY-MM-DD from crm_players.birthday
  position: string | null;
  secondaryPosition: string | null;
  dominantFoot: string | null;
  shirtSize: string | null;
  team: string | null;
  gender: string | null;
  location: string | null;
  photoUrl: string | null;
};

type Props = {
  firstName: string;
  initialStep: WelcomeStep;
  players: WelcomePlayer[];
  home: string;
};

const INPUT =
  "w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none transition focus:border-emerald-300 focus:ring-4 focus:ring-emerald-50";
const BUTTON =
  "rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-70";
const CARD = "space-y-4 rounded-3xl border border-emerald-200 bg-white p-6 shadow-sm";
const ERROR = "rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800";

async function postJson(
  url: string,
  body: unknown
): Promise<{ ok: boolean; data: Record<string, unknown> | null }> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { ok: res.ok, data };
  } catch {
    return { ok: false, data: null };
  }
}

function errorFrom(data: Record<string, unknown> | null, fallback: string): string {
  return typeof data?.error === "string" ? data.error : fallback;
}

export function WelcomeFlow(props: Props) {
  return (
    <SessionProvider>
      <Flow {...props} />
    </SessionProvider>
  );
}

function Flow({ firstName, initialStep, players, home }: Props) {
  const { status, update } = useSession();
  const router = useRouter();
  const [step, setStep] = useState<WelcomeStep>(initialStep);
  const [finishError, setFinishError] = useState<string | null>(null);

  // update() changes identity as the session loads; keep it in a ref so
  // finish() stays stable and the refresh runs once.
  const updateRef = useRef(update);
  useEffect(() => {
    updateRef.current = update;
  });
  const ran = useRef(false);

  // The session cookie still says "must finish setup" until it is refreshed;
  // update() re-reads app_logins in the jwt callback.
  const finish = useCallback(async () => {
    setFinishError(null);
    const session = await updateRef.current().catch(() => null);
    if (!session?.user) {
      setFinishError("Your account is ready, but your login could not be refreshed. Reload this page.");
      return;
    }
    router.replace(home);
    router.refresh();
  }, [router, home]);

  useEffect(() => {
    if (step === "done" && status !== "loading" && !ran.current) {
      ran.current = true;
      // Syncs with the external next-auth session; finish() sets state only
      // after the awaited update(), so there is no synchronous cascade.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void finish();
    }
  }, [step, status, finish]);

  function retry() {
    setFinishError(null);
    ran.current = true;
    void finish();
  }

  const subtitle =
    step === "password"
      ? "Step 1: choose your own password."
      : step === "players"
        ? "Step 2: tell us about your players."
        : "All set. Taking you in…";

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold text-gray-900">
          Welcome{firstName ? `, ${firstName}` : ""}
        </h1>
        <p className="mt-1 text-sm text-gray-600">{subtitle}</p>
      </header>

      {step === "password" && <PasswordStep onDone={setStep} />}
      {step === "players" && <PlayersStep players={players} onDone={() => setStep("done")} />}
      {step === "done" && finishError && (
        <div className="space-y-3">
          <div className={ERROR}>{finishError}</div>
          <button type="button" onClick={retry} className={BUTTON}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

function PasswordStep({ onDone }: { onDone: (next: WelcomeStep) => void }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit() {
    const problem = newPasswordProblem(password, confirm);
    if (problem) {
      setError(problem);
      return;
    }
    setPending(true);
    setError(null);
    const { ok, data } = await postJson("/api/welcome/password", { password, confirm });
    setPending(false);
    if (!ok) {
      setError(errorFrom(data, "Could not save your password. Try again."));
      return;
    }
    onDone(data?.next === "players" ? "players" : "done");
  }

  return (
    <form
      className={CARD}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className="block space-y-1">
        <span className="text-sm font-medium text-gray-700">New password</span>
        <input
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={INPUT}
        />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium text-gray-700">Confirm new password</span>
        <input
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className={INPUT}
        />
      </label>
      <p className="text-xs text-gray-500">
        At least {MIN_PASSWORD_LENGTH} characters, and not the temporary password from your email.
      </p>
      {error && <div className={ERROR}>{error}</div>}
      <button type="submit" disabled={pending} className={BUTTON}>
        {pending ? "Saving…" : "Save password"}
      </button>
    </form>
  );
}

type Draft = {
  crmPlayerId: number;
  name: string;
  birthdate: string;
  position: string;
  secondaryPosition: string;
  dominantFoot: string;
  shirtSize: string;
  team: string;
  gender: string;
  location: string;
  photoUrl: string | null;
  uploading: boolean;
};

function PlayersStep({ players, onDone }: { players: WelcomePlayer[]; onDone: () => void }) {
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    players.map((p) => ({
      crmPlayerId: p.id,
      name: p.name,
      birthdate: p.birthdate ?? "",
      position: p.position ?? "",
      secondaryPosition: p.secondaryPosition ?? "",
      dominantFoot: p.dominantFoot ?? "",
      shirtSize: p.shirtSize ?? "",
      team: p.team ?? "",
      gender: p.gender ?? "",
      location: p.location ?? "",
      photoUrl: p.photoUrl,
      uploading: false,
    }))
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const patch = (i: number, change: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, ...change } : d)));

  async function upload(i: number, file: File) {
    patch(i, { uploading: true });
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/blob/upload", { method: "POST", body: form });
      if (!res.ok) throw new Error("upload failed");
      const data = (await res.json()) as { url: string };
      patch(i, { photoUrl: data.url, uploading: false });
    } catch {
      patch(i, { uploading: false });
      setError("Photo upload failed. Try again.");
    }
  }

  async function submit() {
    setPending(true);
    setError(null);
    const { ok, data } = await postJson("/api/welcome/players", {
      players: drafts.map((d) => ({
        crmPlayerId: d.crmPlayerId,
        birthdate: d.birthdate || null,
        position: d.position,
        secondaryPosition: d.secondaryPosition || null,
        dominantFoot: d.dominantFoot,
        shirtSize: d.shirtSize,
        team: d.team,
        gender: d.gender,
        location: d.location,
        photoUrl: d.photoUrl,
      })),
    });
    setPending(false);
    if (!ok) {
      setError(errorFrom(data, "Could not save your players. Try again."));
      return;
    }
    onDone();
  }

  const uploading = drafts.some((d) => d.uploading);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {drafts.map((d, i) => (
        <section key={d.crmPlayerId} className={CARD}>
          <h2 className="text-lg font-semibold text-gray-900">{d.name}</h2>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">Birthday</span>
            <input
              type="date"
              value={d.birthdate}
              onChange={(e) => patch(i, { birthdate: e.target.value })}
              className={INPUT}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">Position</span>
            <input
              value={d.position}
              onChange={(e) => patch(i, { position: e.target.value })}
              placeholder="e.g. CM, striker, center back"
              maxLength={40}
              className={INPUT}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">Secondary position (optional)</span>
            <input
              value={d.secondaryPosition}
              onChange={(e) => patch(i, { secondaryPosition: e.target.value })}
              maxLength={40}
              className={INPUT}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">Dominant foot</span>
            <select
              value={d.dominantFoot}
              onChange={(e) => patch(i, { dominantFoot: e.target.value })}
              className={INPUT}
            >
              <option value="">Choose…</option>
              {DOMINANT_FEET.map((foot) => (
                <option key={foot} value={foot}>
                  {foot}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">Team / level (optional)</span>
            <input
              value={d.team}
              onChange={(e) => patch(i, { team: e.target.value })}
              placeholder="e.g. Rush SC 11B"
              maxLength={100}
              className={INPUT}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">Gender</span>
            <select
              value={d.gender}
              onChange={(e) => patch(i, { gender: e.target.value })}
              className={INPUT}
            >
              <option value="">Choose…</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">Shirt size</span>
            <input
              value={d.shirtSize}
              onChange={(e) => patch(i, { shirtSize: e.target.value })}
              placeholder="e.g. Youth M, Adult S"
              maxLength={MAX_SHIRT_SIZE_LENGTH}
              className={INPUT}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">City</span>
            <input
              value={d.location}
              onChange={(e) => patch(i, { location: e.target.value })}
              placeholder="e.g. Gilbert, Mesa"
              maxLength={MAX_LOCATION_LENGTH}
              className={INPUT}
            />
            <span className="block text-xs text-gray-500">
              Just the city — helps Coach David plan travel.
            </span>
          </label>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-gray-700">Photo (optional)</span>
            <div className="flex items-center gap-4">
              {d.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={d.photoUrl} alt="" className="h-20 w-20 rounded-2xl object-cover" />
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-2xl border-2 border-dashed border-emerald-200 bg-emerald-50 text-2xl text-emerald-400">
                  +
                </div>
              )}
              <label
                className={`inline-flex cursor-pointer items-center rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50 ${
                  d.uploading ? "pointer-events-none opacity-60" : ""
                }`}
              >
                {d.uploading ? "Uploading…" : d.photoUrl ? "Change photo" : "Upload photo"}
                <input
                  type="file"
                  accept="image/*"
                  disabled={d.uploading}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void upload(i, file);
                    e.target.value = "";
                  }}
                  className="sr-only"
                />
              </label>
            </div>
          </div>
        </section>
      ))}

      {error && <div className={ERROR}>{error}</div>}
      <button type="submit" disabled={pending || uploading} className={BUTTON}>
        {pending ? "Saving…" : "Finish"}
      </button>
    </form>
  );
}
