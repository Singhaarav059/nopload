import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {edTool,open,suite} from '../e2e/kit.mjs';
const input=new ExcelJS.Workbook(), sheet=input.addWorksheet('Audit');
const rows=[['0001',10],['0002',2],['0003',-1],['0004',2],['0005',null]];
sheet.addRow(['ID','Score','Double']);
for(const [i,[id,n]] of rows.entries()){
 const r=i+2;
 sheet.addRow([id,n,n===null?null:{formula:'B'+r+'*2',result:n*2}]);
}
const aud=input.addWorksheet('Summary');aud.getCell('A1').value={formula:'SUM(Audit!B2:B6)',result:13};
const fixture=Buffer.from(await input.xlsx.writeBuffer());
await suite(async ({browser,test})=>{
 for(const width of [390,1280]) for(const desc of [false,true]) await test(`native XLSX numeric sort ${desc?'descending':'ascending'} ${width}`,async()=>{
  const ctx=await browser.newContext({viewport:{width,height:850},isMobile:width===390,hasTouch:width===390,acceptDownloads:true});
  const p=await ctx.newPage();
  try {
   await open(p,'/en/spreadsheet-editor',{waitUntil:'domcontentloaded'});
   const app=p.locator('[data-kit-tool=spreadsheet-editor]');
   await app.getByLabel('Open a workbook').setInputFiles({name:'sort-audit.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:fixture});
   const grid=app.getByRole('application',{name:'Spreadsheet, Audit'});await grid.waitFor();
   await grid.getByText('0001',{exact:true}).waitFor();
   const box=app.getByRole('textbox',{name:'Name box'});await box.fill('B2');await box.press('Enter');
   assert.equal(await box.inputValue(),'B2');
   assert.equal(await app.getByRole('textbox',{name:'Formula bar'}).inputValue(),'10');
   await p.evaluate(()=>{
    window.sortAudit=[];
    let previous='';
    const menuObserver=new MutationObserver(()=>{const menu=document.querySelector('.ed-more-pop'),toggle=document.querySelector('button[aria-label="More tools"]');const now=JSON.stringify([Boolean(menu),menu?.hasAttribute('data-leaving'),toggle?.getAttribute('aria-expanded')]);if(now!==previous&&window.sortAudit.length<20){previous=now;window.sortAudit.push(['menu',now]);}});
    menuObserver.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-expanded','data-leaving']});
    document.addEventListener('click',e=>{if(window.sortAudit.length<20)window.sortAudit.push([e.isTrusted,e.target.closest('button')?.getAttribute('aria-label'),document.querySelector('.sx-name')?.value]);},true);
   });
   const label=desc?'Sort Z to A':'Sort A to Z';
   await edTool(p,label); // Open the real overflow menu if needed.
   await p.locator('.ed-more-pop[data-leaving]').waitFor({state:'detached'});
   // Resolve the control by its live visible instance, not before a toolbar remount.
   // Native Playwright activation waits for stability and receives-events itself.
   const sort=p.locator('.ed-bar-row,.ed-more-pop:not([data-leaving])').getByRole('button',{name:label,exact:true}).filter({visible:true}).first();
   if(width===390)await sort.tap();else await sort.click();
   const order=desc?[0,1,3,2,4]:[2,1,3,0,4];
   const wanted=order.map(i=>rows[i][0]);
   await p.waitForFunction(ids=>Array.from(document.querySelectorAll('.sx-cell')).map(e=>e.textContent).filter(t=>ids.includes(t)).join()===ids.join(),wanted,{timeout:7000});
   assert.equal(await box.inputValue(),'B2');
   await app.getByRole('combobox',{name:'Save as'}).selectOption('xlsx');
   await app.getByRole('button',{name:'Save',exact:true}).click();
   const dl=app.getByRole('button',{name:'Download sort-audit.xlsx',exact:true});
   const [file]=await Promise.all([p.waitForEvent('download'),dl.click()]);
   const got=new ExcelJS.Workbook();await got.xlsx.readFile(await file.path());
   const out=got.getWorksheet('Audit');
   assert.deepEqual(out.getRow(1).values.slice(1),['ID','Score','Double']);
   for(const [j,i] of order.entries()){
    const r=j+2,[id,n]=rows[i];assert.equal(out.getCell('A'+r).value,id);assert.equal(out.getCell('B'+r).value,n);
    assert.deepEqual(out.getCell('C'+r).value,n===null?null:{formula:'B'+r+'*2',result:n*2});
   }
   assert.deepEqual(got.getWorksheet('Summary').getCell('A1').value,{formula:'SUM(Audit!B2:B6)',result:13});
   return 'reopened XLSX, stable duplicate order, numeric scores/string IDs, blank last, rewritten formulas, summary 13';
  }catch(e){
   console.error('SHEET_SORT_NATIVE_DIAGNOSTIC',width,desc,JSON.stringify(await p.evaluate(()=>({events:window.sortAudit??[],selected:document.querySelector('.sx-name')?.value,rows:[...document.querySelectorAll('.sx-cell')].slice(0,22).map(e=>e.textContent)})).catch(()=>null)));throw e;
  }finally{await ctx.close()}
 });
});
