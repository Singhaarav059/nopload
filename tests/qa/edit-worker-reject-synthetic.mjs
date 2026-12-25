// Opt-in synthetic mounted failure on exact hosted production editor, not a product regression by itself.
// Replaces only shared worker bootstrap with tiny real worker code; no user files other than synthetic report.pdf.
import assert from "node:assert/strict";
import { suite,open,pick,base } from "../e2e/kit.mjs";
await suite(async({browser,test,name})=>{
 for(const caught of [false,true]) await test(`Edit local job import rejection ${caught?"reply control":"unhandled"}`,async()=>{
  const context=await browser.newContext({viewport:{width:1280,height:900},locale:"en-US",serviceWorkers:"block"});
  const p=await context.newPage();p.setDefaultNavigationTimeout(90000);
  let substituted=0,arrived=false,rejected=false;
  const worker=`
    self.addEventListener("unhandledrejection", ev=>{console.warn("QA_JOB_REJECTION",String(ev.reason));});
    self.onmessage=({data})=>{
      if(data.job!=="pdfedit"||data.req?.cmd!=="open")return;
      console.warn("QA_EDITOR_OPEN",data.id);
      const job=import("data:text/javascript,throw new Error('QA synthetic lazy job failure')");
      ${caught?"void job.catch(e=>{console.warn('QA_JOB_REJECTION',String(e));self.postMessage({id:data.id,error:'PDF editor could not load'});});":"void job.then(()=>{},e=>{console.warn('QA_JOB_REJECTION',String(e));throw e;});"}
    };
  `;
  await context.route(u=>["http:","https:"].includes(u.protocol)&&u.origin!==new URL(base).origin,r=>r.abort());
  await context.route("**/_next/static/chunks/turbopack-worker-*.js",async route=>{
   substituted++;console.log("QA_WORKER_SUBSTITUTE",name,caught,route.request().url());
   await route.fulfill({status:200,contentType:"application/javascript; charset=utf-8",body:worker});
  });
  // Playwright engines differ in whether worker console also reaches page.console.
  // Observe both; duplicate forwarded receipts only set the same boolean.
  const observe=(scope,c)=>{console.log("QA_WORKER_CONSOLE",scope,name,caught,c.type(),c.text().slice(0,300));if(/^QA_EDITOR_OPEN \d+$/.test(c.text()))arrived=true;if(c.text().startsWith("QA_JOB_REJECTION "))rejected=true;};
  p.on("console",c=>observe("page",c));
  p.on("pageerror",e=>console.log("QA_WORKER_PAGEERROR",name,caught,String(e)));
  p.on("worker",w=>{console.log("QA_WORKER_STARTED",name,caught,w.url());w.on("console",c=>observe("worker",c));});
  try{
   await open(p,"/en/edit-pdf");await pick(p,["report.pdf"]);
   await p.waitForFunction(()=>document.querySelector(".pe2")||document.querySelector("main [role=alert]"),null,{timeout:45000});
   for(let i=0;i<100&&!arrived;i++)await new Promise(r=>setTimeout(r,200));
   assert.equal(substituted,1,"exactly one real shared worker script substituted");assert(arrived,"actual mounted Edit open job must reach replacement");
   if(caught){await p.locator("main [role=alert]").first().waitFor({timeout:30000});}
   for(let i=0;i<50&&!rejected;i++)await new Promise(r=>setTimeout(r,200));assert(rejected,"worker rejection observed");
   const state=await p.evaluate(()=>({editor:!!document.querySelector(".pe2"),pages:document.querySelectorAll(".pe2-page").length,alerts:[...document.querySelectorAll("main [role=alert]")].map(x=>x.textContent?.trim()),view:document.querySelector(".ws-stage")?.closest("[data-view]")?.getAttribute("data-view"),intake:!!document.querySelector(".dropzone input[type=file]")}));
   console.log("QA_WORKER_FAILURE_RECEIPT",base,name,caught,state);
   if(caught){assert(state.alerts.length>0);assert(state.alerts.some(s=>s.includes('Something went wrong. Try again, or try a different file.')));assert(state.alerts.every(s=>!s.includes('QA synthetic lazy job failure')));assert(state.intake);assert.equal(state.pages,0);}
   else{assert(state.editor);assert.equal(state.pages,0);assert.equal(state.alerts.length,0);}
   return caught?"ID-matched rejection shows recoverable localized file error":"Unhandled lazy rejection strands open editor without pages or error";
  }finally{await context.close();}
 });
});