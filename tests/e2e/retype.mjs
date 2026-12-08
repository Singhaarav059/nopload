// Retyping text that is already there, in the Screenshot & Image Editor and in Edit PDF:
//  - screenshots rendered from known text in this browser (light and dark pages, small and large
//    sizes, light words on coloured buttons and chips, at 1× and 2×) have every line found, with
//    the right words, the same way every time (textfind.ts: lines found first, each read alone);
//  - in the Screenshot Editor a double click on a line types in it with the caret where clicked;
//    a double click while typing takes a word, Ctrl+A the line; the choice survives a style being
//    changed at the side, and typing lands where it was;
//  - the retyped line, saved, keeps the original's letter height and colour, and its old letters
//    are gone; undo and redo step through it; nothing on the screen moves while editing;
//  - in a PDF with real text, the paragraph being typed in is set in the PDF's own embedded font,
//    keeps its caret when a style is chosen, and the saved file has the new words in the old font
//    and size.
//
//   npm run build:static
//   node scripts/serve-static.mjs out 3210 &
//   BASE_URL=http://localhost:3210 node tests/e2e/retype.mjs chromium
import { PDFDocument, StandardFonts } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dict, open, pick, root, suite } from "./kit.mjs";

const t = dict("en");
const downloads = mkdtempSync(join(tmpdir(), "e2e-retype-"));
const norm = (s) => s.replace(/\s+/g, " ").trim();
const hexDist = (a, b) => Math.hypot(...[1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)));

// ---------- screenshots of known text ----------
const LIGHT = {
  name: "light page, mixed sizes",
  html: `<div id=s style="width:900px;padding:24px;background:#f4f4f2;font-family:Arial">
    <div style="font-size:34px;font-weight:700;color:#1f2b4d">Account settings</div>
    <div style="font-size:12px;color:#64748b;margin-top:6px">Last signed in 3 hours ago from Chrome on macOS</div>
    <div style="display:flex;justify-content:space-between;margin-top:14px;font-size:16px;color:#0f172a"><span>Subtotal</span><span>$1,250.00</span></div>
    <div style="font-size:22px;font-family:Georgia;color:#7c2d12;margin-top:10px">A serif heading in brown</div>
    <div style="font-size:48px;font-weight:800;color:#f7941d;margin-top:8px">Big Number 9,420</div>
  </div>`,
  lines: ["Account settings", "Last signed in 3 hours ago from Chrome on macOS", "Subtotal", "$1,250.00", "A serif heading in brown", "Big Number 9,420"],
};
const DARK = {
  name: "dark app, sidebar and chips",
  html: `<div id=s style="width:1000px;background:#0f172a;font-family:-apple-system,system-ui,sans-serif;display:flex">
    <div style="width:190px;background:#1e293b;padding:16px;color:#94a3b8;font-size:13px;line-height:2.2">
      <div style="color:#fff;font-weight:700;font-size:18px">Dashboard</div><div>Overview</div>
      <div style="background:#334155;color:#fff;border-radius:6px;padding:0 8px">Projects</div><div>Team members</div>
      <div style="font-size:11px;color:#64748b">Version 2.4.1</div></div>
    <div style="flex:1;padding:24px;color:#e2e8f0">
      <div style="font-size:28px;font-weight:600">Welcome back, Priya</div>
      <div style="font-size:14px;color:#94a3b8;margin-top:4px">You have 12 open tasks and 3 messages</div>
      <div style="background:#fff;color:#111;margin-top:18px;padding:14px;border-radius:8px;font-size:15px">Light card on a dark page</div>
    </div></div>`,
  lines: ["Dashboard", "Overview", "Projects", "Team members", "Version 2.4.1", "Welcome back, Priya", "You have 12 open tasks and 3 messages", "Light card on a dark page"],
};
const BUTTONS = {
  name: "coloured buttons",
  html: `<div id=s style="width:760px;padding:24px;background:#ffffff;font-family:Arial;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
    <span style="background:#f7941d;color:#fff;padding:9px 16px;border-radius:8px;font-size:15px;font-weight:700">Save changes</span>
    <span style="background:#1f2b4d;color:#fff;padding:9px 16px;border-radius:8px;font-size:15px">Send invoice</span>
    <span style="background:#2563eb;color:#fff;padding:5px 10px;border-radius:999px;font-size:11px">Beta</span>
    <span style="border:1px solid #cbd5e1;padding:9px 14px;border-radius:8px;font-size:15px;color:#334155">Cancel</span>
    <span style="background:#dc2626;color:#fff;padding:9px 16px;border-radius:8px;font-size:15px">Delete account</span>
  </div>`,
  lines: ["Save changes", "Send invoice", "Beta", "Cancel", "Delete account"],
};

