import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";
import { PDFDocument, degrees, rgb } from "pdf-lib";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { open } from "../e2e/kit.mjs";
import { helpers, outcome } from "../e2e/tools/lib.mjs";

const browser = await ({ chromium, webkit })[process.argv[2]].launch();
const baseline=process.env.QA_EXPECT_WATERMARK_BASELINE==="1";
const referencePath=process.env.QA_WATERMARK_REFERENCE;
const reference=baseline||!referencePath?{}:JSON.parse(readFileSync(referencePath,"utf8"));
const fixture=await PDFDocument.create();
for (const [w,h,turn] of [[300,400,0],[400,300,0],[300,400,90],[400,300,270]]) {
  const p=fixture.addPage([w,h]); p.setRotation(degrees(turn));
  p.drawRectangle({x:0,y:0,width:w,height:h,color:rgb(.65,.65,.65)});
}
const pdf=Buffer.from(await fixture.save());
const canvas=createCanvas(600,100), ctx=canvas.getContext("2d");
ctx.fillStyle="#ff00ff"; ctx.fillRect(0,0,600,100);
const logo=canvas.toBuffer("image/png");
const expected=Number(8.5)*72/25.4;
async function renderBounds(bytes, textMode) {
  const task=getDocument({ data:new Uint8Array(bytes), verbosity:0 });
  try {
    const doc=await task.promise; assert.equal(doc.numPages,4);
    const result=[];
    for(let i=1;i<=4;i++){
      const p=await doc.getPage(i), v=p.getViewport({scale:2});
      const c=createCanvas(v.width,v.height), x=c.getContext("2d");
      await p.render({canvasContext:x,viewport:v,canvas:c}).promise;
      const d=x.getImageData(0,0,c.width,c.height).data;
      let x0=c.width,y0=c.height,x1=-1,y1=-1,count=0;
      for(let yy=0;yy<c.height;yy++) for(let xx=0;xx<c.width;xx++){
        const j=(yy*c.width+xx)*4, [r,g,b]=[d[j],d[j+1],d[j+2]];
        // The image is magenta; the text box is white on a gray background.
        if(textMode ? r>245&&g>245&&b>245 : r>220&&g<40&&b>220){
          x0=Math.min(xx,x0); y0=Math.min(yy,y0); x1=Math.max(xx,x1); y1=Math.max(yy,y1); count++;
        }
      }
      assert(count>500,"mark missing");
      result.push({w:v.width/2,h:v.height/2,x0:x0/2,y0:y0/2,x1:(x1+1)/2,y1:(y1+1)/2,count, hash:createHash("sha256").update(d).digest("hex")});
    }
    return result;
  } finally { await task.destroy(); }
}
const cases=[
 {mode:"image",angle:0,pos:0}, {mode:"image",angle:45,pos:8}, {mode:"image",angle:90,pos:0},
 {mode:"text",angle:0,pos:0}, {mode:"text",angle:45,pos:8}, {mode:"text",angle:90,pos:0},
 {mode:"image",angle:45,pos:4}, {mode:"text",angle:45,pos:4},
 {mode:"image",angle:45,pos:4,mosaic:true}, {mode:"text",angle:45,pos:4,mosaic:true}
];
let fail=0;
try {
 for(const width of [1280,390]) for(const c of cases){
  if(baseline && !(c.mode==="image"&&c.angle===0&&c.pos===0) && c.pos!==4) continue;
  const id=JSON.stringify([width,c]);
  const page=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390});
  try {
    const dls=[]; page.on("download",d=>dls.push(d));
    await open(page,"/en/add-watermark",{waitUntil:"domcontentloaded",timeout:30000});
    await page.locator("input[type=file]").first().setInputFiles({name:"gray.pdf",mimeType:"application/pdf",buffer:pdf});
    if(width<860){ const sheet=page.locator('main button[aria-controls="ws-opts"]'); await sheet.waitFor(); if(await sheet.getAttribute("aria-expanded")==="false") await sheet.click(); }
    await page.waitForSelector("main aside.card",{timeout:30000});
    const h=helpers(page,n=>n); const setRange=async(k,v)=>{ const slider=page.locator(`main input[type=range][id$="-${k}"]`); const from=Number(await slider.inputValue()), min=Number(await slider.getAttribute("min")), max=Number(await slider.getAttribute("max")), step=Number(await slider.getAttribute("step")||1); if(v===min)await slider.press("Home");else if(v===max)await slider.press("End");else for(let j=0;j<Math.round(Math.abs(v-from)/step);j++)await slider.press(v>from?"ArrowRight":"ArrowLeft"); assert.equal(Number(await slider.inputValue()),v); };
    if(c.mode==="image"){
      await h.radio("markType",1);
      await page.locator("main aside input[type=file][accept='image/*']").setInputFiles({name:"magenta.png",mimeType:"image/png",buffer:logo});
      await setRange("imageScale",80);
    } else {
      await h.fill("markText","DEMO"); await setRange("fontSize",30); await h.toggle("markBox");
    }
    await setRange("rotation",c.angle); await setRange("opacity",100);
    await page.locator('main [role=radiogroup][aria-labelledby$="-position-label"] [role=radio]').nth(c.pos).click();
    if(c.mosaic) await h.toggle("mosaic"); else await setRange("markInset",8.5);
    await h.action().click({timeout:10000});
    assert.equal((await outcome(page,90000)).kind,"single");
    const until=Date.now()+5000; while(!dls.length&&Date.now()<until) await page.waitForTimeout(100);
    if(!dls.length){ const [d]=await Promise.all([page.waitForEvent("download",{timeout:30000}),page.locator("main button.btn-primary.btn-lg").first().click()]); if(!dls.includes(d)) dls.push(d); }
    const d=dls.at(-1); assert(d.suggestedFilename().endsWith("-watermarked.pdf"));
    const bounds=await renderBounds(readFileSync(await d.path()),c.mode==="text");
    for(const b of bounds){
      const close=(a,e)=>assert(Math.abs(a-e)<2,`edge ${a}, expected ${e} (full bounds ${JSON.stringify(b)})`);
      if(baseline&&c.mode==="image"&&c.angle===0&&c.pos===0){close(b.x0,expected);close(b.y0,expected+100);assert(b.y0>100,"known baseline edge error was not reproduced");}
      else if(c.mosaic){assert(b.count>500,"actual repeated watermark pixels missing"); }
      else if(c.pos===0){close(b.x0,expected);close(b.y0,expected);}
      else if(c.pos===8){close(b.w-b.x1,expected);close(b.h-b.y1,expected);}
      else {close((b.x0+b.x1)/2,b.w/2);close((b.y0+b.y1)/2,b.h/2);}
    }
    if(c.pos===4 && referencePath){ if(baseline)reference[id]=bounds; else assert.deepEqual(bounds,reference[id],"center/mosaic raster must match baseline"); }
    console.log("WATERMARK_OK",process.argv[2],width,c.mode,c.angle,c.pos,!!c.mosaic,JSON.stringify(bounds));
  }catch(e){ fail++; console.error("WATERMARK_FAILURE",process.argv[2],width,c,e); }
  finally{await page.close();}
 }
}finally{await browser.close();}
if(baseline&&referencePath&&!fail)writeFileSync(referencePath,JSON.stringify(reference));
if(fail) process.exitCode=1;
