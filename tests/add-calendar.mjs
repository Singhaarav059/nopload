import test from "node:test";
import assert from "node:assert/strict";
import { addCalendar, addBusinessCalendar, calendarAge, calendarDate, civilDays, isoWeekOf, workingDays } from "../src/lib/kit/lib/add-calendar.ts";

const date = (...args) => addCalendar(...args)?.toISOString().slice(0, 10);

test("business day jumps exclude the start and handle weekends in both directions", () => {
  assert.equal(date("2026-12-18", 1, "bd"), "2026-12-21");
  assert.equal(date("2026-12-19", 5, "bd"), "2026-12-25");
  assert.equal(date("2026-12-20", -5, "bd"), "2026-12-14");
  assert.equal(date("2026-12-20", 0, "bd"), "2026-12-20");
  assert.equal(date("2026-12-21", -5, "bd"), "2026-12-14");
});

test("calendar arithmetic clamps months and years without relying on the local zone", () => {
  assert.equal(date("2024-01-31", 1, "m"), "2024-02-29");
  assert.equal(date("2024-02-29", 1, "y"), "2025-02-28");
  assert.equal(date("2011-12-29", 1, "d"), "2011-12-30");
  assert.equal(date("2026-12-22", -2, "w"), "2026-12-08");
});

test("extreme business-day offsets and invalid dates return rather than freezing", { timeout: 1000 }, () => {
  assert.equal(addCalendar("2026-12-18", Number.MAX_SAFE_INTEGER, "bd"), null);
  assert.equal(addCalendar("2026-12-18", -Number.MAX_SAFE_INTEGER, "bd"), null);
  assert.equal(addCalendar("2026-02-29", 1, "d"), null);
  assert.equal(addCalendar("9999-12-31", 1, "d"), null);
});

test("working days count chronologically even when inputs are reversed", () => {
  const monday = calendarDate("2026-12-14"), sunday = calendarDate("2026-12-20");
  const hol = ["2026-12-14", "2026-12-14", "2026-12-19", "2026-12-13"];
  assert.deepEqual(workingDays(sunday, monday, false, hol), { days: 7, work: 4, skipped: 1 });
  assert.deepEqual(workingDays(monday, sunday, true, hol), { days: 7, work: 4, skipped: 2 });
  assert.equal(civilDays(sunday, monday), -6);
});

test("date and working-days tools handle reverse ranges and skipped calendar days", async () => {
  const { loadLib } = await import("./lib/load.mjs");
  const { UTILITY_TOOLS } = await loadLib("kit/utilities");
  const run = (slug, o) => UTILITY_TOOLS.find((t) => t.slug === slug).run({ o });
  assert.match((await run("add-days", { d: "2026-02-29", n: 1, unit: "d" })).error, /valid start date/);
  assert.match((await run("add-days", { d: "2026-02-28", n: "1abc", unit: "d" })).error, /amount/);
  const dates = { a: "2026-12-18", b: "2026-12-14" };
  const inclusive = Object.fromEntries((await run("date-difference", { ...dates, incl: true })).stats);
  assert.equal(inclusive.Days, "-5");
  assert.equal(inclusive.Weekdays, "-5");
  const excluded = Object.fromEntries((await run("date-difference", { ...dates, incl: false })).stats);
  assert.equal(excluded.Days, "-4");
  assert.equal(excluded.Weekdays, "-4");
  const same = Object.fromEntries((await run("date-difference", { a: dates.a, b: dates.a })).stats);
  assert.equal(same.Days, "0");
  assert.equal(same.Weekdays, "0");
  const days = Object.fromEntries((await run("working-days", { a: "2011-12-29", b: "2011-12-31", hol: "2011-12-30" })).stats);
  assert.deepEqual(days, { "Working days": 1, "Calendar days": 3, "Holidays skipped": 1 });
  assert.match((await run("working-days", { ...dates, hol: "2026-02-29" })).error, /not a valid/);
});

