// BASE_URL=https://<preview> node tests/qa/csv-cleaner-unicode.mjs chromium webkit
import pw from 'playwright-core';import {readFile} from 'node:fs/promises';import assert from 'node:assert/strict';
const run=async(engine)=>{const browser=await pw[engine].launch({executablePath:engine==='webkit'?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
try{
const p=await browser.newPage({viewport:{width:390,height:850},isMobile:true,hasTouch:true,acceptDownloads:true});p.setDefaultTimeout(20000);
const slug='csv-cleaner';const r=await p.goto((process.env.BASE_URL ?? 'http://localhost:3202')+'/en/'+slug,{waitUntil:'commit',timeout:45000});assert.equal(r.status(),200);
const w=p.locator('[data-kit-tool='+slug+']'),h=w.locator('.tk-grab');await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=csv-cleaner] .tk-grab');return n&&Object.keys(n).some(k=>k.startsWith('__reactProps')&&n[k]?.onClick);});
await h.tap();await w.locator('[data-sheet=open]').waitFor();
const check=(name,v)=>w.getByRole('checkbox',{name,exact:true}).setChecked(v);
await w.locator('textarea[id^=area-]').first().fill('Nom complet;東京 市;Référence;Cafe\u0301 Noir;***;Vide\n"  Alice  Wu  ";" 東京  A ";"R;1";X;Mark;\nAlice Wu;東京 A;"R;1";X;Mark;\n;;;;;\n" Bob, Jr. ";大阪;R2;Y;Flag;');
await w.locator('#opt-delim').selectOption(';');await check('Trim cells',true);await check('Drop empty rows',true);await check('Drop duplicate rows',true);await check('Drop empty columns',true);await check('snake_case headers',false);
const data=w.locator('.kw-out textarea[readonly]');const save=async()=>{await h.tap();await w.locator('[data-sheet=shut]').waitFor();const [d]=await Promise.all([p.waitForEvent('download',{timeout:12000}),w.locator('.kw-out').getByRole('button',{name:'Save',exact:true}).tap()]);const bytes=await readFile(await d.path(),'utf8');await h.tap();return [d.suggestedFilename(),bytes];};
const control='Nom complet,東京 市,Référence,Cafe\u0301 Noir,***\nAlice Wu,東京 A,R;1,X,Mark\n"Bob, Jr.",大阪,R2,Y,Flag';
await p.waitForFunction(expect=>document.querySelector('.kw-out textarea[readonly]')?.value===expect,control);assert.deepEqual(await save(),['clean.csv',control]);console.log(engine,'EXACT Combined native control: '+control);
await check('snake_case headers',true);
await p.waitForFunction(()=>document.querySelector('.kw-out textarea[readonly]')?.value.startsWith('nom_complet,'));
const actual=await save();
assert.deepEqual(actual,['clean.csv','nom_complet,東京_市,référence,café_noir,column_5\nAlice Wu,東京 A,R;1,X,Mark\n"Bob, Jr.",大阪,R2,Y,Flag']);
console.log(engine,'PASS native CSV Cleaner Unicode, ASCII, and nonempty fallback across combined cleaning');
}finally{await browser.close();}};
const res=await Promise.allSettled((process.argv.length > 2 ? process.argv.slice(2) : ['webkit','chromium']).map(run));console.log(res);if(res.some(v=>v.status==='rejected'))process.exitCode=1;