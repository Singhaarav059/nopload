// Open options in real browsers: a select's Custom… value, a value typed past
// a slider's end, and number fields that let a number be typed digit by digit.
// The PDF tools and the kit's generic screen each have their own option panel.
//
//   npm run build:static
//   node scripts/serve-static.mjs out 3202 &
//   node tests/e2e/options.mjs [chromium] [firefox] [webkit]
//
// BASE_URL and CHROME_PATH work as in tests/e2e.mjs.
import { PDFArray, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { readFileSync } from "node:fs";
import { open, pick, suite } from "./kit.mjs";

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ acceptDownloads: true, locale: "en-US", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();

  await test("N-up: Custom… takes any count a sheet", async () => {
    await open(page, "/en/n-up-pdf");
    await pick(page, ["report.pdf"]);
    await page.getByLabel("Pages per sheet", { exact: true }).selectOption({ label: "Custom…" });
    const own = page.getByLabel("Pages per sheet (Custom…)");
    await own.fill("3");
    await own.blur();
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: "Make N-up PDF", exact: true }).click()]);
    const doc = await PDFDocument.load(readFileSync(await dl.path()));
    // report.pdf has 3 pages: one sheet at 3 a sheet (two at the 2-a-sheet default).
    if (doc.getPageCount() !== 1) throw new Error(`${doc.getPageCount()} sheets`);
    return "3 pages on 1 sheet";
  });

  await test("PDF options are not clipped above a short phone screen", async () => {
    const short = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, screen: { width: 844, height: 390 } });
    try {
      const mobile = await short.newPage();
      await open(mobile, "/en/n-up-pdf");
      await pick(mobile, ["report.pdf"]);
      const handle = mobile.locator('main button[aria-controls="ws-opts"]');
      await handle.waitFor();
      await mobile.waitForFunction(() => document.documentElement.hasAttribute("data-tabs"));
      if ((await handle.getAttribute("aria-expanded")) === "false") await handle.click();
      const panel = mobile.locator("#ws-opts");
      const label = mobile.getByLabel("Pages per sheet", { exact: true });
      await label.waitFor();
      const initial = await panel.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const action = document.querySelector("[data-sticky-action]").getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom, actionTop: action.top, internalScroll: el.scrollHeight > el.clientHeight };
      });
      if (initial.top < 11.5 || initial.bottom > initial.actionTop + 2 || !initial.internalScroll) {
        throw new Error(`the options or the action bar are clipped: ${JSON.stringify(initial)}`);
      }
      await label.selectOption("4");
      await panel.evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await mobile.getByRole("button", { name: "Make N-up PDF" }).click({ trial: true });
      await handle.click();
      await panel.waitFor({ state: "hidden" });
      return "the first option fits; the bottom options scroll, and the run and close controls remain reachable";
    } finally { await short.close(); }
  });

  await test("PDF tools: a value typed past the slider's end is kept", async () => {
    await open(page, "/en/add-page-numbers");
    await pick(page, ["report.pdf"]);
    await page.getByLabel("Font", { exact: true }).selectOption("helvetica");
    const box = page.getByRole("spinbutton", { name: "Text size", exact: true });
    await box.fill("120");
    await box.blur();
    const slider = page.locator("input[type=range]").first();
    const [typed, slid] = [await box.inputValue(), await slider.inputValue()];
    if (typed !== "120" || slid !== "36") throw new Error(`box ${typed}, slider ${slid}`);
    // Past typedMax (400) it comes back to the end when the field is left.
    await box.fill("5000");
    await box.blur();
    if ((await box.inputValue()) !== "400") throw new Error(`clamped to ${await box.inputValue()}`);
    return "120 pt kept, 5000 → 400";
  });

  await test("PDF tools: page numbers in your own font file", async () => {
    await open(page, "/en/add-page-numbers");
    await pick(page, ["report.pdf"]);
    await page.getByLabel("Font", { exact: true }).selectOption({ label: "Your own font file" });
    const run = page.getByRole("button", { name: "Add page numbers", exact: true });
    await page.getByLabel("Choose a .ttf, .otf or .woff file").setInputFiles(new URL("../../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf", import.meta.url).pathname);
    await page.getByRole("button", { name: "LiberationSans-Regular.ttf" }).waitFor();
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), run.click()]);
    const doc = await PDFDocument.load(readFileSync(await dl.path()));
    const names = doc.context.enumerateIndirectObjects().map(([, o]) => o?.get?.(PDFName.of("BaseFont"))?.toString()).filter(Boolean);
    if (!names.some((n) => /LiberationSans/.test(n))) throw new Error(`fonts: ${names.join(", ")}`);
    return names.filter((n) => /Liberation/.test(n)).join(", ");
  });

  await test("PDF tools: a number field can be typed digit by digit", async () => {
    await open(page, "/en/split-pdf");
    await pick(page, ["report.pdf"]);
    await page.getByLabel("Split by", { exact: true }).selectOption("every");
    // Starts at 1; with a clamp on each keystroke, "12" came out as "2" (the 1 was replaced).
    const every = page.getByLabel("Pages per file", { exact: true });
    await every.click();
    await every.fill("");
    await every.pressSequentially("12");
    await every.blur();
    if ((await every.inputValue()) !== "12") throw new Error(`value ${await every.inputValue()}`);
    return "12";
  });

  await test("kit: a slider takes a typed value; a quality stays within 0.1–1", async () => {
    await open(page, "/en/blur-image");
    const radius = page.getByRole("spinbutton", { name: "Radius value" });
    await radius.fill("300");
    await radius.blur();
    if ((await radius.inputValue()) !== "300") throw new Error(`radius ${await radius.inputValue()}`);
    await open(page, "/en/image-converter");
    // Convert Images starts on PNG, which has no quality: pick JPG in its From → To bar.
    await page.locator("[data-kit-convert] select").nth(1).selectOption("jpeg");
    const q = page.getByRole("spinbutton", { name: "Quality value" });
    await q.fill("5");
    await q.blur();
    if ((await q.inputValue()) !== "1") throw new Error(`quality ${await q.inputValue()}`);
    return "radius 300 kept, quality 5 → 1";
  });

  await test("kit: a select's Custom… value is used", async () => {
    await open(page, "/en/thread-splitter");
    await page.locator("#opt-limit").selectOption({ label: "Custom…" });
    const own = page.getByRole("spinbutton", { name: "Platform, custom" });
    await own.fill("40");
    await own.blur();
    await page.locator("textarea").first().fill("one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen");
    await page.getByText("/ 40", { exact: false }).first().waitFor({ timeout: 10000 });
    return "posts of at most 40 characters";
  });

  await test("Custom… stays open while a typed number passes a preset", async () => {
    await open(page, "/en/n-up-pdf");
    await pick(page, ["report.pdf"]);
    await page.getByLabel("Pages per sheet", { exact: true }).selectOption({ label: "Custom…" });
    const own = page.getByLabel("Pages per sheet (Custom…)");
    await own.fill("");
    // "4" is a preset on the way to "48": the field must not close on it.
    await own.pressSequentially("48");
    await own.blur();
    if ((await own.inputValue()) !== "48") throw new Error(`value ${await own.inputValue()}`);
    return "48 typed through the 4 preset";
  });

  await test("kit: a custom text value can be cleared and retyped", async () => {
    await open(page, "/en/csv-to-json");
    const delim = page.locator("#opt-delim");
    await delim.selectOption({ label: "Custom…" });
    const own = page.getByRole("textbox", { name: "Delimiter, custom" });
    // "" is the Detect choice: clearing the field must keep it open.
    await own.fill("");
    await own.fill("||");
    if ((await own.inputValue()) !== "||") throw new Error(`value ${await own.inputValue()}`);
    return "cleared, then ||";
  });

  await test("kit timers: a cleared field takes a new number, past the old caps", async () => {
    await open(page, "/en/pomodoro-timer");
    const focus = page.getByRole("spinbutton", { name: "Focus (min)" });
    // Clearing used to put 1 back at once, so typing 25 gave 125.
    await focus.fill("");
    await focus.pressSequentially("240");
    await focus.blur();
    if ((await focus.inputValue()) !== "240") throw new Error(`focus ${await focus.inputValue()}`);
    await open(page, "/en/countdown-timer");
    // Countdown Timer opens on "Until a date"; the kitchen timer is the other tab.
    await page.getByRole("tab", { name: "Timer", exact: true }).click();
    const min = page.getByRole("spinbutton", { name: "Minutes" });
    await min.fill("90");
    await min.blur();
    if ((await min.inputValue()) !== "90") throw new Error(`minutes ${await min.inputValue()}`);
    return "focus 240 min, 90 minutes";
  });

  await test("kit: a typed time zone and a custom TOTP period are used", async () => {
    await open(page, "/en/timezone-converter");
    await page.getByRole("textbox", { name: "Also show (zones, comma-separated)" }).fill("Pacific/Chatham");
    // The zone list also holds it, as a hidden <option>: the result table is what counts.
    await page.getByRole("cell", { name: "Pacific/Chatham", exact: true }).first().waitFor({ timeout: 10000 });
    await open(page, "/en/totp-generator");
    await page.locator("#opt-digits").selectOption({ label: "Custom…" });
    const digits = page.getByRole("spinbutton", { name: "Digits, custom" });
    await digits.fill("10");
    await digits.blur();
    await page.getByText(/^\d{5} ?\d{5}$|^\d{10}$/).first().waitFor({ timeout: 10000 });
    return "Pacific/Chatham listed; a 10-digit code";
  });

  await test("kit: your own character limit, a custom GPA scale, a threshold typed to its real end", async () => {
    await open(page, "/en/social-character-counter");
    const own = page.getByRole("spinbutton", { name: "Your own limit (0 = none)" });
    await own.fill("42");
    await own.blur();
    await page.getByRole("row", { name: /^Your limit/ }).getByRole("cell", { name: "42", exact: true }).waitFor({ timeout: 10000 });
    await open(page, "/en/gpa-calculator");
    await page.locator("#opt-scale").selectOption({ label: "Custom…" });
    const scale = page.getByRole("spinbutton", { name: "Scale, custom" });
    await scale.fill("20");
    await scale.blur();
    await page.getByText(/out of 20/).first().waitFor({ timeout: 10000 });
    await open(page, "/en/signature-cleaner");
    const t = page.getByRole("spinbutton", { name: "Ink threshold value" });
    await t.fill("254");
    await t.blur();
    if (await t.inputValue() !== "254") throw new Error(`threshold ${await t.inputValue()}`);
    return "limit 42 row, GPA out of 20, threshold 254";
  });

  await test("kit: curl turns into PHP, Go and Node too", async () => {
    await open(page, "/en/curl-converter");
    const seen = [];
    for (const [label, mark] of [["PHP (cURL)", "CURLOPT_POSTFIELDS"], ["Go (net/http)", "http.NewRequest(\"POST\""], ["Node.js (https)", "req.write("]]) {
      await page.locator("#opt-to").selectOption({ label });
      await page.getByText(mark, { exact: false }).first().waitFor({ timeout: 10000 });
      seen.push(label.split(" ")[0]);
    }
    return seen.join(", ");
  });

  await test("kit: a JWT signed with a new ES256 key verifies with its public key", async () => {
    await open(page, "/en/jwt-generator");
    await page.locator("#opt-alg").selectOption("ES256");
    await page.getByText("BEGIN PUBLIC KEY", { exact: false }).first().waitFor({ timeout: 15000 });
    const ok = await page.evaluate(async () => {
      // The token and the keys are shown in read-only boxes as well as text.
      const text = [document.querySelector("main")?.innerText ?? "", ...[...document.querySelectorAll("main textarea, main input")].map((e) => e.value)].join("\n");
      const token = text.match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/)?.[0];
      const pem = text.match(/-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----/)?.[0];
      if (!token || !pem) return `token ${!!token}, key ${!!pem}`;
      const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
      const key = await crypto.subtle.importKey("spki", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      const [h, p, sg] = token.split(".");
      const sig = Uint8Array.from(atob(sg.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((sg.length + 3) % 4)), (c) => c.charCodeAt(0));
      return (await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sig, new TextEncoder().encode(`${h}.${p}`))) ? "verified" : "bad signature";
    });
    if (ok !== "verified") throw new Error(ok);
    return "ES256 token verified";
  });

  await test("JPG to PDF: Fill the page covers the whole area inside the margins", async () => {
    await open(page, "/en/jpg-to-pdf");
    await pick(page, ["images/orient-1.jpg"]);
    await page.getByRole("radio", { name: "Fill the page (edges cut off)" }).check();
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.locator("main :is(aside.card, [data-sticky-action]) button.btn-primary").first().click()]);
    const doc = await PDFDocument.load(readFileSync(await dl.path()));
    const c = doc.getPage(0).node.Contents();
    const streams = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
    const ops = streams.map((st) => Buffer.from(st instanceof PDFRawStream ? decodePDFRawStream(st).decode() : st.getContents()).toString("latin1")).join("\n");
    // A clip to the area inside the 7 mm margins, then the picture drawn larger than it.
    if (!/re\s+W\s+n/.test(ops)) throw new Error(`no clip in ${ops.slice(0, 200)}`);
    return "clipped to the page area";
  });

  await test("kit: a gradient takes more stops, a radial shape and a centre", async () => {
    await open(page, "/en/gradient-generator");
    await page.locator("#opt-type").selectOption("radial");
    await page.locator("#opt-shape").selectOption("ellipse");
    await page.locator("#opt-at").selectOption("top left");
    await page.locator("#opt-more").fill("#ffd166 70%\noklch(0.7 0.2 30) 90%");
    await page.getByRole("button", { name: "Generate", exact: true }).click();
    await page.getByText("radial-gradient(ellipse at top left", { exact: false }).first().waitFor({ timeout: 10000 });
    await page.getByText("oklch(0.7 0.2 30) 90%", { exact: false }).first().waitFor({ timeout: 10000 });
    // Anything but a colour and a position is refused, so nothing else reaches the style.
    await page.locator("#opt-more").fill("red; background:url(x)");
    await page.getByRole("button", { name: "Generate", exact: true }).click();
    await page.getByText("isn't a colour with an optional position", { exact: false }).first().waitFor({ timeout: 10000 });
    return "ellipse at top left, 4 stops; a bad line refused";
  });

  await test("kit: green screen takes a picked screen colour", async () => {
    await open(page, "/en/green-screen-remover");
    await page.locator("#opt-key").selectOption("pick");
    await page.locator("#opt-kc").fill("#ff00ff");
    // A magenta square on white: the magenta goes, the white stays.
    const png = await page.evaluate(async () => {
      const c = new OffscreenCanvas(40, 20), x = c.getContext("2d");
      x.fillStyle = "#fff"; x.fillRect(0, 0, 40, 20); x.fillStyle = "#ff00ff"; x.fillRect(0, 0, 20, 20);
      return [...new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer())];
    });
    await page.locator("input[type=file]").first().setInputFiles({ name: "m.png", mimeType: "image/png", buffer: Buffer.from(png) });
    // The result, not the picture just added (it shows first).
    const img = page.locator("main img[src^='blob:'][alt='Result']").last();
    await img.waitFor({ timeout: 20000 });
    const a = await img.evaluate(async (el) => {
      await el.decode();
      const c = document.createElement("canvas"); c.width = el.naturalWidth; c.height = el.naturalHeight;
      const x = c.getContext("2d"); x.drawImage(el, 0, 0);
      return [x.getImageData(5, 10, 1, 1).data[3], x.getImageData(35, 10, 1, 1).data[3]];
    });
    if (a[0] !== 0 || a[1] !== 255) throw new Error(`alpha magenta ${a[0]}, white ${a[1]}`);
    return "magenta cleared, white kept";
  });

  await test("kit: an invoice carries a chosen logo", async () => {
    await open(page, "/en/invoice-generator");
    const png = await page.evaluate(async () => {
      const c = new OffscreenCanvas(120, 40), x = c.getContext("2d");
      x.fillStyle = "#e11d48"; x.fillRect(0, 0, 120, 40);
      return [...new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer())];
    });
    await page.locator("#opt-logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from(png) });
    await page.getByRole("button", { name: "Remove", exact: true }).waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.getByRole("button", { name: "Download PDF" }).click()]);
    const doc = await PDFDocument.load(readFileSync(await dl.path()));
    const xo = doc.getPage(0).node.Resources()?.lookup(PDFName.of("XObject"));
    const n = xo ? xo.keys().length : 0;
    if (n !== 1) throw new Error(`${n} images on the page`);
    return "logo on page 1";
  });

  await test("kit: an invoice prints names in Hindi and Arabic, and the rupee sign", async () => {
    await open(page, "/en/invoice-generator");
    await page.locator("#opt-to_name").fill("राम ट्रेडर्स");
    await page.locator("#opt-to_addr").fill("شارع الملك فهد، الرياض");
    await page.waitForTimeout(800);
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.getByRole("button", { name: "Download PDF" }).click()]);
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await getDocument({ data: new Uint8Array(readFileSync(await dl.path())), useSystemFonts: false }).promise;
    const text = (await (await pdf.getPage(1)).getTextContent()).items.map((i) => i.str).join(" ");
    for (const want of ["₹", "Studio Nine"]) if (!text.includes(want)) throw new Error(`no ${want} in: ${text.slice(0, 200)}`);
    if (!/[\u0900-\u097f]{4}/.test(text)) throw new Error(`no Devanagari in: ${text.slice(0, 200)}`);
    if (!/[\u0600-\u06ff\ufe70-\ufeff]{4}/.test(text)) throw new Error(`no Arabic in: ${text.slice(0, 200)}`);
    if (/\?\?/.test(text)) throw new Error(`stand-ins: ${text.slice(0, 200)}`);
    return "Devanagari, Arabic and ₹ as text";
  });

  await test("kit: Compare Two Files lists every range that differs", async () => {
    await open(page, "/en/compare-two-files");
    const a = Buffer.alloc(9 * 1024 * 1024, 7), b = Buffer.from(a);
    // One range in the first 8 MB slice, one across the slice boundary, and a longer second file.
    b[10] = b[11] = b[12] = 1;
    for (let i = 8 * 1024 * 1024 - 2; i < 8 * 1024 * 1024 + 2; i++) b[i] = 1;
    const longer = Buffer.concat([b, Buffer.from([1, 2, 3])]);
    await page.locator("input[type=file]").first().setInputFiles([{ name: "a.bin", mimeType: "application/octet-stream", buffer: a }, { name: "b.bin", mimeType: "application/octet-stream", buffer: longer }]);
    const run = page.locator("[data-kit-run]");
    if (await run.isVisible().catch(() => false)) await run.click();
    await page.getByRole("cell", { name: "10 (0xa)", exact: true }).waitFor({ timeout: 30000 });
    const rows = await page.locator("main table tbody tr").allInnerTexts();
    const want = ["10 (0xa)\t12 (0xc)\t3", "8,388,606 (0x7ffffe)\t8,388,609 (0x800001)\t4", "9,437,184 (0x900000)\t9,437,186 (0x900002)\t3"];
    if (rows.join("|") !== want.join("|")) throw new Error(rows.join(" | "));
    return "3 ranges, across the slice boundary too";
  });

  await test("kit: app icons for macOS, adaptive Android layers and extra sizes", async () => {
    await open(page, "/en/app-icon-generator");
    await page.getByLabel("macOS", { exact: true }).check();
    await page.getByLabel("Android adaptive icon (foreground and background layers)", { exact: true }).check();
    await page.getByLabel("iOS", { exact: true }).uncheck();
    await page.locator("#opt-extra").fill("300, 64");
    const png = await page.evaluate(async () => {
      const c = new OffscreenCanvas(256, 256), x = c.getContext("2d"); x.fillStyle = "#0ea5e9"; x.fillRect(0, 0, 256, 256);
      return [...new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer())];
    });
    await page.locator("input[type=file]").first().setInputFiles({ name: "icon.png", mimeType: "image/png", buffer: Buffer.from(png) });
    const run = page.locator("[data-kit-run]");
    if (await run.isVisible().catch(() => false)) await run.click();
    await page.getByRole("button", { name: "Download macos/icon_512x512@2x.png" }).waitFor({ timeout: 30000 });
    const names = await page.getByRole("button", { name: /^Download / }).evaluateAll((b) => b.map((x) => x.getAttribute("aria-label")).filter(Boolean));
    for (const want of ["android/mipmap-xxxhdpi/ic_launcher_foreground.png", "android/mipmap-mdpi/ic_launcher_background.png", "extra/icon-300.png", "extra/icon-64.png", "android/playstore/ic_launcher.png"]) {
      if (!names.includes(`Download ${want}`)) throw new Error(`no ${want}`);
    }
    if (names.some((n) => n.includes("ios/"))) throw new Error("iOS icons made though turned off");
    return `${names.length} icons`;
  });

  await test("kit: Extract ZIP opens entries one by one, with a filter", async () => {
    await open(page, "/en/zip-extractor");
    const { zipSync } = await import("fflate");
    const zip = Buffer.from(zipSync({ "docs/a.txt": new TextEncoder().encode("alpha"), "pics/b.jpg": [new Uint8Array(5000).fill(9), { level: 0 }], "c.txt": new TextEncoder().encode("gamma ".repeat(2000)) }));
    await page.locator("#opt-only").fill("*.txt");
    await page.locator("input[type=file]").first().setInputFiles({ name: "set.zip", mimeType: "application/zip", buffer: zip });
    const run = page.locator("[data-kit-run]");
    if (await run.isVisible().catch(() => false)) await run.click();
    await page.getByRole("button", { name: "Download c.txt" }).waitFor({ timeout: 20000 });
    const names = await page.getByRole("button", { name: /^Download / }).evaluateAll((b) => b.map((x) => x.getAttribute("aria-label")).filter(Boolean));
    if (names.join(",") !== "Download docs/a.txt,Download c.txt") throw new Error(names.join(","));
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download c.txt" }).click()]);
    const text = readFileSync(await dl.path(), "utf8");
    if (text !== "gamma ".repeat(2000)) throw new Error(`c.txt has ${text.length} characters`);
    return "2 of 3 entries, inflated intact";
  });

  await test("kit: Extract Images from PDF saves a JPEG 2000 picture as PNG", async () => {
    await open(page, "/en/pdf-image-extractor");
    const d = await PDFDocument.create();
    const pg = d.addPage([400, 400]);
    const jp2 = readFileSync(new URL("../fixtures/images/photo.jp2", import.meta.url));
    const ref = d.context.register(PDFRawStream.of(d.context.obj({ Type: "XObject", Subtype: "Image", Width: 320, Height: 320, BitsPerComponent: 8, Filter: "JPXDecode" }), new Uint8Array(jp2)));
    pg.node.setXObject(PDFName.of("Im0"), ref);
    pg.drawText(" ");
    await page.locator("input[type=file]").first().setInputFiles({ name: "jpx.pdf", mimeType: "application/pdf", buffer: Buffer.from(await d.save()) });
    const run = page.locator("[data-kit-run]");
    if (await run.isVisible().catch(() => false)) await run.click();
    const btn = page.getByRole("button", { name: "Download jpx-image-1.png" });
    await btn.waitFor({ timeout: 30000 });
    const [dl] = await Promise.all([page.waitForEvent("download"), btn.click()]);
    const png = readFileSync(await dl.path());
    if (png.readUInt32BE(16) !== 320 || png.readUInt32BE(20) !== 320) throw new Error(`PNG ${png.readUInt32BE(16)} × ${png.readUInt32BE(20)}`);
    return "320 × 320 PNG";
  });

  await test("kit: Photo Editor straightens and adds text", async () => {
    await open(page, "/en/photo-editor");
    // 400 × 300: left half black, right half white.
    const png = await page.evaluate(async () => {
      const c = new OffscreenCanvas(400, 300), x = c.getContext("2d");
      x.fillStyle = "#fff"; x.fillRect(0, 0, 400, 300); x.fillStyle = "#000"; x.fillRect(0, 0, 200, 300);
      return [...new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer())];
    });
    await page.locator("input[type=file]").first().setInputFiles({ name: "half.png", mimeType: "image/png", buffer: Buffer.from(png) });
    await page.getByRole("tab", { name: "Text" }).click();
    await page.getByLabel("Text", { exact: true }).fill("HELLO");
    await page.getByLabel("Colour").fill("#ff0000");
    const canvas = page.getByLabel("Photo preview");
    const box = await canvas.boundingBox();
    await canvas.click({ position: { x: box.width * 0.75, y: box.height * 0.5 } });
    await page.getByRole("tab", { name: "Crop" }).click();
    await page.getByLabel("Straighten (degrees) value").fill("10");
    await page.getByRole("button", { name: "Apply straighten" }).click();
    await page.getByLabel("Save as").selectOption("png");
    await page.getByRole("button", { name: "Save photo" }).click();
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }), page.getByRole("button", { name: /^Download/ }).first().click()]);
    const out = readFileSync(await dl.path());
    const px = await page.evaluate(async (bytes) => {
      const bmp = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext("2d"); x.drawImage(bmp, 0, 0);
      const at = (u, v) => [...x.getImageData(u, v, 1, 1).data];
      let red = 0;
      const d = x.getImageData(0, 0, bmp.width, bmp.height).data;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60 && d[i + 2] < 60) red++;
      return { w: bmp.width, h: bmp.height, corners: [at(1, 1), at(bmp.width - 2, 1), at(1, bmp.height - 2), at(bmp.width - 2, bmp.height - 2)], red };
    }, [...out]);
    if (px.w !== 400 || px.h !== 300) throw new Error(`size ${px.w} × ${px.h}`);
    // No blank (transparent) corners after straightening.
    if (px.corners.some((c) => c[3] < 250)) throw new Error(`corners ${JSON.stringify(px.corners)}`);
    if (px.red < 200) throw new Error(`${px.red} red pixels of text`);
    return `400 × 300, no blank corners, ${px.red} red text pixels`;
  });

  await test("kit: a file encrypted in segments opens again with its password", async () => {
    const plain = Buffer.alloc(2.5 * 1024 * 1024).map((_, i) => (i * 29) & 0xff);
    await open(page, "/en/encrypt-file");
    await page.locator("#opt-pass").fill("correct horse");
    await page.locator("#opt-as").selectOption("allkit");
    await page.locator("input[type=file]").first().setInputFiles({ name: "data.bin", mimeType: "application/octet-stream", buffer: plain });
    await page.locator("[data-kit-run]").click();
    const [enc] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: "Download data.bin.allkit" }).click()]);
    const sealed = readFileSync(await enc.path());
    if (sealed.subarray(0, 8).toString() !== "NOPLOAD2") throw new Error(`header ${sealed.subarray(0, 8)}`);
    await open(page, "/en/decrypt-file");
    await page.locator("#opt-pass").fill("correct horse");
    await page.locator("input[type=file]").first().setInputFiles({ name: "data.bin.allkit", mimeType: "application/octet-stream", buffer: sealed });
    await page.locator("[data-kit-run]").click();
    const [dec] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: "Download data.bin" }).click()]);
    if (Buffer.compare(readFileSync(await dec.path()), plain) !== 0) throw new Error("decrypted bytes differ");
    return "2.5 MB in 3 segments and back";
  });

  await test("Sign PDF: a typed stamp in a bordered box is placed", async () => {
    await open(page, "/en/sign-pdf");
    await pick(page, ["report.pdf"]);
    await page.waitForFunction(() => [...document.querySelectorAll("main img")].some((i) => i.src.startsWith("blob:") && i.naturalWidth > 0), null, { timeout: 30000 });
    await page.getByRole("button", { name: "Stamp", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("tab", { name: "Type" }).click();
    await dialog.getByRole("textbox", { name: /Stamp text/ }).fill("Approved\nAccounts");
    await dialog.getByText("Accounts", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "Use this stamp" }).click();
    await page.getByRole("button", { name: "Place at centre" }).click();
    const button = page.getByRole("button", { name: "Sign PDF", exact: true }).locator("visible=true").first();
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), button.click()]);
    const doc = await PDFDocument.load(readFileSync(await dl.path()));
    const xo = doc.getPage(0).node.Resources()?.lookup(PDFName.of("XObject"));
    if (!xo || !xo.keys().length) throw new Error("no stamp image on page 1");
    return "typed stamp placed";
  });

  await ctx.close();
});
