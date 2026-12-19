// BASE_URL=https://<preview> node tests/qa/date-relative-options.mjs chromium webkit
import assert from "node:assert/strict";
import pw from "playwright-core";

const base = process.env.BASE_URL ?? "http://localhost:3202";
for (const engine of process.argv.length > 2 ? process.argv.slice(2) : ["chromium", "webkit"]) {
  const browser = await pw[engine].launch({ executablePath: engine === "webkit" ? process.env.WEBKIT_PATH : process.env.CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 850 }, isMobile: true, hasTouch: true, timezoneId: "America/New_York", locale: "en-US" });
    const pFixed = iso => page.clock.setFixedTime(new Date(iso));
    let scope;
    const open = async slug => {
      const response = await page.goto(base + "/en/" + slug, { waitUntil: "commit", timeout: 45000 });
      assert.equal(response.status(), 200);
      scope = page.locator('[data-kit-tool="' + slug + '"]');
      await page.waitForFunction(slug => {
        const button = document.querySelector('[data-kit-tool="' + slug + '"] .tk-grab');
        return button && Object.keys(button).some(k => k.startsWith("__reactProps") && button[k]?.onClick);
      }, slug);
      await scope.locator(".tk-grab").tap();
      await scope.locator('[data-sheet="open"]').waitFor();
    };
    const fill = (key, value) => scope.locator("#opt-" + key).fill(value);
    const select = (key, value) => scope.locator("#opt-" + key).selectOption(value);
    const toggle = (name, value) => scope.getByRole("checkbox", { name, exact: true }).setChecked(value);
    const expected = async (label, kind, values) => {
      await page.waitForFunction(({kind,values}) => {
        const out = document.querySelector(".kw-out");
        if (!out) return false;
        const actual = kind === "stats"
          ? Object.fromEntries([...out.querySelectorAll("dt")].map(x => [x.textContent, x.nextElementSibling.textContent]))
          : Object.fromEntries([...out.querySelectorAll("tbody tr")].map(x => [x.cells[0].textContent, [...x.cells].slice(1).map(c => c.textContent)]));
        return Object.entries(values).every(([k,v]) => JSON.stringify(actual[k]) === JSON.stringify(v));
      }, {kind,values}, {timeout: 12000});
      console.log("PASS", engine, label);
    };

    await open("iso-8601-formatter");
    await select("sourceZone", "UTC"); await select("tz", "America/New_York"); await fill("at", "2026-01-02T00:30");
    await expected("UTC to New York rollover", "rows", { "ISO 8601": ["2026-01-01T19:30:00-05:00"], SQL: ["2026-01-01 19:30:00"] });
    await select("tz", "Asia/Kolkata");
    await expected("UTC to India half-hour offset", "rows", { "ISO 8601": ["2026-01-02T06:00:00+05:30"], "Time zone offset": ["UTC+05:30"] });
    for (const [locale,date] of [["en-GB","02/01/2026"],["en-US","1/2/26"],["de-DE","02.01.26"],["ja-JP","2026/01/02"]]) {
      await select("loc",locale);
      await page.waitForFunction(date => [...document.querySelectorAll(".kw-out tbody tr")].some(x => x.cells[0].textContent === "Local short" && x.cells[1].textContent.includes(date)),date);
      console.log("PASS", engine, "Local style", locale);
    }
    await select("sourceZone","local"); await select("tz","America/New_York"); await fill("at","2024-11-03T01:30");
    await expected("Repeated local DST instants", "rows", { "ISO 8601": ["2024-11-03T01:30:00-04:00","2024-11-03T01:30:00-05:00"], "ISO 8601 in UTC": ["2024-11-03T05:30:00.000Z","2024-11-03T06:30:00.000Z"] });
    await fill("at","2024-03-10T02:30");
    await scope.locator(".kw-out [role=alert]").filter({hasText:"That time was skipped in this zone"}).waitFor();
    console.log("PASS", engine, "Skipped local DST time");

    await open("relative-time");
    await toggle("Compare with right now", false); await fill("from","2026-01-02T12:00");
    const auto = "Use words like “yesterday” and “next week”";
    await toggle(auto,true); await fill("at","2026-01-01T12:00"); await select("loc","en"); await select("style","long");
    await expected("English automatic wording","stats",{Relative:"yesterday"});
    await select("loc","fr");
    await expected("French automatic wording","stats",{Relative:"hier"});
    await toggle(auto,false); await fill("at","2026-01-02T10:00");
    await expected("French long numeric","stats",{Relative:"il y a 2 heures"});
    await select("loc","en"); await select("style","short");
    await expected("English short","stats",{Relative:"2 hr. ago"});
    await select("style","narrow");
    await expected("English narrow","stats",{Relative:"2h ago"});
    await select("style","long");
    for (const [at,relative,detail,seconds] of [
      ["10:31","1 hour ago","1 hour, 29 minutes before","-5,340"],
      ["10:30","2 hours ago","1 hour, 30 minutes before","-5,400"],
      ["10:29","2 hours ago","1 hour, 31 minutes before","-5,460"],
      ["13:29","in 1 hour","1 hour, 29 minutes after","5,340"],
      ["13:30","in 2 hours","1 hour, 30 minutes after","5,400"],
      ["13:31","in 2 hours","1 hour, 31 minutes after","5,460"],
    ]) {
      await fill("at","2026-01-02T"+at);
      await expected("Mirrored rounding "+at,"stats",{Relative:relative,Exactly:detail,Seconds:seconds});
    }
    // The datetime-local UI has minute precision. Use the controllable wall clock
    // to put a whole-minute input 0.4 seconds on either side of the reference.
    await pFixed("2026-01-02T17:00:00.400Z");
    await toggle("Compare with right now",true); await fill("at","2026-01-02T12:00");
    await expected("Subsecond past retains zero wording","stats",{Relative:"0 seconds ago",Exactly:"0 seconds before"});
    await pFixed("2026-01-02T16:59:59.600Z");
    await fill("at","2026-01-02T12:01"); await fill("at","2026-01-02T12:00");
    await expected("Subsecond future retains zero wording","stats",{Relative:"in 0 seconds",Exactly:"0 seconds after"});
    await pFixed("2026-01-02T17:00:00Z");
    await toggle(auto,true); await fill("at","2026-01-01T12:00");
    await expected("Fixed current time and automatic wording","stats",{Relative:"yesterday",Exactly:"1 day before"});
  } finally { await browser.close(); }
}
