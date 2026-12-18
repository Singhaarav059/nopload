// Mounted CSV Duplicate Finder: actual downloads, by mode, on phone and desktop.
// node tests/qa/csv-duplicates-ui.mjs --browsers chromium,webkit
import { readFileSync } from "node:fs";
import { base, engines, ensureServer, launch } from "./lib/common.mjs";
const server = await ensureServer();
const raw='email;region;note\nalice;eu;old\nbob;us;only\n" ALICE ";EU;"new, verified"\nalice;us;other';
const expected={unique:'email,region,note\nalice,eu,old\nbob,us,only\nalice,us,other',last:'email,region,note\nbob,us,only\n" ALICE ",EU,"new, verified"\nalice,us,other',dupes:'email,region,note\nalice,eu,old\n" ALICE ",EU,"new, verified"'};
for (const e of engines()) { let browser; try { browser = await launch(e); for (const width of [390, 1280]){const page=await browser.newPage({viewport:{width,height:width<500?844:900},isMobile:e!=="firefox"&&width<500,hasTouch:width<500,acceptDownloads:true}); await page.addInitScript(()=>localStorage.setItem("nopload:welcomed","1")); const response=await page.goto(base+"/en/csv-duplicates",{waitUntil:"domcontentloaded",timeout:55000});if(!response?.ok())throw Error("HTTP "+response?.status());const scope=page.locator('[data-kit-tool="csv-duplicates"]');const input=scope.locator('textarea:not([readonly])').first();await input.waitFor();
await page.waitForFunction(()=>{const t=document.querySelector('[data-kit-tool="csv-duplicates"] textarea:not([readonly])');return t&&Object.keys(t).some(k=>k.startsWith("__reactProps"));});
await input.fill(raw); const settings=scope.locator(".tk-grab");if(width<500&&await settings.count())await settings.tap();
await scope.locator("#opt-delim").selectOption(";");await scope.locator("#opt-cols").fill("email,region"); const opt=scope.locator("#opt-keep");if(await opt.inputValue()!=="unique")throw Error("Default changed"); const values=await opt.locator("option").evaluateAll(x=>x.map(o=>[o.value,o.textContent]));
if(!values.some(x=>x[0]==="last"&&x[1]==="Keep last matching row"))throw Error("Missing expected last");
for(const mode of ["unique","last","dupes"]){if(mode!=="unique")await opt.selectOption(mode);
await page.waitForFunction(w=>document.querySelector('[data-kit-tool="csv-duplicates"] textarea[readonly]')?.value?.replaceAll("\r\n","\n")===w,expected[mode],{timeout:15000});const result=scope.locator("textarea[readonly]").last();await result.waitFor();const text=(await result.inputValue()).replaceAll("\r\n","\n");if(text!==expected[mode])throw Error("Output preview "+mode+" "+JSON.stringify(text)); const save=scope.getByRole("button",{name:"Save",exact:true}).last();const [dl]=await Promise.all([page.waitForEvent("download"),save.click()]);const bytes=readFileSync(await dl.path());if(bytes.toString().replaceAll("\r\n","\n")!==expected[mode]||dl.suggestedFilename()!=="deduped.csv")throw Error("Export "+mode+" "+JSON.stringify(bytes.toString()));console.log("PASS",e,width,mode,dl.suggestedFilename(),bytes.length);}
await page.close();}}catch(err){console.log("FAIL",e,err.stack);process.exitCode=1;}finally{await browser?.close();}}

server?.kill();
