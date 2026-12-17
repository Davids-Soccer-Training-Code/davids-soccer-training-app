export type TestFieldType = "number" | "text";

export type TestField = {
  key: string;
  label: string;
  type: TestFieldType;
};

export type TestDefinition = {
  id: string; // stable key
  name: string; // display + stored name
  fields: TestField[];
};

export const numField = (key: string, label: string): TestField => ({
  key,
  label,
  type: "number",
});

// The test catalog. Empty since 2026-12-16: the old 11 tests (8 rank tests plus
// 5-10-5 Agility, Single-leg Hop, Double-leg Jumps) were retired ahead of the
// revamp. Their rows in player_tests are kept. Add new tests here with
// numField(...) / text fields; the admin forms, the tests API and the
// progression math in computePlayerProfile all read from this list.
export const TEST_DEFINITIONS: TestDefinition[] = [];

export function getTestDefinitionByName(name: string) {
  return TEST_DEFINITIONS.find((t) => t.name === name) ?? null;
}