test("age borrows from clamped anniversaries and offers both leap-day conventions", () => {
  const ordinary = calendarAge(calendarDate("2024-01-31"), calendarDate("2024-03-01"));
  assert.deepEqual([ordinary.years, ordinary.months, ordinary.days], [0, 1, 1]);
  const leap = calendarDate("2000-02-29"), on = calendarDate("2026-02-28");
  const march = calendarAge(leap, on, "mar"), feb = calendarAge(leap, on, "feb");
  assert.equal(march.years, 25);
  assert.equal(march.next.toISOString().slice(0, 10), "2026-03-01");
  assert.deepEqual([feb.years, feb.months, feb.days], [26, 0, 0]);
  assert.equal(calendarAge(on, leap), null);
});

test("ISO weeks use civil dates even on a device that skipped the date", () => {
  assert.deepEqual(isoWeekOf(calendarDate("2011-12-30")), { year: 2011, week: 52, weekday: 5 });
  assert.deepEqual(isoWeekOf(calendarDate("2021-01-03")), { year: 2020, week: 53, weekday: 7 });
  assert.deepEqual(isoWeekOf(calendarDate("2018-12-31")), { year: 2019, week: 1, weekday: 1 });
  assert.deepEqual(isoWeekOf(calendarDate("0001-01-01")), { year: 1, week: 1, weekday: 1 });
});

test("formatter shows both repeated instants, and Relative Time includes leftover seconds", async () => {
  const { loadLib } = await import("./lib/load.mjs");
  const { UTILITY_TOOLS } = await loadLib("kit/utilities");
  const run = (slug, o) => UTILITY_TOOLS.find((t) => t.slug === slug).run({ o });
  const old = process.env.TZ;
  process.env.TZ = "America/New_York";
  try {
    const options = { at: "2026-11-01T01:30", sourceZone: "local", tz: "UTC", loc: "en-GB" };
    const result = await run("iso-8601-formatter", options);
    assert.deepEqual(result.table.rows[0], ["ISO 8601", "2026-11-01T05:30:00Z", "2026-11-01T06:30:00Z"]);
    const utc = await run("iso-8601-formatter", { ...options, sourceZone: "UTC" });
    assert.deepEqual(utc.table.rows[0], ["ISO 8601", "2026-11-01T01:30:00Z"]);
    assert.match((await run("iso-8601-formatter", { ...options, at: "2026-03-08T02:30" })).error, /skipped/);
    const elapsed = await run("relative-time", { at: "2026-06-01T12:01:30", now: false, from: "2026-06-01T12:00:00", loc: "en", style: "long", auto: true });
    assert.match(Object.fromEntries(elapsed.stats).Exactly, /1 minute, 30 seconds/);
  } finally { if (old === undefined) delete process.env.TZ; else process.env.TZ = old; }
});

