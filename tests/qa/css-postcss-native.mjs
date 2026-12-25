import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {open,suite} from "../e2e/kit.mjs";
const baseline=process.env.QA_CSS_BASELINE==="1";
const fixtures=[
 {slug:"css-minifier",name:"descendant selector survives",input:".outer :hover { color:red; }",short:false,old:"hover"},
 {slug:"css-minifier",name:"selector ID and typed calc retained",input:"#ffffff { width:calc(100% - 0px); color:#ffffff; }",short:true,old:"idcalc"},
 {slug:"css-minifier",name:"short typed values without selector rename",input:"#ffffff { color:#ffffff; margin:0px; }",short:true,old:"id"},
 {slug:"css-minifier",name:"short disabled preserves typed values",input:"#ffffff { color:#ffffff; margin:0px; }",short:false},
 {slug:"css-minifier",name:"custom properties and strings unchanged",input:".probe { --value: a  b ; content:\"a; b { c }\"; }",short:true,old:"custom"},
 {slug:"css-minifier",name:"license keep and ordinary comments",input:"/*! KEEP_FIXED */\n.probe { color: red; /* REMOVE_FIXED */ }",keep:true,short:false},
 {slug:"css-minifier",name:"license removed",input:"/*! KEEP_FIXED */\n.probe { color: red; /* REMOVE_FIXED */ }",keep:false,short:false},
 {slug:"css-minifier",name:"blockless at-rule semicolon retained",input:"@layer first, second;\n@layer first { .probe { color:red; } }",short:false},
 {slug:"css-formatter",name:"quoted semicolons and braces survive",input:".probe { content:\"a; b { c }\"; }",ind:"2",sort:false,old:"string"},
 {slug:"css-formatter",name:"sort does not reverse shorthand cascade",input:".probe{margin:0;margin-left:10px;}",ind:"4",sort:true,old:"cascade"},
 {slug:"css-formatter",name:"sort independent declarations",input:".probe{opacity:.9;color:red;display:block;}",ind:"tab",sort:true},
 {slug:"css-formatter",name:"do not reorder duplicate fallback",input:".probe{color:red;display:block;color:blue;opacity:.9}",ind:"2",sort:true,old:"dup"},
 {slug:"css-formatter",name:"nested block and literal raw custom prop",input:"@media all { .probe { --value: a  b ; color:red; } }",ind:"4",sort:false,old:"custom"},
 {slug:"css-minifier",name:"malformed structure cannot export",input:".probe{ color: red",invalid:true},
 {slug:"css-formatter",name:"malformed structure cannot export",input:".probe{ color: red",invalid:true},
];
async function cssOracle(browser,source) {
 const q=await browser.newPage();
 try {
  // Fixed benign fixture only; no user data or network URLs.
  return await q.evaluate(css=>{
   const style=document.createElement("style");style.textContent=css;document.head.append(style);
   document.body.innerHTML='<div class="outer"><div class="probe" id="ffffff">fixture</div></div>';
   const el=document.querySelector(".probe");
   const values=getComputedStyle(el);
   const rules=[];
   function walk(list){for(const r of list){if(r.selectorText!==undefined)rules.push({selector:r.selectorText,props:Object.fromEntries(Array.from(r.style).sort().map(k=>[k,[r.style.getPropertyValue(k),r.style.getPropertyPriority(k)]]))});if(r.cssRules)walk(r.cssRules);}}
   walk(style.sheet.cssRules);
   return {rules,computed:Object.fromEntries(["color","margin-left","width","content","--value","opacity","display"].map(k=>[k,values.getPropertyValue(k)]))};
  },source);
 }finally{await q.close()}
}
async function setup(browser,width,f,holdWorker=false){
 const p=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390,acceptDownloads:true,locale:"en-US"});
 if(holdWorker) await p.addInitScript(()=>{
  const Native=window.Worker;window.__holdNextCss=false;window.__heldCss=false;window.__terminatedCss=false;
  window.Worker=class extends Native{
   postMessage(data,...args){if(data?.job==="cssfmt"&&window.__holdNextCss){this.__proofHeld=true;window.__holdNextCss=false;window.__heldCss=true;return;}return super.postMessage(data,...args);}
   terminate(){if(this.__proofHeld)window.__terminatedCss=true;return super.terminate();}
  };
 });
 await open(p,"/en/"+f.slug);
 const w=p.locator('[data-kit-tool="'+f.slug+'"]');
 const input=w.locator("textarea:not([readonly])").first();
 await p.waitForFunction(slug=>{const n=document.querySelector('[data-kit-tool="'+slug+'"] textarea:not([readonly])');return n&&Object.keys(n).some(k=>k.startsWith("__reactProps"))},f.slug);
 const tog=w.locator(".tk-grab");
 if(await tog.isVisible()&&await tog.getAttribute("aria-expanded")!=="true"){await tog.tap();await w.locator('aside[data-sheet="open"]').waitFor();}
 const toggle=async (name,value)=>{const el=w.getByRole("checkbox",{name,exact:true});assert.equal(await el.count(),1);if(await el.isChecked()!==value)await (width===390?el.tap():el.click());assert.equal(await el.isChecked(),value);};
 if(f.slug==="css-formatter"){
  const indent=w.locator("#opt-ind");await indent.selectOption(f.ind??"2");assert.equal(await indent.inputValue(),f.ind??"2");
  await toggle(baseline?"Sort properties A to Z inside each rule":"Sort independent properties A to Z",!!f.sort);
 } else {
  await toggle("Keep /*! licence */ comments",f.keep??true);
  await toggle("Shorten colours and zeros (#ffffff → #fff, 0px → 0)",f.short??true);
 }
 if(await tog.isVisible()&&await tog.getAttribute("aria-expanded")==="true"){await tog.tap();await w.locator('aside[data-sheet="shut"]').waitFor();}
 return {p,w,input,out:w.locator("section.kw-out")};
}
await suite(async({browser,test,name})=>{
 for(const width of [390,1280])for(const f of fixtures) {
  if(baseline&&f.invalid) continue;
  await test(width+" "+f.name,async()=>{
   const {p,input,out}=await setup(browser,width,f);
   try {
    const save=out.getByRole("button",{name:"Save",exact:true});
    await input.fill(f.input);assert.equal(await input.inputValue(),f.input);
    if(f.invalid){await out.getByRole("alert").waitFor({state:"visible"});assert.equal(await save.count(),0);assert.equal(await out.locator("textarea").count(),0);return "parse error blocks export";}
    // The built-in sample also contains #fff/#ffffff as a colour; require the actual ID selector.
    const marker=f.input.includes(".probe")?".probe":f.input.includes("#ffffff")?(baseline&&f.short!==false?"#fff{":"#ffffff{"):".outer";
    await p.waitForFunction(({slug,m})=>{const o=document.querySelector('[data-kit-tool="'+slug+'"] section.kw-out');return o?.getAttribute("aria-busy")==="false"&&[...o.querySelectorAll("textarea")].some(t=>t.value.includes(m));},{slug:f.slug,m:marker});
    const [dl]=await Promise.all([p.waitForEvent("download"),width===390?save.tap():save.click()]);
    assert.equal(dl.suggestedFilename(),f.slug==="css-formatter"?"styles.css":"style.min.css");
    const actual=await readFile(await dl.path(),"utf8");assert.equal(actual,await out.locator("textarea").inputValue());
    const before=await cssOracle(browser,f.input),after=await cssOracle(browser,actual);
    if(baseline&&f.old){
     switch(f.old){
      case "hover": assert.match(actual,/\.outer:hover/);assert.notDeepEqual(after.rules,before.rules);break;
      case "idcalc":assert.match(actual,/#fff\{/);assert.match(actual,/calc\(100% - 0\)/);assert.notDeepEqual(after.computed,before.computed);break;
      case "id":assert.match(actual,/#fff\{/);assert.notDeepEqual(after.computed,before.computed);break;
      case "string":assert.notEqual(after.computed.content,before.computed.content);break;
      case "custom":assert.notEqual(after.computed["--value"],before.computed["--value"]);break;
      case "cascade":assert.equal(before.computed["margin-left"],"10px");assert.equal(after.computed["margin-left"],"0px");break;
      case "dup":assert.equal(before.computed.color,"rgb(0, 0, 255)");assert.equal(after.computed.color,"rgb(255, 0, 0)");break;
     }
    }else {
     assert.deepEqual(after.computed,before.computed);
     assert.deepEqual(after.rules,before.rules);
    }
    if(f.keep!==undefined){assert.equal(actual.includes("KEEP_FIXED"),f.keep);assert(!actual.includes("REMOVE_FIXED"));}
    if(!baseline&&f.name==="short typed values without selector rename"){
     assert.match(actual,/#ffffff\{/);assert.match(actual,/color:#fff/);assert.match(actual,/margin:0(?:;|\})/);
    }
    if(!baseline&&f.name==="short disabled preserves typed values"){
     assert.match(actual,/color:#ffffff/);assert.match(actual,/margin:0px/);
    }
    if(!baseline&&f.name==="sort independent declarations"){
     assert(actual.indexOf("color:")<actual.indexOf("display:")&&actual.indexOf("display:")<actual.indexOf("opacity:"));
     assert.match(actual,/\n\tcolor:/);
    }
    if(!baseline&&f.name==="do not reorder duplicate fallback"){
     assert(actual.indexOf("color: red")<actual.indexOf("display: block")&&actual.indexOf("display: block")<actual.indexOf("color: blue"));
    }
    console.log("CSS_NATIVE",name,width,f.name,actual.length,baseline?"baseline":"candidate");
    return "native CSS bytes independently reopened and CSSOM fixture checked";
   }finally{await p.close()}
  });
 }
 if(!baseline)for(const width of [390,1280])for(const slug of ["css-minifier","css-formatter"]){
  const f={slug,ind:"2",sort:false,keep:true,short:false};
  async function ready(p,marker,absent=""){
   await p.waitForFunction(({slug,marker,absent})=>{const o=document.querySelector('[data-kit-tool="'+slug+'"] section.kw-out');
    return o?.getAttribute("aria-busy")==="false"&&[...o.querySelectorAll("textarea")].some(t=>t.value.includes(marker)&&(!absent||!t.value.includes(absent)));
   },{slug,marker,absent});
  }
  async function saveBytes(p,out,save){
   const [dl]=await Promise.all([p.waitForEvent("download"),width===390?save.tap():save.click()]);assert.equal(dl.suggestedFilename(),slug==="css-minifier"?"style.min.css":"styles.css");
   const actual=await readFile(await dl.path(),"utf8");assert.equal(actual,await out.locator("textarea").inputValue());return actual;
  }
  await test(width+" "+slug+" latest edit only",async()=>{
   const {p,input,out}=await setup(browser,width,f);
   try{
    const save=out.getByRole("button",{name:"Save",exact:true});
    await input.fill(".CSS_FIRST_FIXED { color:red; }");await ready(p,"CSS_FIRST_FIXED");await save.waitFor();
    await input.fill(".CSS_SECOND_FIXED { color:blue; }");assert.equal(await save.count(),0);
    await input.fill(".CSS_INVALID_FIXED { color:");await out.getByRole("alert").waitFor();assert.equal(await save.count(),0);
    await input.fill(".probe.CSS_LAST_FIXED { color:green; }");await ready(p,"CSS_LAST_FIXED","CSS_FIRST_FIXED");
    const bytes=await saveBytes(p,out,save);
    assert.match(bytes,/CSS_LAST_FIXED/);assert.doesNotMatch(bytes,/CSS_FIRST_FIXED|CSS_SECOND_FIXED|CSS_INVALID_FIXED/);
    assert.deepEqual(await cssOracle(browser,bytes),await cssOracle(browser,".probe.CSS_LAST_FIXED { color:green; }"));
    return "latest input only, parse error no stale export";
   }finally{await p.close()}
  });
  await test(width+" "+slug+" held worker cancellation and recovery",async()=>{
   const {p,w,input,out}=await setup(browser,width,f,true);
   try{
    const save=out.getByRole("button",{name:"Save",exact:true});
    await input.fill(".CSS_CANCEL_BEFORE { color:red; }");await ready(p,"CSS_CANCEL_BEFORE");await save.waitFor();
    await p.evaluate(()=>{window.__holdNextCss=true});
    await input.fill(".CSS_HELD_FIXED { color:blue; }");await p.waitForFunction(()=>window.__heldCss===true);
    const stop=w.locator("[data-kit-stop]");await stop.waitFor({state:"visible"});assert.equal(await save.count(),0);
    await (width===390?stop.tap():stop.click());await p.waitForFunction(()=>window.__terminatedCss===true);
    await p.waitForFunction(slug=>document.querySelector('[data-kit-tool="'+slug+'"] section.kw-out')?.getAttribute("aria-busy")==="false",slug);
    assert.equal(await save.count(),0);assert.equal(await out.getByRole("alert").count(),0);
    await input.fill(".probe.CSS_CANCEL_RECOVERY { color:green; }");await ready(p,"CSS_CANCEL_RECOVERY","CSS_HELD_FIXED");
    const bytes=await saveBytes(p,out,save);assert.match(bytes,/CSS_CANCEL_RECOVERY/);assert.doesNotMatch(bytes,/CSS_CANCEL_BEFORE|CSS_HELD_FIXED/);
    assert.deepEqual(await cssOracle(browser,bytes),await cssOracle(browser,".probe.CSS_CANCEL_RECOVERY { color:green; }"));
    return "real worker terminated, no stale result or abort error, successful new export";
   }finally{await p.close()}
  });
  await test(width+" "+slug+" option changes invalidate export",async()=>{
   const {p,w,input,out}=await setup(browser,width,f);
   try{
    const save=out.getByRole("button",{name:"Save",exact:true});
    await input.fill("/*! OPTION_FIXED */\n.probe { color:red; }");await ready(p,"OPTION_FIXED");await save.waitFor();
    const h=w.locator(".tk-grab");if(await h.isVisible()){await h.tap();await w.locator('aside[data-sheet="open"]').waitFor();}
    if(slug==="css-minifier"){
     const keep=w.getByRole("checkbox",{name:"Keep /*! licence */ comments",exact:true});
     assert.equal(await keep.isChecked(),true);await (width===390?keep.tap():keep.click());assert.equal(await keep.isChecked(),false);
    }else{
     const ind=w.locator("#opt-ind");assert.equal(await ind.inputValue(),"2");await ind.selectOption("4");assert.equal(await ind.inputValue(),"4");
    }
    assert.equal(await save.count(),0);
    if(await h.isVisible()){await h.tap();await w.locator('aside[data-sheet="shut"]').waitFor();}
    if(slug==="css-minifier")await ready(p,".probe","OPTION_FIXED");
    else await p.waitForFunction(()=>{const o=document.querySelector('[data-kit-tool="css-formatter"] section.kw-out');return o?.getAttribute("aria-busy")==="false"&&[...o.querySelectorAll("textarea")].some(t=>t.value.includes("\n    color:"));});
    const bytes=await saveBytes(p,out,save);
    if(slug==="css-minifier")assert.doesNotMatch(bytes,/OPTION_FIXED/);else assert.match(bytes,/\n    color:/);
    assert.deepEqual(await cssOracle(browser,bytes),await cssOracle(browser,".probe { color:red; }"));
    return "option-only edits invalidate previous save";
   }finally{await p.close()}
  });
 }
});