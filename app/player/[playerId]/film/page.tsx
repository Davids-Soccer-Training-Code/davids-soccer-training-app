import { requirePlayerPage } from "@/lib/requirePlayer";
import { loadProgramFor, type FilmRow } from "@/lib/program/data";
import { parseYouTubeId } from "@/lib/program/rules";
import { Icon } from "@/app/ui/program/Icon";
import { PackageNeeded, PageTop, Pill, SectionHead, shortDate } from "@/app/ui/program/bits";
import { FilmUploader } from "./ui/FilmUploader";

const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";

function isBlobUrl(raw: string | null): raw is string {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname.endsWith(BLOB_HOST_SUFFIX);
  } catch {
    return false;
  }
}

function downloadHref(raw: string): string {
  const u = new URL(raw);
  u.searchParams.set("download", "1");
  return u.toString();
}

function isHttpsUrl(raw: string): boolean {
  try {
    return new URL(raw).protocol === "https:";
  } catch {
    return false;
  }
}

function dateLabel(iso: string): string {
  const { mon, day } = shortDate(iso);
  return `${mon.charAt(0)}${mon.slice(1).toLowerCase()} ${day}`;
}

function clock(total: number): string {
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

function FilmCard({ f, coach }: { f: FilmRow; coach: string }) {
  const upload = f.source === "upload" && isBlobUrl(f.videoUrl);
  const reviewed = f.status === "reviewed";
  const ytId = reviewed && f.responseKind === "youtube" && f.responseUrl ? parseYouTubeId(f.responseUrl) : null;
  const respVideo = reviewed && f.responseKind === "upload" && isBlobUrl(f.responseUrl) ? f.responseUrl : null;
  const showResponse = reviewed && (ytId || respVideo || f.responseNotes);

  return (
    <section className="card film">
      <div className="film-preview">
        <div className="pitch" />
        {upload && <div className="play"><Icon name="Play" size={18} /></div>}
        <span className="type">{upload ? "Uploaded footage" : "Link"}</span>
        {upload && f.durationSeconds !== null && <span className="duration">{clock(f.durationSeconds)}</span>}
      </div>
      <div className="film-body">
        <div className="row spread">
          <h2>{f.title}</h2>
          {reviewed ? <Pill tone="green">Reviewed</Pill> : <Pill tone="orange">Submitted</Pill>}
        </div>
        <p>
          {`Submitted ${dateLabel(f.submittedDate)}`}
          {reviewed && f.reviewedDate ? ` · Reviewed ${dateLabel(f.reviewedDate)} by ${coach}` : ""}
        </p>
        {f.notes && <p style={{ whiteSpace: "pre-wrap" }}>{f.notes}</p>}
        <div className="row" style={{ flexWrap: "wrap" }}>
          {upload ? (
            <>
              <details style={{ width: "100%" }}>
                <summary className="btn small" style={{ display: "inline-flex", cursor: "pointer" }}>
                  <Icon name="Play" size={13} /> Watch
                </summary>
                <video
                  controls preload="metadata" src={f.videoUrl}
                  style={{ width: "100%", marginTop: 10, borderRadius: 8, background: "#000" }}
                />
              </details>
              <a className="btn small" href={downloadHref(f.videoUrl)}>
                <Icon name="Download" size={13} /> Download
              </a>
            </>
          ) : isHttpsUrl(f.videoUrl) ? (
            <a className="btn small" href={f.videoUrl} target="_blank" rel="noopener noreferrer">
              <Icon name="ExternalLink" size={13} /> Open link
            </a>
          ) : null}
        </div>
        {showResponse && (
          <div style={{ marginTop: 14 }}>
            <strong style={{ fontSize: 12 }}>Coach response</strong>
            {ytId && (
              <div style={{ position: "relative", aspectRatio: "16 / 9", marginTop: 8 }}>
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${ytId}`}
                  title={`Coach response to ${f.title}`}
                  allow="encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  loading="lazy"
                  referrerPolicy="strict-origin-when-cross-origin"
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, borderRadius: 8 }}
                />
              </div>
            )}
            {respVideo && (
              <video
                controls preload="metadata" src={respVideo}
                style={{ width: "100%", marginTop: 8, borderRadius: 8, background: "#000" }}
              />
            )}
            {f.responseNotes && <p style={{ whiteSpace: "pre-wrap" }}>{f.responseNotes}</p>}
          </div>
        )}
      </div>
    </section>
  );
}

export default async function PlayerFilmPage(props: { params: Promise<{ playerId: string }> }) {
  const { playerId } = await props.params;
  const { player } = await requirePlayerPage(playerId);
  const snap = await loadProgramFor(player);
  const { film, filmAllowance, filmUsed, focus } = snap;
  const coach = snap.pkg?.coach ?? "Your coach";
  const remaining = Math.max(0, filmAllowance - filmUsed);
  const hasAllowance = filmAllowance > 0;

  const placeholders = hasAllowance
    ? Array.from({ length: remaining }, (_, i) => filmUsed + i + 1)
    : [];

  if (!snap.pkg?.config && film.length === 0) {
    return (
      <div>
        <PageTop title="Film Analysis" sub="Upload any soccer footage and receive personalized coach feedback." />
        <PackageNeeded
          icon="Video"
          feature="Film analysis"
          detail="Send game or training footage and get a personalized video breakdown from your coach."
          playerId={playerId}
        />
      </div>
    );
  }

  return (
    <div>
      <PageTop title="Film Analysis" sub="Upload any soccer footage and receive personalized coach feedback." />

      {hasAllowance ? (
        <section className="card upload-area">
          <div>
            <div className="program-label">
              <Icon name="Video" size={15} /> {filmUsed} OF {filmAllowance} FILM REVIEWS USED
            </div>
            <h2>Send us your soccer footage</h2>
            <p>
              Game footage is recommended for real-match feedback, but you can also submit training clips, at-home
              drills, skill challenges or any soccer video you want your coach to review. Anything from a 30-second
              clip up to a full game works.
            </p>
            <FilmUploader playerId={playerId} remaining={remaining} />
          </div>
          <div className="upload-drop" aria-hidden="true">
            <Icon name="UploadCloud" size={29} />
            <span className="mainline">Upload footage</span>
            <span className="hint">Video file or shared link</span>
          </div>
        </section>
      ) : (
        <section className="card upload-area" style={{ gridTemplateColumns: "minmax(0,1fr)" }}>
          <div>
            <h2>Film reviews</h2>
            <p>Film reviews come with 12-week programs and The Complete Player Program.</p>
          </div>
        </section>
      )}

      {(film.length > 0 || placeholders.length > 0) && (
        <>
          <SectionHead title="Your film reviews" sub="Submitted footage and coach analysis" />
          <div className="film-grid">
            {film.map((f) => (
              <FilmCard key={f.id} f={f} coach={coach} />
            ))}
            {placeholders.map((n) => (
              <section key={`open-${n}`} className="card film">
                <div
                  className="film-preview empty"
                >
                  <div style={{ textAlign: "center" }}>
                    <Icon name="Film" size={39} />
                    <div style={{ fontSize: 12, fontWeight: 650, marginTop: 7 }}>Film review {n}</div>
                  </div>
                </div>
                <div className="film-body">
                  <div className="row spread">
                    <h2>{n === 1 ? "First" : n === 2 ? "Second" : `Film ${n}`} film analysis</h2>
                    <Pill tone="blue">Available</Pill>
                  </div>
                  <p>
                    Use your remaining film review whenever you are ready. Submit match footage or an individual
                    training clip.
                  </p>
                </div>
              </section>
            ))}
          </div>
        </>
      )}

      <section className="card focus" style={{ marginTop: 15 }}>
        <div className="row">
          <Icon name="Info" size={17} />
          <h2>What should I film?</h2>
        </div>
        <p>
          Choose footage that shows the skill or decision you want feedback on. Games are ideal for positioning and
          awareness, while drills and training clips are great for technique.
        </p>
        {focus && <p><strong>Your current focus:</strong> {focus.text}</p>}
      </section>
    </div>
  );
}
