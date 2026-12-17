"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { upload } from "@vercel/blob/client";

import { Icon } from "@/app/ui/program/Icon";

type Mode = "upload" | "link" | null;

async function readDuration(file: File): Promise<number | null> {
  const url = URL.createObjectURL(file);
  try {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.src = url;
    await new Promise<void>((resolve, reject) => {
      v.onloadedmetadata = () => resolve();
      v.onerror = () => reject(new Error("unreadable"));
    });
    return Number.isFinite(v.duration) ? Math.round(v.duration) : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function FilmUploader({ playerId, remaining }: { playerId: string; remaining: number }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(null);
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [link, setLink] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  busyRef.current = busy;

  function close() {
    if (busyRef.current) return;
    setMode(null);
    setError(null);
    setTitle("");
    setNotes("");
    setLink("");
    setPct(0);
  }

  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) {
        setMode(null);
        setError(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

  async function post(payload: Record<string, unknown>) {
    const res = await fetch(`/api/players/${playerId}/film`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(data?.error ?? "Could not save your film. Please try again.");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const cleanTitle = title.trim();
    if (!cleanTitle) return setError("Add a title.");
    setBusy(true);
    setPct(0);
    try {
      if (mode === "upload") {
        const file = fileRef.current?.files?.[0];
        if (!file) throw new Error("Choose a video file.");
        if (!file.type.startsWith("video/")) throw new Error("That file is not a video.");
        const durationSeconds = await readDuration(file);
        const safeName = file.name.replace(/[^\w.-]/g, "-");
        const blob = await upload(`film/${playerId}/${safeName}`, file, {
          access: "public",
          handleUploadUrl: `/api/players/${playerId}/film/upload`,
          multipart: true,
          onUploadProgress: ({ percentage }) => setPct(percentage),
        });
        await post({
          title: cleanTitle, notes, source: "upload", videoUrl: blob.url,
          fileName: file.name, sizeBytes: file.size, durationSeconds,
        });
      } else {
        await post({ title: cleanTitle, notes, source: "link", videoUrl: link.trim() });
      }
      setBusy(false);
      setMode(null);
      setTitle("");
      setNotes("");
      setLink("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  if (remaining <= 0) {
    return <span className="subtle">All film reviews used</span>;
  }

  return (
    <>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn primary" type="button" disabled={busy} onClick={() => setMode("upload")}>
          <Icon name="UploadCloud" size={15} /> Upload video
        </button>
        <button className="btn" type="button" disabled={busy} onClick={() => setMode("link")}>
          <Icon name="Link" size={15} /> Paste video link
        </button>
      </div>
      {mode && (
        <div className="dialog-back open" onClick={close}>
          <form
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-label={mode === "upload" ? "Upload video" : "Paste video link"}
            onClick={(e) => e.stopPropagation()}
            onSubmit={submit}
          >
            <div className="row spread">
              <h2>{mode === "upload" ? "Upload video" : "Paste video link"}</h2>
              <button className="navbtn" type="button" aria-label="Close" disabled={busy} onClick={close}>
                <Icon name="X" size={15} />
              </button>
            </div>
            {mode === "upload" ? (
              <>
                <label htmlFor="film-file">Video file</label>
                <input id="film-file" ref={fileRef} type="file" accept="video/*" disabled={busy} required />
              </>
            ) : (
              <>
                <label htmlFor="film-link">Video link (https)</label>
                <input
                  id="film-link" type="url" inputMode="url" placeholder="https://" value={link}
                  onChange={(e) => setLink(e.target.value)} disabled={busy} required
                />
              </>
            )}
            <label htmlFor="film-title">Title</label>
            <input
              id="film-title" type="text" maxLength={120} value={title}
              onChange={(e) => setTitle(e.target.value)} disabled={busy} required
            />
            <label htmlFor="film-notes">What would you like your coach to review?</label>
            <textarea
              id="film-notes" maxLength={2000} value={notes}
              onChange={(e) => setNotes(e.target.value)} disabled={busy}
            />
            {busy && mode === "upload" && (
              <div style={{ marginTop: 14 }}>
                <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
                  <span style={{ width: `${pct}%` }} />
                </div>
                <div className="subtle" style={{ marginTop: 6 }}>
                  {pct >= 100 ? "Finishing up…" : `Uploading ${Math.round(pct)}%. Keep this page open.`}
                </div>
              </div>
            )}
            {error && <p role="alert" style={{ color: "#c0392b" }}>{error}</p>}
            <div className="actions">
              <button className="btn" type="button" disabled={busy} onClick={close}>Cancel</button>
              <button className="btn primary" type="submit" disabled={busy}>
                {busy ? "Sending…" : "Send to coach"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
