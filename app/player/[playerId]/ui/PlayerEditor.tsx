"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { calculatePlayerBirthMeta } from "@/lib/playerAge";

type Player = {
  id: string;
  name: string;
  team: string | null;
  gender: string | null;
  birthdate: string | null;
  position: string | null;
  secondary_position: string | null;
  dominant_foot: string | null;
  photo_url: string | null;
  shirt_size: string | null;
  location: string | null;
};

function isBlank(value: string | null | undefined) {
  return !String(value ?? "").trim();
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  disabled = false,
  helperText,
  requiredMissing = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  disabled?: boolean;
  helperText?: string;
  requiredMissing?: boolean;
}) {
  const inputClass = requiredMissing
    ? "border-red-300 bg-red-50/40 focus:border-red-400 focus:ring-red-50"
    : "border-emerald-200 bg-white focus:border-emerald-300 focus:ring-emerald-50";

  return (
    <div className="space-y-1.5">
      <label
        className={`text-sm font-medium ${
          requiredMissing ? "text-red-700" : "text-gray-700"
        }`}
      >
        {label}
      </label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        type={type}
        disabled={disabled}
        className={`w-full rounded-xl border px-3 py-2 text-gray-800 placeholder:text-gray-500 outline-none transition focus:ring-4 ${inputClass}`}
      />
      {helperText ? (
        <p className={`text-xs ${requiredMissing ? "text-red-700" : "text-gray-500"}`}>
          {helperText}
        </p>
      ) : null}
    </div>
  );
}

