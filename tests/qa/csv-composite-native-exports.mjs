// BASE_URL=https://<preview> node tests/qa/csv-composite-native-exports.mjs webkit
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const pw=createRequire(process.env.PW_PACKAGE??import.meta.url)('playwright-core');
const base=process.env.BASE_URL??'http://localhost:3202';
const left='account,period,invoice\nA,Jan,12\nA,Feb,30\nB,Jan,6',right='month,id,paid\nFeb,A,29\nJan,A,11\nMar,A,2';
const test=[
 {slug:'full',join:'full',dupes:'review',right, name:'joined.csv',out:'account,period,invoice,paid\nA,Jan,12,11\nA,Feb,30,29\nB,Jan,6,\nA,Mar,,2'},
 {slug:'first',join:'inner',dupes:'first',right:'month,id,paid\nFeb,A,29\nFeb,A,28\nJan,A,11',name:'joined.csv',out:'account,period,invoice,paid\nA,Jan,12,11\nA,Feb,30,29'},
 {slug:'review',join:'inner',dupes:'review',right:'month,id,paid\nFeb,A,29\nFeb,A,28',name:'join-conflicts.csv',out:'File,Key,Problem,Matches,Candidate keys\npaid.csv,"[""A"",""Feb""]",Duplicate matching key,2,"[""A"",""Feb""] · [""A"",""Feb""]"'},
 {slug:'normalized',join:'inner',dupes:'review',match:'normalized',right:'month,id,paid\nFéb.,a,29\nJAN,a,11',name:'joined.csv',out:'account,period,invoice,paid\nA,Jan,12,11\nA,Feb,30,29'},
 {slug:'fuzzy',join:'inner',dupes:'review',right,match:'fuzzy',error:'Multiple key columns need Exact keys or normalized matching.'},
 {slug:'mismatched',join:'inner',dupes:'review',right,rightKeys:'month\npaid',error:'Enter additional key columns in matching order.'},
];
for(const engine of process.argv.slice(2)){
 const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
 try{for(const t of test){
 const p=await b.newPage({viewport:{width:390,height:850},hasTouch:true,isMobile:true,locale:'en-US',acceptDownloads:true});
 try{
 const res=await p.goto(base+'/en/csv-merge-files',{waitUntil:'commit'});assert.equal(res.status(),200);
 const w=p.locator('[data-kit-tool=csv-merge-files]'),h=w.locator('.tk-grab');await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=csv-merge-files] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},null,{timeout:50000});
 await h.press('Enter');await w.locator('[data-sheet=open]').waitFor();await w.locator('#opt-mode').selectOption('join');
 await w.locator('#opt-key').fill('account');await w.locator('#opt-key2').fill('id');await w.getByRole('checkbox',{name:'Match on multiple columns',exact:true}).press('Space');
 await w.locator('#opt-keys').fill('period');await w.locator('#opt-keys2').fill(t.rightKeys??'month');
 await w.locator('#opt-kind').selectOption(t.join);await w.locator('#opt-duplicates').selectOption(t.dupes);await w.locator('#opt-keyMatch').selectOption(t.match??'exact');
 await w.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles([['invoices.csv',left],['paid.csv',t.right]].map(([name,content])=>({name,mimeType:'text/csv',buffer:Buffer.from(content)})));
 if(await w.locator('[data-kit-run]').count())await w.locator('[data-kit-run]').press('Enter');
 if(t.error){const a=w.locator('.kw-out [role=alert]');await a.waitFor();assert((await a.innerText()).includes(t.error));assert.equal(await w.locator('.kw-out textarea[readonly]').count(),0);}
 else{
 await w.locator('.kw-out textarea[readonly]').first().waitFor();await h.press('Enter');await w.locator('[data-sheet=shut]').waitFor();const save=w.locator('.kw-out').getByRole('button',{name:'Save',exact:true}).first();
 const [d]=await Promise.all([p.waitForEvent('download'),save.press('Enter')]);assert.equal(d.suggestedFilename(),t.name);assert.equal((await readFile(await d.path(),'utf8')).replace(/\r\n/g,'\n'),t.out);
 }
 console.log('PASS',engine,JSON.stringify({tool:'csv-merge-files',viewport:'phone',scenario:t.slug,controls:{mode:'join',composite:true,kind:t.join,duplicates:t.dupes,keyMatch:t.match??'exact'},filename:t.name}));
 }finally{await p.close();}
 }}finally{await b.close();}
}
