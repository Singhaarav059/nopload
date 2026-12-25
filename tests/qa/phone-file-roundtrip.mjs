// Phone-width Encrypt File / Decrypt File browser workflow with a synthetic file.
// BASE_URL=https://<preview> node tests/qa/phone-file-roundtrip.mjs chromium webkit
// Run against HTTPS or localhost so browser-local cryptography stays enabled.
import pw from 'playwright-core';
import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';
const origin=process.env.BASE_URL ?? 'http://localhost:3202';
const plain=Buffer.from('AllKit phone QA – café 😀\r\nLine two.\n','utf8'), name='phone-roundtrip.txt',pwGood='Disposable-QA-294!',pwBad='Different-QA-419!';
const engines=process.argv.slice(2);
for(const engine of engines.length ? engines : ['chromium', 'webkit']){
 const executablePath=engine==='webkit' ? process.env.WEBKIT_PATH : process.env.CHROME_PATH;
 let b;
 try{
 b=await pw[engine].launch({executablePath});
 const ctx=await b.newContext({viewport:{width:390,height:850},isMobile:true,hasTouch:true,acceptDownloads:true});const p=await ctx.newPage();p.setDefaultTimeout(15000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));let downloads=0;p.on('download',()=>downloads++);
 const load=async(slug,file,pass)=>{
   const res=await p.goto(origin+'/en/'+slug,{waitUntil:'commit',timeout:45000});assert.equal(res.status(),200);
   const scope=p.locator('[data-kit-tool="'+slug+'"]');const h=scope.locator('button.tk-grab');
   await p.waitForFunction(slug=>{const n=document.querySelector('[data-kit-tool="'+slug+'"] button.tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&typeof n[k]?.onClick==='function');},slug,{timeout:30000});
   await scope.locator('[data-tray] input[type=file]:not([webkitdirectory])').first().setInputFiles(file);
   await h.tap();await scope.locator('[data-sheet=open]').waitFor();await scope.locator('#opt-pass').fill(pass);
   assert.deepEqual(await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]), [390,390]);
   return {scope,h};
 };
 const dl=async(scope)=>{
  const button=scope.getByRole('button',{name:/^Download/}).first();await button.waitFor();
  const [d]=await Promise.all([p.waitForEvent('download',{timeout:15000}),button.tap()]);
  return {name:d.suggestedFilename(),buffer:await readFile(await d.path())};
 };
 let {scope,h}=await load('encrypt-file',{name,mimeType:'text/plain',buffer:plain},pwGood);
 await h.tap();await scope.locator('[data-sheet=shut]').waitFor();await scope.locator('[data-kit-run]').tap();
 const enc=await dl(scope);assert.match(enc.name,/\.html$/);assert(!enc.buffer.includes(plain));
 ({scope,h}=await load('decrypt-file',{name:enc.name,mimeType:'text/html',buffer:enc.buffer},pwBad));
 await h.tap();await scope.locator('[data-sheet=shut]').waitFor();await scope.locator('[data-kit-run]').tap();
 const warning=await scope.locator('.kw-out [role=alert]').innerText();assert.match(warning,/password|could not open|unlock|decrypt/i);assert.equal(downloads,1);
 await h.tap();await scope.locator('[data-sheet=open]').waitFor();await scope.locator('#opt-pass').fill(pwGood);await h.tap();await scope.locator('[data-sheet=shut]').waitFor();await scope.locator('[data-kit-run]').tap();
 const dec=await dl(scope);assert.equal(dec.name,name);assert.deepEqual(dec.buffer,plain);assert.equal(downloads,2);assert.deepEqual(errors,[]);
 console.log('PASS',engine,b.version(),enc.name,enc.buffer.length,warning,dec.name,dec.buffer.length,createHash('sha256').update(dec.buffer).digest('hex'));
 }catch(e){console.error('FAIL',engine,e);process.exitCode=1;}finally{await b?.close();}
}