import assert from "node:assert/strict";
import {mkdtempSync,rmSync,statSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {base,engines,launch} from "./lib/common.mjs";
const dir=mkdtempSync(join(tmpdir(),"video-cap-"));
const file=join(dir,"sample.mp4");
execFileSync("ffmpeg",["-nostdin","-v","error","-f","lavfi","-i","testsrc2=s=320x240:r=24:d=4","-c:v","libx264","-pix_fmt","yuv420p",file]);
try {
 for(const browserName of engines()){
  const browser=await launch(browserName);
  try{for(const [width,legacy] of [[1280,false],[390,false],[390,true]]){
   const context=await browser.newContext({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390,acceptDownloads:true});
   try {
    const page=await context.newPage();
    if(legacy) await page.addInitScript(()=>Object.defineProperty(globalThis,"VideoEncoder",{configurable:true,value:undefined}));
    await page.goto(base+"/en/video-compressor",{waitUntil:"domcontentloaded"});
    const app=page.locator('[data-kit-tool="video-compressor"]');
    await page.waitForFunction(()=>{const f=document.querySelector("[data-tray] input[type=file]");return f&&Object.keys(f).some(k=>k.startsWith("__reactProps")&&f[k]?.onChange);});
    await app.locator('[data-tray] input[type=file]').first().setInputFiles(file);
    const handle=app.locator(".tk-grab");
    if(width===390 && await handle.getAttribute("aria-expanded")==="false")await handle.tap();
    await app.locator("#opt-by").selectOption("size");
    await app.locator("#opt-vpre").selectOption("custom");
    await app.locator("#opt-vmb").fill("0.4");
    assert.equal(await app.locator("#opt-by").inputValue(),"size");
    assert.equal(await app.locator("#opt-vpre").inputValue(),"custom");
    assert.equal(Number(await app.locator("#opt-vmb").inputValue()),0.4);
    const run=app.locator("[data-kit-run]"), act=loc=>width===390?loc.tap():loc.click();
    const output=app.locator(".kw-out");
    await act(run);
    if(legacy){
     await app.getByText("This browser can't target a maximum video file size. Choose Bitrate or use a browser with WebCodecs.",{exact:false}).first().waitFor({timeout:10000});
     assert.equal(await output.getByRole("button",{name:"Download",exact:true}).count(),0);
     console.log("PASS",browserName,"legacy size mode explains limitation and does not provide a misleading file");
     const canRecord=await page.evaluate(()=>typeof MediaRecorder!=="undefined"&&MediaRecorder.isTypeSupported("video/webm"));
     if(!canRecord){ console.log("SKIP",browserName,"legacy WebM MediaRecorder unsupported"); continue; }
     await app.locator("#opt-by").selectOption("bitrate");
     await app.locator("#opt-fmt").selectOption("webm");
     await act(run);
    }
    const button=output.getByRole("button",{name:"Download",exact:true}).last();
    try{await button.waitFor({timeout:25000});}catch(e){console.log("CAP_UI_STATE",JSON.stringify(await app.evaluate(el=>({controls:[...el.querySelectorAll("select,input[type=number]")].map(i=>[i.id,i.value]),result:el.querySelector(".kw-out")?.innerText.slice(0,500),alerts:[...el.querySelectorAll("[role=alert]")].map(a=>a.textContent?.slice(0,300)),videoEncoder:typeof VideoEncoder}))));throw e;}
    const [download]=await Promise.all([page.waitForEvent("download",{timeout:15000}),act(button)]);
    assert.match(download.suggestedFilename(),legacy?/\.webm$/i:/\.mp4$/i);
    const path=await download.path(), size=statSync(path).size;
    if(!legacy) assert(size<=400_000,`download ${size} exceeds cap 400000`);
    const metadata=JSON.parse(execFileSync("ffprobe",["-v","error","-show_entries","format=duration:stream=codec_name,width,height","-of","json",path]));
    assert(metadata.streams.some(s=>(legacy ? /vp[89]|av1/.test(s.codec_name) : s.codec_name==="h264")&&(legacy?s.width>0&&s.height>0:s.width===320&&s.height===240)));
    if(legacy){
     const p=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_packets","-show_entries","packet=pts_time,duration_time","-of","json",path]));
     const decoded=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-count_frames","-show_entries","stream=nb_read_frames","-of","json",path]));
     const times=p.packets.filter(x=>Number.isFinite(Number(x.pts_time)));
     const start=Math.min(...times.map(x=>Number(x.pts_time)));
     const end=Math.max(...times.map(x=>Number(x.pts_time)+(Number(x.duration_time)||0)));
     const frames=Number(decoded.streams[0]?.nb_read_frames);
     console.log("LEGACY_BITRATE_VIDEO",JSON.stringify({size, metadata:metadata.format.duration ?? null,start,end,frames,packets:p.packets.length}));
     if(Number.isFinite(Number(metadata.format.duration))) assert(Math.abs(Number(metadata.format.duration)-4)<0.25,"declared legacy duration differs");
     assert(end-start>=3.5&&end-start<=4.5,"legacy video packet timeline differs");
     assert(frames>=70,"legacy recording dropped too many frames");
    }else assert(Math.abs(Number(metadata.format.duration)-4)<0.25);
    execFileSync("ffmpeg",["-v","error","-xerror","-i",path,"-f","null","-"]);
    console.log(`PASS ${browserName} ${width} native ${legacy?'legacy bitrate WebM':'MP4 cap'} ${size} bytes and four seconds independently decoded`);
   }finally{await context.close();}
  }}finally{await browser.close();}
 }
}finally{rmSync(dir,{force:true,recursive:true});}
