"use client";

import { usePathname, useSearchParams } from "next/navigation";

import type { DstSnapshot } from "@/lib/dstOnlineParse";
import type { ProgramSnapshot } from "@/lib/program/data";

import { FilmTab } from "./FilmTab";
import { OverviewTab } from "./OverviewTab";
import { ProfileTab } from "./ProfileTab";
import { ReportsTab } from "./ReportsTab";
import { TestsTab } from "./TestsTab";

export type AdminPlayer = {
  id: string;
  name: string;
  team: string | null;
  gender: string | null;
  birthdate: string | null;
  age: number | null;
  position: string | null;
  secondaryPosition: string | null;
  dominantFoot: string | null;
  shirtSize: string | null;
  location: string | null;
  photoUrl: string | null;
  notes: string | null;
  inPrivates: boolean;
};

const TABS = ["overview", "tests", "reports", "film", "profile"] as const;
type Tab = (typeof TABS)[number];

const isTab = (v: string | null): v is Tab => (TABS as readonly string[]).includes(v ?? "");

export function AdminPlayerShell({
  player,
  snapshot,
  dst,
  crmContactUrl,
}: {
  player: AdminPlayer;
  snapshot: ProgramSnapshot;
  dst: DstSnapshot;
  crmContactUrl: string;
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  const raw = params.get("tab");
  const tab: Tab = isTab(raw) ? raw : "overview";

  // replaceState (which Next's router syncs into useSearchParams) instead of
  // router.replace: switching tabs needs no server round trip, and ?tab= deep
  // links still work.
  function select(next: Tab) {
    const sp = new URLSearchParams(params.toString());
    if (next === "overview") sp.delete("tab");
    else sp.set("tab", next);
    const qs = sp.toString();
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  }

  const pendingFilm = snapshot.film.filter((f) => f.status === "submitted").length;

  const labels: Record<Tab, React.ReactNode> = {
    overview: "Overview",
    tests: `Tests ${snapshot.tests.length}/3`,
    reports: `Reports${snapshot.reports.length ? ` (${snapshot.reports.length})` : ""}`,
    film: (
      <>
        Film
        {pendingFilm > 0 ? (
          <span className="count" aria-label={`${pendingFilm} waiting for a response`}>
            {pendingFilm}
          </span>
        ) : null}
      </>
    ),
    profile: "Profile",
  };

  return (
    <>
      <nav className="tabs" role="tablist" aria-label="Player sections">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={t === tab}
            className={`filter-button${t === tab ? " selected" : ""}`}
            onClick={() => select(t)}
          >
            {labels[t]}
          </button>
        ))}
      </nav>

      {tab === "overview" && <OverviewTab playerId={player.id} snapshot={snapshot} dst={dst} />}
      {tab === "tests" && <TestsTab playerId={player.id} tests={snapshot.tests} todayLocal={snapshot.todayLocal} />}
      {tab === "reports" && (
        <ReportsTab
          playerId={player.id}
          playerName={player.name}
          reports={snapshot.reports}
          todayLocal={snapshot.todayLocal}
        />
      )}
      {tab === "film" && <FilmTab playerId={player.id} film={snapshot.film} />}
      {tab === "profile" && <ProfileTab player={player} crmContactUrl={crmContactUrl} />}
    </>
  );
}
