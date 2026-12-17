// Requires Poppler pdftotext. Use the app's normal phone controls and download actual PDF files.
// BASE_URL=https://<preview> node tests/qa/business-pdf-option-oracles.mjs chromium webkit
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import pw from 'playwright-core';
import {PDFDocument} from 'pdf-lib';
const base=process.env.BASE_URL ?? 'http://localhost:3202';
async function run(engine){
const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});let count=0;let fail=0;
try {
const ctx=await b.newContext({viewport:{width:390,height:850},isMobile:true,hasTouch:true,acceptDownloads:true});const p=await ctx.newPage();p.setDefaultTimeout(12000);let w,h;
const go=async slug=>{const r=await p.goto(base+'/en/'+slug,{waitUntil:'commit',timeout:45000});assert.equal(r.status(),200);await p.waitForFunction(s=>{const n=document.querySelector('[data-kit-tool="'+s+'"] button.tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&typeof n[k]?.onClick==='function');},slug,{timeout:40000});w=p.locator('[data-kit-tool="'+slug+'"]');h=w.locator('button.tk-grab');await h.tap();await w.locator('[data-sheet=open]').waitFor();};
const reveal=async c=>{const d=c.locator('xpath=ancestor::details[not(@open)][1]');if(await d.count())await d.locator(':scope > summary').tap();return c;};
const f=async(k,v)=>(await reveal(w.locator('#opt-'+k))).fill(v);
const sel=async(k,v)=>(await reveal(w.locator('#opt-'+k))).selectOption(v);
const tog=async(k,v)=>(await reveal(w.locator('label').filter({hasText:k}).locator('input[type=checkbox]'))).setChecked(v);
const baseDetails=async()=>{await f('from_name','Sample Studio');await f('from_addr','Test address 12');await f('to_name','Sample Recipient');await f('to_addr','Test address 23');await f('date','2024-02-29');await f('notes','');};
const finances=async()=>{await sel('cur','USD');await f('disc','0');await f('discAmt','0');await f('ship','0');await f('pay','');await sel('payqr','none');await f('paidAmt','0');await tog('Round the total to a whole number',false);};
const proof=async (id,expected,not=[],paper)=>{
 await f('num',id);await h.tap();await w.locator('[data-sheet=shut]').waitFor();
 const bar=w.locator('[data-gallery-bar]').filter({hasText:id+'.pdf'});const dl=bar.getByRole('button',{name:'Download PDF',exact:true});await dl.waitFor({timeout:30000});
 const [d]=await Promise.all([p.waitForEvent('download',{timeout:15000}),dl.tap()]);assert.equal(d.suggestedFilename(),id+'.pdf');
 const bytes=await readFile(await d.path());const pdf=await PDFDocument.load(bytes);assert.equal(pdf.getPageCount(),1);const dim=pdf.getPage(0).getSize();if(paper){assert(Math.abs(dim.width-paper[0])<.1);assert(Math.abs(dim.height-paper[1])<.1);}
 const extracted=spawnSync('pdftotext',['-layout','-','-'],{input:bytes,encoding:'utf8'});assert.equal(extracted.status,0,extracted.stderr);const normal=extracted.stdout.replace(/[ \t]+/g,' ').trim();
 for(const x of expected)assert(normal.includes(x),'missing '+JSON.stringify(x)+' from '+normal);for(const x of not)assert(!normal.includes(x),'unexpected '+x);
 console.log('PASS',engine,id,dim,expected);count++;await h.tap();await w.locator('[data-sheet=open]').waitFor();
};
const tool=async (slug,fn)=>{try{await go(slug);await fn();}catch(e){fail++;console.log('FAIL',engine,slug,String(e).slice(0,2500));}};
await tool('packing-slip',async()=>{await baseDetails();await f('items','Test Widget | 2 | 987\nTest Cable | 3 | 876');await sel('datefmt','yyyy-mm-dd');await sel('size','letter');
 await proof('PS-SYN-1',['PACKING SLIP','2024-02-29','Test Widget 2','Test Cable 3'],['987','876','Subtotal'],[612,792]);
 await sel('size','legal');await sel('datefmt','dd/mm/yyyy');await proof('PS-SYN-2',['PACKING SLIP','29/02/2024','Test Widget 2','Test Cable 3'],['987','876','Subtotal'],[612,1008]);});
await tool('quote-generator',async()=>{await baseDetails();await finances();await f('items','Test service | 2 | 50');await f('due','2024-03-31');await sel('datefmt','yyyy-mm-dd');await f('tax','10');await f('disc','10');await f('ship','5');await tog('Split tax into CGST + SGST',true);await tog('Prices already include tax',false);
 await proof('QT-SYN-1',['QUOTATION','2024-03-31','CGST (5%) $4.50','SGST (5%) $4.50','Discount (10%) -$10.00','Shipping $5.00','Total $104.00']);
 await tog('Split tax into CGST + SGST',false);await f('taxName','Test Tax');await tog('Prices already include tax',true);
 await proof('QT-SYN-2',['QUOTATION','Taxable value $81.82','Test Tax (10%, included) $8.18','Total $95.00'],['CGST','SGST']);});
await tool('expense-report',async()=>{await baseDetails();await finances();await f('items','Test train | 1 | 15\nTest cab | 2 | 10');await f('tax','0');await tog('Signature line',true);
 await proof('EXP-SYN-1',['EXPENSE REPORT','Authorised signature','Test train 1 $15.00 $15.00','Test cab 2 $10.00 $20.00','Total $35.00']);
 await f('paidAmt','10');await tog('Signature line',false);await proof('EXP-SYN-2',['EXPENSE REPORT','Paid so far -$10.00','Balance due $25.00'],['Authorised signature']);});
console.log('TOTAL',engine,count,fail);return fail;
}finally{await b.close();}}
const result=await Promise.allSettled((process.argv.length>2 ? process.argv.slice(2) : ['chromium','webkit']).map(run));console.log(result);if(result.some(x=>x.status==='rejected'||x.value))process.exitCode=1;