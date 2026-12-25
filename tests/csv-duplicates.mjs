import assert from "node:assert/strict";
import test from "node:test";
import { duplicateRows, table, toCsv } from "../src/lib/kit/lib/csv.ts";

test("CSV last-match export preserves original order of the surviving rows", () => {
  const { head, rows } = table('email,region,note\nalice,eu,old\nbob,us,only\n" ALICE ",EU,"new, verified"\nalice,us,other region', ",", true);
  const select = (mode) => {
    const result = duplicateRows(rows, [0, 1], mode);
    assert.equal(result.duplicates, 1);
    return toCsv([head, ...result.rows]).replaceAll("\r\n", "\n");
  };
  assert.equal(select("last"), 'email,region,note\nbob,us,only\n" ALICE ",EU,"new, verified"\nalice,us,other region');
  assert.equal(select("unique"), 'email,region,note\nalice,eu,old\nbob,us,only\nalice,us,other region');
  assert.equal(select("dupes"), 'email,region,note\nalice,eu,old\n" ALICE ",EU,"new, verified"');
});

test("composite keys do not confuse control characters with cell boundaries", () => {
  const rows = [["alpha\u0001beta", "gamma"], ["alpha", "beta\u0001gamma"]];
  assert.deepEqual(duplicateRows(rows, [0, 1], "last"), { rows, duplicates: 0 });
});

test("no matching rows and empty input are unchanged", () => {
  assert.deepEqual(duplicateRows([], [0], "last"), { rows: [], duplicates: 0 });
  const rows = [["one"], ["two"]];
  assert.deepEqual(duplicateRows(rows, [0], "last"), { rows, duplicates: 0 });
});
