import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { open, suite } from "../e2e/kit.mjs";
const input='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><title>Measurement 1.23456</title><desc>Exact reference 12.34567</desc><defs><rect id="rect1" x="3.54321" width="25.12345" height="10" fill="#ffffff"/></defs><use href="#rect1" x="2.12345"/><text x="4.12345" y="20" data-version="v1.23456">Price 12.34567 #FFFFFF</text><foreignObject x="1.23456" y="35" width="90" height="30"><div xmlns="http://www.w3.org/1999/xhtml" data-version="v9.87654"><title>Inner 8.76543</title><span>Foreign 9.87654 #FFFFFF</span></div></foreignObject></svg>';
const cases=[{title:true,pretty:true,noSize:true},{title:false,pretty:false,noSize:false}];
const oracle=process.env.QA_EXPECT_BASELINE==="1";
await suite(async({browser,test})=>{
 for(const width of [390,1280]) for(const c of cases) await test(width+" SVG optimizer "+(c.title?"preserve metadata":"compact"),async()=>{
  const page=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390});
  let phase="open";
  try {
   await open(page,"/en/svg-optimizer");
   const ws=page.locator('[data-kit-tool="svg-optimizer"]'),handle=ws.locator(".tk-grab");
   await page.waitForFunction(()=>{const el=document.querySelector('[data-kit-tool="svg-optimizer"] textarea:not([readonly])');return el&&Object.keys(el).some(k=>k.startsWith("__reactProps"));});
   phase="settings";
   if(await handle.isVisible()){if(await handle.getAttribute("aria-expanded")!=="true") await handle.tap();await ws.locator('aside[data-sheet="open"]').waitFor();}
   const flags=[["Keep <title> (read by screen readers)",c.title],["Indent the result (readable, slightly bigger)",c.pretty],["Remove width and height (keep viewBox) so it scales",c.noSize]];
   for(const [name,v] of flags){const q=ws.getByRole("checkbox",{name,exact:true});if(await q.isChecked()!==v){if(width===390)await q.tap();else await q.click();}assert.equal(await q.isChecked(),v);}
   assert.equal(await ws.locator("#opt-prec").inputValue(),"2");
   if(await handle.isVisible()&&await handle.getAttribute("aria-expanded")==="true")await handle.tap();
   phase="enter SVG";
   await ws.locator("textarea:not([readonly])").first().fill(input);
   const run=ws.locator("[data-kit-run]");if(await run.isVisible())await run.click();
   await page.waitForFunction(()=>document.querySelector("section.kw-out")?.textContent?.includes("Price 12."));
   phase="download";
   const btn=ws.locator("section.kw-out").getByRole("button",{name:"SVG",exact:true});
   const [file]=await Promise.all([page.waitForEvent("download"),width===390?btn.tap():btn.click()]);
   assert.equal(file.suggestedFilename(),"optimized.svg");
   const raw=await readFile(await file.path(),"utf8");
   phase="reopen XML";
   const result=await page.evaluate((raw)=>{const doc=new DOMParser().parseFromString(raw,"image/svg+xml");if(doc.querySelector("parsererror"))return null;const r=doc.documentElement, txt=r.querySelector("text"),rect=r.querySelector("rect"),use=r.querySelector("use");return{title:[...r.children].find(e=>e.localName==="title")?.textContent??null,desc:[...r.children].find(e=>e.localName==="desc")?.textContent??null,foreignTitle:r.querySelector("foreignObject title")?.textContent??null,foreignText:r.querySelector("foreignObject span")?.textContent??null,foreignAttr:r.querySelector("foreignObject div")?.getAttribute("data-version")??null,foreignX:r.querySelector("foreignObject")?.getAttribute("x"),text:txt.textContent,x:txt.getAttribute("x"),version:txt.getAttribute("data-version"),id:rect.getAttribute("id"),rx:rect.getAttribute("x"),rw:rect.getAttribute("width"),fill:rect.getAttribute("fill"),href:use.getAttribute("href"),ux:use.getAttribute("x"),view:r.getAttribute("viewBox"),w:r.getAttribute("width"),h:r.getAttribute("height")};},raw);
   assert(result);assert.deepEqual([result.x,result.rx,result.rw,result.ux],["4.12","3.54","25.12","2.12"]);assert.equal(result.fill,"#fff");assert.equal(result.href,"#rect1");assert.equal(result.view,"0 0 100 100");assert.equal(result.w,c.noSize?null:"100");assert.equal(result.h,c.noSize?null:"100");
   if(oracle){assert.equal(result.title,c.title?"Measurement 1.23":null);assert.equal(result.text,"Price 12.35 #fff");assert.equal(result.version,"v1.23");assert.equal(result.id,null);assert.equal(result.foreignTitle,c.title?"Inner 8.77":null);assert.equal(result.foreignText,"Foreign 9.88 #fff");assert.equal(result.foreignAttr,"v9.88");return "baseline native defect reproduced: title/text/identifier/reference altered";}
   assert.equal(result.title,c.title?"Measurement 1.23456":null);assert.equal(result.desc,c.title?"Exact reference 12.34567":null);assert.equal(result.text,"Price 12.34567 #FFFFFF");assert.equal(result.version,"v1.23456");assert.equal(result.id,"rect1");assert.equal(result.foreignTitle,"Inner 8.76543");assert.equal(result.foreignText,"Foreign 9.87654 #FFFFFF");assert.equal(result.foreignAttr,"v9.87654");assert.equal(result.foreignX,"1.23");
   return "native file preserves text, IDs, title, arbitrary attributes; geometry and fill optimized";
  }catch(e){throw Error(phase+": "+e.message);}finally{await page.close();}
 });
});
