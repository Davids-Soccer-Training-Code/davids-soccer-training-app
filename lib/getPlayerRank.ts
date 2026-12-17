import { sql } from "@/db";
import {
  RANK_TESTS,
  RANK_BY_KEY,
  evaluateTest,
  computeOverallRank,
  nextRankChecklist,
  missionDoneByRankFrom,
  mergeScoreHistory,
  type RankKey,
  type TestRankResult,
  type NextRankChecklist,
} from "@/lib/rankSystem";
import { getPlayerSessionCount } from "@/lib/playerRankData";
import { parseCrmPlayerId } from "@/lib/playerIdentityRules";

export type Mission = {
  id: string;
  player_id: string;
  target_rank: RankKey;
  test_category: string | null;
  title: string;
  description: string | null;
  video_url: string | null;
  is_youtube: boolean;
  status: "assigned" | "completed";
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PerTestRank = {
  rank: RankKey;
  index: number;
  color: string;
  passed_by_rank: Record<RankKey, boolean>;
};

export type PlayerRankSummary = {
  overall: { rank: RankKey; index: number; color: string };
  per_test: Record<string, PerTestRank>;
  session_count: number;
  mission_done_by_rank: Record<RankKey, boolean>;
  next_checklist: NextRankChecklist;
  missions: Mission[];
};

async function getPlayerMissions(crmPlayerId: number): Promise<Mission[]> {
  const rows = (await sql`
    SELECT
      id, crm_player_id::text AS player_id, target_rank, test_category, title, description,
      video_url, is_youtube, status, completed_at::text AS completed_at,
      created_at::text AS created_at, updated_at::text AS updated_at
    FROM player_missions
    WHERE crm_player_id = ${crmPlayerId}
    ORDER BY created_at DESC
  `) as unknown as Mission[];
  return rows;
}

function emptyRankSummary(): PlayerRankSummary {
  const perTestResult: Record<string, TestRankResult> = {};
  const per_test: Record<string, PerTestRank> = {};
  for (const t of RANK_TESTS) {
    const res = evaluateTest(t, {});
    perTestResult[t] = res;
    const def = RANK_BY_KEY[res.rank];
    per_test[t] = {
      rank: res.rank,
      index: res.rankIndex,
      color: def.color,
      passed_by_rank: res.passedByRank,
    };
  }
  const missionDoneByRank = missionDoneByRankFrom([]);
  const overall = computeOverallRank({ perTest: perTestResult, sessionCount: 0, missionDoneByRank });
  const latestScores = Object.fromEntries(RANK_TESTS.map((t) => [t, {}]));
  return {
    overall: { rank: overall.rank, index: overall.rankIndex, color: RANK_BY_KEY[overall.rank].color },
    per_test,
    session_count: 0,
    mission_done_by_rank: missionDoneByRank,
    next_checklist: nextRankChecklist({
      currentRankIndex: overall.rankIndex,
      perTest: perTestResult,
      sessionCount: 0,
      missionDoneByRank,
      latestScores,
    }),
    missions: [],
  };
}

// Computes the player's current rank live from the latest test of each type,
// the session count, and completed coach missions.
// TEMP: accepts the old string ids until Task 9 narrows it to number.
export async function getPlayerRank(
  crmPlayerId: number | string
): Promise<PlayerRankSummary> {
  const id = typeof crmPlayerId === "number" ? crmPlayerId : parseCrmPlayerId(crmPlayerId);
  if (id === null) return emptyRankSummary();
  const testRows = (await sql`
    SELECT test_name, scores, created_at
    FROM player_tests
    WHERE crm_player_id = ${id}
    ORDER BY test_date DESC, created_at DESC
  `) as unknown as Array<{
    test_name: string;
    scores: Record<string, unknown>;
    created_at: string;
  }>;

  // Rows arrive newest-first (test_date DESC, created_at DESC). Group every row
  // per test and merge them so each rank tier reads its own field's last value,
  // rather than only the most recent session's scores.
  const rowsByTest = new Map<string, Array<Record<string, unknown>>>();
  for (const r of testRows) {
    if (!rowsByTest.has(r.test_name)) rowsByTest.set(r.test_name, []);
    rowsByTest.get(r.test_name)!.push(r.scores ?? {});
  }
  const latest = new Map<string, Record<string, unknown>>();
  for (const [name, rows] of rowsByTest) {
    latest.set(name, mergeScoreHistory(rows));
  }

  const [sessionCount, missions] = await Promise.all([
    getPlayerSessionCount(id),
    getPlayerMissions(id),
  ]);

  const perTestResult: Record<string, TestRankResult> = {};
  const per_test: Record<string, PerTestRank> = {};
  for (const t of RANK_TESTS) {
    const res = evaluateTest(t, latest.get(t) ?? {});
    perTestResult[t] = res;
    const def = RANK_BY_KEY[res.rank];
    per_test[t] = {
      rank: res.rank,
      index: res.rankIndex,
      color: def.color,
      passed_by_rank: res.passedByRank,
    };
  }

  const missionDoneByRank = missionDoneByRankFrom(missions);
  const overall = computeOverallRank({
    perTest: perTestResult,
    sessionCount,
    missionDoneByRank,
  });
  const overallDef = RANK_BY_KEY[overall.rank];

  const latestScores = Object.fromEntries(
    RANK_TESTS.map((t) => [t, latest.get(t) ?? {}])
  );
  const next_checklist = nextRankChecklist({
    currentRankIndex: overall.rankIndex,
    perTest: perTestResult,
    sessionCount,
    missionDoneByRank,
    latestScores,
  });

  return {
    overall: {
      rank: overall.rank,
      index: overall.rankIndex,
      color: overallDef.color,
    },
    per_test,
    session_count: sessionCount,
    mission_done_by_rank: missionDoneByRank,
    next_checklist,
    missions,
  };
}
