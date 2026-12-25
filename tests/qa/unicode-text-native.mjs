import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { open, suite } from "../e2e/kit.mjs";
const baseline=process.env.QA_UNICODE_BASELINE==="1";
const unicode="नमस्ते दुनिया cafe\u0301 cafe\u0301 فارسی\u200cزبان";
const oldTokens=["नमस","त","द","न","य","cafe","فارسی","زبان"];
const fixedTokens=["नमस्ते","दुनिया","cafe\u0301","فارسی\u200cزبان"];
const wraps=[
 ["aaaaaaaaae\u0301Z","aaaaaaaaae\n\u0301Z","aaaaaaaaae\u0301\nZ","",true],
 ["123456789👩‍💻A","123456789👩\n‍💻A","123456789👩‍💻\nA","",true],
 ["123456789🇮🇳A","123456789🇮\n🇳A","123456789🇮🇳\nA","",true],
 ["hello world\n\nsecond para","hello\nworld\n\nsecond\npara","hello\nworld\n\nsecond\npara","",true],
 ["123456789👩‍💻A","123456789👩‍💻A","123456789👩‍💻A","",false],
 ["abcdefghiZ","🇮🇳abcdefgh\n🇮🇳iZ","🇮🇳abcdefghi\n🇮🇳Z","🇮🇳",true],
];
await suite(async({browser,test})=>{
 for(const width of [390,1280])for(const slug of ["wrap-text","unique-words","word-counter"])await test(width+" "+slug+" Unicode preservation",async()=>{
  const p=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390,locale:"en-US"});
  try{
   await open(p,"/en/"+slug);
   const w=p.locator('[data-kit-tool="'+slug+'"]'),h=w.locator(".tk-grab");
   await p.waitForFunction(slug=>{const el=document.querySelector('[data-kit-tool="'+slug+'"] textarea:not([readonly])');return el&&Object.keys(el).some(k=>k.startsWith("__reactProps"));},slug);
   const show=async()=>{if(await h.isVisible()&&await h.getAttribute("aria-expanded")!=="true"){await h.tap();await w.locator('aside[data-sheet="open"]').waitFor();}};
   const hide=async()=>{if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true"){await h.tap();await w.locator('aside[data-sheet="shut"]').waitFor();}};
   const option=async(k,v)=>{await show();await w.locator("#opt-"+k).fill(v);assert.equal(await w.locator("#opt-"+k).inputValue(),v);};
   const toggle=async(label,v)=>{await show();const c=w.getByRole("checkbox",{name:label,exact:true});if(await c.isChecked()!==v){if(width===390)await c.tap();else await c.click();}assert.equal(await c.isChecked(),v);};
   const input=async(s)=>{await hide();const ta=w.locator("textarea:not([readonly])").first();await ta.fill(s);assert.equal(await ta.inputValue(),s);};
   const save=async(expected)=>{await p.waitForFunction(s=>[...document.querySelectorAll("section.kw-out textarea")].some(el=>el.value===s),expected);const button=w.locator("section.kw-out").getByRole("button",{name:"Save",exact:true});const [dl]=await Promise.all([p.waitForEvent("download"),width===390?button.tap():button.click()]);assert.equal(await readFile(await dl.path(),"utf8"),expected);};
   if(slug==="wrap-text"){
    await option("w","10");await toggle("Keep paragraph breaks",true);
    for(const [s,b,c,pre,long] of wraps){await option("indent",pre);await toggle("Break words longer than the width",long);await input(s);await save(baseline?b:c);}
    return "6 actual saved text outputs; split accent, ZWJ and flag baseline vs preserved candidate, ASCII/prefix/toggle compatibility";
   }
   if(slug==="unique-words"){
    await show();await w.locator("#opt-order").selectOption("first");await toggle("Show how many times each is used",false);
    await input(unicode);await save((baseline?oldTokens:fixedTokens).join("\n"));
    await input("One two one can't mother-in-law");await save("one\ntwo\ncan't\nmother-in-law");
    return "2 actual saved text outputs with exact words incl. accents and joiners; ASCII apostrophe/hyphen retained";
   }
   await input(unicode);
   const stats=async(n)=>p.waitForFunction(n=>[...document.querySelectorAll("section.kw-out dt")].some(e=>e.textContent==="Words"&&e.nextElementSibling?.textContent===n),String(n));
   await stats(baseline?9:5);await input("One two one can't mother-in-law");await stats(5);
   return "exact mounted Unicode and ASCII word counts";
  }finally{await p.close();}
 });
});
