import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {open,suite} from "../e2e/kit.mjs";
const old=process.env.QA_CODE_BASELINE==="1";
const common="A€😀";
const cases=[
 {s:"ascii-converter",k:"dir",v:"dec",in:"65 8364 128512",expected:common},
 {s:"ascii-converter",k:"dir",v:"enc",in:common,expected:"65 8364 128512"},
 {s:"ascii-converter",k:"dir",v:"dec",in:"65 1114112 -66",before:"A\u{10ffff}B",error:"Bad range: 1114112"},
 {s:"ascii-converter",k:"dir",v:"dec",in:"-66",before:"B",error:"Bad range: -66"},
 {s:"ascii-converter",k:"dir",v:"dec",in:"0,65;128512",expected:"\u0000A😀"},
 {s:"octal-converter",k:"dir",v:"dec",in:"101 342 202 254 360 237 230 200",expected:common},
 {s:"octal-converter",k:"dir",v:"enc",in:common,expected:"101 342 202 254 360 237 230 200"},
 {s:"octal-converter",k:"dir",v:"dec",in:"101 400 8 102",before:"A\u0000B",error:"Bad range: 400"},
 {s:"octal-converter",k:"dir",v:"dec",in:"101 8 102",before:"AB",error:"Bad range: 8"},
 {s:"octal-converter",k:"dir",v:"dec",in:"101,342;202 254 360 237 230 200",expected:common},
 {s:"code-point-converter",k:"dir",v:"dec",in:"U+0041 U+20AC U+1F600",expected:common},
 {s:"code-point-converter",k:"dir",v:"enc",in:common,expected:"U+0041 U+20AC U+1F600"},
 {s:"code-point-converter",k:"dir",v:"dec",in:"U+0041 U+110000 U+0042",before:"A\u{10ffff}B",error:"Bad range: U+110000"},
 {s:"code-point-converter",k:"dir",v:"dec",in:"U+D800",before:"\uD800",error:"Bad range: U+D800"},
 {s:"code-point-converter",k:"dir",v:"dec",in:"U+0000,0x0041;U+1F600",expected:"\u0000A😀"},
 {s:"unicode-converter",k:"fmt",v:"dec",in:"\\u0041\\u20AC\\uD83D\\uDE00",expected:common},
 {s:"unicode-converter",k:"fmt",v:"json",in:common,expected:"A\\u20AC\\uD83D\\uDE00"},
 {s:"unicode-converter",k:"fmt",v:"dec",in:"A\\u0000B",expected:"A\u0000B",oldError:true},
 {s:"unicode-converter",k:"fmt",v:"dec",in:"\\U00110000",error:"Bad range: \\U00110000",oldError:true},
 {s:"unicode-converter",k:"fmt",v:"dec",in:"\\uD83D",before:"\uD83D",error:"Bad range: \\uD83D"}
,
 // Unified route also exercises each patched dispatch, not only the alias pages.
 {s:"text-code-converter",code:"dec",v:"dec",in:"65 8364 128512",expected:common},
 {s:"text-code-converter",code:"octal",v:"dec",in:"101 342 202 254 360 237 230 200",expected:common},
 {s:"text-code-converter",code:"cp",v:"dec",in:"U+0041 U+20AC U+1F600",expected:common},
 {s:"text-code-converter",code:"esc",v:"dec",in:"A\\u0000B",expected:"A\u0000B",oldError:true},
 {s:"text-code-converter",code:"dec",v:"dec",target:"octal",in:"65 8364 128512",expected:"101 342 202 254 360 237 230 200"}
];
const formats={"ascii-converter":"dec","octal-converter":"octal","code-point-converter":"cp","unicode-converter":"esc"};
async function mounted(p,q){
 await open(p,"/en/"+q.s);
 const w=p.locator('[data-kit-tool="'+q.s+'"]');
 await p.waitForFunction(s=>{const root=document.querySelector('[data-kit-tool="'+s+'"]');return ["from","to"].every(k=>{const n=root?.querySelector("select#opt-"+k);return n&&Object.keys(n).some(k=>k.startsWith("__reactProps"));});},q.s,{timeout:10000});
 const code=q.code??formats[q.s];
 const from=w.locator("select#opt-from"),to=w.locator("select#opt-to");
 for(const el of [from,to]) {
  assert.equal(await el.count(),1,"exact converter selector required");
  const vals=await el.locator("option").evaluateAll(xs=>xs.map(x=>x.value));
  assert(vals.includes("text")&&vals.includes(code),"missing converter values: "+vals.join(","));
 }
 const decode=q.v==="dec", f=decode?code:"text", target=q.target??(decode?"text":code);
 await from.selectOption(f,{timeout:5000});await to.selectOption(target,{timeout:5000});
 assert.equal(await from.inputValue(),f);assert.equal(await to.inputValue(),target);
 if(q.v==="json"){
  const h=w.locator(".tk-grab");
  if(await h.isVisible()){if(await h.getAttribute("aria-expanded")!=="true")await h.tap();await w.locator('aside[data-sheet="open"]').waitFor();}
  const format=w.locator("select#opt-efmt");await format.selectOption("json",{timeout:5000});assert.equal(await format.inputValue(),"json");
  if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true"){await h.tap();await w.locator('aside[data-sheet="shut"]').waitFor();}
 }
 return w;
}
const context=(width)=>({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390,locale:"en-US"});
await suite(async({browser,test})=>{
 // Correct aliases all expose the same real converter bar. Fail immediately if
 // source mapping or mounted controls disagree, before running the byte matrix.
 for(const width of [390,1280]) for(const s of [...Object.keys(formats),"text-code-converter"]){
  const p=await browser.newPage(context(width));try{
   const code=s==="text-code-converter"?"dec":undefined;await mounted(p,{s,code,v:"dec"});await mounted(p,{s,code,v:s==="unicode-converter"?"json":"enc"});
   console.log("CODE_CONTROL_PREFLIGHT",width,s,"from/to and format verified");
  }finally{await p.close();}
 }
 for(const width of [390,1280])for(const q of cases)await test(width+" "+q.s+" "+(q.code??"")+" "+q.v+" "+JSON.stringify(q.in),async()=>{
  const p=await browser.newPage(context(width));
  try{
   const w=await mounted(p,q);
   const input=w.locator("textarea:not([readonly])").first();await input.fill(q.in);
   assert.equal(await input.inputValue(),q.in);
   const run=w.locator("[data-kit-run]");if(await run.isVisible())await run.click();
   const out=w.locator("section.kw-out"), alert=out.locator('[role="alert"]');
   if(old?q.oldError:!!q.error){
    const matching=alert.filter({hasText:old?/code point|NaN|range/i:q.error}).first();
    await matching.waitFor({state:"visible"});const message=await matching.innerText();
    if(!old)assert(message.includes(q.error),message);else assert(/code point|NaN|range/i.test(message),message);
    assert.equal(await out.getByRole("button",{name:"Save",exact:true}).count(),0);
    return "explicit output rejection "+message;
   }
   const expected=old&&q.before!==undefined?q.before:q.expected;
   assert.equal(typeof expected,"string");
   const units=Array.from({length:expected.length},(_,i)=>expected.charCodeAt(i));
   await p.waitForFunction(units=>[...document.querySelectorAll("section.kw-out textarea")].some(el=>el.value.length===units.length&&units.every((v,i)=>el.value.charCodeAt(i)===v)),units);
   const save=out.getByRole("button",{name:"Save",exact:true});await save.scrollIntoViewIfNeeded();
   const [dl]=await Promise.all([p.waitForEvent("download"),width===390?save.tap():save.click()]);
   const raw=await readFile(await dl.path());
   assert.deepEqual(raw,Buffer.from(expected,"utf8")); // includes literal NUL and old unpaired surrogate replacement bytes.
   return "actual saved UTF-8 "+raw.toString("hex");
  }finally{await p.close();}
 });
});