const SMALL = ["Last updated 14 March 2026 by Priya", "Terms of service and privacy policy", "Invoice number 20418 was paid in full", "Delivery takes 3 to 5 working days"];
const FAINT = {
  name: "10 px light grey",
  html: `<div id=s style="width:560px;background:#fff;display:flex">${[["Arial", "#94a3b8", "#fff"], ["Verdana", "#64748b", "#0f172a"]].map(([f, ink, paper]) => `<div style="flex:1;padding:16px;background:${paper};color:${ink};font:10px/18px ${f}">${SMALL.map((l) => `<div>${l}</div>`).join("")}</div>`).join("")}</div>`,
  lines: SMALL, times: 2,
};
const TURNED = {
  name: "turned, sideways and upside down",
  html: `<div id=s style="width:760px;height:460px;background:#f4f4f2;position:relative;font-family:Arial;color:#0f172a">
    <div style="position:absolute;left:80px;top:24px;font-size:26px;font-weight:700">Account settings</div>
    <div style="position:absolute;left:80px;top:66px;font-size:14px">Signed in from Chrome on macOS</div>
    <div style="position:absolute;left:260px;top:220px;font-size:30px;color:#dc2626;transform:rotate(-20deg)">Draft copy only</div>
    <div style="position:absolute;left:-20px;top:260px;font-size:16px;transform:rotate(-90deg)">Vertical label</div>
    <div style="position:absolute;left:520px;top:380px;font-size:20px;transform:rotate(180deg)">Other way up</div>
  </div>`,
  lines: ["Account settings", "Signed in from Chrome on macOS", "Draft copy only", "Vertical label", "Other way up"],
};

async function shot(browser, scene, dpr) {
  const p = await browser.newPage({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: dpr });
  await p.setContent(scene.html);
  const buffer = await p.locator("#s").screenshot();
  await p.close();
  return { name: `shot-${dpr}x.png`, mimeType: "image/png", buffer };
}

const boxes = (page) => page.evaluate(() => [...document.querySelectorAll(".shot-top, .shot-rail, .shot-pane, .shot-board, .shot-side, .shot-status")].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(","); }).join(" "));
// The lines found, once reading is over: their words, and their boxes in the picture's pixels
// (the Screenshot Editor finds the lines at once and reads them in the background).
async function foundLines(page) {
  await page.locator(".shot-read[data-reading=done], .shot-read[data-reading=failed]").waitFor({ state: "attached", timeout: 180000 });
  return page.evaluate(() => {
    const reads = window.__shot.reads();
    return window.__shot.elems().filter((e) => e.kind === "text" && reads[e.id]).sort((a, b) => a.y - b.y || a.x - b.x)
      .map((e) => ({ text: reads[e.id], x: e.x, y: e.y, w: e.w, h: e.h, angle: e.angle ?? 0 }));
  });
}
async function load(page, browser, scene, dpr) {
  await open(page, "/en/image-editor");
  const file = await shot(browser, scene, dpr);
  await page.locator("input[type=file]").first().setInputFiles(file);
  await page.locator("canvas.shot-canvas").waitFor();
  return { file, lines: await foundLines(page) };
}
const missing = (want, got) => want.filter((w) => !got.some((g) => norm(g.text) === w));
// A picture point → page coordinates.
async function at(page, x, y) {
  const r = await page.locator(".shot-pane").boundingBox();
  const [sx, sy] = await page.evaluate(([x, y]) => window.__shot.stage.toScr(x, y), [x, y]);
  return [r.x + sx, r.y + sy];
}
const textsOf = (page) => page.evaluate(() => window.__shot.doc().objects.filter((o) => o.kind === "text" && o.text !== o.orig).map((o) => o.text));
async function saveFile(page) {
  await page.getByRole("button", { name: "Export" }).click();
  const dlg = page.getByRole("dialog", { name: "Export" });
  await dlg.locator("[data-size]").filter({ hasText: /KB|MB/ }).waitFor({ timeout: 30000 });
  const saved = page.waitForEvent("download", { timeout: 20000 });
  await dlg.getByRole("button", { name: /^Save PNG/ }).click();
  const out = readFileSync(await (await saved).path());
  await dlg.getByRole("button", { name: "Close" }).click();
  return out;
}
const typing = (page) => page.waitForFunction(() => document.activeElement?.classList.contains("shot-type"), null, { timeout: 30000 });
const ta = (page) => page.locator("textarea.shot-type");

