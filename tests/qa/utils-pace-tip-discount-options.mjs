// BASE_URL=https://<preview> node tests/qa/utils-pace-tip-discount-options.mjs chromium webkit
import {createRequire} from 'node:module';import assert from 'node:assert/strict';
const req=createRequire(import.meta.url),pw=req('playwright-core');
const host=process.env.BASE_URL ?? 'http://localhost:3202';
async function run(engine){
const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
let n=0;
try{
const p=await b.newPage({viewport:{width:390,height:850},locale:'en-US',hasTouch:true,isMobile:true});p.setDefaultTimeout(18000);
let w;
const open=async slug=>{const r=await p.goto(host+'/en/'+slug,{waitUntil:'commit',timeout:45000});assert.equal(r.status(),200);w=p.locator('[data-kit-tool='+slug+']');const h=w.locator('.tk-grab');await p.waitForFunction(slug=>{const n=document.querySelector('[data-kit-tool='+slug+'] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},slug,{timeout:35000});await h.tap();await w.locator('[data-sheet=open]').waitFor();};
const f=(k,v)=>w.locator('#opt-'+k).fill(v),sel=(k,v)=>w.locator('#opt-'+k).selectOption(v),toggle=(k,v)=>w.getByRole('checkbox',{name:k,exact:true}).setChecked(v);
const read=()=>w.locator('.kw-out').evaluate(e=>Object.fromEntries([...e.querySelectorAll('dt')].map(k=>[k.textContent,k.nextElementSibling.textContent])));
const stat=async(label,expect)=>{await p.waitForFunction(expected=>{const actual=Object.fromEntries([...document.querySelectorAll('.kw-out dt')].map(k=>[k.textContent,k.nextElementSibling.textContent]));return Object.entries(expected).every(([k,v])=>actual[k]===v);},expect,{timeout:6000}).catch(async e=>{throw Error(label+' observed '+JSON.stringify(await read()),{cause:e});});console.log('PASS',engine,label,expect);n++;};
await open('tip-calculator');await f('bill','101');await f('tip','15');await f('people','3');await sel('cur','$');
await toggle('Round each share up',false);await stat('Tip exact cents and default split',{Tip:'$15.15',Total:'$116.15','Each person':'$38.72'});
await toggle('Round each share up',true);await stat('Tip rounds each share up only',{Tip:'$15.15',Total:'$116.15','Each person':'$39'});
await sel('cur','');await stat('Tip no currency symbol',{Tip:'15.15',Total:'116.15','Each person':'39'});
await open('discount-calculator');await f('p','200');await f('d','20');await f('d2','25');await f('tax','10');await sel('cur','€');
await stat('Discount compounds before tax',{'You pay':'€132','You save':'€80','Effective discount':'40%'});
await f('d2','0');await f('tax','0');await stat('Discount single without tax',{'You pay':'€160','You save':'€40','Effective discount':'20%'});
await f('d','100');await stat('Discount hundred percent',{'You pay':'€0','You save':'€200','Effective discount':'100%'});
await open('pace-calculator');await sel('unit','km');await sel('find','pace');await sel('d','5k');await f('t','25:00');
await stat('Pace from 5K and 25:00',{Pace:'5:00 /km','Pace per mile':'8:03 /mi',Time:'25:00',Distance:'5 km',Speed:'12 km/h'});
await sel('find','dist');await f('t','30:00');await f('p','6:00');await stat('Distance from pace and time',{Pace:'6:00 /km',Time:'30:00',Distance:'5 km'});
const raceMatrix=[
 ['5k','5 km','40:00','3.11 mi','24:51'],['10k','10 km','1:20:00','6.21 mi','49:43'],
 ['21.0975','21.1 km','2:48:47','13.11 mi','1:44:53'],['42.195','42.2 km','5:37:34','26.22 mi','3:29:45'],
];
for(const unit of ['km','mi']){
 await sel('unit',unit);await sel('find','time');await f('p','8:00');
 for(const [k,km,kmTime,mi,miTime] of raceMatrix){
  await sel('d',k);await sel('find','time');
  const distance=unit==='mi'?mi:km,time=unit==='mi'?miTime:kmTime;
  await stat('Race '+k+' '+unit+' time',{Pace:'8:00 /'+unit,Time:time,Distance:distance});
  await sel('find','pace');await f('t',time);
  await stat('Race '+k+' '+unit+' pace',{Pace:'8:00 /'+unit,Time:time,Distance:distance});
 }
}
await sel('d','__custom__');await w.getByRole('spinbutton',{name:'Distance, custom',exact:true}).fill('5');await w.getByRole('spinbutton',{name:'Distance, custom',exact:true}).press('Tab');
await sel('find','time');await f('p','8:00');await stat('Custom 5 means 5 miles',{Distance:'5 mi',Time:'40:00'});
await sel('find','dist');await f('t','30:00');await f('p','6:00');await stat('Miles distance calculation ignores preset input',{Distance:'5 mi',Time:'30:00'});
await sel('find','time');await stat('Custom 5 survives mode switch',{Distance:'5 mi',Time:'30:00'});
await p.evaluate(()=>localStorage.setItem('allkit:settings:kit:pace-calculator',JSON.stringify({unit:'mi',find:'time',d:'10'})));
await open('pace-calculator');
await w.getByRole('spinbutton',{name:'Distance, custom',exact:true}).waitFor();
assert.equal(await w.getByRole('spinbutton',{name:'Distance, custom',exact:true}).inputValue(),'10');
assert.equal(await w.locator('#opt-unit').inputValue(),'mi');
await f('p','8:00');await w.locator('.kw-out dd').filter({hasText:/^1:20:00$/}).waitFor();
await stat('Saved old numeric 10 remains 10 miles',{Distance:'10 mi',Time:'1:20:00'});
await p.evaluate(()=>localStorage.setItem('allkit:settings:kit:pace-calculator',JSON.stringify({unit:'mi',find:'time',d:'21.0975'})));
await open('pace-calculator');
await p.waitForFunction(()=>document.querySelector('#opt-d')?.value==='21.0975'&&document.querySelector('#opt-unit')?.value==='mi');
await f('p','8:00');await w.locator('.kw-out dd').filter({hasText:/^1:44:53$/}).waitFor();
await stat('Saved half preset retains its fixed race distance',{Distance:'13.11 mi',Time:'1:44:53'});
console.log('TOTAL',engine,b.version(),n);
}finally{await b.close();}
}
const out=await Promise.allSettled((process.argv.length>2?process.argv.slice(2):['chromium','webkit']).map(run));console.log(out);if(out.some(x=>x.status==='rejected'))process.exitCode=1;