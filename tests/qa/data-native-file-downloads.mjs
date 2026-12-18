// BASE_URL=https://<preview> node tests/qa/data-native-file-downloads.mjs chromium webkit
import {createRequire} from 'node:module';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const req=createRequire(import.meta.url), pw=req('playwright-core'), ExcelJS=req('exceljs'), JSZip=req('jszip');
const host=process.env.BASE_URL ?? 'http://localhost:3202';
const run=async engine=>{const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
try{
console.log(engine,b.version(),'390×850');
const p=await b.newPage({viewport:{width:390,height:850},isMobile:true,hasTouch:true,acceptDownloads:true});p.setDefaultTimeout(18000);let h,w;
const open=async slug=>{const r=await p.goto(host+'/en/'+slug,{waitUntil:'commit',timeout:45000});assert.equal(r.status(),200);w=p.locator('[data-kit-tool='+slug+']');h=w.locator('.tk-grab');await p.waitForFunction(slug=>{const n=document.querySelector('[data-kit-tool='+slug+'] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},slug,{timeout:30000});await h.tap();await w.locator('[data-sheet=open]').waitFor();};
const sel=(k,v)=>w.locator('#opt-'+k).selectOption(v),f=(k,v)=>w.locator('#opt-'+k).fill(v),tick=(k,v)=>w.getByRole('checkbox',{name:k,exact:true}).setChecked(v);
const zip=async (button,collapse=true)=>{if(collapse){await h.press('Enter');await w.locator('[data-sheet=shut]').waitFor();}await button.scrollIntoViewIfNeeded();const [d]=await Promise.all([p.waitForEvent('download',{timeout:20000}),button.click()]);return [d.suggestedFilename(),await readFile(await d.path())];};
const reopen=async()=>{await h.press('Enter');await w.locator('[data-sheet=open]').waitFor();};
const controls=async (title,body)=>{try{await body();}catch(e){console.error('FAIL',engine,title,e);process.exitCode=1;}};
await controls('Split CSV File',async()=>{
 await open('csv-split-file');
 await w.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles({name:'orders.csv',mimeType:'text/csv',buffer:Buffer.from('group,label,amount\na/b,"one\nnext",1\na:b,two,2\na/b,"three, comma",3\nCafé,four,4\n,empty,5\na:b,six,6\nCafé,seven,7')});
 await sel('by','col');await f('col','group');await tick('Header row on every file',true);
 await w.getByText('orders-a_b-2.csv',{exact:true}).first().waitFor();
 const load=async(count,expected)=>{const [name,bytes]=await zip(w.getByRole('button',{name:'Download '+count+' files as ZIP',exact:true}),false);assert.equal(name,'orders-split.zip');const a=await JSZip.loadAsync(bytes);const files=Object.values(a.files).filter(x=>!x.dir);assert.deepEqual(files.map(x=>x.name),Object.keys(expected));for(const file of files)assert.equal(await file.async('string'),expected[file.name]);};
 await load(4,{'orders-a_b.csv':'group,label,amount\na/b,"one\nnext",1\na/b,"three, comma",3','orders-a_b-2.csv':'group,label,amount\na:b,two,2\na:b,six,6','orders-Café.csv':'group,label,amount\nCafé,four,4\nCafé,seven,7','orders-blank.csv':'group,label,amount\n,empty,5'});
 console.log('PASS',engine,'grouped ZIP names and exact content');
 await sel('by','parts');await f('k','3');await tick('Header row on every file',false);
 await w.getByText('orders-part3.csv',{exact:true}).first().waitFor();
 await load(3,{'orders-part1.csv':'a/b,"one\nnext",1\na:b,two,2\na/b,"three, comma",3','orders-part2.csv':'Café,four,4\n,empty,5','orders-part3.csv':'a:b,six,6\nCafé,seven,7'});
 console.log('PASS',engine,'balanced 3,2,2 ZIP with headers off');
});
await controls('CSV to Excel',async()=>{
 await open('csv-to-excel');
 await w.locator('textarea[id^=area-]').first().fill('ID;Amount;Big;Note;Tiny\n001;12.5;12345678901234567;"line one\nline two";1e-320\n002;"1,234";42;"quote ""quoted""";0');
 await sel('delim',';');await f('sheetName','Orders 2026');await tick('Bold header and freeze it',true);
 const save=async()=>{const btn=w.locator('.kw-out').getByRole('button',{name:/^Download/}).first();await btn.waitFor();const [name,bytes]=await zip(btn);assert.equal(name,'data.xlsx');const wb=new ExcelJS.Workbook();await wb.xlsx.load(bytes);assert.equal(wb.worksheets.length,1);return wb.worksheets[0];};
 const verify=s=>{assert.deepEqual(s.getRow(1).values.slice(1),['ID','Amount','Big','Note','Tiny']);assert.deepEqual(s.getRow(2).values.slice(1),['001',12.5,'12345678901234567','line one\nline two','1e-320']);assert.deepEqual(s.getRow(3).values.slice(1),['002',1234,42,'quote "quoted"',0]);};
 const original=await save();assert.equal(original.name,'Orders 2026');assert.equal(original.getRow(1).font?.bold,true);assert.equal(original.views[0].state,'frozen');assert.equal(original.views[0].ySplit,1);verify(original);console.log('PASS',engine,'named XLSX typed cells, bold/frozen header');
 await reopen();await f('sheetName','Plain');await tick('Bold header and freeze it',false);await p.waitForFunction(()=>!document.querySelector('.kw-out')?.getAttribute('aria-busy')||document.querySelector('.kw-out')?.getAttribute('aria-busy')==='false');
 const plain=await save();assert.equal(plain.name,'Plain');assert.notEqual(plain.getRow(1).font?.bold,true);assert(!(plain.views??[]).some(x=>x.state==='frozen'));verify(plain);console.log('PASS',engine,'plain XLSX same exact cell payloads');
});
}finally{await b.close();}};
const res=await Promise.allSettled((process.argv.length>2?process.argv.slice(2):['webkit','chromium']).map(run));console.log(res);if(res.some(x=>x.status==='rejected'))process.exitCode=1;