import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {open,suite} from "../e2e/kit.mjs";
const baseline=process.env.QA_HTML_BASELINE==="1";
const source="<!doctype html><html  lang=\"en\" data-root=\"TREE_FIXED\"><head data-head=\"head-fixed\"><title>Head  title</title><meta name=\"description\" content=\"a  b\"><template id=\"template-fixed\"><section><span>A</span> <span>B</span></section></template></head><body data-body=\"body-fixed\"><article><span>One</span> <em>two</em><div><b>nested</b></div></article></body></html>";
const oldBytes={
 "html-minifier": "<!doctype html><html lang=\"en\" data-root=\"TREE_FIXED\"><head data-head=\"head-fixed\"><title>Head title</title><meta name=\"description\" content=\"a b\"><template id=\"template-fixed\"><section><span>A</span><span>B</span></section></template></head><body data-body=\"body-fixed\"><article><span>One</span><em>two</em><div><b>nested</b></div></article></body></html>",
 "html-formatter": "<!doctype html>\n<html  lang=\"en\" data-root=\"TREE_FIXED\">\n  <head data-head=\"head-fixed\">\n    <title>\n      Head  title\n    </title>\n    <meta name=\"description\" content=\"a  b\">\n    <template id=\"template-fixed\">\n      <section>\n        <span>\n        A\n        </span>\n        <span>\n        B\n        </span>\n      </section>\n    </template>\n  </head>\n  <body data-body=\"body-fixed\">\n    <article>\n      <span>\n      One\n      </span>\n      <em>\n      two\n      </em>\n      <div>\n        <b>\n        nested\n        </b>\n      </div>\n    </article>\n  </body>\n</html>"
};
const newBytes={
 "html-minifier": "<!doctype html><html lang=\"en\" data-root=\"TREE_FIXED\"><head data-head=\"head-fixed\"><title>Head  title</title><meta name=\"description\" content=\"a  b\"><template id=\"template-fixed\"><section><span>A</span> <span>B</span></section></template></head><body data-body=\"body-fixed\"><article><span>One</span> <em>two</em><div><b>nested</b></div></article></body></html>",
 "html-formatter": "<!doctype html><html\n  lang=\"en\"\n  data-root=\"TREE_FIXED\"><head data-head=\"head-fixed\"><title>Head  title</title><meta\n      name=\"description\"\n      content=\"a  b\"><template id=\"template-fixed\"><section><span>A</span> <span>B</span></section></template></head><body data-body=\"body-fixed\"><article><span>One</span> <em>two</em><div><b>nested</b></div></article></body></html>"
};

