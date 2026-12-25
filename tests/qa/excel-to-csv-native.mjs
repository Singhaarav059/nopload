import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import ExcelJS from "exceljs";
import {chromium,webkit} from "playwright-core";
// Run explicitly: BASE_URL=https://<preview> node tests/qa/excel-to-csv-native.mjs chromium
const base=(process.env.BASE_URL ?? "http://localhost:3202").replace(/\/$/,"");
const wb=new ExcelJS.Workbook();
const a=wb.addWorksheet("Orders"), b=wb.addWorksheet("2"), dropped=wb.addWorksheet("Empty");
a.addRows([["ID","Memo"],["0007",' café; "quoted"\nnext ']]);a.getRow(4).values=["0010","last"];
b.addRows([["ID","Number"],["0099",0]]);
const buffer=Buffer.from(await wb.xlsx.writeBuffer());
const oracle=`import csv,sys,zipfile,io
p,mode=sys.argv[1:]
def read(b, expected):
 assert b.startswith(b'\\xef\\xbb\\xbf'),b[:3]
 actual=list(csv.reader(io.StringIO(b.decode('utf-8-sig'),newline=''),delimiter=';'))
 assert actual==expected,(actual,expected)
orders=[['ID','Memo'],['0007',' café; "quoted"\\nnext '],[''],['0010','last']]
other=[['ID','Number'],['0099','0']]
if mode=='single':
 read(open(p,'rb').read(),other)
else:
 with zipfile.ZipFile(p) as z:
  assert z.testzip() is None
  names=z.namelist()
  expected=['Orders.csv','2.csv']+(['Empty.csv'] if mode=='include-empty' else [])
  assert names==expected,(names,expected)
  # A quoted singleton empty string encodes the gap as a CSV record.
  assert b'\\n""\\n' in z.read('Orders.csv')
  read(z.read('Orders.csv'),orders)
  read(z.read('2.csv'),other)
  if mode=='include-empty':read(z.read('Empty.csv'),[])
`;
const engine=process.argv[2];const browser=await ({chromium,webkit})[engine].launch();let fails=0;
try{for(const width of [390,1280])for(const mode of ["single","skip-empty","include-empty"]){
 const p=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,locale:"en-US"});p.setDefaultTimeout(12000);let phase="open";
 try{
  const r=await p.goto(base+"/en/excel-to-csv",{waitUntil:"domcontentloaded"});assert.equal(r.status(),200);
  const root=p.locator('[data-kit-tool=excel-to-csv]'), h=root.locator('.tk-grab');
  await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=excel-to-csv] .tk-grab');return n && Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);});
  phase="settings";
  if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="false")await h.click();
  const delim=root.locator('#opt-odelim');
  await delim.selectOption(';');assert.equal(await delim.inputValue(),';');
  if(mode==="single")await root.locator('#opt-sheet').fill('2');
  for(const [label,want] of [[/Excel-friendly/,true],[/Skip empty sheets/,mode!=="include-empty"]]){
   let c=root.getByRole("checkbox",{name:label});if(await c.isChecked()!==want)await c.click();assert.equal(await c.isChecked(),want);
  }
  phase="upload";
  if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true")await h.click();
  await root.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles({name:"fixture.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer});
  phase="native download";
  const button=mode==='single'?root.locator('.kw-out').getByRole('button',{name:/^save(?:…|\.\.\.)?$/i}):root.locator('[data-gallery-zip]');
  const [download]=await Promise.all([p.waitForEvent('download',{timeout:15000}),button.click()]);
  assert.equal(download.suggestedFilename(),mode==='single'?'2.csv':'sheets.zip');
  phase="independent CSV/ZIP decode";execFileSync("python3",["-c",oracle,await download.path(),mode],{stdio:"pipe"});
  console.log("PASS",engine,width,mode);
 }catch(e){fails++;console.log("FAIL",engine,width,mode,phase,String(e));console.log('CONTROLS',await p.locator('[data-kit-tool] button:visible').allTextContents());console.log('OPTIONS',await p.locator('[data-kit-tool] select').evaluateAll(nodes=>nodes.map(x=>[x.id,x.value])));}finally{await p.close();}
}}finally{await browser.close();}
process.exitCode=fails?1:0;