export function PlayerEditor(props: { player: Player }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [draft, setDraft] = useState<Player>(props.player);

  const changed = useMemo(() => {
    const a = props.player;
    const b = draft;
    return (
      a.name !== b.name ||
      a.team !== b.team ||
      a.gender !== b.gender ||
      a.birthdate !== b.birthdate ||
      a.position !== b.position ||
      a.secondary_position !== b.secondary_position ||
      a.dominant_foot !== b.dominant_foot ||
      a.shirt_size !== b.shirt_size ||
      a.location !== b.location ||
      a.photo_url !== b.photo_url
    );
  }, [draft, props.player]);

  const computed = useMemo(() => {
    return calculatePlayerBirthMeta(draft.birthdate);
  }, [draft.birthdate]);

  const missing = {
    birthdate: isBlank(draft.birthdate),
    dominantFoot: isBlank(draft.dominant_foot),
    shirtSize: isBlank(draft.shirt_size),
    location: isBlank(draft.location),
  };
  const nameBlank = isBlank(draft.name);

  const hasAnyMissing = Object.values(missing).some(Boolean);

  return (
    <div>
      {hasAnyMissing && (
        <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          Some required fields are missing — fill them in below and save.
        </div>
      )}

      {/* Photo upload section */}
      <div className="mb-6 flex items-center gap-4">
        {/* Photo display */}
        {draft.photo_url ? (
          <img
            src={draft.photo_url}
            alt="Profile"
            className="h-20 w-20 rounded-2xl border-2 border-emerald-200 object-cover"
          />
        ) : (
          <div className="flex h-20 w-20 items-center justify-center rounded-2xl border-2 border-emerald-200 bg-emerald-50 text-lg font-semibold text-emerald-700">
            {draft.name?.slice(0, 1).toUpperCase() || "P"}
          </div>
        )}

        {/* Upload controls */}
        <div className="flex flex-col gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;

              setSuccess(null);
              setError(null);

              if (!file.type.startsWith("image/")) {
                setError("Please choose an image file.");
                return;
              }

              const maxBytes = 8 * 1024 * 1024;
              if (file.size > maxBytes) {
                setError("Image too large (max 8MB).");
                return;
              }

              setIsUploading(true);
              try {
                const form = new FormData();
                form.append("file", file);

                const res = await fetch("/api/blob/upload", {
                  method: "POST",
                  body: form,
                });

                if (!res.ok) {
                  const text = await res.text().catch(() => "");
                  throw new Error(text || "Upload failed.");
                }

                const data = (await res.json()) as { url: string };
                setDraft((p) => ({ ...p, photo_url: data.url }));
                setSuccess('Photo uploaded. Click "Save changes" to apply.');
              } catch (err) {
                setError(err instanceof Error ? err.message : "Upload failed.");
              } finally {
                setIsUploading(false);
                e.target.value = "";
              }
            }}
          />

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading || isPending}
              className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:border-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isUploading ? "Uploading…" : "Upload photo"}
            </button>
            {draft.photo_url && (
              <button
                type="button"
                onClick={() => {
                  setSuccess(null);
                  setError(null);
                  setDraft((p) => ({ ...p, photo_url: null }));
                }}
                disabled={isUploading || isPending}
                className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:border-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Remove
              </button>
            )}
          </div>
        </div>
      </div>

      {(error || success) && (
        <div
          className={`mt-6 rounded-2xl border px-4 py-3 text-sm ${
            error
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {error ?? success}
        </div>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <Field
          label="Name"
          value={draft.name}
          onChange={(v) => {
            setSuccess(null);
            setError(null);
            setDraft((p) => ({ ...p, name: v }));
          }}
          requiredMissing={nameBlank}
          helperText={nameBlank ? "Name can't be empty." : undefined}
        />
        <Field
          label="Team / level"
          value={draft.team ?? ""}
          onChange={(v) => {
            setSuccess(null);
            setError(null);
            setDraft((p) => ({ ...p, team: v || null }));
          }}
          placeholder="e.g. Rush SC 11B"
        />
        <label className="block space-y-1">
          <span className="text-sm font-medium text-gray-700">Gender</span>
          <select
            value={draft.gender ?? ""}
            onChange={(e) => {
              setSuccess(null);
              setError(null);
              setDraft((p) => ({ ...p, gender: e.target.value || null }));
            }}
            className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2.5 text-sm text-gray-800 outline-none focus:border-emerald-300 focus:ring-4 focus:ring-emerald-50"
          >
            <option value="">Choose…</option>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
        </label>
        <Field
          label="Birthday"
          value={draft.birthdate ?? ""}
          onChange={(v) => {
            setSuccess(null);
            setError(null);
            setDraft((p) => ({ ...p, birthdate: v || null }));
          }}
          type="date"
          placeholder="YYYY-MM-DD"
          requiredMissing={missing.birthdate}
          helperText={missing.birthdate ? "Needs to be put in." : undefined}
        />
        <Field
          label="Computed (age / birth year / age group)"
          value={[
            computed.age !== null ? `Age ${computed.age}` : "Age —",
            computed.birthYear !== null
              ? `Birth year ${computed.birthYear}`
              : "Birth year —",
            computed.ageGroup ?? "Age group —",
          ].join(" • ")}
          onChange={() => {}}
          type="text"
          disabled
        />
        <Field
          label="Primary position"
          value={draft.position ?? ""}
          onChange={(v) => {
            setSuccess(null);
            setError(null);
            setDraft((p) => ({ ...p, position: v || null }));
          }}
          placeholder="e.g. CM"
        />
        <Field
          label="Secondary position"
          value={draft.secondary_position ?? ""}
          onChange={(v) => {
            setSuccess(null);
            setError(null);
            setDraft((p) => ({ ...p, secondary_position: v || null }));
          }}
          placeholder="e.g. LB"
        />
        <Field
          label="Dominant foot"
          value={draft.dominant_foot ?? ""}
          onChange={(v) => {
            setSuccess(null);
            setError(null);
            setDraft((p) => ({ ...p, dominant_foot: v || null }));
          }}
          placeholder="Right / Left / Both"
          requiredMissing={missing.dominantFoot}
          helperText={missing.dominantFoot ? "Needs to be put in." : undefined}
        />
        <Field
          label="Shirt size"
          value={draft.shirt_size ?? ""}
          onChange={(v) => {
            setSuccess(null);
            setError(null);
            setDraft((p) => ({ ...p, shirt_size: v || null }));
          }}
          placeholder="e.g. Youth M"
          requiredMissing={missing.shirtSize}
          helperText={missing.shirtSize ? "Needs to be put in." : undefined}
        />
        <Field
          label="City"
          value={draft.location ?? ""}
          onChange={(v) => {
            setSuccess(null);
            setError(null);
            setDraft((p) => ({ ...p, location: v || null }));
          }}
          placeholder="e.g. Gilbert"
          requiredMissing={missing.location}
          helperText="Just the city — helps the coach plan travel."
        />
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
        <button
          type="button"
          disabled={!changed || isPending}
          onClick={() => {
            setDraft(props.player);
            setError(null);
            setSuccess(null);
          }}
          className="rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-sm font-semibold text-emerald-700 transition hover:border-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Reset
        </button>
        <button
          type="button"
          disabled={!changed || isPending || isUploading || nameBlank}
          onClick={() => {
            setError(null);
            setSuccess(null);

            startTransition(async () => {
              try {
                const res = await fetch(`/api/players/${draft.id}`, {
                  method: "PATCH",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({
                    name: draft.name,
                    team_level: draft.team,
                    gender: draft.gender,
                    birthdate: draft.birthdate,
                    position: draft.position,
                    secondary_position: draft.secondary_position,
                    dominant_foot: draft.dominant_foot,
                    photo_url: draft.photo_url,
                    shirt_size: draft.shirt_size,
                    location: draft.location,
                  }),
                });

                if (!res.ok) {
                  const text = await res.text().catch(() => "");
                  throw new Error(text || "Save failed.");
                }

                setSuccess("Saved.");
              } catch (e) {
                setError(e instanceof Error ? e.message : "Save failed.");
              }
            });
          }}
          className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {isPending ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  );
}
