// BASE_URL=https://<preview> node tests/qa/spreadsheet-timestamp-roundtrip.mjs chromium webkit
import {createRequire} from 'node:module';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const req=createRequire(import.meta.url),pw=req('playwright-core'),ExcelJS=req('exceljs');
const host=process.env.BASE_URL ?? 'http://localhost:3202';
const stamp='2024-02-29T12:34:56.789Z',last='2024-02-29T23:59:59.999Z';
const f="SUM('Input Data'!A1:A2)";
async function fixture(){
 const wb=new ExcelJS.Workbook(),input=wb.addWorksheet('Input Data'),report=wb.addWorksheet('Report');
 input.getCell('A1').value=3;input.getCell('A2').value=7;input.getCell('A3').value='0007';input.getCell('A4').value=true;
 for(const [key,v] of [['B1',stamp],['B2',last]]){input.getCell(key).value=new Date(v);input.getCell(key).numFmt='yyyy-mm-dd hh:mm:ss.000';}
 report.getCell('A1').value={formula:f,result:10};report.getCell('B1').value='Result';
 const bytes=Buffer.from(await wb.xlsx.writeBuffer()),independent=new ExcelJS.Workbook();await independent.xlsx.load(bytes);
 assert.equal(independent.getWorksheet('Input Data').getCell('B1').value.toISOString(),stamp);
 assert.equal(independent.getWorksheet('Input Data').getCell('B2').value.toISOString(),last);
 return bytes;
}
const bytes=await fixture();
async function run(engine){
 const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
 try{
 for(const width of [390,1280]){
  const c=await b.newContext({viewport:{width,height:850},isMobile:width<768,hasTouch:width<768,acceptDownloads:true});const p=await c.newPage();p.setDefaultTimeout(20000);
  try{
   const nav=await p.goto(host+'/en/spreadsheet-editor',{waitUntil:'commit',timeout:45000});assert.equal(nav.status(),200);
   const w=p.locator('[data-kit-tool=spreadsheet-editor]'),open=w.getByLabel('Open a workbook');
   await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=spreadsheet-editor] input[type=file]');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onChange);},null,{timeout:45000});
   await open.setInputFiles({name:'precision.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:bytes});
   await w.getByRole('tab',{name:'Input Data',exact:true}).waitFor();
   const report=w.getByRole('tab',{name:'Report',exact:true});await report.click();await w.getByRole('application',{name:'Spreadsheet, Report'}).waitFor();
   const grid=w.getByRole('application',{name:'Spreadsheet, Report'});
   await grid.locator('.sx-cell').filter({hasText:/^10$/}).first().waitFor();console.log('INITIAL',engine,width,'formula 10');
   await w.getByRole('tab',{name:'Input Data',exact:true}).click();
   const inputGrid=w.getByRole('application',{name:'Spreadsheet, Input Data'});await inputGrid.waitFor();
   // Only synthetic fixture data is captured. Keep listeners passive and bounded.
   await p.evaluate(()=>{
    const state=()=>({selected:document.querySelector('.sx-name')?.value,bar:document.querySelector('[data-formula-bar]')?.value,focus:document.activeElement?.getAttribute('class'),sheet:document.querySelector('[role=tab][aria-selected=true]')?.textContent});
    const events=[];
    const push=x=>{if(events.length<96)events.push(x);};
    window.__sheetTrace={events,state};
    for(const type of ['focusin','focusout','beforeinput','input','change','keydown','keyup'])document.addEventListener(type,e=>{
     const el=e.target;
     if(!el.matches?.('[data-formula-bar],.sx-name'))return;
     const sample=stage=>push({stage,event:type,key:e.key,inputType:e.inputType,value:el.value,tracker:el._valueTracker?.getValue(),...state()});
     sample('capture');queueMicrotask(()=>sample('microtask'));
    },{capture:true,passive:true});
   });
   const name=w.getByRole('textbox',{name:'Name box'});await name.fill('A2');await name.press('Enter');
   const bar=w.getByRole('textbox',{name:'Formula bar'});
   await p.waitForFunction(el=>el.value==='7',await bar.elementHandle());
   try {
    // Transfer focus before the Name box's deferred select-all can run.
    // Native input.select() would otherwise steal the next keystroke.
    const focusRetained = await p.evaluate(async () => {
     const nameBox=document.querySelector('.sx-name'), formula=document.querySelector('[data-formula-bar]');
     nameBox.focus();
     formula.focus();
     await new Promise(requestAnimationFrame);
     return document.activeElement===formula;
    });
    assert.equal(focusRetained,true,'Name box stole focus back from the formula bar');
    await p.keyboard.press('ControlOrMeta+a');await p.keyboard.type('8');await p.keyboard.press('Enter');
    await inputGrid.locator('.sx-cell').filter({hasText:/^8$/}).first().waitFor();
    await report.click();await grid.locator('.sx-cell').filter({hasText:/^11$/}).first().waitFor();console.log('RECALC',engine,width,'formula 11');
   }catch(original){
    try {
     console.error('SHEET EDIT TRACE',engine,width,JSON.stringify(await p.evaluate(()=>{
      const trace=window.__sheetTrace;
      return {events:trace.events,atFailure:trace.state(),cells:[...document.querySelectorAll('.sx-cell')].map(x=>x.textContent).filter(Boolean).slice(0,12)};
     })));
     // Preserve the original failure even if Save flushes a still-pending edit.
     await w.getByRole('combobox',{name:'Save as'}).selectOption('xlsx',{timeout:5000});
     await w.getByRole('button',{name:'Save',exact:true}).click({timeout:5000});
     const dl=w.getByRole('button',{name:'Download precision.xlsx',exact:true});
     await dl.waitFor({timeout:8000});
     const [d]=await Promise.all([p.waitForEvent('download',{timeout:8000}),dl.click({timeout:5000})]);
     const diagnostic=new ExcelJS.Workbook();
     await diagnostic.xlsx.load(await readFile(await d.path()));
     console.error('SHEET EDIT FAILED-STATE XLSX',engine,width,JSON.stringify({a2:diagnostic.getWorksheet('Input Data')?.getCell('A2').value,report:diagnostic.getWorksheet('Report')?.getCell('A1').value}));
    }catch(diagnosticError){
     console.error('SHEET EDIT DIAGNOSTIC UNAVAILABLE',engine,width,String(diagnosticError));
    }
    throw original;
   }
   await w.getByRole('combobox',{name:'Save as'}).selectOption('xlsx');await w.getByRole('button',{name:'Save',exact:true}).click();
   const dl=w.getByRole('button',{name:'Download precision.xlsx',exact:true});await dl.waitFor({timeout:35000});await dl.scrollIntoViewIfNeeded();console.log('NATIVE TARGET',engine,width,await dl.getAttribute('aria-label'));
   const [d]=await Promise.all([p.waitForEvent('download',{timeout:16000}),dl.click()]);assert.equal(d.suggestedFilename(),'precision.xlsx');
   const got=new ExcelJS.Workbook();await got.xlsx.load(await readFile(await d.path()));assert.deepEqual(got.worksheets.map(s=>s.name),['Input Data','Report']);const a=got.getWorksheet('Input Data'),r=got.getWorksheet('Report');
   assert.deepEqual([a.getCell('A1').value,a.getCell('A2').value,a.getCell('A3').value,a.getCell('A4').value],[3,8,'0007',true]);
   assert.equal(r.getCell('A1').formula,f);assert.equal(r.getCell('A1').result,11);
   const dates=[a.getCell('B1').value.toISOString(),a.getCell('B2').value.toISOString()];assert.deepEqual(dates,[stamp,last], 'native XLSX export must preserve original timestamps to the millisecond');
   console.log('PASS',engine,b.version(),width,{dates,format:a.getCell('B1').numFmt,sheets:got.worksheets.map(s=>s.name),calc:r.getCell('A1').result}); 
  }catch(e){console.error('FAIL',engine,width,e);process.exitCode=1;}finally{await c.close();}
 }
 }finally{await b.close();}
}
const engines=process.argv.length>2?process.argv.slice(2):['chromium','webkit'];
const res=await Promise.allSettled(engines.map(run));console.log(res);if(res.some(x=>x.status==='rejected'))process.exitCode=1;