// Browser witnesses for all discrete settings in five text/calendar workspaces.
// BASE_URL=https://<preview> node tests/qa/text-calendar-option-oracles.mjs chromium webkit
// Inputs drive the same mounted controls as a phone user; expected data are literals.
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
 const snap=()=>w.locator('.kw-out').evaluate(e=>({text:e.querySelector('textarea[readonly]')?.value,stats:Object.fromEntries([...e.querySelectorAll('dt')].map(n=>[n.textContent.trim(),n.nextElementSibling.textContent.trim()])),err:e.querySelector('[role=alert]')?.textContent}));
 const check=async(label,expected)=>{
   try{
    let actual;for(let i=0;i<24;i++){actual=await snap();try{if(typeof expected==='string')assert.equal(actual.text,expected);else for(const [key,value] of Object.entries(expected))assert.equal(actual.stats[key],value);pass++;console.log('PASS',engine,label);return;}catch{}await new Promise(r=>setTimeout(r,160));}
    throw Error('expected '+JSON.stringify(expected)+' got '+JSON.stringify(actual));
   }catch(e){fail++;console.log('FAIL',engine,label,e.message);}
 };
 const tool=async(slug,body)=>{try{await go(slug);await body();}catch(e){fail++;console.log('FAIL',engine,slug, String(e).slice(0,500));}};
 await tool('date-difference',async()=>{
   const incl='Include the end day';await f('a','2024-02-28');await f('b','2024-03-01');await toggle(incl,false);
   await check('Date leap span exclusive',{Days:'2',Hours:'48',Weekdays:'2'});await toggle(incl,true);
   await check('Date leap span inclusive',{Days:'3',Hours:'72',Weekdays:'3'});
   await f('a','2024-03-01');await f('b','2024-02-28');await check('Date reverse inclusive',{Days:'-3',Hours:'-72',Weekdays:'-3'});await toggle(incl,false);
   await check('Date reverse exclusive',{Days:'-2',Hours:'-48',Weekdays:'-2'});
 });
 await tool('add-days',async()=>{
   for(const [unit,date,n,want] of [['d','2024-01-31','1','2024-02-01'],['bd','2024-02-02','1','2024-02-05'],['w','2024-01-31','1','2024-02-07'],['m','2024-01-31','1','2024-02-29'],['y','2024-02-29','1','2025-02-28'],['bd','2024-02-05','-1','2024-02-02'],['d','2024-02-29','0','2024-02-29']]){
     await f('d',date);await f('n',n);await select('unit',unit);await check('Add '+unit+' '+date+' '+n,{ISO:want});
   }
 });
 await tool('time-calculator',async()=>{
   await input('25h + 90');await f('x','1');
   for(const [bare,seconds,hms,dhms,clock] of [
    ['m','95,400','26:30:00','1d 2h 30m','02:30:00 (+1 day)'],
    ['h','414,000','115:00:00','4d 19h','19:00:00 (+4 days)'],
    ['s','90,090','25:01:30','1d 1h 1m 30s','01:01:30 (+1 day)']]){
     await select('bare',bare);for(const [fmt,res] of [['hms',hms],['dhms',dhms],['clock',clock]]){await select('as',fmt);await check('Time '+bare+'/'+fmt,{Result:res,'In seconds':seconds});}
   }
   await input('90');await select('bare','s');await select('as','hms');await f('x','0.5');await check('Time multiplier one half',{Result:'0:00:45','In seconds':'45'});await f('x','0');await check('Time multiplier zero',{Result:'0:00:00','In seconds':'0'});
 });
 await tool('trim-whitespace',async()=>{
   const uni='Also non-breaking and other Unicode spaces',ends='Also blank lines at the top and bottom';
   const source='\n \u00a0X\u00a0 \n\n';await input(source);
   for(const [side,yes,no] of [['both','X','\u00a0X\u00a0'],['start','X\u00a0 ','\u00a0X\u00a0 '],['end',' \u00a0X',' \u00a0X\u00a0']]){
     await select('side',side);for(const [unicode,x] of [[true,yes],[false,no]]){await toggle(uni,unicode);for(const outer of [true,false]){await toggle(ends,outer);await check('Trim '+side+' Unicode='+unicode+' outer='+outer,outer?x:'\n'+x+'\n\n');}}
   }
 });
 await tool('remove-empty-lines',async()=>{
   await input('\nA\n\n\n \n\t\nB\n\n');
   for(const [mode,spaces,out] of [['all',true,'A\nB'],['all',false,'A\n \n\t\nB'],['squeeze',true,'A\n\nB'],['squeeze',false,'A\n\n \n\t\nB']]){
    await select('mode',mode);await toggle('Lines of only spaces or tabs count as empty',spaces);await check('Empty '+mode+' spaces='+spaces,out);
   }
 });
 console.log('TOTAL',engine,pass,fail);return fail;
 }finally{await b.close();}
}
const engines=process.argv.slice(2);
const result=await Promise.allSettled((engines.length ? engines : ['chromium','webkit']).map(run));console.log(result);if(result.some(x=>x.status==='rejected'||x.value))process.exitCode=1;