// Exact source tokens and downloaded bytes through the real workspace.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { base, engines, ensureServer, launch, recorder } from "./lib/common.mjs";

const server = await ensureServer();
const R = recorder("csv-mobile-a11y");

try {
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      for (const viewport of [{width: 320, height: 568}, {width: 390, height: 844}]) {
        const ctx = await browser.newContext({ viewport, acceptDownloads: true, ...(viewport.width < 500 ? { isMobile: engine !== "firefox", hasTouch: true } : {}) });
        const page = await ctx.newPage();
        page.setDefaultTimeout(15000);
        const mobile = true;
        const keyboard = viewport.width === 320;
        const activate = (loc) => keyboard ? loc.press('Enter') : loc.tap();
        const visible = async (loc, label) => { await loc.scrollIntoViewIfNeeded(); const a=await loc.evaluate(e=>{const b=e.getBoundingClientRect();const c=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return [b.left,b.right,innerWidth,!!c&&e.contains(c),document.documentElement.scrollWidth]});assert.ok(a[0]>=-1 && a[1]<=a[2]+1 && a[3] && a[4]<=a[2]+1, label+' clipped or covered: '+JSON.stringify(a));};
        const run = (slug, name, optionKeys, fn) => R.test(engine, viewport.width + ": " + name, async () =>
          ({ ok: true, slug, optionKeys, viewport: mobile ? "phone" : "desktop", detail: await fn() }));
        const open = async (slug, settings = true) => {
          const res = await page.goto(base + "/en/" + slug, { waitUntil: "domcontentloaded" });
          assert.equal(res.status(), 200);
          const ws = page.locator('[data-kit-tool="' + slug + '"]').first();
          await ws.waitFor();
          await page.waitForFunction((s) => {
            const input = document.querySelector('[data-kit-tool="' + s + '"] textarea:not([readonly])');
            return input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
          }, slug);
          if (mobile && settings) {
            const handle = ws.locator("button.tk-grab");
            if (await handle.getAttribute("aria-expanded") !== "true") await activate(handle);
            await ws.locator('aside[data-sheet="open"]').waitFor();
            await visible(ws.locator("#opt-delim"), slug+" delimiter");
          }
          return ws;
        };
        const checkOption = async (ws, name) => {
          const checkbox = ws.getByRole("checkbox", { name });
          if (mobile) { if (!(await checkbox.isChecked())) { if (keyboard) await checkbox.press("Space"); else await checkbox.tap(); } }
          else await checkbox.check();
          assert.equal(await checkbox.isChecked(), true);
        };
        const setInput = async (ws, text) => {
          if (mobile) {
            const handle = ws.locator("button.tk-grab");
            if (await handle.getAttribute("aria-expanded") === "true") await activate(handle);
          }
          await ws.locator("textarea:not([readonly])").first().fill(text);
        };

        const parse = (text) => {
          const r = spawnSync("python3", ["-c", "import csv,io,json,sys; print(json.dumps(list(csv.reader(io.StringIO(sys.stdin.read()), strict=True))))"], {input:text,encoding:"utf8"});
          assert.equal(r.status,0,r.stderr); return JSON.parse(r.stdout);
        };
        const output = async (ws,name,expected) => {
          const result=ws.locator("section.kw-out");
          await result.locator("table tbody tr").filter({hasText:"0007"}).first().waitFor();
          const save=result.getByRole("button",{name:"Save",exact:true});
          await visible(save,name+" Save");
          const [file]=await Promise.all([page.waitForEvent("download"),activate(save)]);
          assert.equal(file.suggestedFilename(),name);
          assert.deepEqual(parse(readFileSync(await file.path(),"utf8")),expected);
          return name+" reopened and independently parsed";
        };
        await run("csv-split-column","split quoted column retaining original",["delim","col","sep","names","keep"],async()=>{
          const ws=await open("csv-split-column");
          await ws.locator("#opt-delim").selectOption(";");
          await ws.locator("#opt-col").fill("person");
          await ws.locator("#opt-sep").fill("|");
          await ws.locator("#opt-names").fill("given,family");
          await checkOption(ws,"Keep the original column");
          await setInput(ws,'id;person;notes\n0007;"Ana|de|Silva";"x,y"\n0008;Lin;"line1\nline2"');
          return output(ws,"split.csv",[["id","person","given","family","notes"],["0007","Ana|de|Silva","Ana","de|Silva","x,y"],["0008","Lin","Lin","","line1\nline2"]]);
        });
        await run("csv-merge-columns","merge in requested order, drop sources, skip blank",["delim","cols","sep","name","drop"],async()=>{
          const ws=await open("csv-merge-columns");
          await ws.locator("#opt-delim").selectOption(";");
          await ws.locator("#opt-cols").fill("last,first");
          await ws.locator("#opt-sep").fill(", ");
          await ws.locator("#opt-name").fill("display");
          await setInput(ws,'id;first;last;notes\n0007;Ana;Silva;"x,y"\n0008;Lin;;"line1\nline2"');
          return output(ws,"merged.csv",[["id","notes","display"],["0007","x,y","Silva, Ana"],["0008","line1\nline2","Lin"]]);
        });
        await run("csv-sort-filter","numeric descending and numeric filter",["delim","sort","desc","fcol","op","fval"],async()=>{
          const ws=await open("csv-sort-filter");
          await ws.locator("#opt-delim").selectOption(";");
          await ws.locator("#opt-sort").fill("quantity");
          await checkOption(ws,"Descending");
          await ws.locator("#opt-fcol").fill("quantity");
          await ws.locator("#opt-op").selectOption("gt");
          await ws.locator("#opt-fval").fill("1");
          await setInput(ws,'id;quantity;notes\n0008;2;smaller\n0007;10;"x,y"\n0009;1;excluded');
          return output(ws,"filtered.csv",[["id","quantity","notes"],["0007","10","x,y"],["0008","2","smaller"]]);
        });
        await ctx.close();
      }
    } finally { await browser.close(); }
  }
} finally { server?.kill(); }

process.exitCode = R.finish() ? 1 : 0;
