"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { SectionHead } from "@/app/ui/program/bits";
import { Icon } from "@/app/ui/program/Icon";

import type { AdminPlayer } from "./AdminPlayerShell";
import { adminFetch, errorMessage } from "./adminFetch";

const FEET = ["Right", "Left", "Both"];

type Draft = {
  position: string;
  secondary_position: string;
  dominant_foot: string;
  shirt_size: string;
  location: string;
  photo_url: string;
  in_privates: boolean;
};

function isHttpsUrl(v: string): boolean {
  try {
    return new URL(v).protocol === "https:";
  } catch {
    return false;
  }
}

function fromPlayer(p: AdminPlayer): Draft {
  return {
    position: p.position ?? "",
    secondary_position: p.secondaryPosition ?? "",
    dominant_foot: p.dominantFoot ?? "",
    shirt_size: p.shirtSize ?? "",
    location: p.location ?? "",
    photo_url: p.photoUrl ?? "",
    in_privates: p.inPrivates,
  };
}

export function ProfileTab({ player, crmContactUrl }: { player: AdminPlayer; crmContactUrl: string }) {
  const router = useRouter();
  const [initial, setInitial] = useState(() => fromPlayer(player));
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const changed = (Object.keys(draft) as (keyof Draft)[]).some((k) => draft[k] !== initial[k]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setSaved(false);
  };

  async function uploadPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    if (!file.type.startsWith("image/")) return setError("Please choose an image file.");
    if (file.size > 8 * 1024 * 1024) return setError("Image too large (max 8MB).");
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/blob/upload", { method: "POST", body: form });
      if (!res.ok) throw new Error(await errorMessage(res));
      const data = (await res.json()) as { url: string };
      set("photo_url", data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || uploading) return;
    setError(null);
    const photo = draft.photo_url.trim();
    if (photo && !isHttpsUrl(photo)) {
      setError("Photo must be an https:// link, or empty. Use Upload to add one.");
      return;
    }
    setBusy(true);
    try {
      await adminFetch(`/api/admin/players/${player.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          position: draft.position,
          secondary_position: draft.secondary_position,
          dominant_foot: draft.dominant_foot,
          shirt_size: draft.shirt_size,
          location: draft.location,
          photo_url: photo,
          in_privates: draft.in_privates,
        }),
      });
      setInitial(draft);
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the profile.");
    } finally {
      setBusy(false);
    }
  }

  const footOptions = draft.dominant_foot && !FEET.includes(draft.dominant_foot) ? [draft.dominant_foot, ...FEET] : FEET;
  const locked = busy || uploading;

  return (
    <div className="stack">
      <form className="card" onSubmit={save}>
        <SectionHead title="Player details" sub="Saving texts the parent that the profile was updated." />
        <div className="form-grid">
          <div className="field">
            <label className="field-label" htmlFor="pf-position">Position</label>
            <input id="pf-position" className="input" value={draft.position} disabled={locked}
              onChange={(e) => set("position", e.target.value)} placeholder="e.g. Central midfielder" />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="pf-position2">Secondary position</label>
            <input id="pf-position2" className="input" value={draft.secondary_position} disabled={locked}
              onChange={(e) => set("secondary_position", e.target.value)} />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="pf-foot">Dominant foot</label>
            <select id="pf-foot" className="input" value={draft.dominant_foot} disabled={locked}
              onChange={(e) => set("dominant_foot", e.target.value)}>
              <option value="">Not set</option>
              {footOptions.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="pf-shirt">Shirt size</label>
            <input id="pf-shirt" className="input" value={draft.shirt_size} disabled={locked}
              onChange={(e) => set("shirt_size", e.target.value)} placeholder="e.g. Youth M" />
          </div>
          <div className="field full">
            <label className="field-label" htmlFor="pf-location">Location</label>
            <input id="pf-location" className="input" value={draft.location} disabled={locked}
              onChange={(e) => set("location", e.target.value)} placeholder="City, area, or side of town" />
            <span className="hint">Doesn&apos;t have to be exact — enough to judge travel distance.</span>
          </div>
          <div className="field full">
            <label className="field-label" htmlFor="pf-photo">Photo</label>
            <div className="row">
              {draft.photo_url ? (
                // eslint-disable-next-line @next/next/no-img-element -- any URL the coach typed
                <img className="avatar" src={draft.photo_url} alt="" />
              ) : null}
              <input id="pf-photo" className="input" type="text" inputMode="url" value={draft.photo_url} disabled={locked}
                onChange={(e) => set("photo_url", e.target.value)} placeholder="https://" />
              <label className="btn" style={{ flexShrink: 0, cursor: locked ? "not-allowed" : "pointer" }}>
                <Icon name="UploadCloud" size={15} /> {uploading ? "Uploading…" : "Upload"}
                <input type="file" accept="image/*" hidden disabled={locked} onChange={uploadPhoto} />
              </label>
            </div>
          </div>
          <label className="check full">
            <input type="checkbox" checked={draft.in_privates} disabled={locked}
              onChange={(e) => set("in_privates", e.target.checked)} />
            In private sessions
          </label>
        </div>
        {error && <div className="form-error" role="alert">{error}</div>}
        <div className="form-actions">
          {saved && !changed ? <span className="subtle" style={{ alignSelf: "center" }}>Saved.</span> : null}
          <button className="btn" type="button" disabled={locked || !changed}
            onClick={() => { setDraft(initial); setError(null); }}>
            Reset
          </button>
          <button className="btn primary" type="submit" disabled={locked || !changed}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>

      <section className="card">
        <SectionHead
          title="From the CRM"
          sub="Edited in the CRM"
          action={
            <a className="btn small" href={crmContactUrl} target="_blank" rel="noreferrer">
              <Icon name="ExternalLink" size={14} /> Open in CRM
            </a>
          }
        />
        <div className="form-grid">
          <ReadOnly label="Name" value={player.name} />
          <ReadOnly label="Team" value={player.team} />
          <ReadOnly label="Birthday" value={player.birthdate ? `${player.birthdate}${player.age !== null ? ` (age ${player.age})` : ""}` : null} />
          <ReadOnly label="Gender" value={player.gender} />
          <ReadOnly label="Notes" value={player.notes} full />
        </div>
      </section>
    </div>
  );
}

function ReadOnly({ label, value, full }: { label: string; value: string | null; full?: boolean }) {
  return (
    <div className={`field${full ? " full" : ""}`}>
      <span className="field-label">{label}</span>
      <div style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>{value || <span className="subtle">—</span>}</div>
    </div>
  );
}
