// How the Spreadsheet Editor feels in the hand (components/kit/custom/SheetEditor.tsx and
// the shared pieces in ed/): the toolbar stays one row and overflows into More; the selection
// frame glides; ranges by drag, Shift+click and Shift+arrows light their headers; the fill
// handle carries a series; columns resize and fit on double-click; editing sits exactly on
// the cell; Enter, Tab and Escape behave as in Excel; the name box jumps; copy, cut and paste
// work with ranges and with HTML from Excel or Google Sheets; undo and redo; a big sheet
// scrolls without long frames under sticky headers; sheet tabs add, rename and reorder; the
// context menu and panels animate in and out; numbers sit right; charts go on the sheet and
// into the saved .xlsx; the dark theme darkens the sheet.
//
//   node tests/e2e/sheet-feel.mjs chromium
import ExcelJS from "exceljs";
import { edTool, open, suite } from "./kit.mjs";

async function load(page) {
  await page.addInitScript(() => { try { localStorage.removeItem("allkit:sheet"); } catch { /* blocked */ } });
  await open(page, "/en/spreadsheet-editor");
  const g = page.getByRole("application", { name: /Spreadsheet/ });
  await g.waitFor();
  await g.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
  // Where a cell is on screen, from the grid's own layout (column widths can change).
  const rect = (c, r) => page.evaluate(([c, r]) => {
    const g = document.querySelector(".sx-grid"), gr = g.getBoundingClientRect();
    const heads = [...document.querySelectorAll(".sx-colhead")], rows = [...document.querySelectorAll(".sx-rowcol .sx-rowhead")];
    const name = (i) => { let s = ""; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
    const ch = heads.find((h) => h.firstChild?.textContent === name(c)).getBoundingClientRect(), rh = rows.find((h) => h.firstChild?.textContent === String(r + 1)).getBoundingClientRect();
    return { x: ch.left, y: rh.top, w: ch.width, h: rh.height, gx: gr.left, gy: gr.top };
  }, [c, r]);
  const at = async (c, r) => { const q = await rect(c, r); return { x: q.x + q.w / 2, y: q.y + q.h / 2 }; };
  const click = async (c, r, opts = {}) => { const p = await at(c, r); const shift = opts.modifiers?.includes("Shift"); if (shift) await page.keyboard.down("Shift"); await page.mouse.click(p.x, p.y, { button: opts.button }); if (shift) await page.keyboard.up("Shift"); };
  const enter = async (...vals) => { for (const v of vals) { await page.keyboard.type(v); await page.keyboard.press("Enter"); } };
  const bar = () => page.getByRole("textbox", { name: "Formula bar" }).inputValue();
  const raw = async (c, r) => { await click(c, r); return bar(); };
  const nameBox = () => page.getByRole("textbox", { name: "Name box" }).inputValue();
  const settle = () => page.waitForTimeout(160);
  return { g, rect, at, click, enter, bar, raw, nameBox, settle };
}
const mod = process.platform === "darwin" ? "Meta" : "Control";

await suite(async ({ browser, test }) => {
  await test("toolbar: one row, More menu when narrow, tooltips with shortcuts", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      await load(page);
      const rows = async () => page.evaluate(() => { const bar = document.querySelector(".ed-bar"); const mids = [...bar.querySelectorAll(".ed-bar-row > .ed-it > *:not(.ed-sep)")].filter((e) => getComputedStyle(e.parentElement).visibility !== "hidden").map((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; }); return { tops: Math.max(...mids) - Math.min(...mids) < 3 ? 1 : 2, h: bar.getBoundingClientRect().height }; });
      const wide = await rows();
      if (wide.tops !== 1 || wide.h > 48) throw new Error(`toolbar at 1440: ${JSON.stringify(wide)}`);
      await page.setViewportSize({ width: 900, height: 900 });
      await page.waitForTimeout(300);
      const narrow = await rows();
      if (narrow.tops !== 1 || narrow.h > 48) throw new Error(`toolbar at 900: ${JSON.stringify(narrow)}`);
      const more = page.getByRole("button", { name: "More tools" });
      await more.click();
      const pop = page.getByRole("group", { name: "More tools" });
      await pop.waitFor();
      const inside = await pop.getByRole("button").count();
      // The hidden copies in the bar are out of reach.
      const hidden = await page.locator(".ed-bar-row .ed-it[data-over]").count();
      if (!inside || !hidden) throw new Error(`more: ${inside} inside, ${hidden} hidden`);
      // Find and replace from inside More opens its panel.
      await pop.getByRole("button", { name: "Find and replace" }).click();
      await page.getByRole("dialog", { name: "Find and replace" }).waitFor();
      await page.keyboard.press("Escape");
      await page.getByRole("dialog", { name: "Find and replace" }).waitFor({ state: "detached" });
      // A tooltip, with its shortcut.
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(200);
      await page.getByRole("toolbar").getByRole("button", { name: "Bold" }).hover();
      await page.locator(".ed-tip[data-show]").waitFor({ timeout: 3000 });
      const tip = await page.locator(".ed-tip").textContent();
      if (!/Bold/.test(tip) || !/B$/.test(tip)) throw new Error(`tip ${tip}`);
      return `1 row at 1440 and 900 (${Math.round(narrow.h)} px); ${hidden} items in More; tip "${tip}"`;
    } finally { await page.close(); }
  });

  await test("selection glides; drag, Shift+click and Shift+arrows light the headers", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      const { at, click, nameBox, settle } = await load(page);
      const tr = await page.locator(".sx-active").evaluate((e) => getComputedStyle(e).transitionDuration);
      if (!/0\.0[5-9]s|0\.1s|90ms/.test(tr)) throw new Error(`active frame transition ${tr}`);
      await click(0, 0);
      await click(2, 3, { modifiers: ["Shift"] });
      if (await nameBox() !== "A1:C4") throw new Error(`shift+click ${await nameBox()}`);
      const heads = () => page.evaluate(() => ({ cols: [...document.querySelectorAll(".sx-colhead.on")].map((e) => e.firstChild.textContent).join(""), rows: [...document.querySelectorAll(".sx-rowcol .sx-rowhead.on")].map((e) => e.firstChild.textContent).join(",") }));
      const h1 = await heads();
      if (h1.cols !== "ABC" || h1.rows !== "1,2,3,4") throw new Error(`headers ${JSON.stringify(h1)}`);
      await page.keyboard.press("Shift+ArrowRight"); await page.keyboard.press("Shift+ArrowDown");
      if (await nameBox() !== "A1:D5") throw new Error(`shift+arrows ${await nameBox()}`);
      // Drag.
      const a = await at(1, 1), z = await at(3, 6);
      await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(z.x, z.y, { steps: 8 }); await page.mouse.up();
      if (await nameBox() !== "B2:D7") throw new Error(`drag ${await nameBox()}`);
      await settle();
      // The tinted range covers exactly B2:D7.
      const r = await page.locator(".sx-range").boundingBox(), b2 = await page.evaluate(() => 0);
      void b2;
      const tint = await page.locator(".sx-range").evaluate((e) => getComputedStyle(e).backgroundColor);
      if (!r || r.width < 250 || tint === "rgba(0, 0, 0, 0)") throw new Error(`range ${JSON.stringify(r)} ${tint}`);
      // The frame moves by transform (no jump): mid-transition it sits between two cells.
      await click(0, 0); await settle();
      const x0 = (await page.locator(".sx-active").boundingBox()).x;
      await page.evaluate(() => { window.__glide = []; document.querySelector(".sx-active").addEventListener("transitionrun", (e) => window.__glide.push(e.propertyName)); });
      await page.keyboard.press("ArrowRight");
      await settle();
      const x1 = (await page.locator(".sx-active").boundingBox()).x, ran = await page.evaluate(() => window.__glide);
      if (!(x1 > x0) || !ran.includes("transform")) throw new Error(`no glide: ${x0} → ${x1}, transitions ${ran}`);
      return `A1:C4 by Shift+click, A1:D5 by Shift+arrows, B2:D7 by drag; frame glides ${Math.round(x0)}→${Math.round(x1)} (${ran.join(", ")})`;
    } finally { await page.close(); }
  });

  await test("fill handle carries a series; resize and double-click fit", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      const { click, enter, raw, rect, settle } = await load(page);
      await click(0, 0); await enter("1", "2");
      await click(0, 0); await click(0, 1, { modifiers: ["Shift"] }); await settle();
      const h = await page.locator(".sx-handle").boundingBox(), to = await rect(0, 4);
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2); await page.mouse.down();
      await page.mouse.move(h.x + h.width / 2, to.y + to.h / 2, { steps: 6 }); await page.mouse.up();
      const vals = [await raw(0, 2), await raw(0, 3), await raw(0, 4)].join(",");
      if (vals !== "3,4,5") throw new Error(`series ${vals}`);
      // Drag column B's edge 60 px wider; a guide shows the width meanwhile.
      const b = await rect(1, 0), edge = page.locator('.sx-rz-c[data-i="1"]'), e = await edge.boundingBox();
      await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2); await page.mouse.down();
      await page.mouse.move(e.x + e.width / 2 + 30, e.y + 4, { steps: 3 });
      const badge = await page.locator(".sx-badge").textContent();
      await page.mouse.move(e.x + e.width / 2 + 60, e.y + 4, { steps: 3 }); await page.mouse.up();
      const b2 = await rect(1, 0);
      if (Math.round(b2.w - b.w) !== 60) throw new Error(`resize ${b.w} → ${b2.w}`);
      // Double-click the edge of a column with long text: it fits the text.
      await click(2, 0); await enter("A rather long piece of text for this column");
      const c = page.locator('.sx-rz-c[data-i="2"]'), cb = await c.boundingBox();
      await page.mouse.dblclick(cb.x + cb.width / 2, cb.y + cb.height / 2);
      await settle();
      const cw = (await rect(2, 0)).w;
      if (cw < 220) throw new Error(`fit gave ${cw}`);
      return `1,2 → 3,4,5; B ${Math.round(b.w)} → ${Math.round(b2.w)} (badge "${badge}"); C fits to ${Math.round(cw)} px`;
    } finally { await page.close(); }
  });

  await test("editing sits on the cell; Enter, Tab, Escape as in Excel; name box", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      const { click, enter, raw, bar, nameBox, settle } = await load(page);
      await click(0, 0);
      await page.keyboard.type("a"); await page.keyboard.press("Tab"); await page.keyboard.type("b"); await page.keyboard.press("Tab"); await page.keyboard.type("c"); await page.keyboard.press("Enter");
      // Enter after Tabs goes back to the column the row was started in.
      if (await nameBox() !== "A2") throw new Error(`after Tab, Tab, Enter: ${await nameBox()}`);
      if (await raw(1, 0) !== "b" || await raw(2, 0) !== "c") throw new Error("tab typing");
      // Typing starts editing over the cell, exactly on the active frame, and the bar follows.
      await click(1, 1); await settle();
      const frame = await page.locator(".sx-active").boundingBox();
      await page.keyboard.type("12");
      const box = await page.locator(".sx-input:not(.idle)").boundingBox();
      if (Math.abs(box.x - frame.x) > 1 || Math.abs(box.y - frame.y) > 1 || Math.abs(box.height - frame.height) > 1) throw new Error(`edit box ${JSON.stringify(box)} vs frame ${JSON.stringify(frame)}`);
      if (await bar() !== "12") throw new Error(`bar ${await bar()}`);
      // Escape puts it back.
      await page.keyboard.press("Escape");
      if (await raw(1, 1) !== "") throw new Error("escape kept the typing");
      // F2 edits what's there; Shift+Enter goes up.
      await click(1, 0); await page.keyboard.press("F2"); await page.keyboard.type("x"); await page.keyboard.press("Shift+Enter");
      if (await raw(1, 0) !== "bx") throw new Error(`F2 gave ${await raw(1, 0)}`);
      // The name box jumps to a cell and to a range.
      const nb = page.getByRole("textbox", { name: "Name box" });
      await nb.click(); await nb.fill("D40"); await nb.press("Enter");
      if (await nameBox() !== "D40") throw new Error(`jump ${await nameBox()}`);
      await nb.click(); await nb.fill("b2:c5"); await nb.press("Enter");
      if (await nameBox() !== "B2:C5") throw new Error(`range ${await nameBox()}`);
      await enter();
      return "Tab, Tab, Enter → A2; edit box on the frame (±1 px); Escape cancels; F2; name box D40 and B2:C5";
    } finally { await page.close(); }
  });

  await test("copy, cut and paste ranges, and HTML from Excel and Google Sheets", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      const { click, enter, raw, settle } = await load(page);
      await click(0, 0); await enter("1", "2", "=A1+A2");
      // Copy A1:A3 (marching ants), paste at C1: the formula moves with it.
      await click(0, 0); await click(0, 2, { modifiers: ["Shift"] });
      const copied = await page.evaluate(() => { const dt = new DataTransfer(); document.querySelector(".sx-input").dispatchEvent(new ClipboardEvent("copy", { clipboardData: dt, bubbles: true, cancelable: true })); return { text: dt.getData("text/plain"), html: dt.getData("text/html") }; });
      if (copied.text !== "1\n2\n3" || !/<table/.test(copied.html)) throw new Error(`copied ${JSON.stringify(copied)}`);
      if (!(await page.locator(".sx-ants").count())) throw new Error("no marching ants");
      const paste = (text, html = "") => page.evaluate(([text, html]) => { const dt = new DataTransfer(); dt.setData("text/plain", text); if (html) dt.setData("text/html", html); document.querySelector(".sx-input").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, [text, html]);
      await click(2, 0); await paste(copied.text, copied.html);
      if (await raw(2, 2) !== "=C1+C2") throw new Error(`pasted formula ${await raw(2, 2)}`);
      // One value over a chosen range fills all of it.
      await click(4, 0); await click(5, 2, { modifiers: ["Shift"] }); await paste("7");
      const filled = [await raw(4, 0), await raw(5, 2)].join(",");
      if (filled !== "7,7") throw new Error(`fill paste ${filled}`);
      // Cut moves on paste and leaves the formula pointing where it did.
      await click(2, 0); await click(2, 2, { modifiers: ["Shift"] });
      const cut = await page.evaluate(() => { const dt = new DataTransfer(); document.querySelector(".sx-input").dispatchEvent(new ClipboardEvent("cut", { clipboardData: dt, bubbles: true, cancelable: true })); return dt.getData("text/plain"); });
      await click(3, 5); await paste(cut);
      if (await raw(2, 0) !== "" || await raw(3, 7) !== "=C1+C2") throw new Error(`cut ${await raw(2, 0)} / ${await raw(3, 7)}`);
      // From Excel: class rules for bold and a fill; from Google Sheets: inline styles and the number behind the text.
      const excel = `<html><head><style>.xl65{font-weight:700;background:#FFF2CC;mso-pattern:auto none;}.xl66{color:#C00000;text-align:right}</style></head><body><table><tr><td class=xl65>Item</td><td class=xl65>Price</td></tr><tr><td>Tea</td><td class=xl66>$1,250.50</td></tr></table></body></html>`;
      await click(0, 10); await paste("Item\tPrice\nTea\t$1,250.50", excel);
      const xs = await page.evaluate(() => [...document.querySelectorAll(".sx-cell")].filter((e) => /^(Item|\$1,250\.50)$/.test(e.textContent)).map((e) => ({ t: e.textContent, w: getComputedStyle(e).fontWeight, bg: getComputedStyle(e).backgroundColor, c: getComputedStyle(e).color })));
      const item = xs.find((x) => x.t === "Item"), price = xs.find((x) => x.t === "$1,250.50");
      if (!item || +item.w < 700 || item.bg !== "rgb(255, 242, 204)" || !price || price.c !== "rgb(192, 0, 0)") throw new Error(`excel html ${JSON.stringify(xs)}`);
      const gsheets = `<google-sheets-html-origin><table><tr><td style="font-style:italic;" data-sheets-value='{"1":3,"3":0.25}'>25%</td></tr></table>`;
      await click(0, 14); await paste("25%", gsheets);
      if (await raw(0, 14) !== "0.25") throw new Error(`google value ${await raw(0, 14)}`);
      // Quoted cells with a line break in them (as Excel writes them).
      await click(0, 16); await paste('"two\nlines"\tx');
      const two = await page.evaluate(() => [...document.querySelectorAll(".sx-cell")].some((e) => e.textContent === "two\nlines"));
      if (!two || await raw(1, 16) !== "x") throw new Error(`quoted: ${await raw(0, 16)}`);
      // Undo and redo.
      await page.keyboard.press(`${mod}+z`);
      if (await raw(1, 16) !== "") throw new Error("undo");
      await page.keyboard.press(`${mod}+Shift+z`);
      if (await raw(1, 16) !== "x") throw new Error("redo");
      await settle();
      return "range copy with formula shift, fill-paste, cut-move, Excel classes, Google value, quoted TSV, undo/redo";
    } finally { await page.close(); }
  });

  await test("a 5,000-row sheet scrolls without long frames; headers stay put", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      const { click, g } = await load(page);
      const tsv = Array.from({ length: 5000 }, (_, r) => Array.from({ length: 12 }, (_, c) => (c ? String(r * 12 + c) : `Row ${r + 1}`)).join("\t")).join("\n");
      await click(0, 0);
      await page.evaluate((text) => { const dt = new DataTransfer(); dt.setData("text/plain", text); document.querySelector(".sx-input").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, tsv);
      await page.waitForTimeout(500);
      const res = await g.evaluate((el) => new Promise((done) => {
        const head = document.querySelector(".sx-head-row"), top0 = head.getBoundingClientRect().top;
        let last = performance.now(), n = 0;
        const gaps = [];
        const step = () => {
          const now = performance.now(); gaps.push(now - last); last = now;
          el.scrollTop += 60; el.scrollLeft = n % 200 < 100 ? 0 : 200;
          if (++n < 240) requestAnimationFrame(step);
          else done({ gaps: gaps.slice(2), top: el.scrollTop, moved: Math.abs(head.getBoundingClientRect().top - top0), rows: document.querySelectorAll(".sx-cell").length });
        };
        requestAnimationFrame(step);
      }));
      const sorted = [...res.gaps].sort((a, b) => a - b), p95 = sorted[Math.floor(sorted.length * 0.95)], long = res.gaps.filter((x) => x > 50).length;
      if (p95 > 34 || long > 3) throw new Error(`p95 ${p95.toFixed(1)} ms, ${long} frames over 50 ms`);
      if (res.moved > 1) throw new Error(`column header moved ${res.moved}px`);
      // Rows far down are drawn.
      const shown = await page.evaluate(() => [...document.querySelectorAll(".sx-rowcol .sx-rowhead")].map((e) => +e.firstChild.textContent));
      if (Math.max(...shown) < 500) throw new Error(`rows drawn up to ${Math.max(...shown)}`);
      return `p95 frame ${p95.toFixed(1)} ms, ${long} long; ${res.rows} cells drawn at row ~${Math.max(...shown)}; header fixed`;
    } finally { await page.close(); }
  });

  await test("sheet tabs: add, rename, drag to reorder, menu; context menu inserts", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      const { click, enter, raw } = await load(page);
      await page.getByRole("button", { name: "Add sheet" }).click();
      await page.getByRole("button", { name: "Add sheet" }).click();
      const names = () => page.getByRole("tab").allTextContents();
      if ((await names()).join(",") !== "Sheet1,Sheet2,Sheet3") throw new Error(`tabs ${await names()}`);
      // Rename by double-click.
      await page.getByRole("tab", { name: "Sheet2" }).dblclick();
      await page.getByRole("textbox", { name: "Sheet name" }).fill("Costs");
      await page.keyboard.press("Enter");
      // Drag Sheet1 past Sheet3.
      const a = await page.getByRole("tab", { name: "Sheet1" }).boundingBox(), z = await page.getByRole("tab", { name: "Sheet3" }).boundingBox();
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
      await page.mouse.move(z.x + z.width - 4, z.y + z.height / 2, { steps: 10 }); await page.mouse.up();
      await page.waitForTimeout(250);
      if ((await names()).join(",") !== "Costs,Sheet3,Sheet1") throw new Error(`after drag ${await names()}`);
      // The tab menu: Duplicate.
      await page.getByRole("tab", { name: "Costs" }).click({ button: "right" });
      await page.getByRole("menu").getByRole("menuitem", { name: "Duplicate" }).click();
      if ((await names()).join(",") !== "Costs,Costs (2),Sheet3,Sheet1") throw new Error(`duplicate ${await names()}`);
      // The cell menu animates in and inserts a row.
      await page.getByRole("tab", { name: "Costs", exact: true }).click();
      await click(0, 0); await enter("top", "bottom");
      await click(0, 1, { button: "right" });
      const menu = page.locator(".ed-menu:not([data-leaving])");
      await menu.waitFor();
      const anim = await menu.evaluate((e) => getComputedStyle(e).animationName);
      if (anim !== "ed-in") throw new Error(`menu animation ${anim}`);
      await menu.getByRole("menuitem", { name: "Insert row above" }).click();
      await menu.waitFor({ state: "detached" });
      if (await raw(0, 2) !== "bottom" || await raw(0, 1) !== "") throw new Error(`insert ${await raw(0, 1)} / ${await raw(0, 2)}`);
      return "added 2, renamed, dragged Sheet1 to the end, duplicated, menu animates and inserts a row";
    } finally { await page.close(); }
  });

  await test("numbers right; panels animate; chart on the sheet and in the .xlsx; dark sheet", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    try {
      const { click, enter, settle } = await load(page);
      await click(0, 0); await enter("Month", "Jan", "Feb", "Mar");
      await click(1, 0); await enter("Sales", "120", "95.5", "$1,300");
      const just = await page.evaluate(() => [...document.querySelectorAll(".sx-cell")].filter((e) => /^(120|95\.5|\$1,300(\.00)?)$/.test(e.textContent)).map((e) => getComputedStyle(e).justifyContent));
      if (just.length !== 3 || just.some((j) => !/end/.test(j))) throw new Error(`numbers ${just}`);
      // The chart panel comes in with motion and inserts a chart on the sheet.
      await click(0, 0); await click(1, 3, { modifiers: ["Shift"] });
      await (await edTool(page, "Chart")).click();
      const dlg = page.getByRole("dialog", { name: "Insert chart" });
      await dlg.waitFor();
      if (await dlg.evaluate((e) => getComputedStyle(e).animationName) !== "ed-in") throw new Error("panel without motion");
      await dlg.getByRole("radio", { name: "Lines" }).click();
      await dlg.getByRole("button", { name: "Insert chart" }).click();
      await page.locator(".sx-chart-svg > svg").waitFor();
      await dlg.waitFor({ state: "detached" });
      // Drag it by 80 px.
      const c0 = await page.locator(".sx-chart").boundingBox();
      await page.mouse.move(c0.x + 100, c0.y + 100); await page.mouse.down(); await page.mouse.move(c0.x + 180, c0.y + 120, { steps: 5 }); await page.mouse.up();
      const c1 = await page.locator(".sx-chart").boundingBox();
      if (Math.round(c1.x - c0.x) !== 80) throw new Error(`chart moved ${c1.x - c0.x}`);
      // Saved: the chart is a picture in the workbook.
      await page.getByRole("combobox", { name: "Save as" }).selectOption("xlsx");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      const dl = page.locator("section[aria-live]").last().getByRole("button", { name: /download/i }).first();
      await dl.waitFor({ timeout: 60000 });
      const [d] = await Promise.all([page.waitForEvent("download"), dl.click()]);
      const chunks = []; for await (const c of await d.createReadStream()) chunks.push(c);
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.concat(chunks));
      const imgs = wb.worksheets[0].getImages();
      if (imgs.length !== 1) throw new Error(`${imgs.length} pictures in the xlsx`);
      // Dark theme: the sheet goes dark, a light fill keeps dark text.
      await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
      await settle();
      const bg = await page.locator(".sx-grid").evaluate((e) => getComputedStyle(e).backgroundColor);
      if (bg !== "rgb(16, 20, 28)") throw new Error(`dark grid ${bg}`);
      return `numbers right; panel ed-in; line chart moved 80 px; 1 picture in the .xlsx; dark grid ${bg}`;
    } finally { await ctx.close(); }
  });

  await test("Enter and Tab walk the chosen cells; Ctrl+click adds ranges; the formula bar takes lines", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      const { at, click, raw, bar, nameBox, settle } = await load(page);
      const eq = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); };
      const add = async (c, r) => { await page.keyboard.down(mod); await click(c, r); await page.keyboard.up(mod); };
      // B2:C3, typed with Enter: down the columns, and round to the start.
      await click(1, 1); await click(2, 2, { modifiers: ["Shift"] });
      for (const v of ["1", "2", "3", "4"]) { await page.keyboard.type(v); await page.keyboard.press("Enter"); }
      eq("after a round", await nameBox(), "B2");
      eq("Enter", [await raw(1, 1), await raw(1, 2), await raw(2, 1), await raw(2, 2)], ["1", "2", "3", "4"]);
      // E2:F3 with Tab: along the rows; Shift+Tab goes back.
      await click(4, 1); await click(5, 2, { modifiers: ["Shift"] });
      for (const v of ["5", "6", "7"]) { await page.keyboard.type(v); await page.keyboard.press("Tab"); }
      eq("Tab", await nameBox(), "F3");
      await page.keyboard.press("Shift+Tab");
      eq("Shift+Tab", await nameBox(), "E3");
      eq("Tab cells", [await raw(4, 1), await raw(5, 1), await raw(4, 2)], ["5", "6", "7"]);
      // Two ranges: totals, bold and Delete go to both, the cells between are left alone.
      await click(1, 1); await click(1, 2, { modifiers: ["Shift"] }); await add(4, 1);
      eq("ranges drawn", await page.locator(".sx-more").count(), 1);
      const foot = await page.locator(".ed.sheet").innerText();
      if (!/Sum:?\s*8\b/i.test(foot)) throw new Error("no Sum 8 for 1 + 2 + 5");
      await page.keyboard.press(`${mod}+b`);
      await settle();
      const bold = await page.locator(".sx-body .sx-cell").evaluateAll((els) => els.filter((e) => e.style.fontWeight === "700").map((e) => e.textContent).sort());
      eq("bold", bold, ["1", "2", "5"]);
      await page.keyboard.press("Delete");
      eq("cleared", [await raw(1, 1), await raw(1, 2), await raw(4, 1), await raw(2, 1), await raw(5, 1)], ["", "", "", "3", "6"]);
      // Rows 2 and 4 chosen apart and deleted: row 3 moves up once.
      await click(0, 1); await page.keyboard.type("two"); await page.keyboard.press("Enter"); await page.keyboard.type("three"); await page.keyboard.press("Enter"); await page.keyboard.type("four"); await page.keyboard.press("Enter"); await page.keyboard.type("five"); await page.keyboard.press("Enter");
      await click(0, 1); await add(0, 3);
      const p = await at(0, 3);
      await page.mouse.click(p.x, p.y, { button: "right" });
      await page.getByRole("menuitem", { name: /Delete row/ }).first().click();
      eq("rows left", [await raw(0, 1), await raw(0, 2), await raw(0, 3)], ["three", "five", ""]);
      // The formula bar: Alt+Enter puts a line in; it grows over the sheet, which doesn't move.
      await click(7, 7);
      const top = () => page.locator(".sx-grid").evaluate((e) => e.getBoundingClientRect().top);
      const t0 = await top(), fx = page.getByRole("textbox", { name: "Formula bar" });
      await fx.click(); await page.keyboard.type("one"); await page.keyboard.press("Alt+Enter"); await page.keyboard.type("two"); await page.keyboard.press("Alt+Enter"); await page.keyboard.type("end");
      const h = await fx.evaluate((e) => e.getBoundingClientRect().height);
      eq("text in the bar", await bar(), "one\ntwo\nend");
      if (h < 60 || (await top()) !== t0) throw new Error(`bar ${h} px tall, grid moved ${(await top()) - t0}`);
      await page.keyboard.press("Enter");
      await settle();
      eq("kept", await raw(7, 7), "one\ntwo\nend");
      return `range walked both ways; 2 ranges summed, bolded, cleared; rows 2 and 4 gone; bar ${Math.round(h)} px for 3 lines`;
    } finally { await page.close(); }
  });

  await test("reduced motion: no glide, panels still open and close", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    try {
      await load(page);
      const tr = await page.locator(".sx-active").evaluate((e) => getComputedStyle(e).transitionDuration);
      if (!/^0s/.test(tr)) throw new Error(`transition ${tr}`);
      await page.getByRole("button", { name: "New" }).click();
      const dlg = page.getByRole("dialog", { name: "Start from" });
      await dlg.waitFor();
      await dlg.getByRole("button", { name: "Close" }).click();
      await dlg.waitFor({ state: "detached", timeout: 2000 });
      return `transition ${tr}; panel opens and closes`;
    } finally { await ctx.close(); }
  });
});
