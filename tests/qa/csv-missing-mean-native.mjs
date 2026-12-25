import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {open,suite} from "../e2e/kit.mjs";
const baseline=process.env.QA_CSV_MEAN_BASELINE==="1";
const parse=raw=>JSON.parse(execFileSync("python3",["-c","import csv,io,json,sys; print(json.dumps(list(csv.reader(io.StringIO(sys.stdin.read()),strict=True))))"],{input:raw,encoding:"utf8"}));
const quote=x=>/[",\n\r]/.test(x)?'"'+x.replaceAll('"','""')+'"':x;
const serialize=rows=>rows.map(r=>r.map(quote).join(",")).join("\n");
const values=(a,b)=>"id;amount\n1;"+a+"\n2;"+b+"\n3;";
const rows=(a,b,fill)=>[["id","amount"],["1",a],["2",b],["3",fill]];
const mean=(name,style,a,b,fill)=>({name,style,input:values(a,b),want:rows(a,b,fill),act:"mean"});
const error=(name,style,a,b,n=1)=>({name,style,input:values(a,b),error:"Column amount: "+n+" values do not match the selected number format. Check the number format.",act:"mean"});
const compatibility=[
 mean("US unambiguous decimal mean","us","1,234.50","2.50","618.5"),
 mean("signed plain decimals","plain-dot","-1.5","2.5","0.5"),
 {name:"wholly text fallback",act:"mean",style:"us",input:values("Ada","none"),want:rows("Ada","none","N/A")},
 {name:"fill preserves nonempty cells",act:"fill",input:values("Ada","0007"),want:rows("Ada","0007","kept"),fill:"kept"},
 {name:"drop removes missing row only",act:"drop",input:values("Ada","0007"),want:[["id","amount"],["1","Ada"],["2","0007"]]},
 {name:"report correct missing count",act:"report",input:values("Ada","0007"),report:true},
];
const cases=baseline?[
 mean("old repeated separators silently corrupt mean","eu","1.234.567","3","2.117"),
 mean("old overflow produces Infinity","us","1.7e308","1.7e308","Infinity"),
 ...compatibility
]:[
 mean("EU repeated grouping","eu","1.234.567","3","617285"),
 mean("EU grouping and decimals","eu","1.234,50","2,50","618,5"),
 mean("plain comma exponent","plain-comma","1,5e3","500","1000"),
 mean("ambiguous input US convention","us","1,234","1,234","1234"),
 mean("ambiguous input EU convention","eu","1,234","1,234","1,234"),
 mean("scale-normalized finite mean","us","1.7e308","1.7e308","1.7e+308"),
 error("US rejects EU grouping","us","1.234.567","3"),
 error("plain dot rejects grouping","plain-dot","1,234.56","3"),
 error("plain comma rejects grouping","plain-comma","1.234,56","3"),
 error("mixed separator error","us","12,34.56","3"),
 error("nonfinite exponent rejected","us","1e999","3"),
 error("two malformed values counted","us","1_234","2 345",2),
 {name:"complete incompatible column does not block gaps elsewhere",act:"mean",style:"us",input:"id;amount;complete\n1;1;1.234.567\n2;3;1.234.567\n3;;1.234.567",want:[["id","amount","complete"],["1","1","1.234.567"],["2","3","1.234.567"],["3","2","1.234.567"]]},
 ...compatibility
];
await suite(async({browser,test,name})=>{
 for(const width of [390,1280])for(const c of cases)await test(width+" "+c.name,async()=>{
  const p=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390});
  try{
   await open(p,"/en/csv-missing");
   const w=p.locator('[data-kit-tool="csv-missing"]'), h=w.locator(".tk-grab");
   await p.waitForFunction(()=>{const el=document.querySelector('[data-kit-tool="csv-missing"] textarea:not([readonly])');return el&&Object.keys(el).some(k=>k.startsWith("__reactProps"));});
   if(await h.isVisible()){if(await h.getAttribute("aria-expanded")!=="true")await h.tap();await w.locator('aside[data-sheet="open"]').waitFor();}
   await w.locator("#opt-delim").selectOption(";");
   await w.locator("#opt-act").selectOption(c.act);
   const mode=w.locator("#opt-meanFormat");
   if(!baseline&&c.act==="mean"){
    await mode.waitFor({state:"visible"});assert.equal(await mode.inputValue(),"us");
    const choices=await mode.locator("option").evaluateAll(els=>els.map(el=>[el.value,el.textContent]));
    assert.deepEqual(choices,[["us","1,234.56"],["eu","1.234,56"],["plain-dot","1234.56"],["plain-comma","1234,56"]]);
    await mode.selectOption(c.style);assert.equal(await mode.inputValue(),c.style);
   }else assert.equal(await mode.count(),0);
   if(c.fill)await w.locator("#opt-fill").fill(c.fill);
   if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true")await h.tap();
   const ta=w.locator("textarea:not([readonly])").first();
   await ta.fill(c.input);assert.equal(await ta.inputValue(),c.input);
   const run=w.locator("[data-kit-run]");if(await run.isVisible())await run.click();
   const out=w.locator("section.kw-out");
   if(c.error){
    await out.getByRole("alert").filter({hasText:c.error}).waitFor({state:"visible"});
    assert.equal(await out.getByRole("button",{name:"Save",exact:true}).count(),0);
    assert.equal(await out.locator("textarea").count(),0);
    assert.equal(await out.locator("table").count(),0);
    console.log("CSV_MEAN_ERROR",name,width,c.name,c.error);
    return "explicit format warning, no file output";
   }
   if(c.report){
    const tr=out.locator("tbody tr").filter({has:p.getByRole("cell",{name:"amount",exact:true})});
    await p.waitForFunction(()=>[...document.querySelectorAll("section.kw-out tbody tr")].some(r=>r.cells[0]?.textContent==="amount"&&r.cells[1]?.textContent==="1"&&r.cells[2]?.textContent==="33.3%"));
    assert.deepEqual(await tr.locator("td").allTextContents(),["amount","1","33.3%"]);
    assert.equal(await out.getByRole("button",{name:"Save",exact:true}).count(),0);
    return "correct per-column report, no filled file";
   }
   const expected=serialize(c.want);
   await p.waitForFunction(s=>[...document.querySelectorAll("section.kw-out textarea")].some(el=>el.value===s),expected);
   const save=out.getByRole("button",{name:"Save",exact:true});
   const [dl]=await Promise.all([p.waitForEvent("download"),width===390?save.tap():save.click()]);
   assert.equal(dl.suggestedFilename(),"filled.csv");
   const decoded=parse(await readFile(await dl.path(),"utf8"));
   assert.deepEqual(decoded,c.want);
   console.log("CSV_MEAN_RECEIPT",name,width,c.name,JSON.stringify(decoded));
   return "filled.csv independently reopened; exact original and filled cells";
  }finally{await p.close();}
 });
});
