import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSubs } from "../../src/lib/kit/lib/subtitle-cues.ts";
test("SRT preserves CRLF numeric and Unicode text, and skips reversed cues", () => {
  const src = "1\r\n00:00:00,500 --> 00:00:01,250\r\n2026\r\nनमस्ते café\r\n\r\n2\r\n00:00:02,500 --> 00:00:02,000\r\nbad\r\n \r\n3\r\n00:00:03,000 --> 00:00:04,000\r\n34";
  assert.deepEqual(parseSubs(src), [{a:0.5,b:1.25,text:"2026\nनमस्ते café"},{a:3,b:4,text:"34"}]);
});
test("WebVTT skips NOTE and header, handles identifiers and positions", () => {
  const src = "\ufeffWEBVTT\n\nNOTE test\n00:00.050 --> 00:00.100\nnever shown\n\nnamed cue\n00:00.100 --> 00:01.200 position:25% align:start\n2026\n你好\n\n00:61.500 --> 01:02.000\ninvalid";
  assert.deepEqual(parseSubs(src), [{a:0.1,b:1.2,text:"2026\n你好"}]);
  assert.deepEqual(parseSubs("prefixed 00:00.500 --> 00:01.000\ninvalid"), []);
});
