import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
import {open,suite} from "./kit.mjs";
import {nativeReceipt} from "../qa/lib/native-receipt.mjs";
const receipt=nativeReceipt();

const dir=mkdtempSync(join(tmpdir(),"allkit-image-alpha-"));
// The shared runner exits explicitly; flush optional passing receipts and clean fixtures synchronously.
process.once("exit", code => {
 try { if (code === 0) receipt.write(); }
 finally { rmSync(dir,{recursive:true,force:true}); }
});
await suite(async ({browser,test,name})=>{
 for (const [width,format,seed] of [[390,'bmp',false],[390,'pcx',false],[390,'ppm',false],[390,'pcx',true]]) {
 const ext=format, codec=format;
 const ctx=await browser.newContext({viewport:{width,height:844},acceptDownloads:true});
 await ctx.addInitScript(({seed}) => {
   const timeline=window.__qaImageChoice=[];
   if(seed&&!sessionStorage.getItem("qa-image-seeded")){
     sessionStorage.setItem("qa-image-seeded","1");
     localStorage.setItem("allkit:settings:kit:image-converter", JSON.stringify({to:"bmp",bg:"#153456"}));
   }
   const record=(event,value)=>timeline.push([performance.now().toFixed(1),event,value]);
   for(const method of ["getItem","setItem","removeItem"]){
     const original=Storage.prototype[method];
     Storage.prototype[method]=function(key,...args){
       const value=original.call(this,key,...args);
       if(key==="allkit:settings:kit:image-converter"){
         const stored=method==="getItem"?value:args[0];
         let choice; try{choice=JSON.parse(stored)?.to}catch{}
         record("storage:"+method,choice);
       }
       return value;
     };
   }
   for(const event of ["input","change"]) document.addEventListener(event,e=>{
      if(e.target.matches?.("[data-kit-convert] select")) record(event,e.target.value);
   },true);
 },{seed});
 const p=await ctx.newPage();
 const palette=[[252,15,31,255],[16,198,40,255],[77,39,105,255],[32,61,222,255]];
 // Never paint the source in the test browser: that can quantize alpha twice.
 const raw=Buffer.from(Array.from({length:48*32},(_,i)=>palette[((i/48|0)>=16?2:0)+(i%48>=24?1:0)]).flat());
 const fixture=execFileSync("ffmpeg",["-v","error","-f","rawvideo","-pixel_format","rgba","-video_size","48x32","-i","pipe:0","-frames:v","1","-f","image2pipe","-c:v","png","pipe:1"],{input:raw});
 const source=execFileSync("ffmpeg",["-v","error","-i","pipe:0","-frames:v","1","-f","rawvideo","-pix_fmt","rgba","pipe:1"],{input:fixture});
 assert.deepEqual(source,raw,"canonical PNG must preserve the source RGBA bytes");
  await test(width+" PNG opaque quadrants to "+format+(seed?" returning BMP preference":" clean context"),async()=>{
   const start=Date.now();
   let phase="open";
   try {
   if(seed) await p.goto(new URL("/en/image-converter",process.env.BASE_URL).href,{waitUntil:"commit"});
   else await open(p,"/en/image-converter");
   const root=p.locator('[data-kit-tool="image-converter"]');
   const to=root.locator("[data-kit-convert] select").nth(1);
   phase="select output format";
   const timeline=[];
   const mark=async step=>timeline.push([step,await to.inputValue(),await p.evaluate(()=>performance.now().toFixed(1))]);
   await mark("before-select");
   if(seed) {
     const earliest=await p.evaluate(()=>new Promise((resolve,reject)=>{
       const start=performance.now();
       const poll=()=>{
         const el=document.querySelectorAll("[data-kit-convert] select")[1];
         const props=el&&Object.keys(el).find(k=>k.startsWith("__reactProps$")&&typeof el[k]?.onChange==="function");
         if(props){
           const before=el.value;
           el.value="pcx";
           el.dispatchEvent(new Event("input",{bubbles:true}));
           el.dispatchEvent(new Event("change",{bubbles:true}));
           resolve([before,el.value,performance.now(),before==="bmp"]);
         }else if(performance.now()-start>15000)reject(Error("converter never hydrated"));
         else requestAnimationFrame(poll);
       };poll();
     }));
     timeline.push(["first-hydrated-selection",...earliest]);
   } else await to.selectOption(format);
   await mark("after-select");
   phase="upload canonical fixture";
   await root.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles({name:"quadrants.png",mimeType:"image/png",buffer:fixture});
   await mark("after-upload");
   phase="wait for named result";
   const result=root.locator("section.kw-out");
   try { await result.getByText(new RegExp("quadrants\\."+ext+"\\b")).first().waitFor({timeout:45000}); }
   catch (error) {
      console.error("IMAGE_CHOICE_TIMELINE", JSON.stringify({format,seed,timeline,events:await p.evaluate(()=>window.__qaImageChoice)}));
      console.error("IMAGE_EXPORT_DIAGNOSTIC", JSON.stringify(await root.evaluate(el=>({
         to:el.querySelectorAll("[data-kit-convert] select")[1]?.value,
         uploaded: Boolean(el.querySelector('input[type=file]:not([webkitdirectory])')?.files?.length),
         resultText:el.querySelector("section.kw-out")?.innerText.slice(0,500),
         alerts:[...el.querySelectorAll('[role="alert"],[role="status"]')].map(n=>n.textContent.slice(0,160)).slice(0,8),
         buttons:[...el.querySelectorAll("button")].filter(b=>/Download|Run|Convert/.test(b.textContent)).slice(0,8).map(b=>[b.textContent.slice(0,80),b.disabled])
      })).catch(()=>null)));
      throw error;
   }
   await mark("result-ready");
   console.log("IMAGE_CHOICE_TIMELINE",JSON.stringify({format,seed,timeline,events:await p.evaluate(()=>window.__qaImageChoice)}));
   phase="download named result";
   const button=result.getByRole("button",{name:"Download",exact:true}).first();
   const [download]=await Promise.all([p.waitForEvent("download",{timeout:30000}),button.click()]);
   const path=join(dir,download.suggestedFilename());
   assert.match(download.suggestedFilename(),new RegExp("\\."+ext+"$"));
   await download.saveAs(path);
   phase="independently decode and assert format, dimensions, colors and alpha";
   const meta=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=codec_name,width,height","-of","json",path]).toString()).streams[0];
   assert.deepEqual(meta,{codec_name:codec,width:48,height:32});
   const px=execFileSync("ffmpeg",["-v","error","-i",path,"-frames:v","1","-f","rawvideo","-pix_fmt","rgba","-"]);
   for(const [i,[x,y]] of [[8,8],[32,8],[8,24],[32,24]].entries()){
    const seen=[...px.subarray((y*48+x)*4,(y*48+x)*4+4)];
    assert.ok(seen.every((value,j)=>j===3 ? value===palette[i][j] : Math.abs(value-palette[i][j])<=2),`${format} quadrant ${i}, decoded ${seen}, expected ${palette[i]}`);
   }
   if(seed) {
     await p.waitForFunction(()=>JSON.parse(localStorage.getItem("allkit:settings:kit:image-converter")||"{}").to==="pcx");
     assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem("allkit:settings:kit:image-converter")).bg),"#153456","unrelated saved background should persist");
     await open(p,"/en/image-converter");
     await p.waitForFunction(()=>document.querySelectorAll("[data-kit-convert] select")[1]?.value==="pcx");
   }
   receipt.pass(name,width,"image-converter",`png-to-${format}:opaque-quadrants`);
   return `48x32 ${codec}; corners RGBA verified, ${readFileSync(path).length} bytes, ${Date.now()-start}ms`;
   } catch (error) { throw new Error(`${format} at ${width}px: ${phase}: ${error.message}`); }
  });
 await ctx.close();
 }
});
