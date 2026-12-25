import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {loadAll} from "js-yaml";
import {parseAllDocuments,isMap,isScalar} from "yaml";
import {open,suite} from "../e2e/kit.mjs";
const baseline=process.env.QA_YAML_BASELINE==="1";
const fixtures=[
 {name:"normal",src:"project:   QA_FIXED\nowner: {country: IN, since: 2026}\n",marker:"QA_FIXED",out:"project: QA_FIXED\nowner: { country: IN, since: 2026 }\n"},
 {name:"large exact integer and decimal",src:"id:   9007199254740993\nprecision: 1.234567890123456789\n",marker:"precision:",out:"id: 9007199254740993\nprecision: 1.234567890123456789\n",old:"id: 9007199254740992\nprecision: 1.2345678901234567\n"},
 {name:"ordinary sort",src:"z:    3\na: {d: 4, c: 2}\nb: 1\n",marker:"z: 3",sort:true,out:"a: { c: 2, d: 4 }\nb: 1\nz: 3\n",old:"a:\n  c: 2\n  d: 4\nb: 1\nz: 3\n"},
 {name:"sort off",src:"z:   2\na: 1\n",marker:"z: 2",out:"z: 2\na: 1\n"},
 {name:"precision sort fallback",src:"z: 1.234567890123456789\na:   1\n",marker:"z: ",sort:true,out:"z: 1.234567890123456789\na: 1\n",kept:true,skipped:true,old:"a: 1\nz: 1.2345678901234567\n"},
 {name:"anchor aliases",src:"defaults: &base {x: 1}\nuse: *base\n",marker:"use:",out:"defaults: &base { x: 1 }\nuse: *base\n",old:'defaults: "&base {x: 1}"\nuse: "*base"\n'},
 {name:"sort cannot move alias before anchor",src:"z: &base {x: 1}\na: *base\n",marker:"base",sort:true,out:"z: &base { x: 1 }\na: *base\n",skipped:true,old:'a: "*base"\nz: "&base {x: 1}"\n'},
 {name:"heading and inline comments",src:"# title\nz:   2 # note\n# next\na: 3\n",marker:"z: 2",sort:true,out:"# title\nz: 2 # note\n# next\na: 3\n",skipped:true,old:"a: 3\nz: 2\n"},
 {name:"multiple document markers retained",src:"---\na: 1\n---\nb: 2\n",marker:"b: 2",out:"---\na: 1\n---\nb: 2\n"},
 {name:"optional first marker off",src:"---\na: 1\n---\nb: 2\n",marker:"b: 2",start:false,out:"a: 1\n---\nb: 2\n",old:"a: 1\nb: 2\n"},
 {name:"empty first document",src:"---\n---\nb: 2\n",marker:"b: 2",start:false,out:"---\n---\nb: 2\n",kept:true,old:"b: 2\n"},
 {name:"block scalar keep final line breaks",src:"msg: |+\n  hello\n\n\n",marker:"msg:",out:"msg: |+\n  hello\n\n\n",old:"msg: |\n    hello\n"},
 {name:"prototype literal key",src:"__proto__: {x: 1}\na: 2\n",marker:"a: 2",out:"__proto__: { x: 1 }\na: 2\n",old:"a: 2\n"},
 {name:"explicit string tag",src:"thing: !!str true\n",marker:"thing:",out:"thing: !!str true\n",old:'thing: "!!str true"\n'},
 {name:"unknown tag kept",src:"x:  !foo bar\n",marker:"!foo",out:"x:  !foo bar\n",kept:true},
 {name:"YAML 1.1 directive",src:"%YAML 1.1\n---\nx:  yes\n",marker:"x:",start:false,out:"%YAML 1.1\n---\nx: yes\n",kept:true},
 {name:"quoted string escapes",src:'x: "a  b\\"c"\n',marker:"a  b",out:'x: \'a  b"c\'\n'},
 {name:"duplicate mapping rejected",src:"a: 1\na: 2\n",marker:"a: 2",invalid:true,old:"a: 2\n"},
 {name:"bad indentation rejected",src:"a: 1\n  stray: 2\n",marker:"a: 1",invalid:true,old:"a: 1\n"},
 {name:"unfinished quoted flow rejected",src:'a: ["unterminated]',invalid:true},
 {name:"undefined alias rejected",src:"a: *missing\n",invalid:true},
];
async function mount(browser,width,hold=false){
 const p=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390,acceptDownloads:true,locale:"en-US"});
 if(hold)await p.addInitScript(()=>{const Native=window.Worker;window.__holdYaml=false;window.__heldYaml=false;window.__terminatedYaml=false;window.Worker=class extends Native{
  postMessage(data,...args){if(data?.job==="yamlfmt"&&window.__holdYaml){this.__proofHeld=true;window.__holdYaml=false;window.__heldYaml=true;return;}return super.postMessage(data,...args);}
  terminate(){if(this.__proofHeld)window.__terminatedYaml=true;return super.terminate();}
 }});
 await open(p,"/en/yaml-formatter");const w=p.locator('[data-kit-tool="yaml-formatter"]'),input=w.locator("textarea:not([readonly])").first(),out=w.locator("section.kw-out");
 await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool="yaml-formatter"] textarea:not([readonly])');return n&&Object.keys(n).some(k=>k.startsWith("__reactProps"));});
 const save=out.getByRole("button",{name:"Save",exact:true}),sheet=w.locator(".tk-grab");
 const settings=async(on)=>{if(await sheet.isVisible()&&(await sheet.getAttribute("aria-expanded")==="true")!==on){await sheet.tap();await w.locator('aside[data-sheet="'+(on?"open":"shut")+'"]').waitFor();}};
 const toggle=async(label,v)=>{const el=w.getByRole("checkbox",{name:label,exact:true});assert.equal(await el.count(),1);if(await el.isChecked()!==v)await(width===390?el.tap():el.click());assert.equal(await el.isChecked(),v);};
 const ready=marker=>p.waitForFunction(m=>{const o=document.querySelector('[data-kit-tool="yaml-formatter"] section.kw-out');return o?.getAttribute("aria-busy")==="false"&&[...o.querySelectorAll("textarea")].some(t=>t.value.includes(m));},marker);
 const download=async()=>{const [dl]=await Promise.all([p.waitForEvent("download"),width===390?save.tap():save.click()]);assert.equal(dl.suggestedFilename(),"config.yaml");const bytes=await readFile(await dl.path(),"utf8");assert.equal(bytes,await out.locator("textarea").inputValue());return bytes;};
 return {p,w,input,out,save,settings,toggle,ready,download};
}
const startLabel=baseline?"Keep --- between documents":"Keep optional first document marker (---)";
await suite(async({browser,test,name})=>{
 for(const width of [390,1280])for(const f of fixtures){
  if(baseline&&f.old===undefined)continue; // Known unsafe malformed quote not mounted on baseline.
  await test(width+" "+f.name,async()=>{
   const c=await mount(browser,width);const {p,input,out,save}=c;
   try{
    await c.settings(true);await c.toggle("Sort keys A to Z",!!f.sort);await c.toggle(startLabel,f.start??true);await c.settings(false);
    await input.fill(f.src);assert.equal(await input.inputValue(),f.src);
    if(!baseline&&f.invalid){await out.getByRole("alert").waitFor({state:"visible"});assert.equal(await save.count(),0);return "strict invalid YAML, no export";}
    await c.ready(f.marker);
    const bytes=await c.download();assert.equal(bytes,baseline?f.old:f.out);
    if(!baseline){
     assert.equal(await out.getByText("Some YAML spacing or markers were kept to preserve content.",{exact:false}).count()>0,!!f.kept);
     assert.equal(await out.getByText("Some keys were not sorted to preserve YAML content.",{exact:false}).count()>0,!!f.skipped);
     if(f.name==="unknown tag kept"){
      // js-yaml has no fixture-specific tag resolver. Both original and
      // downloaded content must be rejected for the same unresolved tag,
      // while yaml's AST must preserve the tag and scalar without parse errors.
      assert.equal(bytes,f.src);
      const unknown=e=>e?.name==="YAMLException"&&e.reason==="unknown tag !<!foo>";
      assert.throws(()=>loadAll(f.src),unknown);
      assert.throws(()=>loadAll(bytes),unknown);
      const tagged=markup=>{
       const ds=parseAllDocuments(markup,{intAsBigInt:true,uniqueKeys:true,strict:true});
       assert.equal(ds.length,1);assert.equal(ds[0].errors.length,0);
       assert.deepEqual(ds[0].warnings.map(w=>w.code),["TAG_RESOLVE_FAILED"]);
       const m=ds[0].contents;assert(isMap(m));assert.equal(m.items.length,1);
       const pair=m.items[0];assert(isScalar(pair.key));assert(isScalar(pair.value));
       return [pair.key.value,pair.value.tag,pair.value.value];
      };
      assert.deepEqual(tagged(f.src),["x","!foo","bar"]);
      assert.deepEqual(tagged(bytes),["x","!foo","bar"]);
     }else if(!["large exact integer and decimal","precision sort fallback","YAML 1.1 directive"].includes(f.name))assert.deepEqual(loadAll(bytes),loadAll(f.src));
     const docs=parseAllDocuments(bytes,{intAsBigInt:true,uniqueKeys:true,strict:true});
     assert.equal(docs.flatMap(d=>d.errors).length,0);
     assert.equal(docs.length,parseAllDocuments(f.src).length);
    }
    console.log("YAML_NATIVE",name,width,f.name,Buffer.byteLength(bytes),baseline?"baseline":"candidate");
    return "native YAML bytes and independent parse checked";
   }finally{await p.close();}
  });
 }
 if(!baseline)for(const width of [390,1280]){
  await test(width+" YAML latest and rejected input",async()=>{
   const c=await mount(browser,width);try{
    await c.input.fill("first: FIRST_FIXED");await c.ready("FIRST_FIXED");await c.save.waitFor();
    await c.input.fill("second: SECOND_FIXED");assert.equal(await c.save.count(),0);
    await c.input.fill('broken: ["INVALID_FIXED');await c.out.getByRole("alert").waitFor();assert.equal(await c.save.count(),0);
    await c.input.fill("last:   LAST_FIXED");await c.ready("LAST_FIXED");assert.equal(await c.download(),"last: LAST_FIXED\n");
   }finally{await c.p.close();}
  });
  await test(width+" YAML held worker cancelled and recovered",async()=>{
   const c=await mount(browser,width,true);try{
    await c.input.fill("before: BEFORE_FIXED");await c.ready("BEFORE_FIXED");await c.save.waitFor();
    await c.p.evaluate(()=>{window.__holdYaml=true});await c.input.fill("held: HELD_FIXED");await c.p.waitForFunction(()=>window.__heldYaml===true);
    const stop=c.w.locator("[data-kit-stop]");await stop.waitFor({state:"visible"});assert.equal(await c.save.count(),0);
    await(width===390?stop.tap():stop.click());await c.p.waitForFunction(()=>window.__terminatedYaml===true);
    await c.p.waitForFunction(()=>document.querySelector('[data-kit-tool="yaml-formatter"] section.kw-out')?.getAttribute("aria-busy")==="false");assert.equal(await c.save.count(),0);assert.equal(await c.out.getByRole("alert").count(),0);
    await c.input.fill("recovery: RECOVERY_FIXED");await c.ready("RECOVERY_FIXED");assert.equal(await c.download(),"recovery: RECOVERY_FIXED\n");
   }finally{await c.p.close();}
  });
  await test(width+" YAML option-only stale save and new sort",async()=>{
   const c=await mount(browser,width);try{
    await c.input.fill("z: OPTION_FIXED\na: 1");await c.ready("OPTION_FIXED");await c.save.waitFor();assert.equal(await c.out.locator("textarea").inputValue(),"z: OPTION_FIXED\na: 1\n");
    await c.settings(true);await c.toggle("Sort keys A to Z",true);assert.equal(await c.save.count(),0);await c.settings(false);
    await c.p.waitForFunction(()=>{const o=document.querySelector('[data-kit-tool="yaml-formatter"] section.kw-out');return o?.getAttribute("aria-busy")==="false"&&[...o.querySelectorAll("textarea")].some(t=>t.value==="a: 1\nz: OPTION_FIXED\n");});
    assert.equal(await c.download(),"a: 1\nz: OPTION_FIXED\n");
   }finally{await c.p.close();}
  });
 }
});
