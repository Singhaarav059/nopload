// BASE_URL=https://<preview> node tests/qa/data-option-oracles.mjs chromium webkit
import assert from 'node:assert/strict';
import pw from 'playwright-core';
const base=process.env.BASE_URL ?? 'http://localhost:3202';
async function run(engine){
 const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
 let pass=0,fail=0;
 try{
 const ctx=await b.newContext({viewport:{width:390,height:850},isMobile:true,hasTouch:true,locale:'en-US'});
 const p=await ctx.newPage();p.setDefaultTimeout(15000);let w;
 const go=async(slug)=>{
   const r=await p.goto(base+'/en/'+slug,{waitUntil:'commit',timeout:45000});assert.equal(r.status(),200);
   await p.waitForFunction(s=>{const n=document.querySelector('[data-kit-tool="'+s+'"] button.tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&typeof n[k]?.onClick==='function');},slug,{timeout:40000});
   w=p.locator('[data-kit-tool="'+slug+'"]');const h=w.locator('button.tk-grab');await h.tap();await w.locator('[data-sheet=open]').waitFor();
 };
 const f=(k,v)=>w.locator('#opt-'+k).fill(v), select=(k,v)=>w.locator('#opt-'+k).selectOption(v), toggle=(k,v)=>w.getByRole('checkbox',{name:k,exact:true}).setChecked(v), input=v=>w.locator('textarea[id^=area-]').first().fill(v);
 const snap=()=>w.locator('.kw-out').evaluate(e=>({text:e.querySelector('textarea[readonly]')?.value,stats:Object.fromEntries([...e.querySelectorAll('dt')].map(n=>[n.textContent.trim(),n.nextElementSibling.textContent.trim()])),err:e.querySelector('[role=alert]')?.textContent,tables:[...e.querySelectorAll('table')].map(t=>[...t.rows].map(r=>[...r.cells].map(c=>c.textContent.trim())))}));
 const check=async(label,expected)=>{
   try{
    let actual;for(let i=0;i<24;i++){actual=await snap();try{if(typeof expected==='string')assert.equal(actual.text,expected);else {if(expected.tables)assert.deepEqual(actual.tables,expected.tables);for(const [key,value] of Object.entries(expected.stats??{}))assert.equal(actual.stats[key],value);}pass++;console.log('PASS',engine,label);return;}catch{}await new Promise(r=>setTimeout(r,160));}
    throw Error('expected '+JSON.stringify(expected)+' got '+JSON.stringify(actual));
   }catch(e){fail++;console.log('FAIL',engine,label,e.message);}
 };
 const tool=async(slug,body)=>{try{await go(slug);await body();}catch(e){fail++;console.log('FAIL',engine,slug, String(e).slice(0,500));}};
 await tool('csv-duplicates',async()=>{
   await input('id;tag;qty\n1;"a;b";2\n2;"a;b";3\n2;"a;b";3\n3;c;4');
   await select('delim',';');await f('cols','');await select('keep','unique');
   await check('CSV duplicates all columns unique',{tables:[[['id','tag','qty'],['1','a;b','2'],['2','a;b','3'],['3','c','4']]],stats:{'Duplicate rows':'1'}});
   await select('keep','dupes');
   await check('CSV duplicates all columns duplicates',{tables:[[['id','tag','qty'],['2','a;b','3'],['2','a;b','3']]],stats:{'Duplicate rows':'1'}});
   await f('cols','tag');
   await check('CSV duplicates selected tag duplicates',{tables:[[['id','tag','qty'],['1','a;b','2'],['2','a;b','3'],['2','a;b','3']]],stats:{'Duplicate rows':'2'}});
   await select('keep','unique');
   await check('CSV duplicates selected tag unique',{tables:[[['id','tag','qty'],['1','a;b','2'],['3','c','4']]],stats:{'Duplicate rows':'2'}});
 });
 await tool('csv-missing',async()=>{
   await input('Key,Value,Label\nA,2,x\nB,,y\nC,8,');await select('delim',',');await f('fill','EMPTY');
   const report=[['Column','Missing','Share'],['Key','0','0%'],['Value','1','33.3%'],['Label','1','33.3%']];
   const head=['Key','Value','Label'];
   for(const [mode,answer] of [['report',null],['drop',[head,['A','2','x']]],['fill',[head,['A','2','x'],['B','EMPTY','y'],['C','8','EMPTY']]],['mean',[head,['A','2','x'],['B','5','y'],['C','8','EMPTY']]]]){
      await select('act',mode);await check('CSV missing '+mode,{tables:answer?[report,answer]:[report]});
   }
 });
 await tool('frequency-table',async()=>{
   await input('Beta,alpha\nbeta\nALPHA'); await select('split','lines');await select('chart','none');await select('sort','first');await f('top','0');
   const head=['Value','Count','Share','Running total'];
   await check('Frequency comma + new line first seen',{tables:[[head,['beta','2','50%','50%'],['alpha','2','50%','100%']]],stats:{Items:'4','Different values':'2'}});
   await select('sort','az');
   await check('Frequency alphabetical',{tables:[[head,['alpha','2','50%','50%'],['beta','2','50%','100%']]]});
   await select('sort','count');await f('top','1');
   await check('Frequency top one uses total denominator',{tables:[[head,['alpha','2','50%','50%']]],stats:{Items:'4','Different values':'2'}});
   await f('top','0');await select('split','line');await select('sort','first');
   await check('Frequency newline only preserves interior comma',{tables:[[head,['beta,alpha','1','33.3%','33.3%'],['beta','1','33.3%','66.7%'],['alpha','1','33.3%','100%']]],stats:{Items:'3'}});
   await input('Beta! ALPHA beta.');await select('split','words');await select('sort','count');
   await check('Frequency split words, strip punctuation and fold case',{tables:[[head,['beta','2','66.7%','66.7%'],['alpha','1','33.3%','100%']]]});
 });
 await tool('percentile-calculator',async()=>{
   await input('40 20 10 20');await f('v','20');
   for(const [pct,want] of [['0','10'],['25','17.5'],['90','34'],['100','40']]){
    await f('p',pct);await check('Percentile '+pct+' and tied rank',{stats:{['P'+pct]:want,'Rank of 20':'50th'}});
   }
   await f('v','35');await check('Percentile non-tied rank',{stats:{P100:'40','Rank of 35':'75th'}});
 });
 console.log('TOTAL',engine,pass,fail);return fail;
 }finally{await b.close();}
}
const result=await Promise.allSettled((process.argv.length > 2 ? process.argv.slice(2) : ['chromium','webkit']).map(run));console.log(result);if(result.some(x=>x.status==='rejected'||x.value))process.exitCode=1;