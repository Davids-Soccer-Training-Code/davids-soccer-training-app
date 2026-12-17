import { getTestDefinitionByName } from "./testDefinitions";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export type PlayerTestRow = {
  id: string;
  player_id: string;
  test_name: string;
  test_date: string; // YYYY-MM-DD
  scores: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function num(scores: Record<string, unknown>, key: string) {
  return toFiniteNumber(scores[key]);
}

function pctChange(
  current: number | null,
  previous: number | null
): number | null {
  if (current === null || previous === null) return null;
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

function delta(current: number | null, previous: number | null) {
  return current === null || previous === null ? null : current - previous;
}

// Merge a test's history (newest-first) into one snapshot: each field keeps its
// most recent non-empty value, so a later session that only recorded some fields
// does not blank out the others.
export function mergeScoreHistory(
  rowsNewestFirst: Array<Record<string, unknown> | null | undefined>
): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  for (const row of rowsNewestFirst) {
    if (!row) continue;
    for (const [key, value] of Object.entries(row)) {
      if (key in merged) continue;
      if (value === null || value === undefined || value === "") continue;
      merged[key] = value;
    }
  }
  return merged;
}

function pickLatestByTest(tests: PlayerTestRow[]) {
  const byName = new Map<string, PlayerTestRow[]>();
  for (const t of tests) {
    if (!byName.has(t.test_name)) byName.set(t.test_name, []);
    byName.get(t.test_name)!.push(t);
  }
  const latest = new Map<string, PlayerTestRow>();
  for (const [name, list] of byName.entries()) {
    list.sort((a, b) =>
      a.test_date < b.test_date
        ? 1
        : a.test_date > b.test_date
        ? -1
        : b.created_at.localeCompare(a.created_at)
    );
    latest.set(name, list[0]);
  }
  return { byName, latest };
}

// Echo each defined numeric field of a test as a metric (used for the simple
// count/distance-style tests where the raw value is what we chart).
function echoFields(
  testName: string,
  scores: Record<string, unknown>
): Record<string, number | null> {
  const def = getTestDefinitionByName(testName);
  const m: Record<string, number | null> = {};
  if (def) {
    for (const f of def.fields) {
      if (f.type !== "number") continue;
      m[f.key] = num(scores, f.key);
    }
  }
  return m;
}

// Every numeric field a test defines becomes a metric, read straight from the
// entered scores.
function computeMetricsForSingleTest(
  testName: string,
  scores: Record<string, unknown>
): Record<string, number | null> {
  return echoFields(testName, scores);
}

function computeTestProgressions(
  byName: Map<string, PlayerTestRow[]>
): PlayerProfileData["test_progressions"] {
  const progressions: NonNullable<PlayerProfileData["test_progressions"]> = {};

  for (const [testName, testList] of byName.entries()) {
    if (testList.length === 0) continue;

    const sorted = testList.slice().sort((a, b) => {
      if (a.test_date < b.test_date) return -1;
      if (a.test_date > b.test_date) return 1;
      return a.created_at.localeCompare(b.created_at);
    });

    const firstTest = sorted[0];
    const mostRecentTest = sorted[sorted.length - 1];
    const previousTest = sorted.length > 1 ? sorted[sorted.length - 2] : null;

    const firstMetrics = computeMetricsForSingleTest(
      testName,
      firstTest.scores ?? {}
    );
    const mostRecentMetrics = computeMetricsForSingleTest(
      testName,
      mostRecentTest.scores ?? {}
    );
    const previousMetrics = previousTest
      ? computeMetricsForSingleTest(testName, previousTest.scores ?? {})
      : null;

    const timeline = sorted.map((t) => ({
      test_date: t.test_date,
      test_id: t.id,
      metrics: computeMetricsForSingleTest(testName, t.scores ?? {}),
    }));

    const since_first: Record<string, number | null> = {};
    const pct_since_first: Record<string, number | null> = {};
    const since_previous: Record<string, number | null> = {};
    const pct_since_previous: Record<string, number | null> = {};

    for (const key of Object.keys(mostRecentMetrics)) {
      const current = mostRecentMetrics[key];
      const first = firstMetrics[key];
      const prev = previousMetrics?.[key] ?? null;

      since_first[key] = delta(current, first);
      pct_since_first[key] = pctChange(current, first);

      if (previousMetrics) {
        since_previous[key] = delta(current, prev);
        pct_since_previous[key] = pctChange(current, prev);
      }
    }

    const firstDate = new Date(firstTest.test_date);
    const mostRecentDate = new Date(mostRecentTest.test_date);
    const date_range_days = Math.round(
      (mostRecentDate.getTime() - firstDate.getTime()) / (1000 * 60 * 60 * 24)
    );

    progressions[testName] = {
      first_test: {
        test_date: firstTest.test_date,
        test_id: firstTest.id,
        metrics: firstMetrics,
      },
      most_recent_test: {
        test_date: mostRecentTest.test_date,
        test_id: mostRecentTest.id,
        metrics: mostRecentMetrics,
      },
      previous_test: previousTest
        ? {
            test_date: previousTest.test_date,
            test_id: previousTest.id,
            metrics: previousMetrics!,
          }
        : undefined,
      changes: {
        since_first,
        pct_since_first,
        since_previous: previousMetrics ? since_previous : undefined,
        pct_since_previous: previousMetrics ? pct_since_previous : undefined,
      },
      test_count: sorted.length,
      date_range_days,
      timeline,
    };
  }

  return progressions;
}

export type PlayerProfileData = {
  version: 3;
  computed_at: string;
  sources: {
    tests_total: number;
    latest_tests: Array<{ id: string; test_name: string; test_date: string }>;
  };
  raw_tests: Array<{
    id: string;
    test_name: string;
    test_date: string;
    scores: Record<string, unknown>;
  }>;
  inputs: Record<string, Json>;
  metrics: Record<string, number | null>;
  comparisons?: {
    previous_profile_id: string;
    deltas: Record<string, number | null>;
    pct_changes: Record<string, number | null>;
  };
  test_progressions?: Record<
    string,
    {
      first_test: {
        test_date: string;
        test_id: string;
        metrics: Record<string, number | null>;
      };
      most_recent_test: {
        test_date: string;
        test_id: string;
        metrics: Record<string, number | null>;
      };
      previous_test?: {
        test_date: string;
        test_id: string;
        metrics: Record<string, number | null>;
      };
      changes: {
        since_first: Record<string, number | null>;
        since_previous?: Record<string, number | null>;
        pct_since_first: Record<string, number | null>;
        pct_since_previous?: Record<string, number | null>;
      };
      test_count: number;
      date_range_days: number;
      timeline: Array<{
        test_date: string;
        test_id: string;
        metrics: Record<string, number | null>;
      }>;
    }
  >;
};

export function computePlayerProfile(args: {
  tests: PlayerTestRow[];
  nowIso: string;
  previousProfile?: { id: string; data: PlayerProfileData } | null;
}): PlayerProfileData {
  const { byName, latest } = pickLatestByTest(args.tests);

  const metrics: Record<string, number | null> = {};
  const inputs: Record<string, Json> = {};

  const latestTests = Array.from(latest.values()).map((t) => ({
    id: t.id,
    test_name: t.test_name,
    test_date: t.test_date,
  }));

  // Per-test current snapshot: merge each test's history (newest-first) so a
  // field keeps its last recorded value even when the most recent session only
  // covered a different rank tier's fields (e.g. cross-dribble loops entered
  // later must not blank out earlier figure-8 loop values). byName lists are
  // sorted newest-first by pickLatestByTest. Per-session timelines below stay
  // per-row and are unaffected.
  for (const [testName, rows] of byName.entries()) {
    const mergedScores = mergeScoreHistory(rows.map((r) => r.scores ?? {}));
    Object.assign(metrics, computeMetricsForSingleTest(testName, mergedScores));
    inputs[testName] = mergedScores as Json;
  }

  // --- Comparisons vs previous snapshot -----------------------------------
  let comparisons: PlayerProfileData["comparisons"] | undefined = undefined;
  if (args.previousProfile?.data?.metrics) {
    const prev = args.previousProfile.data.metrics;
    const deltas: Record<string, number | null> = {};
    const pct_changes: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(metrics)) {
      const prevV = prev[k] ?? null;
      deltas[k] = delta(v, prevV);
      pct_changes[k] = pctChange(v, prevV);
    }
    comparisons = {
      previous_profile_id: args.previousProfile.id,
      deltas,
      pct_changes,
    };
  }

  const test_progressions = computeTestProgressions(byName);

  return {
    version: 3,
    computed_at: args.nowIso,
    sources: {
      tests_total: args.tests.length,
      latest_tests: latestTests,
    },
    raw_tests: args.tests.map((t) => ({
      id: t.id,
      test_name: t.test_name,
      test_date: t.test_date,
      scores: t.scores ?? {},
    })),
    inputs,
    metrics,
    comparisons,
    test_progressions,
  };
}
