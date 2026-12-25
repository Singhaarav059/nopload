import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright-core';
const engine=process.argv[2] || 'webkit';
const b=await ({ chromium, webkit })[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH,...(process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY}}:{})});
try {
const p=await b.newPage({viewport:{width:390,height:850},isMobile:true,hasTouch:true,acceptDownloads:true,ignoreHTTPSErrors:true});
const res=await p.goto((process.env.BASE_URL || 'http://localhost:3202')+'/en/image-color-picker',{waitUntil:'commit'});assert.equal(res.status(),200);
const f=p.locator('main input[type=file][accept^="image/"]').first();
await p.waitForFunction(()=>Array.from(document.querySelectorAll('main input[type=file][accept^="image/"]')).some(n=>Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onChange)),null,{timeout:45000});
const image=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=30;const g=c.getContext('2d');g.fillStyle='blue';g.fillRect(0,0,30,30);g.fillStyle='red';g.fillRect(0,0,2,2);g.fillStyle='rgba(255,0,0,.5)';g.clearRect(18,18,5,5);g.fillRect(18,18,5,5);return c.toDataURL().split(',')[1];});
await f.setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
const ca=p.getByLabel(/Image: click to pick/);await ca.waitFor();await p.waitForFunction(()=>{const x=document.querySelector('main canvas');return x?.width===30&&x.getContext('2d').getImageData(0,0,1,1).data[0]===255;});
const tap=async(x,y)=>{const r=await ca.boundingBox();await p.touchscreen.tap(r.x+r.width*(x+.5)/30,r.y+r.height*(y+.5)/30);};const hex=()=>p.locator('main dl dd').first().textContent();
await tap(0,0);assert.equal(await hex(),'#ff0000');await p.locator('main select').filter({has:p.locator('option[value="11"]')}).selectOption('3');await tap(0,0);assert.equal(await hex(),'#ff0000');await p.locator('main select').filter({has:p.locator('option[value="11"]')}).selectOption('1');await tap(20,20);assert.equal(await hex(),'#ff000080');
console.log('PASS',engine,'single pixel, clipped edge average, and alpha');
const dl=p.getByRole('button',{name:'Download as CSS'}); const geometry=await dl.evaluate(e=>[e.getBoundingClientRect().left,e.getBoundingClientRect().right,innerWidth]);assert(geometry[0]>=0&&geometry[1]<=geometry[2],JSON.stringify(geometry));const [df]=await Promise.all([p.waitForEvent('download',{timeout:10000}),dl.tap()]);let css='';for await(const chunk of await df.createReadStream())css+=chunk;assert.equal(df.suggestedFilename(),'palette.css');assert.equal(css,':root {\n  --color-1: #ff000080;\n  --color-2: #ff0000;\n}\n');console.log('PASS native touch CSS',css);
}finally{await b.close()}