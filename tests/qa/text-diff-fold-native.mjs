import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { base, engines, launch } from "./lib/common.mjs";
const left=Array.from({length:160},(_,i)=>i===4?"<b> & local notes":String(i+1)+": unchanged content");
const right=[...left];right[19]="20: replacement";right[119]="120: replacement";right.splice(20,0,"new adjacent line");
const source=[left.join("\n"),right.join("\n")];
let failures=0;
for(const engine of engines()){
 const browser=await launch(engine);
 try{for(const width of [320,390,1280])for(const side of [false,true]){
  const page=await browser.newPage({locale:"en-US",viewport:{width,height:width===320?640:844},hasTouch:width===390,acceptDownloads:true});
  page.setDefaultTimeout(15000);
  try{
   assert.equal((await page.goto(base+"/en/text-diff",{waitUntil:"domcontentloaded"})).status(),200);
   const app=page.locator('[data-kit-tool="text-diff"]'), handle=app.locator(".tk-grab"), by=app.locator("#opt-by");
   await page.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=text-diff] textarea');return n&&Object.keys(n).some(k=>k.startsWith("__reactProps")&&n[k]?.onChange);});
   if(!await by.isVisible()) await handle.press("Enter");
   await by.selectOption("lines");
   const control=app.locator("#opt-context");
   assert.equal(await control.inputValue(),"all");
   if(side) await app.locator("#opt-view").selectOption("side");
   const areas=app.locator("textarea[id^=area-]");
   await areas.nth(0).fill(source[0]);await areas.nth(1).fill(source[1]);
   const outer=app.locator('iframe[title="Preview"]');
   const frame=outer.contentFrame();
   await frame.locator(side ? ".side > div:nth-child(2) ins" : "body > ins").filter({hasText:/^20: replacement(?:\s|$)/}).waitFor();
   assert.equal(await frame.locator("details.diff-fold").count(),0);
   await control.selectOption("3");
   if(width<860&&await handle.getAttribute("aria-expanded")==="true") await handle.press("Enter");
   const fold=frame.locator("details.diff-fold");await fold.last().waitFor();
   assert.equal(await fold.count(),3);
   const summaries=fold.locator("summary");assert.deepEqual(await summaries.allTextContents(),["16 unchanged lines","93 unchanged lines","37 unchanged lines"]);
   const first=summaries.first();
   try {
    // Expose the outer iframe first: offscreen mobile subframes may suspend
    // animation frames, which Playwright uses to check target stability.
    await outer.scrollIntoViewIfNeeded();
    if(width===390) await first.tap();else await first.press("Enter");
   } catch(e) {
    const geometry=async loc=>await loc.evaluate(el=>{const r=el.getBoundingClientRect();return {rect:[r.x,r.y,r.width,r.height],size:[innerWidth,innerHeight],scroll:[scrollX,scrollY],ancestors:[...function*(n){while(n){yield [n.tagName,getComputedStyle(n).overflowY];n=n.parentElement;}}(el)]};}).catch(()=>null);
    console.error("FOLD_GEOMETRY", JSON.stringify({outer:await geometry(outer),summary:await geometry(first),sheet:await handle.getAttribute("aria-expanded").catch(()=>null)}));
    throw e;
   }
   assert.equal(await fold.first().getAttribute("open"),"");
   const save=app.locator(".kw-out").getByRole("button",{name:"Save HTML",exact:true});await save.scrollIntoViewIfNeeded();
   const [download]=await Promise.all([page.waitForEvent("download"),width===390?save.tap():save.press("Enter")]);
   assert.equal(download.suggestedFilename(),"diff.html");
   const html=await readFile(await download.path(),"utf8");
   const parsed=await page.evaluate(({html,side})=>{
    const doc=()=>new DOMParser().parseFromString(html,"text/html");
    const common=doc();const structure=[...common.querySelectorAll("details > summary")].map(e=>e.textContent);
    const recover=(old)=>{
     const d=doc();for(const el of d.querySelectorAll("summary, style"))el.remove();
     if(side)return [...d.querySelectorAll(".side")].map(el=>el.children[old?0:1].textContent).join("");
     for(const el of d.querySelectorAll(old?"ins":"del"))el.remove();
     return d.body.textContent;
    };
    return {structure, old:recover(true), updated:recover(false), rawMarkup:common.querySelector("b")!==null};
   },{html,side});
   assert.deepEqual(parsed,{structure:["16 unchanged lines","93 unchanged lines","37 unchanged lines"],old:source[0],updated:source[1],rawMarkup:false});
   assert.equal(await frame.locator("ins").count(),2);
   assert.equal(await frame.locator("del").count(),2);
   console.log("PASS",engine,width,side?"side":"inline","native diff.html retains every original and edited line");
  }catch(e){failures++;console.error("FAIL",engine,width,side,e.stack);}
  finally{await page.close();}
 }}finally{await browser.close();}
}
assert.equal(failures,0);
