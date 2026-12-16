// Produce an auditable inventory of actual UI option paths, separate from
// default workflow coverage or assertions on option results.
// node tests/qa/kit-option-plan.mjs
import assert from "node:assert/strict";
import { kitForNode } from "./lib/bundle.mjs";
import { save } from "./lib/common.mjs";
import { optionPlan, optionWitnesses, revealOption } from "./lib/kit-option-plan.mjs";

const control = (key, choices, d, when) => ({ key, type: "select", choices, default: d, when });
const testTool = { opts: [
  control("type", [["a", "Label a"], ["b", "Label b"]], "a"),
  control("size", ["regular", "custom"], "regular", { key: "type", is: ["b"] }),
  { key: "count", type: "number", default: 2, min: 1, max: 3, when: { key: "size", is: ["custom"] } },
  { key: "hidden", type: "toggle", default: true, when: { key: "type", is: ["missing"] } },
  { key: "cycle", type: "toggle", default: true, when: { key: "cycle", is: [true] } },
] };
assert.deepEqual(revealOption(testTool, "count"), [["type", "b"], ["size", "custom"]]);
assert.equal(revealOption(testTool, "hidden"), null);
assert.equal(revealOption(testTool, "cycle"), null);
assert.deepEqual(optionWitnesses(testTool.opts[0]), [{ value: "a" }, { value: "b" }]);
assert.deepEqual(optionWitnesses(testTool.opts[2]), [{ value: 3 }]);
assert.deepEqual(optionWitnesses({ type: "select", choices: ["2"], custom: { kind: "number", default: "2", min: 1, max: 3 } }), [{ value: "2" }, { value: "3", custom: true }]);

const kit = await kitForNode();
assert.equal(new Set(kit.map((t) => t.slug)).size, kit.length, "duplicate tool slug");
for (const t of kit) assert.equal(new Set(t.opts?.map((o) => o.key)).size, t.opts?.length ?? 0, `duplicate option key: ${t.slug}`);
const plan = optionPlan(kit);
save("kit-option-plan.json", plan);
const summarize = (slice) => {
  const fields = slice.flatMap((t) => t.fields);
  return {
    routes: slice.length, routesWithFields: slice.filter((t) => t.fields.length).length,
    fields: fields.length, conditional: fields.filter((f) => f.reveal?.length).length,
    declaredUnreachable: fields.filter((f) => !f.reveal).length,
    missingSelectDefaults: fields.filter((f) => f.missingDefault !== undefined).length,
    plannedWitnesses: fields.filter((f) => f.reveal).reduce((sum, f) => sum + f.witnesses.length, 0),
  };
};
console.log(JSON.stringify(Object.fromEntries(["base-ui", "pair-or-alias", "dedicated-ui"].map((scope) => [scope, summarize(plan.filter((t) => t.scope === scope))])), null, 2));
for (const row of plan) for (const f of row.fields) {
  if (!f.reveal) console.log("DECLARED BUT UNREACHABLE", row.slug, f.key);
  if (f.missingDefault !== undefined) console.log("MISSING SELECT DEFAULT", row.slug, f.key, f.missingDefault);
}
console.log("Inventory only: witness is a proposed UI action, not test evidence.");
