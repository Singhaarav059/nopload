import pw from "playwright-core";
const b=await pw.chromium.launch({executablePath:process.env.CHROME_PATH});
const p=await b.newPage({viewport:{width:+process.argv[2],height:+process.argv[3]}});
const errs=[];p.on("pageerror",e=>errs.push(e.message.slice(0,200)));p.on("console",m=>m.type()==="error"&&errs.push(m.text().slice(0,200)));
await p.goto("http://localhost:3202/en/image-editor");await p.waitForTimeout(1500);
await p.locator("input[type=file]").first().setInputFiles("/Users/aarav/Claude/Projects/nopload-combined/tests/fixtures/images/bengali-scan.png");
await p.waitForTimeout(3000);
console.log(JSON.stringify(await p.evaluate(()=>({canvas:!!document.querySelector("canvas[aria-label='Picture being edited']"),ied:!!document.querySelector(".ied-stage"),err:document.body.innerText.slice(0,300)}))),errs.slice(0,4));
await b.close();
