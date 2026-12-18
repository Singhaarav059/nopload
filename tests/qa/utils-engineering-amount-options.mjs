// BASE_URL=https://<preview> node tests/qa/utils-engineering-amount-options.mjs chromium webkit
import {createRequire} from 'node:module';import assert from 'node:assert/strict';
const req=createRequire(import.meta.url),pw=req('playwright-core');const host=process.env.BASE_URL ?? 'http://localhost:3202';
async function run(engine){
const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
try{
 const p=await b.newPage({viewport:{width:390,height:850},isMobile:true,hasTouch:true,locale:'en-US'});p.setDefaultTimeout(15000);let w;
 const open=async slug=>{const r=await p.goto(host+'/en/'+slug,{waitUntil:'commit',timeout:45000});assert.equal(r.status(),200);w=p.locator('[data-kit-tool='+slug+']');const h=w.locator('.tk-grab');await p.waitForFunction(slug=>{const n=document.querySelector('[data-kit-tool='+slug+'] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},slug,{timeout:40000});await h.tap();await w.locator('[data-sheet=open]').waitFor();};
 const f=(k,v)=>w.locator('#opt-'+k).fill(v),sel=(k,v)=>w.locator('#opt-'+k).selectOption(v),input=v=>w.locator('textarea[id^=area-]').first().fill(v);
 const rows=()=>w.locator('.kw-out table tbody tr').evaluateAll(xs=>xs.map(tr=>[...tr.cells].map(td=>td.textContent)));
 const wait=async(label,expected)=>{await p.waitForFunction(expected=>{const actual=[...document.querySelectorAll('.kw-out table tbody tr')].map(tr=>[...tr.cells].map(td=>td.textContent));return JSON.stringify(actual)===JSON.stringify(expected);},expected,{timeout:8000}).catch(async e=>{throw Error(label+' actual '+JSON.stringify(await rows()),{cause:e});});console.log('PASS',engine,label);};
 await open('scientific-calculator');await sel('ang','deg');await sel('not','plain');await f('dp','2');await input('sin(30)\n-2^2\n2^3^2\n7!');
 await wait('Degrees, unary precedence, right-associative power and factorial',[['sin(30)','0.5'],['-2^2','-4'],['2^3^2','512'],['7!','5,040']]);
 await sel('ang','rad');await input('sin(pi/2)\ncos(pi)');await wait('Radians + pi',[['sin(pi/2)','1'],['cos(pi)','-1']]);
 await sel('not','sci');await input('0.00125\n-1200');await wait('Scientific two places',[['0.00125','1.25e-3'],['-1200','-1.20e+3']]);
 await sel('not','eng');await input('0.00012\n12.345\n999.999\n-0.999999\n5e-324\n-5e-324\n1.7976931348623157e308\n1/0\n0');
 await wait('Engineering finite exponent edges and signs',[['0.00012','120e-6'],['12.345','12.35e+0'],['999.999','1e+3'],['-0.999999','-1e+0'],['5e-324','4.94e-324'],['-5e-324','-4.94e-324'],['1.7976931348623157e308','179.77e+306'],['1/0','∞'],['0','0']]);
 await f('dp','0');await input('5e-324\n999.9\n-999.9\n0');
 await wait('Engineering zero decimals and exponent carry',[['5e-324','5e-324'],['999.9','1e+3'],['-999.9','-1e+3'],['0','0']]);
 await open('amount-in-words');await f('n','42.25');
 const field=w.locator('.kw-out textarea[readonly]');
 const words=async(label,v)=>{await p.waitForFunction(x=>document.querySelector('.kw-out textarea[readonly]')?.value===x,v,{timeout:8000});assert.equal(await field.inputValue(),v);console.log('PASS',engine,label,v);};
 for(const [v,head,cents] of [['inr','Rupees','Paise'],['usd','Dollars','Cents'],['eur','Euros','Cents'],['gbp','Pounds','Pence']]){await sel('cur',v);await words(v,head+' Forty-Two and Twenty-Five '+cents+' Only');}
 await sel('cur','usd');await f('n','-1.25');await words('Single sign for negative dollars','Dollars Minus One and Twenty-Five Cents Only');
 await f('n','-0.25');await words('Negative cents below one major unit','Dollars Minus Zero and Twenty-Five Cents Only');
 await f('n','-0.001');await words('Rounded zero has no minus sign','Dollars Zero Only');
 console.log('TOTAL',engine,b.version(),12);
}finally{await b.close();}
}
const a=await Promise.allSettled((process.argv.length>2?process.argv.slice(2):['chromium','webkit']).map(run));console.log(a);if(a.some(x=>x.status==='rejected'))process.exitCode=1;