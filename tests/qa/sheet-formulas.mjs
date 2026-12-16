import assert from "node:assert/strict";
import test from "node:test";
import { Engine } from "../../src/lib/kit/lib/sheet.ts";

const sheet = (name, cells) => ({ name, cells, widths: {}, heights: {} });

test("a forward reference in the first visible row does not poison a 5,000-row total", () => {
  const cells = {
    A1: { v: "1" }, B1: { v: "=A5000" }, C1: { v: "=SUMPRODUCT(A1:A5000,A1:A5000)" },
    D1: { v: "=IFERROR(A5000,-1)" }, E1: { v: "=E2" }, E2: { v: "=E1" },
  };
  for (let r = 2; r <= 5000; r++) cells[`A${r}`] = { v: `=A${r - 1}+1` };
  const engine = new Engine({ sheets: [sheet("Totals", cells)] });
  assert.equal(engine.value(0, 1, 0), 5000);
  assert.equal(engine.value(0, 2, 0), 41679167500);
  assert.equal(engine.value(0, 3, 0), 5000);
  assert.equal(String(engine.value(0, 4, 0)), "#CIRC!");
  assert.equal(String(engine.value(0, 4, 1)), "#CIRC!");
});

test("backward ordering and dependencies across two tabs use their real prerequisites", () => {
  const first = {}, second = {};
  for (let r = 1; r < 1500; r++) {
    first[`A${r}`] = { v: `=Second!A${r}+1` };
    second[`A${r}`] = { v: `=First!A${r + 1}+1` };
  }
  first.A1500 = { v: "2" };
  const engine = new Engine({ sheets: [sheet("First", first), sheet("Second", second)] });
  assert.equal(engine.value(0, 0, 0), 3000);
  assert.equal(engine.value(1, 0, 0), 2999);
});

test("a reference in a branch that never runs is not a circular dependency", () => {
  const cells = { A1: { v: "=IF(TRUE,7,A1)" }, B1: { v: "=IFERROR(1/0,A1)" }, C1: { v: "=D1" } };
  const engine = new Engine({ sheets: [sheet("Lazy", cells)] });
  assert.deepEqual([engine.value(0, 0, 0), engine.value(0, 1, 0), engine.value(0, 2, 0)], [7, 7, null]);
});
