import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {base,engines,launch} from "./lib/common.mjs";
const dir=mkdtempSync(join(tmpdir(),"gif-mobile-"));
const fixture=join(dir,"moving.mp4");
const ff=(...args)=>execFileSync("ffmpeg",["-nostdin","-v","error",...args]);
ff("-f","lavfi","-i","color=red:s=160x120:r=15:d=1","-f","lavfi","-i","color=blue:s=160x120:r=15:d=1","-filter_complex","[0:v][1:v]concat=n=2:v=1:a=0","-c:v","libx264","-pix_fmt","yuv420p",fixture);
let failures=0;
try {for(const engine of engines()){
 const browser=await launch(engine);
 try{for(const width of [320,390]){
  const ctx=await browser.newContext({viewport:{width,height:width===320?568:844},isMobile:true,hasTouch:true,acceptDownloads:true});
  const page=await ctx.newPage();page.setDefaultTimeout(20000);
  const key=width===320, go=loc=>key?loc.press("Enter"):loc.tap();
  try{
   const res=await page.goto(base+"/en/video-to-gif",{waitUntil:"domcontentloaded"});assert.equal(res.status(),200);
   const app=page.locator('[data-kit-tool="video-to-gif"]'), input=app.locator('[data-tray] input[type=file]').first();
   await page.waitForFunction(()=>{const f=document.querySelector("[data-tray] input[type=file]");return f&&Object.keys(f).some(k=>k.startsWith("__reactProps")&&f[k]?.onChange);});
   const handle=app.locator(".tk-grab"), body=app.locator(".kw-panel-body"), run=app.locator("[data-kit-run]");
   const fits=async (el,name)=>{
    const q=await el.evaluate(e=>{const r=e.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return [Math.round(r.left),Math.round(r.right),Math.round(r.top),Math.round(r.bottom),innerWidth,innerHeight,!!hit&&e.contains(hit),document.documentElement.scrollWidth,hit?.outerHTML.slice(0,180),getComputedStyle(e).pointerEvents,e.disabled,document.documentElement.dataset.tabs,e.closest("aside") instanceof HTMLElement ? getComputedStyle(e.closest("aside")).bottom : null]});
    console.log("MOBILE_GEOMETRY",JSON.stringify({engine,width,name,left:q[0],right:q[1],top:q[2],bottom:q[3],viewport:[q[4],q[5]],hit:q[6],scrollWidth:q[7],topNode:q[8],pointerEvents:q[9],disabled:q[10],tabs:q[11],settingsBottom:q[12]}));
    assert(q[0]>=-1&&q[1]<=q[4]+1&&q[2]>=-1&&q[3]<=q[5]+1&&q[6]&&q[7]<=q[4]+1,name+" clipped or covered "+JSON.stringify(q));return q;
   };
   await input.setInputFiles(fixture);
   if(await handle.getAttribute("aria-expanded")==="false")await go(handle);
   await app.locator('aside[data-sheet="open"]').waitFor();
   await app.locator("#opt-from").fill("0:00");
   await app.locator("#opt-len").press("ArrowLeft");
   await app.locator("#opt-len").press("ArrowLeft");
   assert.equal(await app.locator("#opt-len").inputValue(),"2");
   await app.locator("#opt-w").fill("160");
   await app.locator("#opt-fps").selectOption("10");
   const dither=app.getByRole("checkbox",{name:"Dither",exact:true});
   await dither.scrollIntoViewIfNeeded();
   if(await dither.isChecked())key?await dither.press("Space"):await dither.tap();
   assert.equal(await dither.isChecked(),false);
   await app.locator("#opt-speed").scrollIntoViewIfNeeded();
   await fits(handle,"settings toggle from last setting");
   await fits(run,"enabled Run from final switch");
   assert(await run.isEnabled());
   const auto=page.waitForEvent("download",{timeout:8000}).catch(()=>null);
   if(key){await app.locator("#opt-speed").focus();for(let i=0;i<6&&!(await run.evaluate(e=>e===document.activeElement));i++)await page.keyboard.press("Tab");assert(await run.evaluate(e=>e===document.activeElement),"Run not reachable by Tab from Speed");await page.keyboard.press("Enter");} else await go(run);
   const out=app.locator(".kw-out").getByRole("button",{name:"Download",exact:true}).last();
   await out.waitFor({timeout:45000});
   console.log("MOBILE_RESULT", JSON.stringify(await app.evaluate(root=>({ready:root.hasAttribute("data-manual-download-ready"),matchedMobile:matchMedia("(max-width: 859px)").matches,local:[...root.querySelectorAll(".tk-grab")].map(b=>[b.className,b.getAttribute("aria-expanded")]),all:[...document.querySelectorAll(".tk-grab")].map(b=>[b.className,b.getAttribute("aria-expanded")]),out:root.querySelector(".kw-out")?.innerText.slice(0,180)}))));
   await app.locator('.kw-panel[data-sheet="shut"] > .tk-grab[aria-expanded="false"]').waitFor({timeout:8000});
   await out.scrollIntoViewIfNeeded();await fits(out,"Download");
   const autoFile=await auto;
   if(autoFile) await autoFile.delete();
   const [file]=await Promise.all([page.waitForEvent("download"),go(out)]);
   assert.match(file.suggestedFilename(),/\.gif$/);
   const path=await file.path();
   const meta=JSON.parse(execFileSync("ffprobe",["-v","error","-count_frames","-show_streams","-of","json",path])).streams[0];
   assert.equal(meta.width,160);assert.equal(meta.height,120);assert.equal(Number(meta.nb_read_frames),20);
   const rgb=ff("-i",path,"-vf","scale=1:1","-pix_fmt","rgb24","-f","rawvideo","-");
   assert(rgb[0]>180&&rgb[2]<80&&rgb[19*3+2]>180&&rgb[19*3]<80);
   await handle.scrollIntoViewIfNeeded(); await go(handle);
   assert.equal(await handle.getAttribute("aria-expanded"),"true");
   assert.equal(await app.locator("#opt-len").inputValue(),"2");
   assert(await run.isEnabled());
   console.log("PASS",engine,width,"mobile long settings and 20 decoded animated GIF frames");
  }catch(e){failures++;console.error("FAIL",engine,width,e.stack);}finally{await ctx.close();}
 }}finally{await browser.close();}
}}finally{rmSync(dir,{force:true,recursive:true});}
assert.equal(failures,0);
