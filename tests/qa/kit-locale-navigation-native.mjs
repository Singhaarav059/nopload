import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";
const base=process.env.BASE_URL; assert(base);
const server=process.env.QA_ROUTE_MODE==="server", old=server&&process.env.QA_ROUTE_BASELINE==="1";
const engine=process.argv[2]; assert(["chromium","webkit"].includes(engine));
const browser=await ({chromium,webkit})[engine].launch();
let fail=0;
try {
 for(const width of [390,1280]) for(const lang of ["hi","de"]) for(const path of ["hero","directory","command","family","pdf"]){
  const c=await browser.newContext({viewport:{width,height:850},hasTouch:width===390,locale:lang==="hi"?"hi-IN":"de-DE"});
  try{
   const p=await c.newPage();p.setDefaultTimeout(30000);
   // Match the shared E2E open contract: interactive home controls must be
   // hydrated before input or keyboard events, not merely present in SSR HTML.
   await p.addInitScript(()=>{try{localStorage.setItem("nopload:welcomed","1");}catch{}});
   assert.equal((await p.goto(base+"/"+lang,{waitUntil:"load"})).status(),200);
   await p.waitForFunction(()=>{
    const props=(el)=>el&&el[Object.keys(el).find(k=>k.startsWith("__reactProps"))];
    return typeof props(document.querySelector("#hs-q"))?.onChange==="function" &&
      typeof props(document.querySelector("button[data-command]"))?.onClick==="function";
   },null,{timeout:20000});
   // The command bar installs its document key listener in a passive effect.
   await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const expected=path==="pdf"? (lang==="de"?"/de/pdf-zusammenfuegen":"/hi/merge-pdf") : "/"+(old?lang:"en")+"/"+(path==="family"?"text-tools":"word-counter");
   let link;
   if(path==="hero") {
    const input=p.locator("#hs-q");await input.fill("word counter");link=p.locator('#hs-list a[href$="/word-counter"]');
   } else if(path==="directory"){
    await p.locator("#tools .dir-search-field").fill("word counter");link=p.locator('#tools a.tcard[href$="/word-counter"]').first();
   } else if(path==="family"){
    link=p.locator('#tools #family-text a.fam-all[href$="/text-tools"]');
   } else if(path==="pdf"){
    // Localized core navigation remains unchanged. Check it independently of Kit.
    link=p.locator('#tools a[data-tool="merge"]').first();
   } else {
    await p.keyboard.press("ControlOrMeta+k");const input=p.locator('.cmd input[role="combobox"]');await input.waitFor();
    await input.fill("word counter");link=p.locator("#cmd-kit-word-counter");
   }
   await link.waitFor({state:"visible"});
   if(path!=="command"&&path!=="pdf") assert.equal(await link.getAttribute("href"),expected);
   // The core PDF link carries canonical localized URL; hi translation table currently uses English slugs.
   if(path==="pdf") assert.equal(await link.getAttribute("href"),expected);
   await link.click();
   await p.waitForURL(u=>u.pathname.replace(/\/$/,"")===expected);
   const res=await c.request.get(base+expected,{maxRedirects:0});
   const status=(path!=="pdf"&&old)?404:200;
   assert.equal(res.status(),status);
   if(path!=="pdf"&&path!=="family"&&!old) await p.locator('[data-kit-tool="word-counter"]').waitFor({state:"visible"});
   if(path!=="pdf"&&old) assert.equal(await p.locator('[data-kit-tool="word-counter"]').count(),0);
   if(path==="family"&&!old) await p.locator('main a[href$="/word-counter"]').first().waitFor({state:"visible"});
   if(path==="pdf") await p.locator(".ws-stage").waitFor({state:"attached"});
   if(server && path==="hero"){ const unsupported=await c.request.get(base+"/"+lang+"/word-counter",{maxRedirects:0});assert.equal(unsupported.status(),404); }
   console.log("KIT_NAV_RECEIPT",engine,width,lang,path,expected,status);
  }catch(e){fail++;console.error("KIT_NAV_FAIL",engine,width,lang,path,e);}
  finally{await c.close();}
 }
}finally{await browser.close();}
if(fail)process.exitCode=1;
