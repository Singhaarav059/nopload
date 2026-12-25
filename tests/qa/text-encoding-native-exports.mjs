// BASE_URL=https://<preview> node tests/qa/text-encoding-native-exports.mjs chromium webkit
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const pw=createRequire(import.meta.url)('playwright-core');
const base=process.env.BASE_URL ?? 'http://localhost:3202';
const modes=[['windows-1252','keep',false],['windows-1252','lf',false],['windows-1252','crlf',true],['auto','keep',false]];
const engines=process.argv.slice(2);if(!engines.length)engines.push('chromium','webkit');
for(const engine of engines){
const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});try{
 for(const [from,eol,bom] of modes){
 const p=await b.newPage({viewport:{width:390,height:850},hasTouch:true,isMobile:true,acceptDownloads:true,locale:'en-US'});p.setDefaultTimeout(23000);try{
 const slug='text-encoding-converter', receipt={engine,from,eol,bom,url:base+'/en/'+slug};
 p.on('pageerror',e=>console.error('ENC_PAGEERROR',JSON.stringify({...receipt,pageUrl:p.url(),message:e.message,stack:e.stack})));
 p.on('requestfailed',request=>{if(request.isNavigationRequest())console.error('ENC_NAVFAIL',JSON.stringify({...receipt,requestUrl:request.url(),pageUrl:p.url(),failure:request.failure()}));});
 console.log('ENC_NAV_BEGIN',JSON.stringify(receipt));
 const res=await p.goto(receipt.url,{waitUntil:'commit',timeout:45000});
 console.log('ENC_NAV_RESPONSE',JSON.stringify({...receipt,status:res?.status(),responseUrl:res?.url()}));assert.equal(res.status(),200);
 const w=p.locator('[data-kit-tool='+slug+']'), h=w.locator('.tk-grab');
 await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=text-encoding-converter] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},null,{timeout:50000});
 await h.press('Enter');await w.locator('[data-sheet=open]').waitFor();
 await w.locator('#opt-from').selectOption(from);await w.locator('#opt-eol').selectOption(eol);await w.getByRole('checkbox',{name:'Add a BOM (helps Excel open CSVs)',exact:true}).setChecked(bom);
 await h.press('Enter');await w.locator('[data-sheet=shut]').waitFor();
 const name=from==='auto'?'unicode.txt':'newsletter-'+eol+'.txt';
 const buffer=from==='auto'?Buffer.concat([Buffer.from([0xfe,0xff]),Buffer.from('東京 ☕\nCafé','utf16le').swap16()]):Buffer.from('Caf\xe9\rPrix \x80\r\nfin\nlast','latin1');
 await w.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles({name,mimeType:'text/plain',buffer});
 const dl=w.getByRole('button',{name:'Download '+name,exact:true}); 
 const [d]=await Promise.all([p.waitForEvent('download',{timeout:25000}),dl.press('Enter')]);const out=await readFile(await d.path());assert.equal(d.suggestedFilename(),name);
 const text = from==='auto'?'東京 ☕\nCafé':eol==='keep'?'Café\rPrix €\r\nfin\nlast':eol==='lf'?'Café\nPrix €\nfin\nlast':'Café\r\nPrix €\r\nfin\r\nlast';
 const expected=Buffer.concat([bom?Buffer.from([0xef,0xbb,0xbf]):Buffer.alloc(0),Buffer.from(text,'utf8')]);
 assert.deepEqual(out,expected,`${engine}: ${slug} ${from}/${eol}, BOM=${bom}`);
 console.log('PASS',engine,JSON.stringify({tool:slug,viewport:'phone',controls:{from,eol,bom},filename:name,bytes:out.length}));
 }finally{await p.close();}}
 }finally{await b.close();}}
