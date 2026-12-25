import { deepStrictEqual } from "node:assert";
import { test } from "node:test";
import { analyzeSms } from "../src/lib/kit/lib/sms.ts";

const summary = (text) => {
  const { encoding, units, segments, capacity, remaining } = analyzeSms(text);
  return [encoding, units, segments, capacity, remaining];
};

test("empty message and GSM single/multipart boundaries", () => {
  deepStrictEqual(summary(""), ["GSM-7", 0, 0, 160, 160]);
  deepStrictEqual(summary("a".repeat(160)), ["GSM-7", 160, 1, 160, 0]);
  deepStrictEqual(summary("a".repeat(161)), ["GSM-7", 161, 2, 153, 145]);
  deepStrictEqual(summary("a".repeat(306)), ["GSM-7", 306, 2, 153, 0]);
  deepStrictEqual(summary("a".repeat(307)), ["GSM-7", 307, 3, 153, 152]);
});

test("GSM extension characters use two units and do not split at a boundary", () => {
  deepStrictEqual(summary("^{}\\[~]|\u20ac\f"), ["GSM-7", 20, 1, 160, 140]);
  deepStrictEqual(summary("^".repeat(80)), ["GSM-7", 160, 1, 160, 0]);
  deepStrictEqual(summary("^".repeat(81)), ["GSM-7", 162, 2, 153, 143]);
  deepStrictEqual(summary("^".repeat(153)), ["GSM-7", 306, 3, 153, 151]);
});

test("Unicode counts UTF-16 units, not code points, and keeps pairs in one segment", () => {
  deepStrictEqual(summary("क".repeat(70)), ["Unicode", 70, 1, 70, 0]);
  deepStrictEqual(summary("क".repeat(71)), ["Unicode", 71, 2, 67, 63]);
  deepStrictEqual(summary("🙂".repeat(35)), ["Unicode", 70, 1, 70, 0]);
  deepStrictEqual(summary("🙂".repeat(67)), ["Unicode", 134, 3, 67, 65]);
});

test("identifies currency, punctuation and emoji precisely without rewriting text", () => {
  const input = "é€ ‘hi’ 🙂\t";
  deepStrictEqual(analyzeSms(input).nonGsm, ["‘", "’", "🙂", "\t"]);
  deepStrictEqual(summary(input), ["Unicode", input.length, 1, 70, 70 - input.length]);
  deepStrictEqual(summary("café £€\n"), ["GSM-7", 9, 1, 160, 151]);
  deepStrictEqual(summary("cafe\u0301"), ["Unicode", 5, 1, 70, 65]);
  deepStrictEqual(input, "é€ ‘hi’ 🙂\t");
});
