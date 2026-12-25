// Usage: BASE_URL=https://<trusted-preview> node tests/qa/json-schema-native.mjs <chromium|webkit>.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {chromium,webkit} from "playwright-core";
const engine=process.argv[2], browser=await ({chromium,webkit})[engine].launch();
const base=(process.env.BASE_URL ?? "https://11a6434a.nopload.pages.dev").replace(/\/$/,"");
const fixture={email:"ada@example.org",meta:{count:7,active:true},tags:["café"]};
let fails=0;
try {
for(const width of [390,1280])for(const draft of ["2020-12","07","04"]){
 const legacy=draft==="04", strict=draft!=="2020-12";
 const p=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,locale:"en-US",hasTouch:width===390,isMobile:width===390});
 p.setDefaultTimeout(12000);
 let phase="navigation";
 try{
 const resp=await p.goto(base+"/en/json-schema",{waitUntil:"domcontentloaded"});assert.equal(resp.status(),200);
 const w=p.locator("[data-kit-tool=json-schema]"), h=w.locator(".tk-grab");
 await p.waitForFunction(()=>{const n=document.querySelector("[data-kit-tool=json-schema] textarea:not([readonly])");return n&&Object.keys(n).some(k=>k.startsWith("__reactProps"));});
 phase="settings";
 const act=async el=>width===390?el.tap():el.click();
 if(await h.isVisible()){if(await h.getAttribute("aria-expanded")!=="true")await act(h);await w.locator('aside[data-sheet="open"]').waitFor();}
 const set=async(k,v)=>{const el=w.locator("#opt-"+k);await el.selectOption(v);assert.equal(await el.inputValue(),v);};
 const check=async(name,v)=>{const el=w.getByRole("checkbox",{name,exact:true});if((await el.isChecked())!==v)await act(el);assert.equal(await el.isChecked(),v);};
 await set("draft",draft);await set("req",legacy?"none":"seen");
 await check("Detect formats (email, date, URI, UUID)",!legacy);
 await check("Add an example value to each field",!legacy);
 await check("No extra fields allowed (additionalProperties: false)",strict);
 await w.locator("#opt-title").fill("Café schema "+draft);
 if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true")await act(h);
 phase="compute";
 await w.locator("textarea:not([readonly])").first().fill(JSON.stringify(fixture));
 const run=w.locator("[data-kit-run]");if(await run.isVisible())await act(run);
 await p.waitForFunction(()=>document.querySelector("section.kw-out")?.textContent?.includes("active"));
 phase="download";
 const [d]=await Promise.all([p.waitForEvent("download"),act(w.locator("section.kw-out").getByRole("button",{name:"Save",exact:true}))]);
 assert.equal(d.suggestedFilename(),"schema.json");
 phase="reopen";
 const sc=JSON.parse(await readFile(await d.path(),"utf8"));
 const typed=(type,ex,additional={})=>({type,...(!legacy?{examples:[ex]}:{}),...additional});
 const obj=(properties,required)=>({type:"object",properties,...(!legacy?{required}:{}),...(strict?{additionalProperties:false}:{})});
 assert.deepEqual(sc,{$schema:draft==="2020-12"?"https://json-schema.org/draft/2020-12/schema":"http://json-schema.org/draft-"+draft+"/schema#",title:"Café schema "+draft,...obj({email:typed("string",fixture.email,legacy?{}:{format:"email"}),meta:obj({count:typed("integer",7),active:typed("boolean",true)},["count","active"]),tags:{type:"array",items:typed("string","café")}},["email","meta","tags"])});
 console.log("PASS",engine,width,draft);
 }catch(e){fails++;console.error("FAIL",engine,width,draft,phase,e);}finally{await p.close();}
}
}finally{await browser.close();}
process.exitCode=fails?1:0;
