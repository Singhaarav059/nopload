import pw from "playwright-core"; const chromium=pw.chromium;
const b=await chromium.launch({executablePath:process.env.CHROME_PATH});const p=await b.newPage({viewport:{width:1000,height:650}});
await p.goto("http://localhost:3202/en/image-resizer");await p.waitForTimeout(1500);
const box=async(l)=>console.log(l,JSON.stringify(await p.evaluate(()=>{const f=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return [Math.round(r.x),Math.round(r.y+scrollY),Math.round(r.width),Math.round(r.height)]};return {panel:f("aside.kw-panel"),main:f(".kw-main"),drop:f(".dropzone,.kw-drop"),h1:f("h1"),sy:scrollY}})));
await box("before");
await p.setInputFiles('input[type=file]:not([webkitdirectory])',"/Users/aarav/Claude/Projects/nopload-combined/tests/fixtures/"+process.argv[2]);
await p.waitForTimeout(2000);await box("after");
await b.close();
