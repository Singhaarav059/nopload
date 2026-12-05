import pw from "playwright-core";
const b=await pw.chromium.launch({executablePath:process.env.CHROME_PATH});
const q=await b.newPage({viewport:{width:1000,height:600}});
await q.setContent(`<div id=s style="width:760px;padding:28px;background:#eee;font:22px Arial"><div style="font-weight:700;font-size:30px">Invoice total: $1,250.00</div><div style="margin-top:10px">Due on 12 December 2026</div><div style="background:#1e293b;color:#f1f5f9;padding:14px;margin-top:18px">Pay now with card ending 4242</div></div>`);
const buffer=await q.locator("#s").screenshot();await q.close();
const p=await b.newPage({viewport:{width:1280,height:900}});
const errs=[];p.on("pageerror",e=>errs.push(e.message.slice(0,200)));
await p.goto("http://localhost:3202/en/image-editor");await p.waitForTimeout(1500);
await p.locator("input[type=file]").first().setInputFiles({name:"shot.png",mimeType:"image/png",buffer});
const t0=Date.now();
try{await p.locator("canvas[aria-label='Picture being edited']").waitFor({timeout:8000});console.log("canvas ok",Date.now()-t0)}catch(e){console.log("NO canvas");console.log((await p.evaluate(()=>document.querySelector("main")?.innerText.slice(0,400))))}

const c=await p.locator("canvas[aria-label='Picture being edited']").boundingBox();
console.log("canvas now",await p.locator("canvas").count(),(await p.locator("main").innerText()).slice(0,120).replace(/\n/g," "));
await p.keyboard.press("t");await p.mouse.click(c.x+c.width*0.3,c.y+c.height*0.8);await p.waitForTimeout(1000);
console.log("ta",await p.locator("textarea.ie-type").count(),"tool",await p.evaluate(()=>[...document.querySelectorAll("[aria-pressed=true],[aria-selected=true]")].map(e=>e.getAttribute("aria-label")||e.textContent.slice(0,20))));
await p.screenshot({path:"/private/tmp/claude-501/-Users-aarav-Claude-Projects-nopload-combined/a415a18c-a1e6-4b26-a460-353ea7f1f6d4/scratchpad/ie.png",scale:"css"});
console.log(await p.evaluate(()=>{const r=e=>{const b=document.querySelector(e)?.getBoundingClientRect();return b&&[b.x,b.y+scrollY,b.width,b.height].map(Math.round)};return {sy:scrollY,vh:innerHeight,stage:r(".ied-stage"),cv:r("canvas[aria-label]"),root:r(".ied"),drop:r(".dropzone")}}));console.log(await p.evaluate(()=>{const o=[];for(let e=document.querySelector(".ied");e&&e!==document.documentElement;e=e.parentElement){const c=getComputedStyle(e);const bad=["transform","filter","backdropFilter","perspective","contain","willChange","containerType","contentVisibility"].filter(k=>c[k]&&!["none","normal","auto","visible"].includes(c[k])).map(k=>k+"="+c[k]);o.push((e.tagName+"."+(e.className+"").slice(0,40)+" pos="+c.position+" "+bad.join(" ")))}return o}));console.log(await p.evaluate(()=>{const o=[];const walk=(rs,pre)=>{for(const r of rs){if(r.cssRules&&r.conditionText!==undefined&&r.type!==1)walk(r.cssRules,pre+"@"+r.conditionText+" ");else if(r.selectorText&&/(^|[ ,])\.ied([ ,:{]|$)/.test(r.selectorText)&&r.selectorText.split(",").some(x=>x.trim()===".ied"))o.push(pre+r.selectorText+" pos="+r.style.position)}};for(const sh of document.styleSheets){try{walk(sh.cssRules,"")}catch(e){o.push("ERR")}}return o}));console.log(errs);await b.close();