// The letters in a box of a picture: how tall from the top of the tallest to the baseline, and
// their solid colour (the pixels farthest from the background). Measured in a page's canvas.
async function measure(page, png, box) {
  return page.evaluate(async ({ b64, box }) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y)), w = Math.min(img.width - x0, Math.ceil(box.w)), h = Math.min(img.height - y0, Math.ceil(box.h));
    const d = g.getImageData(x0, y0, w, h).data;
    const px = (i) => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
    const edge = [];
    for (let x = 0; x < w; x++) edge.push(px(x), px((h - 1) * w + x));
    const mid = (ch) => edge.map((p) => p[ch]).sort((a, b) => a - b)[edge.length >> 1];
    const paper = [mid(0), mid(1), mid(2)];
    const dist = (p) => Math.hypot(p[0] - paper[0], p[1] - paper[1], p[2] - paper[2]);
    let far = 0;
    for (let i = 0; i < w * h; i++) far = Math.max(far, dist(px(i)));
    const rows = new Array(h).fill(0), ink = [];
    for (let i = 0; i < w * h; i++) { const dd = dist(px(i)); if (dd > far * 0.5) { rows[Math.floor(i / w)]++; } if (dd > far * 0.8) ink.push(px(i)); }
    const top = rows.findIndex((n) => n > 0);
    // This line only: up to the first two empty rows (a line below may reach into the box).
    let end = top;
    while (end + 2 < h && (rows[end + 1] > 0 || rows[end + 2] > 0)) end++;
    const peak = Math.max(...rows.slice(top, end + 1));
    // The baseline: the last row still well inked (descenders are thin below it).
    let base = end; while (base > top && rows[base] < peak * 0.25) base--;
    const avg = [0, 1, 2].map((ch) => Math.round(ink.reduce((s, p) => s + p[ch], 0) / Math.max(1, ink.length)));
    const hex = `#${avg.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    return { rise: base - top + 1, ink: hex };
  }, { b64: Buffer.from(png).toString("base64"), box });
}

await suite(async ({ name, browser, test }) => {
  if (name !== "chromium") return;

  for (const [scene, dpr] of [[LIGHT, 1], [LIGHT, 2], [DARK, 1], [DARK, 2], [BUTTONS, 1], [BUTTONS, 2], [FAINT, 1], [TURNED, 1], [TURNED, 2]]) {
    await test(`every line found and read: ${scene.name}, ${dpr}x`, async () => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      try {
        const t0 = Date.now();
        const { lines } = await load(page, browser, scene, dpr);
        const ms = Date.now() - t0;
        const lost = scene.times ? scene.lines.filter((w) => lines.filter((g) => norm(g.text) === w).length < scene.times) : missing(scene.lines, lines);
        if (lost.length) throw new Error(`not found: ${JSON.stringify(lost)}; read ${JSON.stringify(lines.map((l) => l.text))}`);
        return `${scene.lines.length}/${scene.lines.length} lines exact (${lines.length} found) in ${ms} ms`;
      } finally { await page.close(); }
    });
  }

  await test("a turned line is retyped at its angle, in its colour, its old letters gone", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      const { lines } = await load(page, browser, TURNED, 1);
      const line = lines.find((l) => /Draft copy only/.test(l.text));
      if (!line) throw new Error(`not read: ${JSON.stringify(lines.map((l) => l.text))}`);
      if (Math.abs(line.angle + 20) > 0.6) throw new Error(`found at ${line.angle}°`);
      const p = await at(page, line.x + line.w / 2, line.y + line.h / 2);
      await page.mouse.dblclick(p[0], p[1]);
      await typing(page);
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("Final copy now");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(downloads, "turned.png") });
      // Straightened about the line's middle: red letters in a row as tall as before, none outside it.
      const rows = await page.evaluate(() => {
        const cv = document.querySelector("canvas.shot-canvas"), z = cv.width / 760, c = document.createElement("canvas");
        c.width = 320; c.height = 140;
        const g = c.getContext("2d");
        g.translate(160, 70); g.rotate((20 * Math.PI) / 180); g.scale(1 / z, 1 / z);
        g.drawImage(cv, -366 * z, -237 * z);
        const d = g.getImageData(0, 0, 320, 140).data, r = [];
        for (let y = 0; y < 140; y++) { let n = 0; for (let x = 0; x < 320; x++) { const i = (y * 320 + x) * 4; if (d[i + 3] > 200 && d[i] > 170 && d[i + 1] < 110 && d[i + 2] < 110) n++; } if (n) r.push(y); }
        return r;
      });
      const tall = rows.length ? rows[rows.length - 1] - rows[0] + 1 : 0;
      if (tall < 24 || tall > 34) throw new Error(`red letters ${tall} px tall across the line, expected about 28 (${downloads})`);
      const o = await page.evaluate(() => window.__shot.doc().objects.find((q) => q.kind === "text"));
      if (o.text !== "Final copy now" || Math.abs(((o.rot + 180) % 360) - 180 + 20) > 0.6) throw new Error(`text ${o.text} at ${o.rot}°`);
      return `found at ${line.angle}°, new letters ${tall} px tall along the same line, set at ${o.rot.toFixed(1)}° (${downloads})`;
    } finally { await page.close(); }
  });

  await test("reading is deterministic: the same lines, words and boxes twice", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      const { lines: a } = await load(page, browser, DARK, 1);
      const { lines: b } = await load(page, browser, DARK, 1);
      if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
      return `${a.length} lines, identical`;
    } finally { await page.close(); }
  });

  await test("a chosen line stays chosen: caret, word, line, a style at the side, typing", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      const { lines } = await load(page, browser, LIGHT, 2);
      const layout0 = await boxes(page);
      const l = lines.find((x) => norm(x.text) === "Account settings");
      // A double click: typing starts with the caret where clicked (here, inside the second word).
      const p = await at(page, l.x + l.w * 0.75, l.y + l.h / 2);
      await page.mouse.dblclick(p[0], p[1]);
      await typing(page);
      const one = await ta(page).evaluate((e) => [e.selectionStart, e.selectionEnd]);
      if (!(one[0] === one[1] && one[0] > 8 && one[0] < 16)) throw new Error(`caret at ${one}`);
      if ((await boxes(page)) !== layout0) throw new Error("the editor moved when the line was chosen");
      // The whole line, typed over.
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("Billing settings", { delay: 15 });
      // A double click on the second word takes it; a style chosen at the side keeps it chosen.
      const q = await at(page, l.x + l.w * 0.8, l.y + l.h / 2);
      await page.mouse.dblclick(q[0], q[1]);
      const word = await ta(page).evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd));
      if (word !== "settings") throw new Error(`double click chose “${word}”`);
      await page.locator(".shot-side").getByRole("button", { name: "Italic", exact: true }).click();
      const kept = await ta(page).evaluate((e) => [document.activeElement === e, e.value.slice(e.selectionStart, e.selectionEnd)]);
      if (!kept[0] || kept[1] !== "settings") throw new Error(`after a style: focused ${kept[0]}, chosen “${kept[1]}”`);
      await page.keyboard.type("details");
      await page.keyboard.press("Enter");
      if ((await boxes(page)) !== layout0) throw new Error("the editor moved while editing");
      const names = await textsOf(page);
      if (!names.includes("Billing details")) throw new Error(`texts ${JSON.stringify(names)}`);
      // Undo and redo step through it.
      await page.keyboard.press("ControlOrMeta+z");
      if ((await textsOf(page)).length) throw new Error(`undo left ${JSON.stringify(await textsOf(page))}`);
      await page.keyboard.press("ControlOrMeta+Shift+z");
      if (!(await textsOf(page)).includes("Billing details")) throw new Error("redo");
      return "caret where clicked, word by double click, line by Ctrl+A; kept through Italic; undo/redo; no movement";
    } finally { await page.close(); }
  });

  await test("retyped lines keep the letters' height and colour; the old ones are gone", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    try {
      const { file, lines } = await load(page, browser, LIGHT, 1);
      const edits = [["Account settings", "Billing details"], ["Subtotal", "Total due"], ["A serif heading in brown", "Another heading in brown"]];
      const before = [];
      for (const [was, now] of edits) {
        const l = lines.find((x) => norm(x.text) === was);
        if (!l) throw new Error(`“${was}” not found`);
        before.push(await measure(page, file.buffer, l));
        const p = await at(page, l.x + l.w / 2, l.y + l.h / 2);
        await page.mouse.dblclick(p[0], p[1]);
        await typing(page);
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.type(now);
        await page.keyboard.press("Enter");
      }
      const out = await saveFile(page);
      writeFileSync(join(downloads, "before.png"), file.buffer);
      writeFileSync(join(downloads, "edited.png"), out);
      const report = [];
      for (const [k, [was, now]] of edits.entries()) {
        const l = lines.find((x) => norm(x.text) === was);
        const area = { x: l.x, y: l.y, w: Math.max(l.w, 40) * 1.4, h: l.h };
        const a = before[k], c = await measure(page, out, area);
        const dh = Math.abs(c.rise - a.rise) / a.rise, dc = hexDist(c.ink, a.ink);
        report.push(`${now}: height ${a.rise}→${c.rise}px, colour ${a.ink}→${c.ink}`);
        if (dh > 0.12 || Math.abs(c.rise - a.rise) > 2) throw new Error(`“${now}” height ${a.rise} → ${c.rise}`);
        if (dc > 40) throw new Error(`“${now}” colour ${a.ink} → ${c.ink}`);
      }
      // The old words are gone: the saved picture, read again, has the new ones instead.
      await open(page, "/en/image-editor");
      await page.locator("input[type=file]").first().setInputFiles({ name: "saved.png", mimeType: "image/png", buffer: out });
      await page.locator("canvas.shot-canvas").waitFor();
      const again = (await foundLines(page)).map((x) => norm(x.text));
      for (const [was, now] of edits) {
        if (again.includes(was)) throw new Error(`“${was}” still there: ${JSON.stringify(again)}`);
        if (!again.includes(now)) throw new Error(`“${now}” not read back: ${JSON.stringify(again)}`);
      }
      return report.join("; ");
    } finally { await page.close(); }
  });

  // ---------- Edit PDF ----------
  const PARA = "Quarterly revenue rose across every region this year.";
  const pdfPath = join(downloads, "known.pdf");
  {
    const doc = await PDFDocument.create();
    doc.registerFontkit(fontkit);
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const lib = await doc.embedFont(readFileSync(join(root, "node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf")), { subset: true });
    const p = doc.addPage([612, 792]);
    // The paragraph in an embedded subset (as most PDFs have it), the heading in plain Helvetica.
    p.drawText("Annual report", { x: 72, y: 720, size: 24, font: helv });
    p.drawText(PARA, { x: 72, y: 680, size: 14, font: lib });
    writeFileSync(pdfPath, await doc.save());
  }
  const fontsOf = async (path) => {
    const pdf = await getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0, fontExtraProperties: true }).promise;
    const pg = await pdf.getPage(1);
    await pg.getOperatorList();
    const tc = await pg.getTextContent();
    return tc.items.filter((i) => i.str.trim()).map((i) => ({ str: i.str, font: pg.commonObjs.get(i.fontName).name, size: Math.round(Math.hypot(i.transform[2], i.transform[3]) * 10) / 10 }));
  };

  for (const vw of [1440, 390]) {
    await test(`PDF text: typed in its embedded font, the caret kept, saved in its font and size (${vw} wide)`, async () => {
      const ctx = await browser.newContext({ acceptDownloads: true, locale: "en-US", viewport: { width: vw, height: 1000 } });
      const page = await ctx.newPage();
      page.setDefaultTimeout(30000);
      try {
        await open(page, "/en/edit-pdf");
        await pick(page, [pdfPath]);
        await page.waitForFunction(() => [...document.querySelectorAll("main img")].some((i) => i.src.startsWith("blob:") && i.naturalWidth > 0), null, { timeout: 30000 });
        await page.getByRole("button", { name: t["ed.editContent"], exact: true }).first().click();
        const para = page.getByRole("button", { name: `${t["ed.objText"]}: ${PARA}`, exact: true });
        await para.waitFor();
        const pb = await para.boundingBox();
        // A double click on "revenue": the caret lands in that word.
        await page.mouse.dblclick(pb.x + pb.width * 0.3, pb.y + pb.height / 2);
        const box = page.locator("[data-content-editing]");
        await box.waitFor();
        await page.waitForFunction(() => document.querySelector("[data-content-editing]")?.dataset.font === "embedded", null, { timeout: 15000 }).catch(() => {});
        const look = await box.evaluate((e) => ({ font: e.dataset.font, family: getComputedStyle(e).fontFamily, caret: e.selectionStart, focused: document.activeElement === e }));
        if (look.font !== "embedded" || !/AllKit PDF/.test(look.family)) throw new Error(`typed in ${look.family} (${look.font})`);
        if (!look.focused || look.caret < 8 || look.caret > 30) throw new Error(`caret at ${look.caret}, focused ${look.focused}`);
        // Choose "revenue" and change it; a style at the side keeps the box and its caret.
        const s = PARA.indexOf("revenue");
        await box.evaluate((e, s) => e.setSelectionRange(s, s + 7), s);
        if (vw >= 768) {
          await page.locator("aside").getByRole("button", { name: t["ed.alignLeft"] }).click();
          const still = await box.evaluate((e) => [document.activeElement === e, e.selectionStart, e.selectionEnd]);
          if (!still[0] || still[1] !== s || still[2] !== s + 7) throw new Error(`after a style: ${still}`);
        }
        // Letters the subset has, so it keeps its font (one it lacks brings in its metric twin, Arimo).
        await page.keyboard.type("sales");
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => !document.querySelector("aside [data-previewing]"), null, { timeout: 30000 });
        const [dl] = await Promise.all([
          page.waitForEvent("download", { timeout: 60000 }),
          page.getByRole("button", { name: t["tool.edit.action"], exact: true }).locator("visible=true").first().click(),
        ]);
        const saved = join(downloads, `${vw}-${dl.suggestedFilename()}`);
        await dl.saveAs(saved);
        const runs = await fontsOf(saved);
        const text = runs.map((r) => r.str).join(" ");
        const want = PARA.replace("revenue", "sales");
        if (!norm(text).includes(want)) throw new Error(`saved text: ${text}`);
        const run = runs.find((r) => /sales/.test(r.str));
        if (!/LiberationSans/.test(run.font) || Math.abs(run.size - 14) > 0.05) throw new Error(`saved in ${run.font} ${run.size}`);
        return `typed in ${look.family.split(",")[0]}, caret ${look.caret}; saved “${want.slice(0, 30)}…” in ${run.font} ${run.size}pt`;
      } finally { await ctx.close(); }
    });
  }
});
