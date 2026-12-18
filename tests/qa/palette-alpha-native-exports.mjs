// BASE_URL=https://<preview> node tests/qa/palette-alpha-native-exports.mjs chromium webkit
import {createRequire} from 'node:module';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const pw=createRequire(import.meta.url)('playwright-core');
const base=process.env.BASE_URL ?? 'http://localhost:3202';
const engines=process.argv.slice(2);if(!engines.length)engines.push('chromium','webkit');
for(const engine of engines){
 const b=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
 try{
 for(const format of ['css','json','swift','android','scss','tailwind']){
  const p=await b.newPage({viewport:{width:390,height:850},hasTouch:true,isMobile:true,acceptDownloads:true,locale:'en-US'});p.setDefaultTimeout(25000);
  try{
   const res=await p.goto(base+'/en/palette-exporter',{waitUntil:'commit',timeout:45000});assert.equal(res.status(),200);
   const w=p.locator('[data-kit-tool=palette-exporter]'),h=w.locator('.tk-grab');
   await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=palette-exporter] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);},null,{timeout:50000});
   await h.press('Enter');await w.locator('[data-sheet=open]').waitFor();await w.locator('#opt-as').selectOption(format);
   await w.locator('textarea[id^=area-]').first().fill('veil #0f408080\nsolid #1256ab\nclear #ab568900');
   await p.waitForFunction(()=>document.querySelector('.kw-out textarea[readonly]')?.value.includes('veil'));
   await h.press('Enter');await w.locator('[data-sheet=shut]').waitFor();
   const save=w.locator('.kw-out').getByRole('button',{name:'Save',exact:true});await save.scrollIntoViewIfNeeded();
   const [d]=await Promise.all([p.waitForEvent('download',{timeout:25000}),save.press('Enter')]);const out=await readFile(await d.path(),'utf8');
   const css = {veil:'#0f408080',solid:'#1256ab',clear:'#ab568900'};
   const expectedFilename={css:'colors.css',json:'tokens.json',swift:'Colors.swift',android:'colors.xml',scss:'_colors.scss',tailwind:'colors.js'}[format];
   assert.equal(d.suggestedFilename(),expectedFilename);
   if(format==='css'){
    const values=await p.evaluate(source=>{const sheet=new CSSStyleSheet();sheet.replaceSync(source);
      const rule=sheet.cssRules[0];return Object.fromEntries(Array.from(rule.style).map(name=>[name.slice(2),rule.style.getPropertyValue(name).trim()]));},out);
    assert.deepEqual(values,css);
   }else if(format==='json'){
    assert.deepEqual(JSON.parse(out),Object.fromEntries(Object.entries(css).map(([name,value])=>[name,{$type:'color',$value:value}])));
   }else if(format==='swift'){
    assert.match(out,/^import SwiftUI\s+extension Color \{/);
    const records=Object.fromEntries([...out.matchAll(/static let (\w+) = Color\(red: ([\d.]+), green: ([\d.]+), blue: ([\d.]+)(?:, opacity: ([\d.]+))?\)/g)]
      .map(([,name,r,g,b,a='1'])=>[name,[r,g,b,a].map(x=>Math.round(Number(x)*255))]));
    assert.deepEqual(records,{veil:[15,64,128,128],solid:[18,86,171,255],clear:[171,86,137,0]});
    assert.match(out,/static let solid = Color\(red: [\d.]+, green: [\d.]+, blue: [\d.]+\)/);
   }else if(format==='scss'){
    const variables=Object.fromEntries([...out.matchAll(/^\$([a-z]+): (#[0-9a-f]+);$/gm)].map(([,k,v])=>[k,v]));
    assert.deepEqual(variables,css);
   }else if(format==='tailwind'){
    assert.match(out,/^\/\/ tailwind\.config\.js/);
    const members=Object.fromEntries([...out.matchAll(/^\s+"([a-z]+)": "(#[0-9a-f]+)",$/gm)].map(([,k,v])=>[k,v]));
    assert.deepEqual(members,css);
   }else{
    const resources=await p.evaluate(source=>{const doc=new DOMParser().parseFromString(source,'application/xml');
      if(doc.documentElement.tagName!=='resources'||doc.querySelector('parsererror'))return null;
      return Object.fromEntries([...doc.documentElement.children].map(el=>[el.getAttribute('name'),el.textContent]));},out);
    assert.deepEqual(resources,{veil:'#800F4080',solid:'#1256AB',clear:'#00AB5689'});
   }
   console.log('PASS',engine,JSON.stringify({tool:'palette-exporter',viewport:'phone',controls:{as:format},filename:expectedFilename,bytes:Buffer.byteLength(out)}));
  }finally{await p.close();}
 }
 }finally{await b.close();}
}
