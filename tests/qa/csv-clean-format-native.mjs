import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { open, suite } from "../e2e/kit.mjs";
const baseline=process.env.QA_CSV_CLEAN_BASELINE==="1";
const cleaner='a,b\n"x\u0001y",z\nx,"y\u0001z"\n"x\u0001y",z';
const mdInput='"a|b",note\nx,"line1\nline2"\n"literal \\|","<b>&*"';
const mdExpected="| a\\|b | note |\n| --- | --- |\n| x | line1<br>line2 |\n| literal &#92;\\| | &#60;b&#62;&#38;&#42; |";
const oldMd="| a|b | note |\n| --- | --- |\n| x | line1\nline2 |\n| literal \\\\| | <b>&* |";
const transInput='"α|β";0007;note\nx;"line1\nline2"\nthird;0;"quoted ""x"""';
const csvParse=(raw)=>JSON.parse(execFileSync("python3",["-c","import csv,io,json,sys; print(json.dumps(list(csv.reader(io.StringIO(sys.stdin.read()),strict=True))))"],{input:raw,encoding:"utf8"}));
await suite(async({browser,test})=>{
 for(const width of [390,1280])for(const slug of ["csv-cleaner","csv-formatter","csv-transpose"])await test(width+" "+slug+" exact CSV output",async()=>{
  const p=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390});
  try{
   await open(p,"/en/"+slug);
   const w=p.locator('[data-kit-tool="'+slug+'"]'), h=w.locator(".tk-grab");
   await p.waitForFunction(slug=>{const el=document.querySelector('[data-kit-tool="'+slug+'"] textarea:not([readonly])');return el&&Object.keys(el).some(k=>k.startsWith("__reactProps"));},slug);
   if(await h.isVisible()){if(await h.getAttribute("aria-expanded")!=="true")await h.tap();await w.locator('aside[data-sheet="open"]').waitFor();}
   await w.locator("#opt-delim").selectOption(slug==="csv-transpose"?";":",");
   if(slug==="csv-cleaner"){
    for(const [label,v] of [["Trim cells",false],["Drop empty rows",false],["Drop duplicate rows",true],["snake_case headers",false],["Drop empty columns",false]]){
     const c=w.getByRole("checkbox",{name:label,exact:true});
     if(await c.isChecked()!==v){if(width===390)await c.tap();else await c.click();}assert.equal(await c.isChecked(),v);
    }
   }
   if(slug==="csv-formatter")await w.locator("#opt-as").selectOption("md");
   if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true")await h.tap();
   const ta=w.locator("textarea:not([readonly])").first(), input=slug==="csv-cleaner"?cleaner:slug==="csv-formatter"?mdInput:transInput;
   await ta.fill(input);assert.equal(await ta.inputValue(),input);
   const run=w.locator("[data-kit-run]");if(await run.isVisible())await run.click();
   const out=w.locator("section.kw-out");
   const expectText=slug==="csv-cleaner"?(baseline?"a,b\nx\u0001y,z":"a,b\nx\u0001y,z\nx,y\u0001z"):slug==="csv-formatter"?(baseline?oldMd:mdExpected):'α|β,x,third\n0007,"line1\nline2",0\nnote,,"quoted ""x"""';
   // Wait for exact current output value, not the stale initial default.
   await p.waitForFunction(s=>[...document.querySelectorAll("section.kw-out textarea")].some(el=>el.value===s),expectText);
   if(slug==="csv-cleaner")await p.waitForFunction(()=>[...document.querySelectorAll("section.kw-out dt")].some(e=>e.textContent==="Rows before"&&e.nextElementSibling?.textContent==="3"));
   const save=out.getByRole("button",{name:"Save",exact:true});
   const [dl]=await Promise.all([p.waitForEvent("download"),width===390?save.tap():save.click()]);
   const raw=await readFile(await dl.path(),"utf8");
   if(slug==="csv-cleaner"){
    assert.equal(dl.suggestedFilename(),"clean.csv");assert.deepEqual(csvParse(raw),baseline?[["a","b"],["x\u0001y","z"]]:[["a","b"],["x\u0001y","z"],["x","y\u0001z"]]);
   }else if(slug==="csv-transpose"){
    assert.equal(dl.suggestedFilename(),"transposed.csv");assert.deepEqual(csvParse(raw),[["α|β","x","third"],["0007","line1\nline2","0"],["note","","quoted \"x\""]]);
   }else{
    assert.equal(dl.suggestedFilename(),"table.md");assert.equal(raw,baseline?oldMd:mdExpected);
    if(process.env.QA_EXTERNAL_PANDOC==="1"){
     const rendered=execFileSync("pandoc",["-f","gfm","-t","html"],{input:raw,encoding:"utf8"});
     const parsed=JSON.parse(execFileSync("python3",["-c","import sys,json\nfrom html.parser import HTMLParser\nclass P(HTMLParser):\n def __init__(self):\n  super().__init__(); self.rows=[]; self.row=None; self.cell=None; self.tables=0; self.bad=[]\n def handle_starttag(self,t,a):\n  if t==\"table\": self.tables+=1\n  if t==\"tr\": self.row=[]\n  if t in (\"th\",\"td\"): self.cell=\"\"\n  if t==\"br\" and self.cell is not None: self.cell+=\"\\n\"\n  if t in (\"b\",\"strong\",\"em\",\"script\",\"a\"): self.bad.append(t)\n def handle_data(self,d):\n  if self.cell is not None: self.cell+=d[1:] if self.cell.endswith(\"\\n\") and d.startswith(\"\\n\") else d\n def handle_endtag(self,t):\n  if t in (\"th\",\"td\") and self.row is not None: self.row.append(self.cell); self.cell=None\n  if t==\"tr\": self.rows.append(self.row); self.row=None\np=P();p.feed(sys.stdin.read());print(json.dumps([p.tables,p.rows,p.bad]))\n"],{input:rendered,encoding:"utf8"}));
     if(baseline)assert.equal(parsed[0],0);
     else assert.deepEqual(parsed,[1,[["a|b","note"],["x","line1\nline2"],["literal \\|","<b>&*"]],[]]);
    }
    if(!baseline){
     // Independent table grammar check: one physical line per row,
     // then split only on unescaped pipes, decode HTML entities and inline line breaks.
     const rows=JSON.parse(execFileSync("python3",["-c","import re,html,json,sys; x=sys.stdin.read().splitlines(); assert len(x)==4; print(json.dumps([[html.unescape(c.replace('\\\\|','|').replace('<br>','\\n')) for c in re.split(r'(?<!\\\\)\\|',l)[1:-1]] for l in x]))"],{input:raw,encoding:"utf8"}));
     assert.deepEqual(rows.map(r=>r.map(c=>c===" "?"":c.startsWith(" ")&&c.endsWith(" ")?c.slice(1,-1):c)),[["a|b","note"],["---","---"],["x","line1\nline2"],["literal \\|","<b>&*"]]);
    }
   }
   return dl.suggestedFilename()+" independently reopened and exact cells verified";
  }finally{await p.close();}
 });
});
