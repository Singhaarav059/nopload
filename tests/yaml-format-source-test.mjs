import assert from "node:assert/strict";
import {loadAll} from "js-yaml";
import {transformYaml} from "../src/lib/kit/lib/yaml-format-worker.ts";
const fixtures=[
 [
  "normal",
  "name:   AllKit\nowner: {country: IN, since: 2026}\n",
  false,
  true,
  "name: AllKit\nowner: { country: IN, since: 2026 }\n",
  false,
  false
 ],
 [
  "exact float",
  "a:   9007199254740993\nb: 1.234567890123456789\n",
  false,
  true,
  "a: 9007199254740993\nb: 1.234567890123456789\n",
  false,
  false
 ],
 [
  "sort",
  "z:    3\na: {d: 4, c: 2}\nb: 1\n",
  true,
  true,
  "a: { c: 2, d: 4 }\nb: 1\nz: 3\n",
  false,
  false
 ],
 [
  "sort-precision",
  "z: 1.234567890123456789\na:   1\n",
  true,
  true,
  "z: 1.234567890123456789\na: 1\n",
  true,
  true
 ],
 [
  "anchor",
  "defaults: &base {x: 1}\nuse: *base\n",
  false,
  true,
  "defaults: &base { x: 1 }\nuse: *base\n",
  false,
  false
 ],
 [
  "sort-anchor",
  "z: &base {x: 1}\na: *base\n",
  true,
  true,
  "z: &base { x: 1 }\na: *base\n",
  false,
  true
 ],
 [
  "comments",
  "# title\nz:   2 # note\n# next\na: 3\n",
  true,
  true,
  "# title\nz: 2 # note\n# next\na: 3\n",
  false,
  true
 ],
 [
  "multi",
  "---\na: 1\n---\nb: 2\n",
  false,
  false,
  "a: 1\n---\nb: 2\n",
  false,
  false
 ],
 [
  "empty",
  "---\n---\nb: 2\n",
  false,
  false,
  "---\n---\nb: 2\n",
  true,
  false
 ],
 [
  "block",
  "msg: |+\n  hello\n\n\n",
  false,
  true,
  "msg: |+\n  hello\n\n\n",
  false,
  false
 ],
 [
  "proto",
  "__proto__: {x: 1}\na: 2\n",
  false,
  true,
  "__proto__: { x: 1 }\na: 2\n",
  false,
  false
 ],
 [
  "explicit tag",
  "thing: !!str true\n",
  false,
  true,
  "thing: !!str true\n",
  false,
  false
 ],
 [
  "custom tag",
  "x:  !foo bar\n",
  false,
  true,
  "x:  !foo bar\n",
  true,
  false
 ],
 [
  "self alias",
  "a: &x {b: *x}\n",
  false,
  true,
  "a: &x { b: *x }\n",
  false,
  false
 ],
 [
  "directive",
  "%YAML 1.1\n---\nx:  yes\n",
  false,
  false,
  "%YAML 1.1\n---\nx: yes\n",
  true,
  false
 ],
 [
  "optional marker comment",
  "--- # inline\nx:  1\n",
  false,
  false,
  "--- # inline\nx: 1\n",
  true,
  false
 ],
 [
  "sort disabled",
  "z:  2\na: 1\n",
  false,
  true,
  "z: 2\na: 1\n",
  false,
  false
 ],
 [
  "quoted literal",
  "x: \"a  b\\\"c\"\n",
  false,
  true,
  "x: 'a  b\"c'\n",
  false,
  false
 ]
];
let independent=0;
for(const [name,text,sort,optionalStart,expected,kept,sortSkipped] of fixtures){
 const r=await transformYaml({text,sort,optionalStart});
 assert.deepEqual(r,{code:expected,kept,sortSkipped},name);
 assert.equal((await transformYaml({text:r.code,sort,optionalStart})).code,r.code,name+" idempotence");
 if(!["custom tag","exact float","sort-precision"].includes(name)){
  assert.deepEqual(loadAll(r.code),loadAll(text),name+" independent");independent++;
 }
}
const rejected=[
 "a: 1\na: 2\n",
 "a: 1\n  stray: 2\n",
 "a: [\"unterminated]",
 "a: *missing\n",
 "a: *later\nb: &later 1\n",
 "%YAML 1.2\n",
 "x: [[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[1]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]]"
];
for(const text of rejected)await assert.rejects(transformYaml({text,sort:false,optionalStart:true}));
console.log("YAML actual exact outputs",fixtures.length,"idempotence",fixtures.length,"js-yaml independent",independent,"rejects",rejected.length);
