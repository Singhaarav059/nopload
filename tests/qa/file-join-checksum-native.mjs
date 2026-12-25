// BASE_URL=<verified immutable preview> QA_JOIN_BASELINE=1 node tests/qa/file-join-checksum-native.mjs chromium webkit
// Candidate: omit QA_JOIN_BASELINE. Python independently verifies split ZIP entries and CRCs.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {open,suite} from "../e2e/kit.mjs";

const old=process.env.QA_JOIN_BASELINE==="1";
const name="Café report.sha256", source=Buffer.from([0,255,12,10,32,65,66,0,200,10]);
const digest=createHash("sha256").update(source).digest("hex");
const expectedLine=digest+"  "+name+"\n";
const unzip=path=>JSON.parse(execFileSync("python3",["-c",`import sys,zipfile,json,base64
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 print(json.dumps([[i.filename,base64.b64encode(z.read(i)).decode("ascii")] for i in z.infolist()]))`,path],{encoding:"utf8"})).map(([name,b64])=>({name,buffer:Buffer.from(b64,"base64"),mimeType:"application/octet-stream"}));
const file=(name,data)=>({name,buffer:Buffer.from(data),mimeType:"application/octet-stream"});

await suite(async({browser,name:engine,test})=>{
 for(const width of [390,1280]) await test(width+" split ZIP and checksum-aware join",async()=>{
  const p=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390,locale:"en-US",acceptDownloads:true});
  p.setDefaultTimeout(24000);
  // WPE WebKit may replace spaces in the suggested saved filename. Record the
  // actual app declaration before the engine handles the native download.
  await p.addInitScript(()=>{
   window.__qaJoinNativeDownloads=[];
   const original=HTMLAnchorElement.prototype.click;
   HTMLAnchorElement.prototype.click=function(...args){
    if(this.hasAttribute("download"))window.__qaJoinNativeDownloads.push({declared:this.getAttribute("download"),download:this.download,protocol:this.protocol});
    return original.apply(this,args);
   };
  });
  try {
   const page=async slug=>{
    await open(p,"/en/"+slug);
    const w=p.locator('[data-kit-tool="'+slug+'"]');
    await p.waitForFunction(slug=>{const root=document.querySelector('[data-kit-tool="'+slug+'"]');return ["input[type=file]:not([webkitdirectory])","button[data-kit-run]","#opt-"+(slug==="file-splitter"?"by":"name")].every(s=>{const node=root?.querySelector(s);return node&&Object.keys(node).some(k=>k.startsWith("__reactProps"));});},slug);
    const h=w.locator(".tk-grab");
    const show=async()=>{if(await h.isVisible()&&await h.getAttribute("aria-expanded")!=="true"){await h.press("Enter");await w.locator('aside[data-sheet="open"]').waitFor();}};
    const shut=async()=>{if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true"){await h.press("Enter");await w.locator('aside[data-sheet="shut"]').waitFor();}};
    await show();
    return {w,h,show,shut};
   };
   const upload=(w,items)=>w.locator("input[type=file]:not([webkitdirectory])").first().setInputFiles(items);
   const save=async(button,filename)=>{
    await button.waitFor({state:"visible"});
    assert.equal(await button.isEnabled(),true);
    const before=await p.evaluate(()=>window.__qaJoinNativeDownloads.length);
    const [d]=await Promise.all([p.waitForEvent("download",{timeout:25000}),button.press("Enter")]);
    const declared=await p.evaluate(before=>window.__qaJoinNativeDownloads.slice(before),before);
    assert.deepEqual(declared,[{declared:filename,download:filename,protocol:"blob:"}],"app must declare the exact requested download name");
    const suggested=d.suggestedFilename();
    // Only the observed WPE space→underscore substitution is tolerated; app
    // declaration, Unicode, extension and ZIP member names remain strict.
    if(engine==="webkit"&&filename.includes(" "))assert([filename,filename.replaceAll(" ","_")].includes(suggested),`unexpected WebKit filename: ${suggested}`);
    else assert.equal(suggested,filename);
    assert.equal(await d.failure(),null);
    console.log("JOIN_FILENAME_RECEIPT",engine,width,JSON.stringify({declared:filename,suggested}));
    return d;
   };
   const split=await page("file-splitter");
   await split.w.locator("#opt-by").selectOption("count");
   await split.w.locator("#opt-n").fill("6");
   assert.equal(await split.w.locator("#opt-by").inputValue(),"count");
   assert.equal(await split.w.locator("#opt-n").inputValue(),"6");
   const sums=split.w.getByRole("checkbox",{name:"Add a SHA-256 checksum file",exact:true});
   if(!await sums.isChecked())await sums.press("Space");
   assert.equal(await sums.isChecked(),true);
   await upload(split.w,[file(name,source)]);
   await split.w.locator("[data-kit-run]").press("Enter");
   await p.waitForFunction(()=>document.querySelector("[data-kit-tool=file-splitter]")?.hasAttribute("data-manual-download-ready"));
   if(width===390) await split.w.locator('aside[data-sheet="shut"]').waitFor();
   const zipped=await save(split.w.locator("[data-gallery-zip]"),name+"-parts.zip");
   const entries=unzip(await zipped.path()),parts=entries.filter(x=>x.name!==name+".sha256"),manifest=entries.find(x=>x.name===name+".sha256");
   assert.deepEqual(parts.map(x=>x.name),Array.from({length:6},(_,i)=>name+"."+String(i+1).padStart(3,"0")));
   assert.deepEqual(parts.map(x=>x.buffer.length),[2,2,2,2,1,1]);
   assert.deepEqual(Buffer.concat(parts.map(x=>x.buffer)),source);
   assert.equal(manifest.buffer.toString("utf8"),expectedLine);
   const all=[manifest,...parts.slice().reverse()];
   const raw=Buffer.concat([source,manifest.buffer]);
   console.log("SPLIT_RECEIPT",engine,width,parts.length,source.length,manifest.buffer.length,digest);
   const cases=old?[{id:"all entries corrupt baseline",items:all,output:raw}]:[
    {id:"all entries verified",items:all,output:source,checked:true},
    {id:"verified custom name",items:all,output:source,checked:true,outputName:"restored.bin"},
    {id:"disable verification means all bytes",items:all,output:raw,verify:false},
    {id:"without checksum",items:parts.slice().reverse(),output:source},
    {id:"unrelated checksum-shaped data",items:[file("note.sha256","DATA"),file("a.txt","first")],output:Buffer.from("firstDATA"),outputName:"joined.bin"},
    {id:"arbitrary natural sort",items:[file("chunk10","B"),file("chunk2","A")],output:Buffer.from("AB"),outputName:"joined.bin"},
    {id:"missing middle",items:[manifest,...parts.filter((x,i)=>i!==2)],error:"The joined file does not match its SHA-256 checksum"},
    {id:"missing final",items:[manifest,...parts.slice(0,-1)],error:"The joined file does not match its SHA-256 checksum"},
    {id:"changed byte",items:[manifest,file(parts[0].name,[0,0]),...parts.slice(1)],error:"The joined file does not match its SHA-256 checksum"},
    {id:"wrong manifest filename",items:[file(manifest.name,digest+"  wrong.bin\n"),...parts],error:"The matching checksum file is invalid"},
    {id:"extra unrelated part",items:[...all,file("other.bin","other")],error:"Select only the parts of one file and its matching checksum file"},
    {id:"explicit raw mode malformed manifest",items:[file(manifest.name,"NOT A MANIFEST"),...parts],output:Buffer.concat([source,Buffer.from("NOT A MANIFEST")]),verify:false},
   ];
   for(const c of cases){
    const j=await page("file-joiner"), n=j.w.locator("#opt-name");
    await n.fill(c.outputName??"");
    assert.equal(await n.inputValue(),c.outputName??"");
    const verify=j.w.getByRole("checkbox",{name:"Verify matching SHA-256 checksum file",exact:true});
    if(!old){
     await verify.waitFor({state:"visible"});
     const v=c.verify!==false;
     if(await verify.isChecked()!==v)await verify.press("Space");
     assert.equal(await verify.isChecked(),v);
    } else assert.equal(await verify.count(),0);
    await upload(j.w,c.items);
    await j.w.locator("[data-kit-run]").press("Enter");
    if(c.error){
     const alert=j.w.locator(".kw-out [role=alert]");
     await alert.filter({hasText:c.error}).waitFor({state:"visible"});
     assert.equal(await j.w.getAttribute("data-manual-download-ready"),null);
     assert.equal(await j.w.locator(".kw-out").getByRole("button",{name:/^Download /}).count(),0);
     console.log("JOIN_REJECT",engine,width,c.id,c.error);
    } else {
     await p.waitForFunction(()=>document.querySelector("[data-kit-tool=file-joiner]")?.hasAttribute("data-manual-download-ready"));
     if(width===390) await j.w.locator('aside[data-sheet="shut"]').waitFor();
     const filename=c.outputName??name;
     const d=await save(j.w.getByRole("button",{name:"Download "+filename,exact:true}),filename);
     const got=await readFile(await d.path());
     assert.deepEqual(got,c.output,c.id);
     const note=await j.w.locator(".kw-out").innerText();
     assert.equal(note.includes("SHA-256 checksum verified."),!!c.checked,c.id);
     console.log("JOIN_RECEIPT",engine,width,c.id,got.length,createHash("sha256").update(got).digest("hex"));
    }
   }
  }finally{await p.close();}
 });
});
