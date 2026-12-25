import assert from "node:assert/strict";
import test from "node:test";
import { uniqueEditableMatch } from "../src/lib/pdf/edit/find-editable.ts";
const para = (text, id = "p") => ({id, chars:[...text].map(u=>({u}))});
const find=(paras,query,matchCase=false,wholeWords=false)=>uniqueEditableMatch(paras,p=>p.chars,query,matchCase,wholeWords);
test("maps a literal match to code-point indices, preserving original case",()=>{
  const p=para("📄 Close ALPHA today");
  assert.deepEqual(find([p],"alpha",false,true),{para:p,from:8,to:13});
  assert.equal(find([p],"alpha",true,true),null);
});
test("candidates spanning paragraphs, repeated and overlapping matches are not editable",()=>{
  assert.equal(find([para("one"),para("two","b")],"one two"),null);
  assert.equal(find([para("one"),para("one","b")],"one"),null);
  assert.equal(find([para("aaa")],"aa"),null);
});
test("whole words are Unicode-aware; partial clusters and normalized-only matches are not edited",()=>{
  const p=para("猫猫 猫 [v1]");
  assert.deepEqual(find([p],"猫",true,true),{para:p,from:3,to:4});
  assert.deepEqual(find([p],"[v1]",true),{para:p,from:5,to:9});
  assert.equal(find([{id:"ligature",chars:[{u:"fi"}]}],"i"),null);
  assert.equal(find([para("Ａ")],"A"),null);
});
