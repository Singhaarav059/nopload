import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { base, open, suite } from "../e2e/kit.mjs";

const baseline = process.env.QA_TIME_BASELINE === "1";
// Confirm stored localized strings without claiming mounted localized Kit routes.
if(!baseline){
  const phrases=JSON.parse(await readFile(new URL("../../src/lib/kit/phrases.json",import.meta.url),"utf8")).msg.utilities;
  const dict=JSON.parse(await readFile(new URL("../../src/lib/kit/strings/hi.opts.json",import.meta.url),"utf8"));
  const expected={
    "Holidays (YYYY-MM-DD, one per line)":"छुट्टियाँ (YYYY-MM-DD, हर पंक्ति में एक)",
    "Saturday is a working day":"शनिवार कार्यदिवस है",
    "The holiday {date} is not a valid YYYY-MM-DD date.":"छुट्टी की तारीख {date} सही नहीं है। YYYY-MM-DD फ़ॉर्मैट इस्तेमाल करें।",
    Start:"शुरुआत",End:"अंत",
    "First occurrence":"पहली बार","Second occurrence":"दूसरी बार",
    "That time was skipped in this zone when the clocks changed. Choose a different time.":"इस समय क्षेत्र में घड़ी बदलने पर चुना हुआ समय आया ही नहीं। कोई दूसरा समय चुनें।"
  };
  for(const [en,hi] of Object.entries(expected))assert.equal(dict[en],hi);
  for(const key of Object.keys(expected).slice(2))assert(phrases.includes(key),"missing runtime phrase "+key);
  console.log("HINDI_SOURCE_RECEIPT","stored labels, date placeholder, runtime phrase manifest (not mounted)");
}

