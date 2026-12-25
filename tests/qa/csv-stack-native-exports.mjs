// BASE_URL=https://<preview> node tests/qa/csv-stack-native-exports.mjs webkit
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const a='id,metric,metric\nA,10,11\nA,10,12',b='metric,id,metric,site\n20,B,21,Oslo',c='site,id,metric\nTokyo,C,30';
const cases=[
 {match:'name',src:true,dupes:true,delim:';',output:'id;metric;metric;site;Source file\nA;10;11;;one.csv\nA;10;12;;one.csv\nB;20;21;Oslo;two.csv\nC;30;;Tokyo;three.csv'},
 {match:'pos',src:false,dupes:false,delim:',',output:'id,metric,metric,Column 4\nA,10,11,\nA,10,12,\n20,B,21,Oslo\nTokyo,C,30,'}
];
const pw=createRequire(process.env.PW_PACKAGE??import.meta.url)('playwright-core');
for(const engine of process.argv.slice(2)){
 const br=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
 try{for(const t of cases){
 const p=await br.newPage({viewport:{width:390,height:850},hasTouch:true,isMobile:true,acceptDownloads:true,locale:'en-US'});p.setDefaultTimeout(30000);
 try{
 const slug='csv-merge-files',r=await p.goto((process.env.BASE_URL??'http://localhost:3202')+'/en/'+slug,{waitUntil:'commit'});assert.equal(r.status(),200);
 const w=p.locator('[data-kit-tool=csv-merge-files]'),h=w.locator('.tk-grab');
 await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=csv-merge-files] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},null,{timeout:50000});
 await h.press('Enter');await w.locator('[data-sheet=open]').waitFor();
 await w.locator('#opt-match').selectOption(t.match);await w.locator('#opt-delim').selectOption(t.delim);
 for(const [label,value] of [['Add a column with the file name',t.src],['Drop duplicate rows',t.dupes]]){const cb=w.getByRole('checkbox',{name:label,exact:true});if(await cb.isChecked()!==value)await cb.press('Space');assert.equal(await cb.isChecked(),value);}
 await w.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles([['one.csv',a],['two.csv',b],['three.csv',c]].map(([name,s])=>({name,mimeType:'text/csv',buffer:Buffer.from(s)})));
 if(await w.locator('[data-kit-run]').count())await w.locator('[data-kit-run]').press('Enter');
 await w.locator('.kw-out textarea[readonly]').first().waitFor();if(await h.getAttribute('aria-expanded')==='true')await h.press('Enter');
 const save=w.locator('.kw-out').getByRole('button',{name:'Save',exact:true}).first();await save.waitFor();
 const [f]=await Promise.all([p.waitForEvent('download'),save.press('Enter')]);assert.equal(f.suggestedFilename(),'merged.csv');
 const out=(await readFile(await f.path(),'utf8')).replace(/\r\n/g,'\n');console.log('NATIVE',engine,t.match,JSON.stringify(out));assert.equal(out,t.output);
 }finally{await p.close();}
 }}finally{await br.close();}
}
