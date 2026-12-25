import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { open, suite } from "../e2e/kit.mjs";

// Only the fixed synthetic strings below are executed in this test, never
// arbitrary fixture/user code. vm is not a security sandbox.
const baseline=process.env.QA_JS_MINIFIER_BASELINE==="1";
const fixtures=[
 {name:"comment separates return and number",input:"globalThis.out=(function(){return/* NOTE */1})()",want:1,oldError:"ReferenceError"},
 {name:"regex character class slashes",input:"globalThis.out=/[//]/.test('/')",want:true,oldError:"SyntaxError"},
 {name:"line terminator in comment preserves ASI",input:"globalThis.out=(function(){return/*\n*/1})()",want:undefined,oldError:"ReferenceError"},
 {name:"quoted and template literal bytes",input:"globalThis.out='a // b /* c */' + \" € 😀\" + \u0060 / \${2+3}\u0060",want:"a // b /* c */ € 😀 / 5"},
 {name:"license keep on",input:"/*! LICENCE_FIXED */\n// REMOVE_FIXED\nglobalThis.out=7;",want:7,keep:true},
 {name:"license keep off",input:"/*! LICENCE_FIXED */\n// REMOVE_FIXED\nglobalThis.out=7;",want:7,keep:false},
 {name:"module syntax and unrenamed identifiers",input:"/* REMOVE_FIXED */\nexport const semanticUiName = 123;",module:true},
 {name:"invalid syntax blocks export",input:"globalThis.out = ;",oldError:"SyntaxError",error:true},
];
function execute(s) {
 const ctx=vm.createContext({});
 new vm.Script(s,{filename:"synthetic-output.js"}).runInContext(ctx,{timeout:500,breakOnSigint:true});
 return ctx.out;
}
function errOf(s) {try {execute(s);return "none";}catch(e){return e.name;}}
async function setup(browser,width,holdWorker=false){
 const p=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390,acceptDownloads:true});
 if(holdWorker) await p.addInitScript(()=>{
  const Native=window.Worker;
  window.__holdNextParser=false;window.__heldParser=false;window.__terminatedHeldParser=false;
  // Deterministic slow-job fixture. Actual worker is constructed normally and
  // termination calls the native implementation. Only the opted-in one job's
  // message is held rather than sent; all other parser and unrelated jobs run normally.
  window.Worker=class extends Native{
   postMessage(data,...args){
    if(data?.job==="jsmin"&&window.__holdNextParser){
     this.__proofHeld=true;window.__holdNextParser=false;window.__heldParser=true;return;
    }
    return super.postMessage(data,...args);
   }
   terminate(){
    if(this.__proofHeld)window.__terminatedHeldParser=true;
    return super.terminate();
   }
  };
 });
 await open(p,"/en/js-minifier");
 const w=p.locator('[data-kit-tool="js-minifier"]');
 await p.waitForFunction(()=>{const t=document.querySelector('[data-kit-tool="js-minifier"] textarea:not([readonly])');return t&&Object.keys(t).some(k=>k.startsWith("__reactProps"))});
 const input=w.locator("textarea:not([readonly])").first();
 const out=w.locator("section.kw-out"), save=out.getByRole("button",{name:"Save",exact:true});
 const toggler=w.locator(".tk-grab"), keep=w.getByRole("checkbox",{name:"Keep /*! licence */ comments"});
 async function setKeep(value){
  if(await toggler.isVisible()){
   if(await toggler.getAttribute("aria-expanded")!=="true") await toggler.tap();
   await w.locator('aside[data-sheet="open"]').waitFor();
  }
  assert.equal(await keep.count(),1);
  if(await keep.isChecked()!==value) await (width===390?keep.tap():keep.click());
  assert.equal(await keep.isChecked(),value);
  if(await toggler.isVisible()&&await toggler.getAttribute("aria-expanded")==="true") await toggler.tap();
 }
 async function ready(marker){
  await p.waitForFunction(m=>{const o=document.querySelector('[data-kit-tool="js-minifier"] section.kw-out');return o?.getAttribute("aria-busy")==="false" && [...o.querySelectorAll("textarea")].some(t=>t.value.includes(m));},marker);
 }
 async function download(){
  const [dl]=await Promise.all([p.waitForEvent("download"),width===390?save.tap():save.click()]);
  assert.equal(dl.suggestedFilename(),"script.min.js");
  const value=await readFile(await dl.path(),"utf8");
  assert.equal(value,await out.locator("textarea").inputValue());
  return value;
 }
 return {p,w,input,out,save,setKeep,ready,download};
}
await suite(async({browser,test,name})=>{
 for(const width of [390,1280]){
  for(const f of fixtures) await test(width+" "+f.name,async()=>{
   const {p,input,out,save,setKeep,ready,download}=await setup(browser,width);
   try {
    if(f.keep!==undefined)await setKeep(f.keep);
    const leaked=[];
    p.on("request",r=>{if((r.postData()??"").includes("semanticUiName")||r.url().includes("semanticUiName"))leaked.push(r.url());});
    await input.fill(f.input);
    assert.equal(await input.inputValue(),f.input);
    if(f.error&&!baseline){
     await out.getByRole("alert").waitFor({state:"visible"});
     const message=await out.getByRole("alert").textContent();
     assert.match(message??"",/Unexpected token|SyntaxError|parse error/i);
     assert.equal(await save.count(),0);assert.equal(await out.locator("textarea").count(),0);
     console.log("JS_MINIFIER_REJECTION",name,width,f.name,message);
     return "parse error, no stale or downloadable output";
    }
    await ready(f.module?"semanticUiName":"globalThis.out");
    const actual=await download();
    if(f.oldError&&baseline){assert.equal(errOf(actual),f.oldError);}
    else if(f.module){
      execFileSync(process.execPath,["--input-type=module","--check"],{input:actual,encoding:"utf8"});
      assert.match(actual,/semanticUiName/);
      assert.doesNotMatch(actual,/REMOVE_FIXED/);
    }else{
      assert.equal(execute(f.input),f.want);
      assert.equal(execute(actual),f.want);
    }
    if(f.keep!==undefined){
      assert.equal(actual.includes("LICENCE_FIXED"),f.keep);
      assert.doesNotMatch(actual,/REMOVE_FIXED/);
    }
    if(!baseline){
      const actualBytes=Buffer.byteLength(actual,"utf8"),before=Buffer.byteLength(f.input,"utf8");
      // Actual shared Stats layout can vary; require exact byte strings in output, not count CSS.
      assert((await out.innerText()).includes(before+" B"));
      assert((await out.innerText()).includes(actualBytes+" B"));
    }
    assert.deepEqual(leaked,[]);
    console.log("JS_MINIFIER_NATIVE",name,width,f.name,Buffer.byteLength(actual),baseline?"baseline":"candidate");
    return "actual saved JS, independent syntax/runtime oracle";
   }finally{await p.close();}
  });
  if(!baseline)await test(width+" rapid edit has no stale Save",async()=>{
   const {p,input,out,save,ready,download}=await setup(browser,width);
   try{
    await input.fill("globalThis.out='FIRST_FIXED'");
    await ready("FIRST_FIXED");
    await save.waitFor({state:"visible"});
    await input.fill("globalThis.out='SECOND_FIXED'");
    assert.equal(await save.count(),0);
    await input.fill("globalThis.out = ;");
    await out.getByRole("alert").waitFor({state:"visible"});
    assert.equal(await save.count(),0);
    await input.fill("globalThis.out='LAST_FIXED'");
    await ready("LAST_FIXED");
    assert.equal(execute(await download()),"LAST_FIXED");
    assert.doesNotMatch(await out.locator("textarea").inputValue(),/FIRST_FIXED|SECOND_FIXED/);
    return "no Save for stale result, invalid blocked, latest export verified";
   }finally{await p.close();}
  });
  if(!baseline)await test(width+" cancel terminates held parser job and retry saves",async()=>{
   const {p,w,input,out,save,ready,download}=await setup(browser,width,true);
   try{
    await input.fill("globalThis.out='CANCEL_BEFORE'");
    await ready("CANCEL_BEFORE");await save.waitFor({state:"visible"});
    await p.evaluate(()=>{window.__holdNextParser=true});
    await input.fill("globalThis.out='CANCEL_HELD'");
    await p.waitForFunction(()=>window.__heldParser===true);
    const stop=w.locator("[data-kit-stop]");
    await stop.waitFor({state:"visible"});
    assert.equal(await save.count(),0);
    await (width===390?stop.tap():stop.click());
    await p.waitForFunction(()=>window.__terminatedHeldParser===true);
    await p.waitForFunction(()=>document.querySelector('[data-kit-tool="js-minifier"] section.kw-out')?.getAttribute("aria-busy")==="false");
    assert.equal(await save.count(),0);
    assert.equal(await out.getByRole("alert").count(),0);
    await input.fill("globalThis.out='CANCEL_RECOVERY'");
    await ready("CANCEL_RECOVERY");
    assert.equal(execute(await download()),"CANCEL_RECOVERY");
    return "native worker terminated, no stale Save or cancellation error, recovered export";
   }finally{await p.close();}
  });
 }
});