await suite(async ({ browser, test, name }) => {
  for (const width of [390,1280]) {
    for (const slug of ["time-calculator","duration-calculator","add-days","date-difference","age-calculator"]) {
      await test(width+" "+slug, async () => {
        const p = await browser.newPage({ viewport:{width,height:850},isMobile:width===390,hasTouch:width===390,locale:"en-US",timezoneId:"America/New_York",acceptDownloads:true });
        try {
          p.setDefaultTimeout(18000);
          await open(p,"/en/"+slug);
          const w=p.locator('[data-kit-tool="'+slug+'"]'), handle=w.locator(".tk-grab");
          await p.waitForFunction(slug=>{
            const root=document.querySelector('[data-kit-tool="'+slug+'"]');
            const n=root?.querySelector("aside input,aside select,textarea[id^=area-]");
            return n&&Object.keys(n).some(k=>k.startsWith("__reactProps"));
          },slug);
          const activate=async()=>{ if(await handle.isVisible() && await handle.getAttribute("aria-expanded")!=="true"){await handle.tap();await w.locator('aside[data-sheet="open"]').waitFor();} };
          const shut=async()=>{if(await handle.isVisible() && await handle.getAttribute("aria-expanded")==="true"){await handle.tap();await w.locator('aside[data-sheet="shut"]').waitFor();}};
          const fill=async(k,v)=>{await activate();const el=w.locator("#opt-"+k);await el.fill(v);assert.equal(await el.inputValue(),v);};
          const sel=async(k,v)=>{await activate();const el=w.locator("#opt-"+k);await el.selectOption(v);assert.equal(await el.inputValue(),v);};
          const toggle=async(label,v)=>{await activate();const c=w.getByRole("checkbox",{name:label,exact:true});if(await c.isChecked()!==v){if(width===390)await c.tap();else await c.click();}assert.equal(await c.isChecked(),v);};
          const input=async(v)=>{await shut();const el=w.locator("textarea[id^=area-]").first();await el.fill(v);assert.equal(await el.inputValue(),v);};
          const stats=async(expected)=>{await shut();await w.locator("section.kw-out").waitFor({state:"visible"});await p.waitForFunction(expected=>{const out=document.querySelector("section.kw-out");if(!out||out.querySelector('[role=alert]'))return false;const x=Object.fromEntries([...out.querySelectorAll("dt")].map(n=>[n.textContent,n.nextElementSibling.textContent]));return Object.entries(expected).every(([k,v])=>x[k]===v);},expected,{timeout:12000});console.log("TIME_RECEIPT",name,width,slug,JSON.stringify(expected));};
          const error=async(str)=>{await shut();await w.locator(".kw-out [role=alert]").filter({hasText:str}).waitFor({timeout:12000}); console.log("TIME_ERROR",name,width,slug,str);};
          const rows=async(expected)=>{await shut();await w.locator("section.kw-out table").waitFor({state:"visible"});await p.waitForFunction(expected=>JSON.stringify([...document.querySelectorAll(".kw-out tbody tr")].map(tr=>[...tr.cells].map(td=>td.textContent)))===JSON.stringify(expected),expected,{timeout:12000}); console.log("TIME_ROWS",name,width,slug,JSON.stringify(expected));};
          if(slug==="time-calculator"){
            await sel("bare","m");await sel("as","hms");await fill("x","1");await input("1h+30m");await stats({Result:"1:30:00","In seconds":"5,400"});
            for(const [v,wrong] of [["1h +","1:00:00"],["++","0:00:00"],["1h ++ 30m","1:30:00"],["1h - -30m","0:30:00"]]){
              await input(v);
              if(baseline)await stats({Result:wrong});else await error("Type a sum of times");
            }
            if(!baseline){await input("999999999999999999999999999h");await error("Type a sum of times");}
            await input("-1h + 15m");await stats({Result:"−0:45:00","In seconds":"-2,700"});
            await sel("bare","s");await fill("x","2");await input("90");await stats({Result:"0:03:00","In seconds":"180"});
            await sel("as","clock");await fill("x","1");await input("-1h");await stats({Result:"23:00:00 (−1 day)","In seconds":"-3,600"});
            await sel("as","dhms");await input("25h");await stats({Result:"1d 1h","In seconds":"90,000"});
          } else if(slug==="duration-calculator"){
            await fill("a","2026-12-03T09:00");await fill("b","2026-12-04T17:30");await stats({Duration:"1d 8h 30m 0s",Hours:"32.5",Minutes:"1,950",Seconds:"117,000"});
            await fill("a","2026-12-04T17:30");await fill("b","2026-12-03T09:00");await stats({Duration:(baseline?"":"-")+"1d 8h 30m 0s",Hours:"-32.5",Minutes:"-1,950",Seconds:"-117,000"});
            await fill("a","");if(baseline)await stats({Duration:"NaNd NaNh NaNm NaNs"});else await error("Enter a valid date and time");
            await fill("a","2024-03-10T01:30");await fill("b","2024-03-10T03:30");await stats({Duration:"0d 1h 0m 0s",Hours:"1",Seconds:"3,600"});
            await fill("a","2024-03-10T02:30");if(baseline)await stats({Duration:"0d 0h 0m 0s",Seconds:"0"});else await error("That time was skipped in this zone");
            await fill("a","2024-11-03T01:30");await fill("b","2024-11-03T02:30");
            if(baseline)await stats({Duration:"0d 2h 0m 0s",Seconds:"7,200"});
            else {
              await rows([["2024-11-03T05:30:00.000Z","2024-11-03T07:30:00.000Z","0d 2h 0m 0s","2","120","7,200"],["2024-11-03T06:30:00.000Z","2024-11-03T07:30:00.000Z","0d 1h 0m 0s","1","60","3,600"]]);
              await w.locator(".kw-out").getByText("That time occurred twice in this zone when the clocks changed. Both results are shown.",{exact:true}).waitFor();
              await fill("b","2024-11-03T01:45");
              const expectedRows=[
                ["2024-11-03T05:30:00.000Z","2024-11-03T05:45:00.000Z","0d 0h 15m 0s","0.25","15","900"],
                ["2024-11-03T05:30:00.000Z","2024-11-03T06:45:00.000Z","0d 1h 15m 0s","1.25","75","4,500"],
                ["2024-11-03T06:30:00.000Z","2024-11-03T05:45:00.000Z","-0d 0h 45m 0s","-0.75","-45","-2,700"],
                ["2024-11-03T06:30:00.000Z","2024-11-03T06:45:00.000Z","0d 0h 15m 0s","0.25","15","900"],
              ];
              await rows(expectedRows);
              await w.locator(".kw-out").getByText("Start: First occurrence / Second occurrence · End: First occurrence / Second occurrence",{exact:true}).waitFor();
              const headers=["Start (UTC)","End (UTC)","Duration","Hours","Minutes","Seconds"];
              assert.deepEqual(await w.locator(".kw-out thead th").allTextContents(),headers);
              await shut();
              const [dl]=await Promise.all([p.waitForEvent("download",{timeout:20000}),w.locator(".kw-out").getByRole("button",{name:"CSV",exact:true}).click()]);
              assert.equal(dl.suggestedFilename(),"duration-calculator.csv");
              const raw=await readFile(await dl.path(),"utf8");
              const parsed=JSON.parse(execFileSync("python3",["-c","import csv,sys,json; print(json.dumps(list(csv.reader(sys.stdin))))"],{input:raw,encoding:"utf8"}));
              assert.deepEqual(parsed,[headers,...expectedRows]);console.log("NATIVE_DURATION_CSV",name,width,"four pairs verified");
              await fill("a","2026-12-03T09:00");await fill("b","2026-12-03T08:00");await stats({Duration:"-0d 1h 0m 0s",Hours:"-1",Seconds:"-3,600"});
            }
          } else if(slug==="add-days"){
            await fill("d","2024-03-01");await fill("n","2");await sel("unit","bd");await stats({ISO:"2024-03-05"});
            if(baseline){await activate();assert.equal(await w.locator("#opt-hol").count(),0);}
            else{
              await fill("hol","2024-03-04\n2024-03-04\n2024-03-03");await stats({ISO:"2024-03-06"});
              await fill("d","2024-03-05");await fill("n","-2");await stats({ISO:"2024-02-29"});
              await fill("d","2024-03-01");await fill("n","1");await fill("hol","");await toggle("Saturday is a working day",true);await stats({ISO:"2024-03-02"});
              await fill("hol","2024-02-30");await error("not a valid YYYY-MM-DD date.");
              await sel("unit","m");await fill("d","2024-01-31");assert.equal(await w.locator("#opt-hol").count(),0);await stats({ISO:"2024-02-29"});
              await sel("unit","bd");await fill("hol","2024-03-03");await fill("d","2024-03-03");await fill("n","0");await stats({ISO:"2024-03-03"});
            }
            await sel("unit","m");await fill("d","2024-01-31");await fill("n","1");await stats({ISO:"2024-02-29"});
          } else if(slug==="date-difference"){
            await fill("a","2024-03-01");await fill("b","2024-03-04");await toggle("Include the end day",false);await stats({Days:"3",Hours:"72",Weekdays:"1"});
            await toggle("Include the end day",true);await stats({Days:"4",Hours:"96",Weekdays:"2"});
            await fill("a","2024-03-04");await fill("b","2024-03-01");await toggle("Include the end day",false);await stats({Days:"-3",Hours:"-72",Weekdays:"-1"});
          } else {
            await fill("dob","2000-02-29");await fill("on","2025-02-28");await sel("leapBirthday","feb");await stats({Age:"25 years, 0 months, 0 days","Total days":"9,131"});
            await sel("leapBirthday","mar");await stats({Age:"24 years, 11 months, 30 days","Total days":"9,131"});
            await fill("on","1999-01-01");await error("The age date must not be before the date of birth.");
          }
          return "mounted input and precise result/error checked";
        } finally { await p.close(); }
      });
    }
    if(!baseline && process.env.QA_TIME_SERVER === "1")await test(width+" server Kit locale contract",async()=>{
      const p=await browser.newPage({viewport:{width,height:850},isMobile:width===390,hasTouch:width===390,locale:"hi-IN"});
      try{
        // pageOf and the server route contract allow Kit pages only under /en.
        // An unchanged /hi URL alone does NOT prove content exists: the proxy
        // rewrites unsupported routes to the locale's own 404 page.
        const r=await p.goto(base+"/hi/add-days",{waitUntil:"load"});
        assert.equal(r.status(),404);
        assert.equal(await p.locator('[data-kit-tool="add-days"]').count(),0);
        await open(p,"/en/add-days");
        await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool="add-days"] #opt-unit');return n&&Object.keys(n).some(k=>k.startsWith("__reactProps"));});
        assert.match(new URL(p.url()).pathname,/^\/en\/add-days\/?$/);
        return "English workspace supported; Hindi Kit path intentionally 404 (not a localized UI pass)";
      }finally{await p.close();}
    });
  }
});
