import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { open, suite } from "../e2e/kit.mjs";
const obj={zéro:"0012",enabled:true, items:[{name:"東京 & Québec",value:null},{name:"quoted: \"x\"",value:-2.5}]};
const yaml="zéro: '0012'\nenabled: true\nitems:\n  - name: '東京 & Québec'\n    value: null\n  - name: 'quoted: \"x\"'\n    value: -2.5\n";
const xml='<record id="0007"><name>東京 &amp; Québec</name><score>-2.5</score><member>0012</member><member>false</member><tag kind="λ">café</tag></record>';
const toggles={min:"Minify",sort:"Sort keys A to Z",start:"Start with ---",types:"Detect numbers and booleans",arrays:"Always use arrays for repeated-name elements"};
const cases=[
 ["yaml-json",yaml,"data.json",{min:true,sort:true},obj],
 ["json-to-yaml",JSON.stringify(obj),"data.yaml",{start:true,sort:true},obj],
 ["xml-to-json",xml,"data.json",{attr:"attr_",textKey:"body",types:false,arrays:true},{record:{attr_id:"0007",name:"東京 & Québec",score:"-2.5", member:["0012","false"],tag:{attr_kind:"λ",body:"café"}}}]
];
await suite(async({browser,test})=>{
 for(const width of [390,1280])for(const [slug,input,filename,opts,expected] of cases) await test(width+" native "+slug,async()=>{
  const page=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390});
  let phase="open";
  try {
   await open(page,"/en/"+slug);
   const ws=page.locator('[data-kit-tool="'+slug+'"]'), handle=ws.locator(".tk-grab");
   await page.waitForFunction(slug=>{const el=document.querySelector('[data-kit-tool="'+slug+'"] textarea:not([readonly])');return el&&Object.keys(el).some(k=>k.startsWith("__reactProps"));},slug);
   phase="option controls";
   if(await handle.isVisible()){if(await handle.getAttribute("aria-expanded")!=="true") await handle.tap(); await ws.locator('aside[data-sheet="open"]').waitFor();}
   for(const [key,v] of Object.entries(opts)){
    phase="option "+key;
    const control=typeof v==="boolean"?ws.getByRole("checkbox",{name:toggles[key],exact:true}):ws.locator("#opt-"+key);
    if(typeof v==="boolean"){if(await control.isChecked()!==v){if(width===390)await control.tap(); else await control.click();}assert.equal(await control.isChecked(),v); }
    else if(key==="ind"){await control.selectOption(v);assert.equal(await control.inputValue(),v);}
    else {await control.fill(v);assert.equal(await control.inputValue(),v);}
   }
   if(await handle.isVisible()&&await handle.getAttribute("aria-expanded")==="true") await handle.tap();
   await ws.locator("textarea:not([readonly])").first().fill(input);
   const run=ws.locator("[data-kit-run]"); if(await run.isVisible()) await run.click();
   phase="wait for current output";
   const result=ws.locator("section.kw-out");
   await page.waitForFunction(()=>document.querySelector("section.kw-out")?.textContent?.includes("東京 & Québec"));
   phase="native download";
   const save=result.getByRole("button",{name:"Save",exact:true});
   const [download]=await Promise.all([page.waitForEvent("download"),width===390?save.tap():save.click()]);
   assert.equal(download.suggestedFilename(),filename);
   const raw=await readFile(await download.path(),"utf8");
   phase="independent parse";
   if(slug==="json-to-yaml"){
    assert(raw.startsWith("---\n"));
    const normalized=execFileSync("python3",["-c","import sys,json,yaml; print(json.dumps(yaml.safe_load(sys.stdin.read())))"],{input:raw,encoding:"utf8"});
    assert.deepEqual(JSON.parse(normalized),expected);
    assert(raw.indexOf("enabled:")<raw.indexOf("items:"));
   } else {
    const normalized=execFileSync("python3",["-c","import sys,json; print(json.dumps(json.load(sys.stdin)))"],{input:raw,encoding:"utf8"});
    assert.deepEqual(JSON.parse(normalized),expected);
    if(slug==="yaml-json"){assert(!raw.trimEnd().includes("\n"));assert.deepEqual(Object.keys(JSON.parse(raw)),["enabled","items","zéro"]);}
    else assert(raw.includes("\n  \"record\""));
   }
   return filename+" independently parsed and exact Unicode/types/options verified";
  }catch(e){const state=await page.evaluate(()=>({expanded:document.querySelector(".tk-grab")?.getAttribute("aria-expanded"), controls:[...document.querySelectorAll("[data-kit-tool] aside input,[data-kit-tool] aside select")].map(el=>({label:el.labels?.[0]?.textContent?.trim(),id:el.id,value:el.type==="checkbox"?el.checked:el.value,visible:!!el.getClientRects().length}))})).catch(()=>null);throw new Error(phase+": "+e.message.split("\n")[0]+" STATE "+JSON.stringify(state));}finally{await page.close();}
 });
});
