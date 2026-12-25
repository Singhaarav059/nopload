// Requires Python 3 for the independent ZIP/CRC oracle.
// BASE_URL=https://<preview> node tests/qa/batch-renamer-native-exports.mjs chromium webkit
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const pw=createRequire(import.meta.url)('playwright-core');
const shared=[['draft 10.txt','Tenth Ω record'],['draft 2.Txt','Second 東京 record']];
const cases=[
 {id:'step-sorted-payloads',options:{pattern:'{n}-{name}',start:'10',step:'2',pad:'3',sort:'name',case:'keep'},files:[...shared,['draft 1.txt','First π record']],expected:[['010-draft 1.txt','First π record'],['012-draft 2.txt',shared[1][1]],['014-draft 10.txt',shared[0][1]]]},
 {id:'given',options:{pattern:'{n}-{name}.{ext}',start:'7',pad:'2',sort:'given',case:'keep'},files:shared,expected:[['07-draft 10.txt',shared[0][1]],['08-draft 2.Txt',shared[1][1]]]},
 {id:'numeric-sort-replace',options:{pattern:'{n}-{name}',start:'4',pad:'3',sort:'name',case:'lower',find:'draft',rep:'Release'},files:shared,expected:[['004-release 2.txt',shared[1][1]],['005-release 10.txt',shared[0][1]]]},
 {id:'unique-names',options:{pattern:'intake',start:'1',step:'2',pad:'3',sort:'given',case:'keep'},files:shared,expected:[['intake.txt',shared[0][1]],['intake-2.txt',shared[1][1]]]},
 {id:'literal-source-tokens',options:{pattern:'{name} [copy {n}].{ext}',start:'1',pad:'2',sort:'given',case:'keep'},files:[['Template {n} $&.TXT','Template source one'],['Notes {date}.md','Template source two']],expected:[['Template {n} $& [copy 01].TXT','Template source one'],['Notes {date} [copy 02].md','Template source two']]}
];
const zipRows=path=>JSON.parse(execFileSync('python3',['-c','import json,sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps([[i.filename,z.read(i).decode("utf8")] for i in z.infolist()]))',path],{encoding:'utf8'}));
const engines=process.argv.slice(2); if(!engines.length)engines.push('chromium','webkit');
const base=process.env.BASE_URL ?? 'http://localhost:3202';
for(const engine of engines){
 const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
 try { for(const sample of cases){
  const p=await b.newPage({viewport:{width:390,height:850},hasTouch:true,isMobile:true,acceptDownloads:true,locale:'en-US'});p.setDefaultTimeout(24000);
  try {
   const slug='batch-file-renamer',res=await p.goto(base+'/en/'+slug,{waitUntil:'commit',timeout:45000});assert.equal(res.status(),200);
   const w=p.locator('[data-kit-tool='+slug+']'),h=w.locator('.tk-grab');
   await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=batch-file-renamer] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},null,{timeout:50000});
   await h.press('Enter');await w.locator('[data-sheet=open]').waitFor();
   for(const [option,value] of Object.entries(sample.options)){
    const field=w.locator('#opt-'+option);
    if(option==='sort'||option==='case')await field.selectOption(value);else await field.fill(value);
   }
   await h.press('Enter');await w.locator('[data-sheet=shut]').waitFor();
   await w.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles(sample.files.map(([name,text])=>({name,mimeType:'text/plain',buffer:Buffer.from(text,'utf8')})));
   const save=w.locator('[data-gallery-zip]');await save.scrollIntoViewIfNeeded();
   const [d]=await Promise.all([p.waitForEvent('download',{timeout:25000}),save.press('Enter')]);
   assert.equal(d.suggestedFilename(),'renamed.zip');
   const path=await d.path(),zip=await readFile(path),out=zipRows(path);
   assert.deepEqual(out,sample.expected,`${engine} ${sample.id}`);
   console.log('PASS',engine,JSON.stringify({tool:slug,viewport:'phone',case:sample.id,controls:sample.options,filename:d.suggestedFilename(),bytes:zip.length}));
  } finally {await p.close();}
 } } finally {await b.close();}
}
