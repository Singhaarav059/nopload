import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
import {open,suite} from "./kit.mjs";

const dir=mkdtempSync(join(tmpdir(),"allkit-image-alpha-"));
try {
await suite(async ({browser,test})=>{
 const ctx=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true});
 const p=await ctx.newPage();
 const palette=[[252,15,31,255],[16,198,40,128],[0,0,0,0],[32,61,222,255]];
 // Never paint the source in the test browser: that can quantize alpha twice.
 const raw=Buffer.from(Array.from({length:48*32},(_,i)=>palette[((i/48|0)>=16?2:0)+(i%48>=24?1:0)]).flat());
 const fixture=execFileSync("ffmpeg",["-v","error","-f","rawvideo","-pixel_format","rgba","-video_size","48x32","-i","pipe:0","-frames:v","1","-f","image2pipe","-c:v","png","pipe:1"],{input:raw});
 const source=execFileSync("ffmpeg",["-v","error","-i","pipe:0","-frames:v","1","-f","rawvideo","-pix_fmt","rgba","pipe:1"],{input:fixture});
 assert.deepEqual(source,raw,"canonical PNG must preserve the source RGBA bytes");
 for(const [format,ext,codec] of [["qoi","qoi","qoi"],["pam","pam","pam"],["tiff","tiff","tiff"]]){
  await test("PNG alpha quadrants to "+format,async()=>{
   const start=Date.now();
   await open(p,"/en/image-converter");
   const root=p.locator('[data-kit-tool="image-converter"]');
   const to=root.locator("[data-kit-convert] select").nth(1);
   await to.selectOption(format);
   await root.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles({name:"quadrants.png",mimeType:"image/png",buffer:fixture});
   const result=root.locator("section.kw-out");
   await result.getByText(new RegExp("quadrants\\."+ext+"\\b")).first().waitFor({timeout:45000});
   const button=result.getByRole("button",{name:"Download",exact:true}).first();
   const [download]=await Promise.all([p.waitForEvent("download",{timeout:30000}),button.click()]);
   const path=join(dir,download.suggestedFilename());
   assert.match(download.suggestedFilename(),new RegExp("\\."+ext+"$"));
   await download.saveAs(path);
   const meta=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=codec_name,width,height","-of","json",path]).toString()).streams[0];
   assert.deepEqual(meta,{codec_name:codec,width:48,height:32});
   const px=execFileSync("ffmpeg",["-v","error","-i",path,"-frames:v","1","-f","rawvideo","-pix_fmt","rgba","-"]);
   for(const [i,[x,y]] of [[8,8],[32,8],[8,24],[32,24]].entries()){
    const seen=[...px.subarray((y*48+x)*4,(y*48+x)*4+4)];
    assert.ok(seen.every((value,j)=>j===3 ? value===palette[i][j] : Math.abs(value-palette[i][j])<=2),`${format} quadrant ${i}, decoded ${seen}, expected ${palette[i]}`);
   }
   return `48x32 ${codec}; corners RGBA verified, ${readFileSync(path).length} bytes, ${Date.now()-start}ms`;
  });
 }
 await ctx.close();
});
}finally{rmSync(dir,{recursive:true,force:true})}
