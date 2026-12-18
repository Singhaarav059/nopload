// BASE_URL=https://<preview> node tests/qa/json-sort-native-exports.mjs chromium webkit
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const fixtures=[
 {order:'asc',deep:true,arrays:false,ind:'2',keys:['dup','dup','item10','item2','nested','z'],inner:['b','c'],arr:['"item10"','"item2"','"item1"']},
 {order:'desc',deep:false,arrays:true,ind:'4',keys:['z','nested','item2','item10','dup','dup'],inner:['c','b'],arr:['"item2"','"item10"','"item1"']},
 {order:'natural',deep:true,arrays:true,ind:'tab',keys:['dup','dup','item2','item10','nested','z'],inner:['b','c'],arr:['"item1"','"item2"','"item10"']},
];
const input='{"z":-0,"item10":900719925474099312345,"dup":"first","nested":{"c":1e+99,"b":-0.0},"item2":["item10","item2","item1"],"dup":"last"}';
function oracle(t){
 const w=t.ind==='tab'?'\t':' '.repeat(Number(t.ind));
 const dup=['"first"','"last"'], ns={c:'1e+99',b:'-0.0'};
 const fields={z:'-0',item10:'900719925474099312345',item2:'[\n'+t.arr.map(x=>w+w+x).join(',\n')+'\n'+w+']',nested:'{\n'+t.inner.map(k=>w+w+JSON.stringify(k)+': '+ns[k]).join(',\n')+'\n'+w+'}'};
 return '{\n'+t.keys.map(k=>w+JSON.stringify(k)+': '+(k==='dup'?dup.shift():fields[k])).join(',\n')+'\n}';
}
if(process.env.ORACLE_SOURCE){
 const {formatJsonLossless}=await import(process.env.ORACLE_SOURCE);
 for(const t of fixtures){const coll=new Intl.Collator('en-US',{numeric:t.order==='natural'});
  assert.equal(formatJsonLossless(input,{indent:t.ind==='tab'?'\t':+t.ind,organize:{compare:(a,b)=>(t.order==='desc'?-1:1)*coll.compare(a,b),nested:t.deep,arrays:t.arrays}}),oracle(t));
  console.log('SOURCE PASS',t.order);
 }
}else{
 const pw=createRequire(process.env.PW_PACKAGE??import.meta.url)('playwright-core');
 for(const engine of process.argv.slice(2)){
  const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
  try{for(const t of fixtures){
   const p=await b.newPage({viewport:{width:390,height:850},hasTouch:true,isMobile:true,acceptDownloads:true,locale:'en-US'});p.setDefaultTimeout(26000);
   try{
    const slug='json-sort-keys',r=await p.goto((process.env.BASE_URL??'http://localhost:3202')+'/en/'+slug,{waitUntil:'commit',timeout:45000});assert.equal(r.status(),200);
    const w=p.locator('[data-kit-tool=json-sort-keys]'),h=w.locator('.tk-grab');
    await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=json-sort-keys] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},null,{timeout:50000});
    await h.press('Enter');await w.locator('[data-sheet=open]').waitFor();
    await w.locator('#opt-order').selectOption(t.order);await w.locator('#opt-ind').selectOption(t.ind);
    for(const [label,value] of [['Nested objects too',t.deep],['Also sort arrays of plain values',t.arrays]]){
     const c=w.getByRole('checkbox',{name:label,exact:true});if(await c.isChecked()!==value)await c.press('Space');assert.equal(await c.isChecked(),value);
    }
    await w.locator('textarea[id^=area-]').first().fill(input);
    await p.waitForFunction(expected=>document.querySelector('.kw-out textarea[readonly]')?.value===expected,oracle(t));
    await h.press('Enter');await w.locator('[data-sheet=shut]').waitFor();
    const save=w.locator('.kw-out').getByRole('button',{name:'Save',exact:true});await save.waitFor({state:'visible'});
    const [d]=await Promise.all([p.waitForEvent('download',{timeout:26000}),save.press('Enter')]);
    assert.equal(d.suggestedFilename(),'sorted.json');
    const out=await readFile(await d.path(),'utf8');assert.equal(out,oracle(t));assert.equal(JSON.parse(out).dup,'last');assert(Object.is(JSON.parse(out).z,-0));
    console.log('PASS',engine,JSON.stringify({tool:slug,viewport:'phone',controls:{order:t.order,deep:t.deep,arrays:t.arrays,ind:t.ind},filename:d.suggestedFilename(),bytes:Buffer.byteLength(out)}));
   }finally{await p.close();}
  }}finally{await b.close();}
 }
}
