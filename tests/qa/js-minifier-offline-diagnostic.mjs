import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {open,suite} from "../e2e/kit.mjs";
// Production static/hosted preview only. A Next dev process deliberately has no SW.
// Test data is fixed, and is never run as code.
async function until(p, fn, arg, label, timeout=90000){
 for(let end=Date.now()+timeout;Date.now()<end;await p.waitForTimeout(250))
  if(await p.evaluate(fn,arg))return;
 throw Error("timed out: "+label);
}
const cacheSnapshot=p=>p.evaluate(async()=>{
 const paths=[];
 for(const name of await caches.keys()) for(const r of await(await caches.open(name)).keys())paths.push(r.url);
 return [...new Set(paths)].sort();
});
await suite(async({browser,test,name})=>{
 for(const width of [390,1280]) await test(width+" JS parser online/warmed offline diagnostics",async()=>{
  const ctx=await browser.newContext({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390,acceptDownloads:true});
  const p=await ctx.newPage(),events=[];let phase="navigation";
  const record=(kind,data)=>events.push({phase,kind,...data});
  ctx.on("request",r=>record("request",{url:r.url(),type:r.resourceType()}));
  ctx.on("requestfailed",r=>record("requestfailed",{url:r.url(),failure:r.failure()}));
  ctx.on("response",r=>{if(r.status()>=400)record("response",{url:r.url(),status:r.status()})});
  p.on("pageerror",e=>record("pageerror",{error:e.message}));
  p.on("console",m=>{if(m.type()==="error")record("console_error",{error:m.text()})});
  await p.addInitScript(()=>{
   window.__parserTrace=[];window.__savedText=[];
   const Native=window.Worker;
   window.Worker=class extends Native{
    constructor(url,...args){
     super(url,...args);
     this.proofUrl=String(url);
     // Worker creation includes every kind; distinguish jsmin in postMessage.
     this.addEventListener("error",e=>window.__parserTrace.push({kind:"error",job:this.proofJob,url:this.proofUrl,message:e.message,filename:e.filename}));
     this.addEventListener("messageerror",()=>window.__parserTrace.push({kind:"messageerror",job:this.proofJob,url:this.proofUrl}));
     this.addEventListener("message",e=>{if(this.proofJob==="jsmin")window.__parserTrace.push({kind:"reply",job:this.proofJob,result:typeof e.data?.code==="string"?"code":e.data?.error??"unknown"})});
    }
    postMessage(data,...args){this.proofJob=data?.job;if(this.proofJob==="jsmin")window.__parserTrace.push({kind:"post",job:this.proofJob,url:this.proofUrl});return super.postMessage(data,...args);}
    terminate(){if(this.proofJob==="jsmin")window.__parserTrace.push({kind:"terminate",job:this.proofJob,url:this.proofUrl});return super.terminate();}
   };
   const create=URL.createObjectURL;
   URL.createObjectURL=function(blob){
    if(blob instanceof Blob && blob.type.startsWith("text/plain")) window.__savedText.push(blob);
    return create.call(URL,blob);
   };
  });
  try{
   await open(p,"/en/js-minifier");
   const w=p.locator('[data-kit-tool="js-minifier"]'),input=w.locator("textarea:not([readonly])").first(),out=w.locator("section.kw-out"),save=out.getByRole("button",{name:"Save",exact:true});
   await p.waitForFunction(()=>{const t=document.querySelector('[data-kit-tool="js-minifier"] textarea:not([readonly])');return t&&Object.keys(t).some(k=>k.startsWith("__reactProps"));});
   async function result(marker){
    await input.fill("globalThis.out = /* FIXED */ '"+marker+"';");
    await p.waitForFunction(m=>{const q=document.querySelector('[data-kit-tool="js-minifier"] section.kw-out');return q?.getAttribute("aria-busy")==="false"&&(q.querySelector('[role=alert]')||[...q.querySelectorAll("textarea")].some(t=>t.value.includes(m)));},marker,{timeout:60000});
    assert.equal(await out.getByRole("alert").count(),0,"parser returned an alert: "+await out.innerText());
    const value=await out.locator("textarea").inputValue();
    // Accept equivalent printer quotes/optional terminal semicolon only; fixed literal must be exact.
    assert(["globalThis.out="+JSON.stringify(marker)+";","globalThis.out="+JSON.stringify(marker),"globalThis.out='"+marker+"';","globalThis.out='"+marker+"'"].includes(value),"unexpected fixed literal output: "+value);
    return value;
   }
   phase="online-first";
   const first=await result("ONLINE_FIRST_FIXED");
   const [dl]=await Promise.all([p.waitForEvent("download"),width===390?save.tap():save.click()]);
   assert.equal(dl.suggestedFilename(),"script.min.js"); assert.equal(await readFile(await dl.path(),"utf8"),first);
   console.log("JS_MINIFIER_PHASE",name,width,phase,"actual download verified");
   phase="production-worker-prerequisite";
   await until(p,()=>!!navigator.serviceWorker?.controller,null,"production SW controller (Next dev disables registration)",45000);
   await until(p,()=>document.documentElement.dataset.warmed==="js-minifier",null,"warmKit completion",120000);
   const before=await cacheSnapshot(p);
   console.log("JS_MINIFIER_PHASE",name,width,phase,JSON.stringify({controller:await p.evaluate(()=>navigator.serviceWorker.controller.scriptURL),cached:before.length}));
   // Repeat a job *after* the real SW controls the page. First hydration can
   // run sample text before controller claim; this is not proof of cached lazy code.
   phase="controlled-online-warm";
   const online=await result("CONTROLLED_WARM_FIXED");
   let paths=await cacheSnapshot(p),stable=0;
   for(let i=0;i<20&&stable<2;i++){
    await p.waitForTimeout(1000);const next=await cacheSnapshot(p);
    stable=JSON.stringify(paths)===JSON.stringify(next)?stable+1:0;paths=next;
   }
   assert.equal(stable,2,"cache did not settle");assert(paths.some(x=>x.includes("/_next/static/chunks/")),"no built JS chunks cached");
   console.log("JS_MINIFIER_PHASE",name,width,phase,JSON.stringify({cached:paths.length,added:paths.filter(x=>!before.includes(x)),workerTrace:await p.evaluate(()=>window.__parserTrace)}));
   phase="offline-enforcement";
   await ctx.setOffline(true);
   const really=await p.evaluate(()=>fetch("/icon.svg?probe="+Math.random()).then(()=>false,()=>true));
   assert.equal(really,true,"offline emulation does not reach the service worker; no offline verification possible");
   console.log("JS_MINIFIER_PHASE",name,width,phase,"uncached network probe rejected");
   phase="offline-result";
   const offline=await result("OFFLINE_NEW_FIXED");
   assert.equal(offline,online.replace("CONTROLLED_WARM_FIXED","OFFLINE_NEW_FIXED"),"offline parser output differs from online");
   console.log("JS_MINIFIER_PHASE",name,width,phase,"new UI output correct");
   phase="offline-save";
   // The established offline.mjs harness captures actual Save Blob because
   // Playwright offline can prevent a normal download event; this is not a
   // claim the on-disk download itself succeeded.
   await p.evaluate(()=>{window.__savedText=[]});
   await (width===390?save.tap():save.click());
   await p.waitForFunction(()=>window.__savedText.length>0);
   const bytes=await p.evaluate(async()=>[...new Uint8Array(await window.__savedText.at(-1).arrayBuffer())]);
   assert.deepEqual(Buffer.from(bytes),Buffer.from(offline,"utf8"));
   console.log("JS_MINIFIER_PHASE",name,width,phase,"actual Save Blob bytes exact under enforced offline");
   return "online file downloaded; controlled warm parser produced new offline Save Blob";
  }catch(e){
   console.error("JS_MINIFIER_DIAG_FAIL",name,width,phase,String(e));
   const state=await p.evaluate(async()=>({url:location.href,controller:navigator.serviceWorker?.controller?.scriptURL??null,warmed:document.documentElement.dataset.warmed??null,workerTrace:window.__parserTrace,busy:document.querySelector("section.kw-out")?.getAttribute("aria-busy"),output:document.querySelector("section.kw-out")?.innerText?.slice(0,600),cacheNames:await caches.keys()})).catch(e=>({error:String(e)}));
   console.error("JS_MINIFIER_DIAG_STATE",JSON.stringify(state));
   console.error("JS_MINIFIER_DIAG_NETWORK",JSON.stringify(events.slice(-120)));
   throw e;
  }finally{await ctx.close();}
 });
});