// Independent full-document DOM fingerprint; exact node hierarchy, namespace,
// doctype, attribute values, text node spacing, and template DocumentFragment.
// This fixed fixture has no network resources, no scripts and no user content.
const NS="http://www.w3.org/1999/xhtml";
const text=t=>["text",t];
const el=(tag,attrs={},children=[])=>["element",NS,tag,Object.entries(attrs).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>["",k,v]),children];
const expected=["document",[
 ["doctype","html","",""],
 el("html",{"data-root":"TREE_FIXED",lang:"en"},[
  el("head",{"data-head":"head-fixed"},[
   el("title",{},[text("Head  title")]),
   el("meta",{name:"description",content:"a  b"}),
   el("template",{id:"template-fixed"},[
    ["fragment",[el("section",{},[el("span",{},[text("A")]),text(" "),el("span",{},[text("B")])])]]
   ])
  ]),
  el("body",{"data-body":"body-fixed"},[
   el("article",{},[el("span",{},[text("One")]),text(" "),el("em",{},[text("two")]),el("div",{},[el("b",{},[text("nested")])])])
  ])
 ])
]];
async function inspect(p,markup){
 return p.evaluate(s=>{
  const d=new DOMParser().parseFromString(s,"text/html");
  function walk(n){
   if(n.nodeType===9)return ["document",Array.from(n.childNodes,walk)];
   if(n.nodeType===10)return ["doctype",n.name,n.publicId,n.systemId];
   if(n.nodeType===11)return ["fragment",Array.from(n.childNodes,walk)];
   if(n.nodeType===3)return ["text",n.nodeValue];
   if(n.nodeType===8)return ["comment",n.nodeValue];
   if(n.nodeType===1){
    const attrs=Array.from(n.attributes,a=>[a.namespaceURI??"",a.name,a.value]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:a[1]<b[1]?-1:a[1]>b[1]?1:0);
    return ["element",n.namespaceURI,n.localName,attrs,n.localName==="template"?[walk(n.content)]:Array.from(n.childNodes,walk)];
   }
   throw new Error("Unexpected fixture DOM node "+n.nodeType);
  }
  return {tree:walk(d),title:d.title,rawTitle:d.querySelector("title")?.textContent,meta:d.querySelector('meta[name="description"]')?.getAttribute("content"),body:d.body.textContent,template:d.querySelector("template")?.content.textContent};
 },markup);
}
await suite(async({browser,test,name})=>{
 for(const width of [390,1280])for(const slug of ["html-minifier","html-formatter"])await test(width+" "+slug+" strict full document tree and whitespace",async()=>{
  const p=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390,acceptDownloads:true,locale:"en-US"});
  try{
   await open(p,"/en/"+slug);
   const w=p.locator('[data-kit-tool="'+slug+'"]'),input=w.locator("textarea:not([readonly])").first(),out=w.locator("section.kw-out"),save=out.getByRole("button",{name:"Save",exact:true});
   await p.waitForFunction(slug=>{const n=document.querySelector('[data-kit-tool="'+slug+'"] textarea:not([readonly])');return n&&Object.keys(n).some(k=>k.startsWith("__reactProps"))},slug);
   const sheet=w.locator(".tk-grab");if(await sheet.isVisible()&&await sheet.getAttribute("aria-expanded")!=="true"){await sheet.tap();await w.locator('aside[data-sheet="open"]').waitFor();}
   // Fresh defaults only; no deliberate whitespace/boolean/code transformation.
   if(slug==="html-minifier"){
    assert.equal(await w.getByRole("checkbox",{name:"Remove comments",exact:true}).isChecked(),true);
    for(const label of ["Minify inline <style>","Minify inline <script>",baseline?'Shorten boolean attributes (disabled="disabled" → disabled)':'Shorten boolean attributes (value selectors may change)'])assert.equal(await w.getByRole("checkbox",{name:label,exact:true}).isChecked(),baseline);
   }else{
    assert.equal(await w.locator("#opt-ind").inputValue(),"2");
    assert.equal(await w.getByRole("checkbox",{name:"Keep comments",exact:true}).isChecked(),true);
    if(!baseline)assert.equal(await w.getByRole("checkbox",{name:"Indent between tags (may change visible whitespace)",exact:true}).isChecked(),false);
   }
   if(await sheet.isVisible()&&await sheet.getAttribute("aria-expanded")==="true"){await sheet.tap();await w.locator('aside[data-sheet="shut"]').waitFor();}
   const original=await inspect(p,source);
   assert.deepEqual(original.tree,expected);assert.equal(original.rawTitle,"Head  title");assert.equal(original.meta,"a  b");assert.equal(original.body,"One twonested");assert.equal(original.template,"A B");
   await input.fill(source);assert.equal(await input.inputValue(),source);
   // TREE_FIXED is absent in both built-in samples and actual baseline output of either sample.
   await p.waitForFunction(slug=>{const o=document.querySelector('[data-kit-tool="'+slug+'"] section.kw-out');return o?.getAttribute("aria-busy")==="false"&&[...o.querySelectorAll("textarea")].some(t=>t.value.includes('data-root="TREE_FIXED"'));},slug);
   const [dl]=await Promise.all([p.waitForEvent("download"),width===390?save.tap():save.click()]);
   assert.equal(dl.suggestedFilename(),slug==="html-minifier"?"index.min.html":"index.html");
   const bytes=await readFile(await dl.path(),"utf8");assert.equal(bytes,await out.locator("textarea").inputValue());
   assert.equal(bytes,(baseline?oldBytes:newBytes)[slug]);
   const reopened=await inspect(p,bytes);
   if(baseline){
    assert.notDeepEqual(reopened.tree,expected);
    if(slug==="html-minifier"){assert.equal(reopened.rawTitle,"Head title");assert.equal(reopened.meta,"a b");assert.equal(reopened.body,"Onetwonested");assert.equal(reopened.template,"AB");}
    else{assert.notEqual(reopened.rawTitle,"Head  title");assert.notEqual(reopened.body,"One twonested");assert.notEqual(reopened.template,"A B");}
   }else{
    assert.deepEqual(reopened,original);
    assert.deepEqual(reopened.tree,expected);
    assert.notEqual(bytes,source); // meaningful safe structural formatting, not a no-op
   }
   console.log("HTML_FULL_TREE_NATIVE",name,width,slug,Buffer.byteLength(bytes),baseline?"baseline":"candidate");
   return "real HTML download; exact full-document DOM tree and text independently inspected";
  }finally{await p.close();}
 });
});
