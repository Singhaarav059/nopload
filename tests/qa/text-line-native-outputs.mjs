// BASE_URL=https://<preview> node tests/qa/text-line-native-outputs.mjs chromium webkit
import {createRequire} from 'node:module';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const req=createRequire(import.meta.url),pw=req('playwright-core'); const base=process.env.BASE_URL ?? 'http://localhost:3202';
async function run(engine){const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});try{
const p=await b.newPage({viewport:{width:390,height:850},hasTouch:true,isMobile:true,acceptDownloads:true,locale:'en-US'});p.setDefaultTimeout(18000);let w,h;
const open=async slug=>{const res=await p.goto(base+'/en/'+slug,{waitUntil:'commit',timeout:45000});assert.equal(res.status(),200);w=p.locator('[data-kit-tool='+slug+']');h=w.locator('.tk-grab');await p.waitForFunction(slug=>{const n=document.querySelector('[data-kit-tool='+slug+'] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},slug,{timeout:40000});await h.tap();await w.locator('[data-sheet=open]').waitFor();};
const set=(k,v)=>w.locator('#opt-'+k).selectOption(v),f=(k,v)=>w.locator('#opt-'+k).fill(v),tick=(k,v)=>w.getByRole('checkbox',{name:k,exact:true}).setChecked(v),input=v=>w.locator('textarea[id^=area-]').first().fill(v);
const out=w=>w.locator('.kw-out textarea[readonly]');
const visible=async(expected)=>p.waitForFunction(expected=>document.querySelector('.kw-out textarea[readonly]')?.value===expected,expected,{timeout:7500});
const audit=async(label,v)=>{await visible(v);assert.equal(await out(w).inputValue(),v);console.log('PASS',engine,label);};
const saved=async()=>{await h.press('Enter');await w.locator('[data-sheet=shut]').waitFor();const [d]=await Promise.all([p.waitForEvent('download',{timeout:12000}),w.locator('.kw-out').getByRole('button',{name:'Save',exact:true}).click()]);const str=await readFile(await d.path(),'utf8');await h.press('Enter');await w.locator('[data-sheet=open]').waitFor();return str;};
await open('join-lines');await set('mode','join');await set('sep',',');await set('quote','"');await f('wrap','[ ]');await tick('Trim each item',true);await tick('Skip empty items',true);
await input('\u00a0Café\u00a0\n\n東京\n"bonjour"');
const regular='["Café","東京","\\\"bonjour\\\""]';await audit('Quoted wrap with Unicode/NBSP',regular);assert.deepEqual(JSON.parse(await saved()),['Café','東京','"bonjour"']);console.log('PASS',engine,'Native regular quoted list');
const slash=String.fromCharCode(92),path='C:'+slash+'Users'+slash+'Ada'+slash;
const values=[slash+'begin',path,'Il dit "oui", puis \'oui\' et '+String.fromCharCode(96)+'oui'+String.fromCharCode(96),'東京'];
await input(values.join('\n'));
// Independent decoder for backslash-escaped quotes, not an eval or a CSV parser.
const decode=(txt,quote)=>{
 assert(txt.startsWith('[')&&txt.endsWith(']'));let at=1;const parts=[];
 while(at<txt.length-1){assert.equal(txt[at++],quote);let item='',done=false;
  while(at<txt.length-1){const c=txt[at++];if(c===quote){done=true;break;}if(c===slash){const escaped=txt[at++];assert(escaped===slash||escaped===quote);item+=escaped;}else item+=c;}
  assert(done,'Unclosed item');parts.push(item);
  if(at<txt.length-1)assert.equal(txt[at++],',');
 }
 return parts;
};
const expectedDouble=JSON.stringify(values);
await audit('Quoted backslashes and embedded double quotes',expectedDouble);
for(const quote of ['"', "'", String.fromCharCode(96)]){
 // Use a fresh context: a headless WebKit session can suppress repeated same-name TXT downloads.
 const c=await b.newContext({viewport:{width:390,height:850},hasTouch:true,isMobile:true,acceptDownloads:true,locale:'en-US'});
 try{
  const page=await c.newPage();page.setDefaultTimeout(23000);
  await page.goto(base+'/en/join-lines',{waitUntil:'commit',timeout:45000});
  const scope=page.locator('[data-kit-tool=join-lines]'),handle=scope.locator('.tk-grab');
  await page.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=join-lines] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);});
  await handle.tap();await scope.locator('[data-sheet=open]').waitFor();
  await scope.locator('#opt-sep').selectOption(',');await scope.locator('#opt-quote').selectOption(quote);await scope.locator('#opt-wrap').fill('[ ]');
  await scope.locator('textarea[id^=area-]').first().fill(values.join('\n'));
  const expected='['+values.map(v=>quote+v.split(slash).join(slash+slash).split(quote).join(slash+quote)+quote).join(',')+']';
  await page.waitForFunction(e=>document.querySelector('.kw-out textarea[readonly]')?.value===e,expected);
  await handle.press('Enter');await scope.locator('[data-sheet=shut]').waitFor();
  const save=scope.locator('.kw-out').getByRole('button',{name:'Save',exact:true});await save.scrollIntoViewIfNeeded();
  const [d]=await Promise.all([page.waitForEvent('download',{timeout:23000}),save.press('Enter')]);const file=await readFile(await d.path(),'utf8');
  assert.equal(file,expected);assert.deepEqual(quote==='"'?JSON.parse(file):decode(file,quote),values);
  console.log('PASS',engine,'Native quote roundtrip '+quote);
 }finally{await c.close();}
}
await set('quote','');await audit('Raw join preserves backslashes without escaping','['+values.join(',')+']');
await set('mode','split');await set('sep','|');await tick('Trim each item',false);await tick('Skip empty items',false);await input(' café |東京||\u00a0 fin\u00a0');await audit('Split preserves deliberate empty and whitespace',' café \n東京\n\n\u00a0 fin\u00a0');
await open('remove-duplicate-lines');
await input('  CAFÉ\u00a0\ncafé\n東京\n東京\n\nunique');await tick('Ignore upper and lower case',true);await tick('Ignore spaces at the line ends',true);await tick('Remove empty lines too',true);await tick('Sort the result',false);
await set('keep','first');await audit('Keep first original spelling and whitespace','  CAFÉ\u00a0\n東京\nunique');
await set('keep','last');await audit('Keep last original spelling','café\n東京\nunique');
await set('keep','none');await tick('Show what was removed',true);await audit('Keep only non-repeated','unique');
const s=await w.locator('.kw-out').evaluate(e=>({stats:Object.fromEntries([...e.querySelectorAll('dt')].map(x=>[x.textContent,x.nextElementSibling.textContent])),rows:[...e.querySelectorAll('tbody tr')].map(x=>[...x.cells].map(c=>c.textContent))}));assert.deepEqual(s.stats,{'Lines before':'6','Lines after':'1',Removed:'5'});assert.deepEqual(s.rows,[['café','2'],['東京','2']]);assert.equal(await saved(),'unique');console.log('PASS',engine,b.version(),'Native unique result + exact report');
}finally{await b.close();}}
const z=await Promise.allSettled(process.argv.slice(2).map(run));console.log(z);if(z.some(r=>r.status==='rejected'))process.exitCode=1;