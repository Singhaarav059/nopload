// Native SHA*/MD5 checksum manifest verification against GNU Coreutils.
// This Linux-specific fixture uses valid POSIX names with spaces, LF, CR and backslash.
// QA_CHECKSUM_BASELINE=1 expects literal names / invalid manifest, omit for candidate.
// BASE_URL=<pinned build> node tests/qa/file-checksum-manifest-native.mjs chromium webkit
import assert from "node:assert/strict";
import {execFileSync,spawnSync} from "node:child_process";
import {mkdtemp,writeFile,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {suite,open} from "../e2e/kit.mjs";
const baseline=process.env.QA_CHECKSUM_BASELINE==="1";
const items=[
 {name:"plain report.txt",buffer:Buffer.from("one\n")},
 {name:"quarter\nnotes.txt",buffer:Buffer.from([0,1,255,4])},
 {name:"slash\\notes.txt",buffer:Buffer.from("three")},
 {name:"return\rnotes.txt",buffer:Buffer.from("four")}
];
const algorithms=[
 {value:"3",algorithm:"sha256",filename:"SHA256SUMS",upper:false},
 {value:"4",algorithm:"sha512",filename:"SHA512SUMS",upper:true},
 {value:"2",algorithm:"sha1",filename:"SHA1SUMS",upper:false},
 {value:"1",algorithm:"md5",filename:"MD5SUMS",upper:true}
];
const names=items.map(x=>x.name);
const dir=await mkdtemp(join(tmpdir(),"allkit-checksum-manifest-"));
try{
 for(const item of items) await writeFile(join(dir,item.name),item.buffer);
 for(const a of algorithms){
  const oracle=execFileSync(a.algorithm+"sum",["--",...names],{cwd:dir,encoding:"utf8"}).replace(/\n$/,"");
  const formatted=a.upper?oracle.replace(/^(\\?)([a-f0-9]+)/gm,(m,p,h)=>p+h.toUpperCase()):oracle;
  a.oracle=formatted;
  a.raw=items.map(x=>{const h=createHash(a.algorithm).update(x.buffer).digest("hex");return (a.upper?h.toUpperCase():h)+"  "+x.name;}).join("\n");
  assert.notEqual(a.raw,a.oracle);
  assert.equal(formatted.split("\n").length,names.length);
  const check=spawnSync(a.algorithm+"sum",["--strict","--check","-"],{cwd:dir,input:formatted,encoding:"utf8"});
  assert.equal(check.status,0,check.stderr);
  const bad=spawnSync(a.algorithm+"sum",["--strict","--check","-"],{cwd:dir,input:a.raw,encoding:"utf8"});
  assert.notEqual(bad.status,0,"unescaped manifest incorrectly accepted");
 }
 await suite(async({browser,name:engine,test})=>{
 for(const width of [390,1280])for(const a of algorithms)await test(width+" File Checksum "+a.filename,async()=>{
  const p=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390,locale:"en-US",acceptDownloads:true});
  try{
   p.setDefaultTimeout(24000);
   await open(p,"/en/file-checksum");
   assert.equal(new URL(p.url()).pathname.replace(/\/$/,""),"/en/file-checksum");
   const w=p.locator('[data-kit-tool="file-checksum"]'), h=w.locator(".tk-grab"), out=w.locator("section.kw-out");
   await p.waitForFunction(()=>{
     const root=document.querySelector('[data-kit-tool="file-checksum"]');
     return ["input[type=file]:not([webkitdirectory])","#opt-sums","#opt-expect"].every(s=>{
       const el=root?.querySelector(s);return el&&Object.keys(el).some(k=>k.startsWith("__reactProps"));
     });
   });
   const input=w.locator('input[type=file]:not([webkitdirectory])').first();
   if(await h.isVisible()&&await h.getAttribute("aria-expanded")!=="true"){await h.press("Enter");await w.locator('aside[data-sheet="open"]').waitFor();}
   await w.locator("#opt-sums").selectOption(a.value);
   assert.equal(await w.locator("#opt-sums").inputValue(),a.value);
   const upper=w.getByRole("checkbox",{name:"Upper-case letters",exact:true});
   if(await upper.isChecked()!==a.upper) await upper.press("Space");
   assert.equal(await upper.isChecked(),a.upper);
   const digest=createHash(a.algorithm).update(items[0].buffer).digest("hex");
   await w.locator("#opt-expect").fill(digest);
   if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true"){await h.press("Enter");await w.locator('aside[data-sheet="shut"]').waitFor();}
   await input.setInputFiles(items.map(x=>({...x,mimeType:"application/octet-stream"})));
   // Explicitly assert actual File names reached the tool. Do not mistake
   // browser sanitization of unusual names for valid manifest handling.
   const want=baseline?a.raw:a.oracle;
   const normalized=want.replace(/\r\n?/g,"\n");
   await p.waitForFunction(({names,normalized})=>{
     const root=document.querySelector('[data-kit-tool="file-checksum"] section.kw-out');
     if(!root||root.getAttribute("aria-busy")!=="false"||root.querySelector('[role=alert]'))return false;
     const rows=[...root.querySelectorAll("table tbody tr")].map(tr=>tr.cells[0].textContent);
     return JSON.stringify(rows)===JSON.stringify(names)&&root.querySelector("textarea[readonly]")?.value===normalized;
   },{names,normalized});
   const matched=out.locator("dt").filter({hasText:/^Matches the expected checksum$/}).locator("xpath=following-sibling::dd");
   assert.match(await matched.textContent(),/Yes.*plain report\.txt/);
   const save=out.getByRole("button",{name:"Save",exact:true});
   await save.waitFor({state:"visible"});
   const [d]=await Promise.all([p.waitForEvent("download"),save.press("Enter")]);
   assert.equal(await d.failure(),null);
   assert.equal(d.suggestedFilename(),a.filename);
   const got=await readFile(await d.path());
   assert.deepEqual(got,Buffer.from(want));
   const check=spawnSync(a.algorithm+"sum",["--strict","--check","-"],{cwd:dir,input:got,encoding:"utf8"});
   if(baseline) assert.notEqual(check.status,0);
   else assert.equal(check.status,0,check.stderr);
   console.log("CHECKSUM_MANIFEST_RECEIPT",engine,width,a.filename,a.upper?"upper":"lower",baseline?"baseline invalid":"GNU strict verification passed");
  }finally{await p.close();}
 });
 });
}finally{await rm(dir,{recursive:true,force:true});}
