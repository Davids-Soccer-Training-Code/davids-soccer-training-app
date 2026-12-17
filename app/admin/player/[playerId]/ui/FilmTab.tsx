"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";

import { Pill, SectionHead } from "@/app/ui/program/bits";
import { Icon } from "@/app/ui/program/Icon";
import type { FilmRow } from "@/lib/program/data";
import { parseYouTubeId } from "@/lib/program/rules";

import { adminFetch } from "./adminFetch";

const VIDEO_TYPES: Record<string, string> = {
  mp4: "video/mp4", mov: "video/quicktime", m4v: "video/x-m4v",
  webm: "video/webm", mkv: "video/x-matroska", avi: "video/x-msvideo",
};

function extType(name: string): string | null {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return VIDEO_TYPES[ext] ?? null;
}

function formatSize(bytes: number): string {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

function formatDuration(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

// Vercel Blob serves a download (Content-Disposition: attachment) with ?download=1.
const downloadUrl = (url: string) => `${url}${url.includes("?") ? "&" : "?"}download=1`;

export function FilmTab({ playerId, film }: { playerId: string; film: FilmRow[] }) {
  const [responding, setResponding] = useState<string | null>(null);
  const pending = film.filter((f) => f.status === "submitted").length;

  return (
    <div className="stack">
      <section className="card">
        <SectionHead
          title="Film submissions"
          sub={
            film.length === 0
              ? "Nothing submitted yet."
              : `${film.length} submitted · ${pending} waiting for a response`
          }
        />
        {film.length === 0 ? (
          <div className="subtle">When the player sends film it shows up here for you to review.</div>
        ) : null}
      </section>

      {film.map((f) => {
        const meta = [
          f.submittedDate,
          f.source === "upload" ? "Uploaded" : "Link",
          f.sizeBytes != null ? formatSize(f.sizeBytes) : null,
          f.durationSeconds != null ? formatDuration(f.durationSeconds) : null,
        ].filter(Boolean);
        const open = responding === f.id;
        return (
          <section key={f.id} className="card">
            <div className="row spread" style={{ alignItems: "flex-start" }}>
              <div style={{ minWidth: 0 }}>
                <div className="row wrap" style={{ gap: 8 }}>
                  <h2>{f.title}</h2>
                  {f.status === "reviewed" ? (
                    <Pill tone="green">Reviewed {f.reviewedDate ?? ""}</Pill>
                  ) : (
                    <Pill tone="orange">Needs response</Pill>
                  )}
                </div>
                <div className="subtle" style={{ marginTop: 4 }}>
                  #{f.number} · {meta.join(" · ")}
                </div>
              </div>
            </div>

            {f.notes ? (
              <div className="assessment-description">
                <strong>Player&apos;s notes:</strong> {f.notes}
              </div>
            ) : null}

            <div style={{ marginTop: 14 }}>
              {f.source === "upload" ? (
                <video
                  controls
                  preload="metadata"
                  src={f.videoUrl}
                  style={{ width: "100%", maxHeight: 420, borderRadius: 10, background: "#000" }}
                />
              ) : null}
              <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
                {f.source === "upload" ? (
                  <a className="btn" href={downloadUrl(f.videoUrl)}>
                    <Icon name="Download" size={15} /> Download
                  </a>
                ) : (
                  <a className="btn" href={f.videoUrl} target="_blank" rel="noreferrer">
                    <Icon name="ExternalLink" size={15} /> Open link
                  </a>
                )}
              </div>
            </div>

            {f.status === "reviewed" && !open ? (
              <div className="inset">
                <div className="row spread">
                  <h2 style={{ fontSize: 14 }}>Your response</h2>
                  <button type="button" className="btn small" onClick={() => setResponding(f.id)}>
                    Edit response
                  </button>
                </div>
                {f.responseUrl ? (
                  f.responseKind === "upload" ? (
                    <video
                      controls
                      preload="metadata"
                      src={f.responseUrl}
                      style={{ width: "100%", maxHeight: 360, borderRadius: 10, background: "#000", marginTop: 10 }}
                    />
                  ) : (
                    <a className="btn" style={{ marginTop: 10 }} href={f.responseUrl} target="_blank" rel="noreferrer">
                      <Icon name="Play" size={15} /> Open on YouTube
                    </a>
                  )
                ) : null}
                {f.responseNotes ? (
                  <p className="subtle" style={{ whiteSpace: "pre-wrap", marginTop: 10 }}>{f.responseNotes}</p>
                ) : null}
              </div>
            ) : null}

            {f.status === "submitted" && !open ? (
              <div className="form-actions">
                <button type="button" className="btn primary" onClick={() => setResponding(f.id)}>
                  <Icon name="Video" size={15} /> Respond
                </button>
              </div>
            ) : null}

            {open && (
              <RespondForm
                playerId={playerId}
                film={f}
                onCancel={() => setResponding(null)}
                onDone={() => setResponding(null)}
              />
            )}
          </section>
        );
      })}
    </div>
  );
}

type Mode = "upload" | "youtube";

function RespondForm({
  playerId,
  film,
  onCancel,
  onDone,
}: {
  playerId: string;
  film: FilmRow;
  onCancel: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const hadUpload = film.responseKind === "upload" && film.responseUrl ? film.responseUrl : null;
  const [mode, setMode] = useState<Mode>(film.responseKind === "youtube" ? "youtube" : "upload");
  const [link, setLink] = useState(film.responseKind === "youtube" ? film.responseUrl ?? "" : "");
  const [notes, setNotes] = useState(film.responseNotes ?? "");
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Set once the file is in Blob, so a failed save can retry without re-uploading.
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const idp = `film-${film.id}`;

  async function save(kind: Mode, url: string) {
    await adminFetch(`/api/admin/players/${playerId}/film/${film.id}`, {
      method: "PATCH",
      body: JSON.stringify({ kind, url, notes }),
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (mode === "youtube") {
      const url = link.trim();
      if (!parseYouTubeId(url)) return setError("Paste a YouTube link (youtube.com/watch, youtu.be, or shorts).");
      setBusy(true);
      try {
        await save("youtube", url);
        setBusy(false);
        onDone();
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save the response.");
        setBusy(false);
      }
      return;
    }

    setBusy(true);
    setPct(0);
    try {
      let url = uploadedUrl;
      if (!url) {
        const file = fileRef.current?.files?.[0];
        if (!file && hadUpload) {
          url = hadUpload; // keep the video already sent, just update the notes
        } else {
          if (!file) throw new Error("Choose a video file.");
          const type = file.type.startsWith("video/") ? file.type : file.type === "" ? extType(file.name) : null;
          if (!type) throw new Error("Please choose a video file (MP4 or MOV works best).");
          const safeName = file.name.replace(/[^\w.-]/g, "-");
          const blob = await upload(`film-responses/${playerId}/${safeName}`, file, {
            access: "public",
            contentType: type,
            handleUploadUrl: `/api/admin/players/${playerId}/film/upload`,
            multipart: true,
            onUploadProgress: ({ percentage }) => setPct(percentage),
          });
          url = blob.url;
          setUploadedUrl(url);
        }
      }
      try {
        await save("upload", url);
      } catch (err) {
        throw new Error(
          `The video uploaded but the response didn't save. Try again — it won't re-upload. (${err instanceof Error ? err.message : "error"})`,
        );
      }
      setBusy(false);
      setUploadedUrl(null);
      onDone();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  return (
    <form className="inset" onSubmit={submit}>
      <h2 style={{ fontSize: 14, marginBottom: 12 }}>
        {film.status === "reviewed" ? "Edit response" : "Respond to this film"}
      </h2>
      <div className="stack" style={{ gap: 13 }}>
        <div className="seg" role="group" aria-label="Response type">
          {(["upload", "youtube"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              disabled={busy}
              onClick={() => {
                setMode(m);
                setError(null);
              }}
            >
              {m === "upload" ? "Upload video" : "YouTube link"}
            </button>
          ))}
        </div>

        {mode === "upload" ? (
          <div className="field">
            <label className="field-label" htmlFor={`${idp}-file`}>Video file</label>
            <input
              id={`${idp}-file`}
              ref={fileRef}
              className="input"
              type="file"
              accept="video/*"
              disabled={busy}
              required={!hadUpload && !uploadedUrl}
              onChange={() => setUploadedUrl(null)}
            />
            {hadUpload ? <span className="hint">Leave empty to keep the video you already sent.</span> : null}
          </div>
        ) : (
          <div className="field">
            <label className="field-label" htmlFor={`${idp}-yt`}>YouTube link</label>
            <input
              id={`${idp}-yt`}
              className="input"
              type="url"
              inputMode="url"
              placeholder="https://youtu.be/…"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              disabled={busy}
              required
            />
          </div>
        )}

        <div className="field">
          <label className="field-label" htmlFor={`${idp}-notes`}>Notes for the player</label>
          <textarea
            id={`${idp}-notes`}
            className="input"
            maxLength={4000}
            rows={5}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="What you saw, timestamps to watch, what to work on…"
            disabled={busy}
          />
        </div>

        {busy && mode === "upload" && !uploadedUrl && pct > 0 ? (
          <div>
            <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <div className="subtle" style={{ marginTop: 6 }}>
              {pct >= 100 ? "Finishing up…" : `Uploading ${Math.round(pct)}%. Keep this page open.`}
            </div>
          </div>
        ) : null}
      </div>

      {error && <div className="form-error" role="alert">{error}</div>}
      <div className="form-actions">
        <button className="btn" type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? (mode === "upload" && !uploadedUrl ? "Uploading…" : "Saving…") : "Send response"}
        </button>
      </div>
    </form>
  );
}
