// BASE_URL=https://<preview> node tests/qa/markdown-html-native-export.mjs chromium webkit
import {createRequire} from 'node:module';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const pw=createRequire(import.meta.url)('playwright-core'),base=process.env.BASE_URL ?? 'http://localhost:3202';
const engines=process.argv.slice(2); if(!engines.length) engines.push('chromium','webkit');
for(const engine of engines){
const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH}); try{
for(const [full,toc] of [[false,false],[false,true],[true,true]]){
const p=await b.newPage({viewport:{width:390,height:850},hasTouch:true,isMobile:true,acceptDownloads:true,locale:'en-US'});p.setDefaultTimeout(22000);
try{const slug='markdown-to-html';const res=await p.goto(base+'/en/'+slug,{waitUntil:'commit',timeout:45000});assert.equal(res.status(),200);
const w=p.locator('[data-kit-tool=markdown-to-html]'),h=w.locator('.tk-grab');await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=markdown-to-html] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},null,{timeout:45000});await h.press('Enter');await w.locator('[data-sheet=open]').waitFor();

assert.equal(await w.locator('#opt-from').inputValue(),'md');assert.equal(await w.locator('#opt-to').inputValue(),'html');
if(full){await w.getByRole('checkbox',{name:'Full HTML page',exact:true}).setChecked(true);await w.locator('#opt-title').fill('Café & <Planning>');await w.locator('#opt-theme').selectOption('none');}
if(toc)await w.getByRole('checkbox',{name:'Add a table of contents',exact:true}).setChecked(true);
const src=['# Café','# Café','','| Label | Qty |','| :--- | ---: |',String.raw`| A\|B | 42 |`,String.raw`| C:\\| 84 |`, '| `x\\|y` | 7 |'].join('\n');
await w.locator('textarea[id^=area-]').first().fill(src);
await p.waitForFunction(()=>document.querySelector('.kw-out textarea[readonly]')?.value.includes('84'));
await h.press('Enter');await w.locator('[data-sheet=shut]').waitFor();
const save=w.locator('.kw-out').getByRole('button',{name:'Save',exact:true});await save.scrollIntoViewIfNeeded();
const [d]=await Promise.all([p.waitForEvent('download',{timeout:20000}),save.press('Enter')]);const html=await readFile(await d.path(),'utf8');
const got=await p.evaluate(src=>{const d=new DOMParser().parseFromString(src,'text/html');return {rows:[...d.querySelectorAll('tr')].map(tr=>[...tr.children].map(c=>c.textContent)),links:[...d.querySelectorAll('a')].map(a=>a.getAttribute('href')),heads:[...d.querySelectorAll('h1')].map(e=>e.id),align:[...d.querySelectorAll('th')].map(e=>e.style.textAlign),title:d.title,css:d.querySelectorAll('style').length,code:d.querySelector('td code')?.textContent,numericAlign:[...d.querySelectorAll('tbody tr')].map(r=>r.cells[1]?.style.textAlign)};},html);
assert.equal(d.suggestedFilename(),'document.html');
assert.deepEqual(got,{
 rows:[['Label','Qty'],['A|B','42'],[String.raw`C:\\`,'84'],['x|y','7']],
 links:toc?['#café','#café-1']:[],heads:['café','café-1'],align:['left','right'],
 title:full?'Café & <Planning>':'',css:0,code:'x|y',numericAlign:['right','right','right']
});assert.equal(/^<!doctype html>/i.test(html),full);
console.log('PASS',engine,JSON.stringify({tool:slug,viewport:'phone',controls:{full,toc,...(full?{theme:'none',title:'Café & <Planning>'}:{})},filename:d.suggestedFilename(),bytes:Buffer.byteLength(html)}));
}finally{await p.close();}
}
}finally{await b.close();}
}
