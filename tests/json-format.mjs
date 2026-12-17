// Run with Node 24: node --test tests/json-format.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { formatJsonLossless as f, relaxJsonSource } from "../src/lib/kit/lib/json-format.ts";

const input = '{"z": -0, "10":9007199254740993,"2":1e+400,"repeat":1,"repeat":2,"s":"é💎 \\u0061 \\n","a":[0.12345678901234567890,null],"n":null}';

test("compact output preserves unsafe IDs, exponent spelling, decimal digits, signed zero, escaped strings and duplicates", () => {
  assert.equal(f(input), '{"z":-0,"10":9007199254740993,"2":1e+400,"repeat":1,"repeat":2,"s":"é💎 \\u0061 \\n","a":[0.12345678901234567890,null],"n":null}');
  assert.equal(f("-0"), "-0");
  assert.equal(f("5.9257052820783001e+00"), "5.9257052820783001e+00");
  assert.equal(f("[1e-600,1.0000,-42.0e+000,-0.000]"), "[1e-600,1.0000,-42.0e+000,-0.000]");
});
test("sorting is lexical by decoded key, stable among equivalent duplicates, and optional", () => {
  assert.equal(f('{"z":1,"2":3,"10":4,"\\u0061":5,"a":6}', { sort: true }), '{"10":4,"2":3,"\\u0061":5,"a":6,"z":1}');
  assert.equal(f('{"z":1,"2":3,"10":4,"\\u0061":5,"a":6}'), '{"z":1,"2":3,"10":4,"\\u0061":5,"a":6}');
});
test("pretty output has requested tabs and ASCII, without disturbing existing escaped code units", () => {
  assert.equal(f('{"k":["é💎","\\u0045"]}', { indent: "\t", ascii: true }), '{\n\t"k": [\n\t\t"\\u00e9\\ud83d\\udc8e",\n\t\t"\\u0045"\n\t]\n}');
});
test("drop null only removes object fields, never revives an earlier duplicate, and retains overflow numbers", () => {
  assert.equal(f('{"x":7,"\\u0078":null,"y":null,"y":-0,"z":1e400,"list":[null,{"gone":null,"ok":9007199254740993}]}', { dropNulls: true }),
    '{"y":-0,"z":1e400,"list":[null,{"ok":9007199254740993}]}');
});
test("invalid strict input is not repaired or accepted accidentally", () => {
  for (const text of ['{"x":01}', '{"x":1,}', '{"x":1//comment\n}', '[1 2]', '"\\q"', '1e+']) assert.throws(() => f(text), SyntaxError);
});
test("relaxed beautification protects double-quoted content while handling comments, keys and trailing commas", () => {
  const text = "{// comment\nid:9007199254740993, words:'it\\'s 5', text:\"don't turn ',}' into anything // stays\", values:[-0,1e400,],}";
  assert.equal(f(relaxJsonSource(text)), '{"id":9007199254740993,"words":"it\'s 5","text":"don\'t turn \',}\' into anything // stays","values":[-0,1e400]}');
});
test("compact transform does not add a smaller JavaScript recursion depth limit", () => {
  const json = "[".repeat(11000) + "9007199254740993" + "]".repeat(11000);
  assert.equal(f(json), json);
});

test("huge indentation expansion stops with an actionable error while compact output stays unchanged", () => {
  const json = "[".repeat(5200) + "0" + "]".repeat(5200);
  assert.equal(f(json), json);
  assert.throws(() => f(json, { indent: 4 }), { name: "RangeError", message: /less indentation or minify/ });
  assert.equal(f("[[0]]", { indent: 4 }), "[\n    [\n        0\n    ]\n]");
});

const collate = (order, nested, arrays) => {
  const collator = new Intl.Collator(undefined, { numeric: order === "natural" });
  return { compare: (a, b) => (order === "desc" ? -1 : 1) * collator.compare(a, b), nested, arrays };
};
const sortingInput = '{"item2":{"b":-0,"a":1E+400},"item10":[9007199254740995,9007199254740993],"dupe":7,"\\u0064upe":8,"mixed":[{"item2":2,"item10":10},"item2","item10"]}';
test("JSON Sort Keys ascending, descending and natural preserve exact tokens and duplicate order", () => {
  assert.equal(f(sortingInput, { organize: collate("asc", true, false) }), '{"dupe":7,"\\u0064upe":8,"item10":[9007199254740995,9007199254740993],"item2":{"a":1E+400,"b":-0},"mixed":[{"item10":10,"item2":2},"item2","item10"]}');
  assert.equal(f(sortingInput, { organize: collate("desc", true, false) }), '{"mixed":[{"item2":2,"item10":10},"item2","item10"],"item2":{"b":-0,"a":1E+400},"item10":[9007199254740995,9007199254740993],"dupe":7,"\\u0064upe":8}');
  assert.equal(f(sortingInput, { organize: collate("natural", true, true) }), '{"dupe":7,"\\u0064upe":8,"item2":{"a":1E+400,"b":-0},"item10":[9007199254740993,9007199254740995],"mixed":[{"item2":2,"item10":10},"item2","item10"]}');
});
test("shallow mode keeps nested objects untouched, but can sort an immediate or root plain array", () => {
  assert.equal(f(sortingInput, { organize: collate("asc", false, true) }), '{"dupe":7,"\\u0064upe":8,"item10":[9007199254740993,9007199254740995],"item2":{"b":-0,"a":1E+400},"mixed":[{"item2":2,"item10":10},"item2","item10"]}');
  assert.equal(f('[{"z":1,"a":2},["item2","item10"]]', { organize: collate("asc", false, true) }), '[{"z":1,"a":2},["item2","item10"]]');
  assert.equal(f('["item2","item10","\\u0061",1e400,-0]', { organize: collate("asc", false, true) }), '[-0,1e400,"\\u0061","item10","item2"]');
});
test("textual numeric keys follow requested order instead of JS integer-key enumeration", () => {
  assert.equal(f('{"2":0,"10":0}', { organize: collate("asc", false, false), indent: 2 }), '{\n  "10": 0,\n  "2": 0\n}');
  assert.equal(f('{"2":0,"10":0}', { organize: collate("natural", false, false), indent: "\t" }), '{\n\t"2": 0,\n\t"10": 0\n}');
  assert.equal(f('{"2":0,"10":0}', { organize: collate("desc", false, false), indent: 4 }), '{\n    "2": 0,\n    "10": 0\n}');
});

test("opt-in plain arrays collate numeric spellings as text, rather than String(parsedValue)", () => {
  const input = "[1e2,100,0,-0]";
  assert.equal(f(input, { organize: collate("asc", true, true) }), "[-0,0,100,1e2]");
  assert.equal(f(input, { organize: collate("desc", true, true) }), "[1e2,100,0,-0]");
  assert.equal(f(input, { organize: collate("natural", true, true) }), "[-0,0,1e2,100]");
  assert.equal(f(input, { organize: collate("asc", true, false) }), input);
});
