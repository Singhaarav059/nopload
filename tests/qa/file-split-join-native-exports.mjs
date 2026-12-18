// Requires Python 3 for ZIP/CRC parsing.
// BASE_URL=https://<preview> node tests/qa/file-split-join-native-exports.mjs chromium webkit
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const pw=createRequire(import.meta.url)('playwright-core');
const testcases=[
 {id:'exact-count',by:'count',count:'6',sums:true,source:Buffer.from('abcdefghij'),expectedSizes:[2,2,2,2,1,1]},
 {id:'even-count-no-checksum',by:'count',count:'4',sums:false,source:Buffer.from('xy z0123'),expectedSizes:[2,2,2,2]},
 {id:'nonempty-cap',by:'count',count:'5',sums:false,source:Buffer.from('ABC'),expectedSizes:[1,1,1]},
 {id:'custom-size',by:'size',size:'0.1',sums:false,source:Buffer.alloc(110000,65),expectedSizes:[104858,5142]},
];
const unzip=path=>JSON.parse(execFileSync('python3',['-c','import sys,zipfile,json,base64; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps([[i.filename,base64.b64encode(z.read(i)).decode("ascii")] for i in z.infolist()]))',path],{encoding:'utf8',maxBuffer:1024*1024})).map(([name,b64])=>({name,buffer:Buffer.from(b64,'base64')}));
const engines=process.argv.slice(2);if(!engines.length)engines.push('chromium','webkit');
const base=process.env.BASE_URL ?? 'http://localhost:3202';
for(const engine of engines){
 const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
 try{for(const t of testcases){
  const p=await b.newPage({viewport:{width:390,height:850},hasTouch:true,isMobile:true,acceptDownloads:true,locale:'en-US'});p.setDefaultTimeout(24000);
  try{
   const open=async slug=>{
    const res=await p.goto(base+'/en/'+slug,{waitUntil:'commit',timeout:45000});assert.equal(res.status(),200);
    const w=p.locator('[data-kit-tool='+slug+']'),h=w.locator('.tk-grab');
    await p.waitForFunction(slug=>{const n=document.querySelector('[data-kit-tool='+slug+'] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},slug,{timeout:50000});
    await h.press('Enter');await w.locator('[data-sheet=open]').waitFor();return{w,h};
   };
   const upload=(w,items)=>w.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles(items.map(x=>({...x,mimeType:'text/plain'})));
   const save=async button=>{await button.waitFor({state:'visible'});assert.equal(await button.isEnabled(),true);const [d]=await Promise.all([p.waitForEvent('download',{timeout:25000}),button.press('Enter')]);return d;};
   const {w,h}=await open('file-splitter');
   await w.locator('#opt-by').selectOption(t.by);
   if(t.by==='count')await w.locator('#opt-n').fill(t.count);
   else {await w.locator('#opt-mb').selectOption('__custom__');const customSize=w.getByLabel('Part size, custom',{exact:true});await customSize.fill(t.size);await customSize.press('Tab');}
   const checkbox=w.getByRole('checkbox',{name:'Add a SHA-256 checksum file',exact:true});
   if(await checkbox.isChecked()!==t.sums)await checkbox.press('Space');
   assert.equal(await checkbox.isChecked(),t.sums);
   const name=t.id+'.txt';
   await upload(w,[{name,buffer:t.source}]);await w.locator('[data-kit-run]').press('Enter');
   if(await h.getAttribute('aria-expanded')==='true')await h.press('Enter');
   const zipped=await save(w.locator('[data-gallery-zip]'));assert.equal(zipped.suggestedFilename(),name+'-parts.zip');
   const path=await zipped.path(),entries=unzip(path),parts=entries.filter(x=>!x.name.endsWith('.sha256'));
   assert.deepEqual(parts.map(x=>x.buffer.length),t.expectedSizes,`${engine} ${t.id}: exact split sizes`);
   assert.deepEqual(parts.map(x=>x.name),t.expectedSizes.map((_,i)=>name+'.'+String(i+1).padStart(3,'0')));
   if(t.id==='nonempty-cap')assert.match(await w.locator('.kw-out').innerText(),/3 parts of up to 1 B/i);
   const sum=entries.find(x=>x.name.endsWith('.sha256'));
   assert.deepEqual(Buffer.concat(parts.map(x=>x.buffer)),t.source);
   if(t.sums){assert.equal(sum?.name,name+'.sha256');assert.equal(sum?.buffer.toString(),createHash('sha256').update(t.source).digest('hex')+'  '+name+'\n');}
   else assert.equal(sum,undefined);
   console.log('PASS',engine,JSON.stringify({tool:'file-splitter',viewport:'phone',case:t.id,parts:t.expectedSizes,checksum:t.sums,zipBytes:(await readFile(path)).byteLength}));
   const j=await open('file-joiner'),custom=t.id==='even-count-no-checksum'?'custom.txt':'';
   if(custom)await j.w.locator('#opt-name').fill(custom);
   await upload(j.w,[...parts].reverse());await j.w.locator('[data-kit-run]').press('Enter');
   if(await j.h.getAttribute('aria-expanded')==='true')await j.h.press('Enter');
   const joined=await save(j.w.getByRole('button',{name:'Download '+(custom||name),exact:true}));
   assert.equal(joined.suggestedFilename(),custom||name);assert.deepEqual(await readFile(await joined.path()),t.source);
   console.log('PASS',engine,JSON.stringify({tool:'file-joiner',viewport:'phone',case:t.id,filename:joined.suggestedFilename(),bytes:t.source.length}));
  }finally{await p.close();}
 }}finally{await b.close();}
}
