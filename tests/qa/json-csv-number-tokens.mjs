// BASE_URL=https://<preview> node tests/qa/json-csv-number-tokens.mjs webkit
import {createRequire} from 'node:module';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const pw=createRequire(process.env.PW_PACKAGE??import.meta.url)('playwright-core');
const fixture='{"result":{"records":[{"id":900719925474099312345,"detail":{"delta":-0,"positive":1e+99},"values":[900719925474099312346,{"n":-0.00}]}]}}';
const expected={flat:'id;detail.delta;detail.positive;values.0;values.1.n\n900719925474099312345;-0;1e+99;900719925474099312346;-0.00',join:'id;detail.delta;detail.positive;values\n900719925474099312345;-0;1e+99;"900719925474099312346; {""n"":-0.00}"',json:'id;detail.delta;detail.positive;values\n900719925474099312345;-0;1e+99;"[900719925474099312346,{""n"":-0.00}]"'};
for(const engine of process.argv.slice(2)){const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});try{
 for(const mode of Object.keys(expected)){const p=await b.newPage({viewport:{width:390,height:850},acceptDownloads:true,hasTouch:true,isMobile:true,locale:'en-US'});p.setDefaultTimeout(26000);try{
 const slug='json-to-csv',res=await p.goto((process.env.BASE_URL??'http://localhost:3202')+'/en/'+slug,{waitUntil:'commit'});assert.equal(res.status(),200);
 const w=p.locator('[data-kit-tool=json-to-csv]'),h=w.locator('.tk-grab');
 await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=json-to-csv] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},null,{timeout:50000});
 await h.press('Enter');await w.locator('[data-sheet=open]').waitFor();await w.locator('#opt-odelim').selectOption(';');
 await w.locator('#opt-arr').selectOption(mode);
 const bom=w.getByRole('checkbox',{name:/Excel-friendly/});if(!(await bom.isChecked()))await bom.press('Space');
 await w.locator('textarea[id^=area-]').first().fill(fixture);await p.waitForFunction(() => {
   const output = document.querySelector('[data-kit-tool="json-to-csv"] .kw-out textarea[readonly]');
   return output?.value.includes('900719925474099312345') && output.value.includes('900719925474099312346');
 });
 await h.press('Enter');await w.locator('[data-sheet=shut]').waitFor();
 const save=w.locator('.kw-out').getByRole('button',{name:'Save',exact:true}).first();
 const [d]=await Promise.all([p.waitForEvent('download'),save.press('Enter')]);assert.equal(d.suggestedFilename(),'data.csv');
 const out=(await readFile(await d.path(),'utf8')).replace(/\r\n/g,'\n');console.log('NATIVE',engine,mode,JSON.stringify(out));assert.equal(out,'\ufeff'+expected[mode]);
 }finally{await p.close();}}
 }finally{await b.close();}}