test("custom business dates agree with an independent bounded day-by-day oracle", { timeout: 3000 }, () => {
  const holidayList = ["2024-02-29","2024-03-01","2024-03-04","2024-03-04","2024-03-05","2024-03-09"];
  const holidaySet = new Set(holidayList);
  const iso = d => d?.toISOString().slice(0,10);
  const brute = (start, amount, saturday) => {
    const d = new Date(start+"T00:00:00Z");
    let left = Math.abs(amount);
    while (left) {
      d.setUTCDate(d.getUTCDate()+Math.sign(amount));
      const day = d.getUTCDay();
      if (day!==0 && (day!==6 || saturday) && !holidaySet.has(iso(d))) left--;
    }
    return iso(d);
  };
  for (const start of ["2024-03-01","2024-03-02","2024-03-03","2024-03-04","2024-03-05"]) {
    for (const saturday of [false,true]) for(let amount=-60;amount<=60;amount++) {
      assert.equal(iso(addBusinessCalendar(start,amount,saturday,holidayList)),brute(start,amount,saturday),JSON.stringify({start,amount,saturday}));
    }
  }
  assert.equal(iso(addBusinessCalendar("2024-03-01",2,false,["2024-03-04"])),"2024-03-06");
  assert.equal(iso(addBusinessCalendar("2024-03-05",-2,false,["2024-03-04"])),"2024-02-29");
  assert.equal(iso(addBusinessCalendar("2024-03-01",1,true)),"2024-03-02");
  assert.equal(iso(addBusinessCalendar("2024-03-03",0,false,["2024-03-03"])),"2024-03-03");
  assert.equal(addBusinessCalendar("9999-12-31",1,true),null);
  assert.equal(addBusinessCalendar("0001-01-01",-1,false),null);
  assert.equal(addBusinessCalendar("2024-01-01",Number.MAX_SAFE_INTEGER,true),null);
  assert.equal(addBusinessCalendar("2024-01-01",-Number.MAX_SAFE_INTEGER,true),null);
  assert.equal(addBusinessCalendar("2024-02-30",1,true),null);
});
test("time and calendar tool handlers reject invalid options and preserve signed elapsed values", async () => {
  const {loadLib}=await import("./lib/load.mjs");
  const {UTILITY_TOOLS}=await loadLib("kit/utilities");
  const run=(slug,o,text="")=>UTILITY_TOOLS.find(t=>t.slug===slug).run({o,text});
  const stat=out=>Object.fromEntries(out.stats);
  const time={bare:"m",as:"hms",x:1};
  for(const input of ["1h +","++","1h ++ 30m","1h - -30m"])assert.match((await run("time-calculator",time,input)).error,/Type a sum of times/);
  assert.equal(stat(await run("time-calculator",time,"-1h + 15m")).Result,"−0:45:00");
  assert.equal(stat(await run("time-calculator",time,"1h + 30m")).Result,"1:30:00");
  assert.equal(stat(await run("add-days",{d:"2024-03-01",n:2,unit:"bd",hol:"2024-03-04\n2024-03-04"})).ISO,"2024-03-06");
  assert.match((await run("add-days",{d:"2024-03-01",n:2,unit:"bd",hol:"2024-02-30"})).error,/not a valid/);
  assert.equal(stat(await run("add-days",{d:"2024-01-31",n:1,unit:"m",hol:"invalid",sat:true})).ISO,"2024-02-29");
  const old=process.env.TZ;process.env.TZ="America/New_York";
  try{
    assert.match((await run("duration-calculator",{a:"",b:"2026-12-04T17:30"})).error,/valid date and time/);
    const rev=stat(await run("duration-calculator",{a:"2026-12-04T17:30",b:"2026-12-03T09:00"}));
    assert.deepEqual(rev,{Duration:"-1d 8h 30m 0s",Hours:"-32.5",Minutes:"-1,950",Seconds:"-117,000"});
    assert.match((await run("duration-calculator",{a:"2024-03-10T02:30",b:"2024-03-10T03:30"})).error,/skipped/);
    assert.equal(stat(await run("duration-calculator",{a:"2024-03-10T01:30",b:"2024-03-10T03:30"})).Seconds,"3,600");
    const repeated=await run("duration-calculator",{a:"2024-11-03T01:30",b:"2024-11-03T01:45"});
    assert.deepEqual(repeated.table.head,["Start (UTC)","End (UTC)","Duration","Hours","Minutes","Seconds"]);
    assert.deepEqual(repeated.table.rows.map(r=>[r[0],r[1],r[5]]),[
      ["2024-11-03T05:30:00.000Z","2024-11-03T05:45:00.000Z","900"],
      ["2024-11-03T05:30:00.000Z","2024-11-03T06:45:00.000Z","4,500"],
      ["2024-11-03T06:30:00.000Z","2024-11-03T05:45:00.000Z","-2,700"],
      ["2024-11-03T06:30:00.000Z","2024-11-03T06:45:00.000Z","900"],
    ]);
    assert.equal(repeated.note,"Start: First occurrence / Second occurrence · End: First occurrence / Second occurrence");
  }finally{if(old===undefined)delete process.env.TZ;else process.env.TZ=old;}
});
