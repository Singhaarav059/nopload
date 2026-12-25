import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";
import {execFileSync} from "node:child_process";
import {open,suite} from "../e2e/kit.mjs";
const baseline=process.env.QA_HTML_BASELINE==="1";
const fixtures=[
 {slug:"html-minifier",name:"words, pre and title untouched even options off",input:'<span>hello</span> <span>world</span><pre>a  b\n    c</pre><p title="a  b">z</p>',marker:"<span>hello",comments:false,css:false,js:false,bool:false,old:"spaces"},
 {slug:"html-minifier",name:"same preservation with defaults",input:'<span>hello</span> <span>world</span><pre>a  b\n    c</pre><p title="a  b">z</p>',marker:"<span>hello",old:"spaces"},
 {slug:"html-minifier",name:"raw textarea unchanged",input:"<textarea>line  one\n line two</textarea>",marker:"<textarea>",old:"textarea"},
 {slug:"html-minifier",name:"non-JS JSON and text/plain untouched",input:'<script type="application/json">{"x":"a  b"}</script><script type="text/plain">A // B  C</script>',marker:"type=\"application/json\"",old:"data"},
 {slug:"html-minifier",name:"fresh defaults leave inline code exact",input:'<script>globalThis.out=(function(){return/* note */1})()</script><style>.outer :hover { color:red; }</style>',marker:"globalThis.out",fresh:true,old:"default",runJS:true},
 {slug:"html-minifier",name:"unsupported legacy language and MIME whitespace exact",input:'<script language="vbscript">A // B  C</script><script type=" \t">A // B  C</script><script type="\u00a0text/javascript">A // B  C</script><script type=" module ">A // B  C</script>',marker:"language=\"vbscript\"",old:"rawall"},
 {slug:"html-minifier",name:"recognized legacy JavaScript and module are parsed",input:'<script language="javascript">globalThis.out=(function(){return/* note */1})()</script><script type="module">export const x = 1;</script>',marker:"type=\"module\"",old:"module",moduleCase:true},
 {slug:"html-minifier",name:"inline JS parser and JS literal comment preserved",input:'<script>globalThis.out=(function(){return/* note */1})()+":<!--literal-->"</script>',marker:"globalThis.out",old:"js",runJS:true},
 {slug:"html-minifier",name:"inline JS off keeps exact raw bytes",input:'<script>globalThis.out = "a  b";</script>',marker:"globalThis.out",js:false,old:"rawws"},
 {slug:"html-minifier",name:"inline CSS parser preserves descendant",input:"<style>.outer :hover { color:red; }</style>",marker:".outer",old:"css"},
 {slug:"html-minifier",name:"inline CSS disabled raw unchanged",input:"<style>.probe {  color: red; }</style>",marker:".probe",css:false,old:"rawws"},
 {slug:"html-minifier",name:"deliberate boolean shortening only real attr",input:'<input disabled="disabled" required="required" title=\' disabled="disabled" \'><p>ok</p>',marker:"<input disabled",bool:true,old:"bool"},
 {slug:"html-minifier",name:"boolean default off preserves attribute value",input:'<input disabled="disabled"><p>ok</p>',marker:"<input disabled",bool:false},
 {slug:"html-minifier",name:"ordinary comment removed but entity joining unsafe",input:'<div><!-- ordinary --><p>&am<!-- x -->p;</p></div>',marker:"<p>&am",old:"entity"},
 {slug:"html-minifier",name:"comments off preserves comment and text",input:'<div><!-- ordinary --><p>one  two</p></div>',marker:"<!-- ordinary -->",comments:false,old:"textws"},
 {slug:"html-minifier",name:"pre initial newline unaffected by retained comment",input:"<pre><!-- first -->\nline  two</pre>",marker:"<pre>",old:"textws"},
 {slug:"html-minifier",name:"unsupported template/importmap/external script preserved",input:'<template><script>globalThis.out = "a  b";</script></template><script type="importmap">{"imports":{"a":"b  c"}}</script><script src="">A // B  C</script>',marker:"type=\"importmap\"",old:"rawall"},
 {slug:"html-minifier",name:"attribute markup whitespace only",input:'<div   title="a>b"    data-x="a  b" >ok</div>',marker:"data-x=",old:"attrs"},
 {slug:"html-minifier",name:"unquoted attr slash separator retained",input:'<input value=abc /><p>ok</p>',marker:"value=abc"},
 {slug:"html-formatter",name:"no invented inline word space",input:"<span>Hello</span><span>world</span>",marker:"<span>",ind:"2",old:"formatinline"},
 {slug:"html-formatter",name:"quoted greater-than attribute intact",input:'<div title="a>b" data-x="a  b">x</div>',marker:"data-x=",ind:"4",old:"attrs"},
 {slug:"html-formatter",name:"pre, textarea and JSON raw exact",input:'<pre>a  b\n    c</pre><textarea>line  one\n line two</textarea><script type="application/json">{"x":"a  b"}</script>',marker:"<textarea>",ind:"tab",old:"rawall"},
 {slug:"html-formatter",name:"comment-looking script string not removed",input:'<script>globalThis.out="<!--literal-->"</script><div><!-- ordinary --><p>ok</p></div>',marker:"globalThis.out",comments:false,old:"jsliteral",runJS:true},
 {slug:"html-formatter",name:"attribute wrapping and indent option",input:'<div title="a>b" data-x="a  b" class="long-attribute-fixed-value"><p>ok</p></div>',marker:"long-attribute-fixed-value",ind:"4",old:"attrs"},
 {slug:"html-formatter",name:"explicit indentation mode permits layout whitespace",input:"<div><p>one</p><p>two</p></div>",marker:"<p>one</p>",ind:"4",layout:true},
 {slug:"html-minifier",name:"invalid inline JS rejects instead of misleading output",input:"<script>globalThis.out=;</script>",marker:"globalThis.out",invalid:true},
];
async function inspect(p,source){
 // Detached DOMParser never inserts output into active app; no execution of user HTML.
 return await p.evaluate(s=>{
  const d=new DOMParser().parseFromString(s,"text/html");
  const raw=Array.from(d.querySelectorAll("script,style,pre,textarea,template")).map(e=>[e.localName,e.getAttribute("type")??"",e.localName==="template"?e.innerHTML:e.textContent]);
  const attrs=Array.from(d.body.querySelectorAll("*")).map(e=>[e.localName,Object.fromEntries(Array.from(e.attributes).map(a=>[a.name,a.value]).sort(([a],[b])=>a.localeCompare(b)))]);
  // Exact child text of isolated DOM, including pre/textarea, raw script/style text omitted from visible fingerprint.
  const t=[];
  const walk=n=>{if(n.nodeType===3)t.push(n.nodeValue);else if(n.nodeType===1&&!["script","style","template"].includes(n.localName))Array.from(n.childNodes).forEach(walk)};
  Array.from(d.body.childNodes).forEach(walk);
  const scripts=Array.from(d.querySelectorAll("script")).map(e=>e.textContent);
  const css=Array.from(d.querySelectorAll("style")).map(e=>e.textContent);
  const inputs=Array.from(d.querySelectorAll("input")).map(e=>({disabled:e.disabled,required:e.required,value:e.value}));
  return {raw,attrs,text:t.join(""),scripts,css,inputs};
 },source);
}
function runFixtureJs(s){const c=vm.createContext({});new vm.Script(s).runInContext(c,{timeout:500});return c.out;}
async function cssSelectors(browser,arr){
 const p=await browser.newPage();try{return await p.evaluate(xs=>xs.map(x=>{const style=document.createElement("style");style.textContent=x;document.head.append(style);return Array.from(style.sheet.cssRules).map(r=>r.selectorText??r.cssText);}),arr)}finally{await p.close();}
}
await suite(async({browser,test,name})=>{
 for(const width of [390,1280])for(const f of fixtures){
   if(baseline&&(f.invalid||f.layout))continue;
   await test(width+" "+f.name,async()=>{
    const p=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390,acceptDownloads:true,locale:"en-US"});
    try{
     await open(p,"/en/"+f.slug);
     const w=p.locator('[data-kit-tool="'+f.slug+'"]'),input=w.locator("textarea:not([readonly])").first(),out=w.locator("section.kw-out");
     await p.waitForFunction(slug=>{const n=document.querySelector('[data-kit-tool="'+slug+'"] textarea:not([readonly])');return n&&Object.keys(n).some(k=>k.startsWith("__reactProps"))},f.slug);
     const sheet=w.locator(".tk-grab");if(await sheet.isVisible()){await sheet.tap();await w.locator('aside[data-sheet="open"]').waitFor();}
     const toggle=async(label,v)=>{const x=w.getByRole("checkbox",{name:label,exact:true});assert.equal(await x.count(),1);if(await x.isChecked()!==v)await(width===390?x.tap():x.click());assert.equal(await x.isChecked(),v);};
     if(f.slug==="html-minifier"){
      await toggle("Remove comments",f.comments??true);
      if(f.fresh){
       for(const label of ["Minify inline <style>","Minify inline <script>"])assert.equal(await w.getByRole("checkbox",{name:label,exact:true}).isChecked(),baseline);
      }else{
       await toggle("Minify inline <style>",f.css??true);
       await toggle("Minify inline <script>",f.js??true);
      }
      if(!baseline&&f.name==="boolean default off preserves attribute value")assert.equal(await w.getByRole("checkbox",{name:"Shorten boolean attributes (value selectors may change)",exact:true}).isChecked(),false);
      await toggle(baseline?'Shorten boolean attributes (disabled="disabled" → disabled)':'Shorten boolean attributes (value selectors may change)',f.bool??false);
     }else{
      await toggle("Keep comments",f.comments??true);
      const ind=w.locator("#opt-ind");await ind.selectOption(f.ind??"2");assert.equal(await ind.inputValue(),f.ind??"2");
      if(!baseline)await toggle("Indent between tags (may change visible whitespace)",!!f.layout);
     }
     if(await sheet.isVisible()&&await sheet.getAttribute("aria-expanded")==="true"){await sheet.tap();await w.locator('aside[data-sheet="shut"]').waitFor();}
     const save=out.getByRole("button",{name:"Save",exact:true});
     await input.fill(f.input);assert.equal(await input.inputValue(),f.input);
     if(f.invalid){await out.getByRole("alert").waitFor({state:"visible"});assert.equal(await save.count(),0);return "inline parser rejection and no export";}
     await p.waitForFunction(({slug,marker})=>{const o=document.querySelector('[data-kit-tool="'+slug+'"] section.kw-out');return o?.getAttribute("aria-busy")==="false"&&[...o.querySelectorAll("textarea")].some(t=>t.value.includes(marker));},{slug:f.slug,marker:f.marker});
     const [dl]=await Promise.all([p.waitForEvent("download"),width===390?save.tap():save.click()]);
     assert.equal(dl.suggestedFilename(),f.slug==="html-minifier"?"index.min.html":"index.html");
     const bytes=await readFile(await dl.path(),"utf8");assert.equal(bytes,await out.locator("textarea").inputValue());
     const before=await inspect(p,f.input),after=await inspect(p,bytes);
     if(baseline&&f.old){
      switch(f.old){
       case "spaces":assert.notEqual(after.text,before.text);assert.notDeepEqual(after.attrs,before.attrs);break;
       case "textarea":case "data":case "rawall":assert.notDeepEqual(after.raw,before.raw);break;
       case "default":assert.throws(()=>runFixtureJs(after.scripts[0]),/return1/);assert.notDeepEqual(await cssSelectors(browser,after.css),await cssSelectors(browser,before.css));break;
       case "module":assert.throws(()=>runFixtureJs(after.scripts[0]),/return1/);break;
       case "js":assert.throws(()=>runFixtureJs(after.scripts[0]),/return1/);break;
       case "rawws":assert.notDeepEqual(after.raw,before.raw);break;
       case "css":assert.notDeepEqual(await cssSelectors(browser,after.css),await cssSelectors(browser,before.css));break;
       case "bool":assert.notEqual(after.attrs[0][1].title,before.attrs[0][1].title);break;
       case "entity":assert.equal(after.text,"&");assert.equal(before.text,"&amp;");break;
       case "textws":case "formatinline":assert.notEqual(after.text,before.text);break;
       case "attrs":assert.notDeepEqual(after.attrs,before.attrs);break;
       case "jsliteral":assert.notDeepEqual(after.scripts,before.scripts);break;
      }
     } else {
      if(f.layout){assert.equal(after.text.replace(/[\t\n\r\f ]+/g,""),before.text.replace(/[\t\n\r\f ]+/g,""));assert.match(bytes,/\n    <p>/);}else assert.equal(after.text,before.text);
      if(f.bool){assert.deepEqual(after.inputs,before.inputs);assert.equal(after.attrs[0][1].disabled,"");assert.equal(after.attrs[0][1].required,"");assert.equal(after.attrs[0][1].title,before.attrs[0][1].title);}
      else assert.deepEqual(after.attrs,before.attrs);
      if(f.runJS)assert.equal(runFixtureJs(after.scripts[0]),runFixtureJs(before.scripts[0]));
      if(f.fresh){assert.deepEqual(after.raw,before.raw);assert.equal(bytes,f.input);}
      if(f.moduleCase){
       assert.equal(runFixtureJs(after.scripts[0]),runFixtureJs(before.scripts[0]));
       execFileSync(process.execPath,["--input-type=module","--check"],{input:after.scripts[1],encoding:"utf8"});
       assert.equal(after.scripts[1],"export const x=1;");
      }
      const inlineJS=f.slug==="html-minifier"&&(f.runJS||f.moduleCase);
      const inlineCSS=f.slug==="html-minifier"&&f.old==="css";
      if(inlineCSS)assert.deepEqual(await cssSelectors(browser,after.css),await cssSelectors(browser,before.css));
      if(!inlineJS&&!inlineCSS)assert.deepEqual(after.raw,before.raw);
      if(f.name.includes("entity joining")){assert(!bytes.includes("<!-- ordinary -->"));assert(bytes.includes("<!-- x -->"));}
      if(f.name.includes("comments off preserves"))assert(bytes.includes("<!-- ordinary -->"));
      if(f.name.includes("script string")){assert(!bytes.includes("<!-- ordinary -->"));assert(bytes.includes("<!--literal-->"));}
      if(f.name==="attribute markup whitespace only"&&!baseline){assert(!bytes.includes("<div   "));assert(bytes.includes('data-x="a  b"'));}
     }
     console.log("HTML_NATIVE",name,width,f.name,Buffer.byteLength(bytes),baseline?"baseline":"candidate");
     return "native HTML bytes reopened and independent inert DOM semantics inspected";
    }finally{await p.close()}
   });
 }
 if(!baseline)for(const width of [390,1280])for(const slug of ["html-minifier","html-formatter"]){
  async function setup(hold){
   const p=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390,acceptDownloads:true,locale:"en-US"});
   if(hold)await p.addInitScript(()=>{
    const Native=window.Worker;window.__holdNextHtml=false;window.__heldHtml=false;window.__terminatedHtml=false;
    window.Worker=class extends Native{
     postMessage(data,...args){if(data?.job==="htmlfmt"&&window.__holdNextHtml){this.__proofHeld=true;window.__holdNextHtml=false;window.__heldHtml=true;return;}return super.postMessage(data,...args);}
     terminate(){if(this.__proofHeld)window.__terminatedHtml=true;return super.terminate();}
    };
   });
   await open(p,"/en/"+slug);
   const w=p.locator('[data-kit-tool="'+slug+'"]'),input=w.locator("textarea:not([readonly])").first(),out=w.locator("section.kw-out"),save=out.getByRole("button",{name:"Save",exact:true});
   await p.waitForFunction(slug=>{const n=document.querySelector('[data-kit-tool="'+slug+'"] textarea:not([readonly])');return n&&Object.keys(n).some(k=>k.startsWith("__reactProps"))},slug);
   return {p,w,input,out,save};
  }
  const ready=async(p,marker,absent="")=>p.waitForFunction(({slug,marker,absent})=>{const o=document.querySelector('[data-kit-tool="'+slug+'"] section.kw-out');return o?.getAttribute("aria-busy")==="false"&&[...o.querySelectorAll("textarea")].some(t=>t.value.includes(marker)&&(!absent||!t.value.includes(absent)));},{slug,marker,absent});
  async function saved(p,out,save){
   const [dl]=await Promise.all([p.waitForEvent("download"),width===390?save.tap():save.click()]);
   assert.equal(dl.suggestedFilename(),slug==="html-minifier"?"index.min.html":"index.html");const actual=await readFile(await dl.path(),"utf8");
   assert.equal(actual,await out.locator("textarea").inputValue());return actual;
  }
  await test(width+" "+slug+" latest input only",async()=>{
   const {p,input,out,save}=await setup(false);try{
    await input.fill('<div title="FIRST_FIXED">one</div>');await ready(p,"FIRST_FIXED");await save.waitFor();
    await input.fill('<div title="SECOND_FIXED">two</div>');assert.equal(await save.count(),0);
    await input.fill('<div title="INVALID_FIXED');await out.getByRole("alert").waitFor();assert.equal(await save.count(),0);
    const latest='<div title="LAST_FIXED" class="some-fixed">three</div>';
    await input.fill(latest);await ready(p,"LAST_FIXED","SECOND_FIXED");
    const bytes=await saved(p,out,save);assert.doesNotMatch(bytes,/FIRST_FIXED|SECOND_FIXED|INVALID_FIXED/);assert.deepEqual(await inspect(p,bytes),await inspect(p,latest));
    return "latest input only, invalid blocked and actual export independently parsed";
   }finally{await p.close()}
  });
  await test(width+" "+slug+" real held worker cancellation and recovery",async()=>{
   const {p,w,input,out,save}=await setup(true);try{
    await input.fill('<div title="BEFORE_FIXED">one</div>');await ready(p,"BEFORE_FIXED");await save.waitFor();
    await p.evaluate(()=>{window.__holdNextHtml=true});
    await input.fill('<div title="HELD_FIXED">two</div>');await p.waitForFunction(()=>window.__heldHtml===true);
    const stop=w.locator("[data-kit-stop]");await stop.waitFor({state:"visible"});assert.equal(await save.count(),0);
    await(width===390?stop.tap():stop.click());await p.waitForFunction(()=>window.__terminatedHtml===true);
    await p.waitForFunction(slug=>document.querySelector('[data-kit-tool="'+slug+'"] section.kw-out')?.getAttribute("aria-busy")==="false",slug);
    assert.equal(await save.count(),0);assert.equal(await out.getByRole("alert").count(),0);
    const latest='<div title="RECOVERY_FIXED" class="some-fixed">three</div>';
    await input.fill(latest);await ready(p,"RECOVERY_FIXED","HELD_FIXED");
    const bytes=await saved(p,out,save);assert.doesNotMatch(bytes,/BEFORE_FIXED|HELD_FIXED/);assert.deepEqual(await inspect(p,bytes),await inspect(p,latest));
    return "real worker terminated, no stale export or abort error, recovered native output";
   }finally{await p.close()}
  });
  await test(width+" "+slug+" option-only change invalidates previous save",async()=>{
   const {p,w,input,out,save}=await setup(false);try{
    const src=slug==="html-minifier"?"<style>.outer :hover { color:red; }</style><div>OPTION_FIXED</div>":'<div title="OPTION_FIXED" class="class-fixed">one</div>';
    await input.fill(src);await ready(p,"OPTION_FIXED");await save.waitFor();
    const first=await out.locator("textarea").inputValue();
    const h=w.locator(".tk-grab");if(await h.isVisible()&&await h.getAttribute("aria-expanded")!=="true"){await h.tap();await w.locator('aside[data-sheet="open"]').waitFor();}
    if(slug==="html-minifier"){
     const el=w.getByRole("checkbox",{name:"Minify inline <style>",exact:true});assert.equal(await el.isChecked(),false);await(width===390?el.tap():el.click());assert.equal(await el.isChecked(),true);
    }else{
     const ind=w.locator("#opt-ind");assert.equal(await ind.inputValue(),"2");await ind.selectOption("4");assert.equal(await ind.inputValue(),"4");
    }
    assert.equal(await save.count(),0);
    if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true"){await h.tap();await w.locator('aside[data-sheet="shut"]').waitFor();}
    await p.waitForFunction(({slug,first})=>{const o=document.querySelector('[data-kit-tool="'+slug+'"] section.kw-out');return o?.getAttribute("aria-busy")==="false"&&[...o.querySelectorAll("textarea")].some(t=>t.value!==first&&t.value.includes("OPTION_FIXED"));},{slug,first});
    const bytes=await saved(p,out,save);assert.notEqual(bytes,first);
    if(slug==="html-minifier"){assert.match(bytes,/\.outer :hover\{color:red\}/);assert.deepEqual(await cssSelectors(browser,(await inspect(p,bytes)).css),await cssSelectors(browser,(await inspect(p,src)).css));}
    else assert.deepEqual(await inspect(p,bytes),await inspect(p,src));
    return "option-only changes invalidate previous save";
   }finally{await p.close()}
  });
 }
});