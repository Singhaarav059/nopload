// The PDF viewer (src/components/workspace/ViewerView.tsx) in real browsers:
// the file opens full screen with its pages drawn and its text selectable;
// search finds the words; zoom, night mode and reading mode do what they say;
// the place you stopped comes back when the file is opened again; a tap on
// a phone shows and hides the controls; and Do more hands the file to
// another tool.
//
//   node tests/e2e/viewer.mjs [chromium] [firefox] [webkit]   (see kit.mjs)
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dict, fixture, open, pick, suite } from "./kit.mjs";

const t = dict("en");
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k]);

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  // CI's machines are slower than a laptop: VIEWER_SLOW=4 runs Chromium at a quarter speed to find timing bugs.
  if (process.env.VIEWER_SLOW && browser.browserType().name() === "chromium") {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.VIEWER_SLOW) });
  }
  page.setDefaultTimeout(20000);
  const viewer = () => page.getByRole("dialog", { name: "report.pdf" });
  const bar = (name) => viewer().getByRole("button", { name, exact: true });
  // The controls fade while reading; the mouse brings them back.
  const wake = async () => {
    await page.mouse.move(600, 300);
    await page.mouse.move(660, 360, { steps: 3 });
  };

  await test("opens full screen, every page drawn and its text there to select", async () => {
    await open(page, "/en/pdf-viewer");
    // Straight to the document: the tool page's file list never shows, not even for a moment.
    await page.evaluate(() => {
      window.__fileList = false;
      new MutationObserver(() => (window.__fileList ||= !!document.querySelector("[data-files-heading]"))).observe(document.body, { subtree: true, childList: true });
    });
    await pick(page, ["report.pdf"]);
    await viewer().waitFor();
    if (await page.evaluate(() => window.__fileList)) throw new Error("the file list showed before the viewer");
    await viewer().getByText(fill(t["viewer.page"], { n: 1, total: 3 })).waitFor();
    if ((await viewer().locator("[data-page]").count()) !== 3) throw new Error("not 3 pages");
    await page.waitForFunction(() => document.querySelector('[data-page="1"] canvas')?.width > 0);
    await viewer().locator('[data-page="1"] .textLayer').getByText("Quarterly report").first().waitFor({ state: "attached" });
    // Full screen: the viewer covers the window.
    // Its layout size (the opening animation scales it a little for a moment).
    const [w, h] = await viewer().evaluate((el) => [el.offsetWidth, el.offsetHeight]);
    if (w < 1280 || h < 900) throw new Error(`viewer is ${w}×${h}`);
    return "3 pages, text layer";
  });

  await test("search finds a word and marks it", async () => {
    await wake();
    await bar(t["viewer.search"]).click();
    await viewer().getByRole("searchbox").fill("renewals");
    await viewer().getByText(new RegExp(`^${fill(t["viewer.matches"], { n: 1, total: "\\d+" })}$`)).waitFor();
    await viewer().locator(".vw-hit").first().waitFor({ state: "attached" });
    await viewer().getByRole("searchbox").fill("zzzz-nothing");
    await viewer().getByText(t["viewer.noMatches"]).waitFor();
    await page.keyboard.press("Escape");
    return "found, then none";
  });

  await test("zoom; night and sepia pages; two pages side by side", async () => {
    let step = "zoom in";
    try {
      await wake();
      const before = (await viewer().locator('[data-page="1"]').boundingBox()).width;
      await bar(t["viewer.zoomIn"]).click();
      step = "125%";
      await viewer().getByRole("button", { name: t["viewer.fit"] }).getByText("125%").waitFor();
      await page.waitForTimeout(400);
      const after = (await viewer().locator('[data-page="1"]').boundingBox()).width;
      if (after < before * 1.2) throw new Error(`width ${before} → ${after}`);
      step = "fit";
      await wake();
      await viewer().getByRole("button", { name: t["viewer.fit"] }).click();
      step = "night";
      await wake();
      await bar(t["viewer.display"]).click();
      const display = viewer().getByRole("group", { name: t["viewer.display"] });
      await display.getByRole("radio", { name: t["viewer.theme.night"] }).click();
      const filter = await viewer().locator('[data-page="1"] .vw-art').evaluate((e) => getComputedStyle(e).filter);
      if (!filter.includes("invert")) throw new Error(`filter: ${filter}`);
      step = "sepia";
      await display.getByRole("radio", { name: t["viewer.theme.sepia"] }).click();
      if ((await viewer().getAttribute("data-theme")) !== "sepia") throw new Error("not sepia");
      step = "two pages";
      await display.getByRole("radio", { name: t["viewer.layout.spread"] }).click();
      await page.waitForTimeout(300);
      const [a, b] = await Promise.all([1, 2].map((n) => viewer().locator(`[data-page="${n}"]`).boundingBox()));
      if (Math.abs(a.y - b.y) > 1 || b.x <= a.x + a.width) throw new Error(`pages 1 and 2 at ${a.x},${a.y} and ${b.x},${b.y}`);
      step = "back";
      await display.getByRole("radio", { name: t["viewer.layout.scroll"] }).click();
      await display.getByRole("radio", { name: t["viewer.theme.paper"] }).click();
      await page.keyboard.press("Escape");
      return `${Math.round(before)} → ${Math.round(after)} px`;
    } catch (e) {
      const state = await page.evaluate(() => {
        const x = document.querySelector('[aria-label="Do more with this file"]');
        const r = x?.getBoundingClientRect();
        return r ? [document.querySelectorAll(".vw").length, document.querySelector(".vw")?.hasAttribute("data-chrome"), document.elementFromPoint(r.x + 5, r.y + 5)?.outerHTML.slice(0, 90)] : "no button";
      }).catch((x) => String(x));
      throw new Error(`${step}: ${e.message.split("\n")[0]} ${JSON.stringify(state)}`);
    }
  });

  await test("pinch zoom stretches the pages, keeps the spot pinched in place, then redraws them", async () => {
    let step = "start";
    try {
      await page.keyboard.press("0");
      await page.waitForTimeout(300);
      const x = 520, y = 420;
      // The page under a point of the screen, and where on it.
      const spot = () => page.evaluate(([x, y]) => {
        const el = document.elementFromPoint(x, y)?.closest("[data-page]");
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { page: el.getAttribute("data-page"), fx: (x - r.left) / r.width, fy: (y - r.top) / r.height, w: el.offsetWidth, canvases: document.querySelectorAll(".vw-page canvas").length };
      }, [x, y]);
      const a = await spot();
      if (!a) throw new Error("no page under the point");
      step = "pinching";
      // A trackpad pinch: wheel events with ctrl, sent from the page itself so
      // the state mid-pinch can be read before it settles.
      const mid = await page.evaluate(([x, y]) => {
        const el = document.querySelector(".vw-scroll");
        for (let i = 0; i < 4; i++) el.dispatchEvent(new WheelEvent("wheel", { ctrlKey: true, deltaY: -60, clientX: x, clientY: y, bubbles: true, cancelable: true }));
        // Mid-pinch: stretched by the graphics chip; nothing laid out again or cleared.
        return [document.querySelector(".vw-pages").style.transform, document.querySelector('[data-page="1"]').offsetWidth, document.querySelectorAll(".vw-page canvas").length];
      }, [x, y]);
      if (!/scale\(/.test(mid[0])) throw new Error(`not stretched: "${mid[0]}"`);
      if (mid[1] !== a.w) throw new Error(`laid out again mid-pinch: ${a.w} → ${mid[1]}`);
      if (mid[2] < a.canvases) throw new Error(`pages cleared mid-pinch: ${a.canvases} → ${mid[2]}`);
      step = "settled";
      await page.waitForFunction(() => !document.querySelector(".vw-pages").style.transform, null, { timeout: 3000 });
      const b = await spot();
      if (b.w <= a.w * 1.1) throw new Error(`not zoomed: ${a.w} → ${b.w}`);
      if (b.page !== a.page || Math.abs(b.fx - a.fx) > 0.02 || Math.abs(b.fy - a.fy) > 0.02) throw new Error(`spot moved: ${JSON.stringify(a)} → ${JSON.stringify(b)}`);
      step = "controls";
      // Showing or hiding the controls doesn't move the page.
      const top = () => page.evaluate(() => document.querySelector('[data-page="1"]').getBoundingClientRect().top);
      await wake();
      const shown = await top();
      await page.waitForFunction(() => !document.querySelector(".vw").hasAttribute("data-chrome"), null, { timeout: 6000 });
      await page.waitForTimeout(450);
      const hidden = await top();
      if (Math.abs(shown - hidden) > 1) throw new Error(`page moved ${Math.round(hidden - shown)}px when the controls hid`);
      await page.keyboard.press("0");
      await page.waitForTimeout(400);
      return `${a.w} → ${b.w} px, spot kept`;
    } catch (e) {
      throw new Error(`${step}: ${e.message.split("\n")[0]}`);
    }
  });

  await test("select text, highlight it, and save a copy with the highlight in it", async () => {
    let step = "select";
    try {
    // After the last test's zoom and layout changes, the page is drawn again at its size; select once that's done.
    await page.waitForTimeout(800);
    // Select a line of page 1's text the way a drag would.
    await page.evaluate(() => {
      document.querySelector('[data-page="1"]').scrollIntoView();
      const span = [...document.querySelectorAll('[data-page="1"] .textLayer span')].find((s) => s.textContent.includes("Revenue grew"));
      const r = document.createRange();
      r.selectNodeContents(span);
      getSelection().removeAllRanges();
      getSelection().addRange(r);
    });
    const bar = viewer().getByRole("toolbar", { name: t["viewer.highlight"] });
    await bar.waitFor();
    step = "colour";
    await bar.getByRole("button", { name: `${t["viewer.highlight"]}: ${t["viewer.color.yellow"]}` }).click();
    step = "mark";
    await viewer().locator('[data-page="1"] .vw-hl').first().waitFor();
    step = "list";
    // Listed, and saved into a copy as a real annotation.
    await wake();
    await viewer().getByRole("button", { name: t["viewer.pages"] }).click();
    await viewer().getByRole("tab", { name: t["viewer.highlights"] }).click();
    await viewer().getByText(/Revenue grew/).first().waitFor();
    step = "save";
    const [dl] = await Promise.all([page.waitForEvent("download"), viewer().getByRole("button", { name: t["viewer.saveHighlights"] }).click()]);
    const path = await dl.path();
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const { readFileSync } = await import("node:fs");
    const pdf = await getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 }).promise;
    const annots = await (await pdf.getPage(1)).getAnnotations();
    if (!annots.some((a) => a.subtype === "Highlight" && /Revenue grew/.test(a.contentsObj?.str ?? ""))) throw new Error(`annotations: ${annots.map((a) => a.subtype)}`);
    if (!/highlighted\.pdf$/.test(dl.suggestedFilename())) throw new Error(dl.suggestedFilename());
    await page.keyboard.press("Escape");
    return dl.suggestedFilename();
    } catch (e) {
      throw new Error(`${step}: ${e.message.split("\n")[0]}`);
    }
  });

  await test("reading mode lays the text out again", async () => {
    await wake();
    await bar(t["viewer.reading"]).click();
    await viewer().locator("article").getByText(/Revenue grew 12 percent/).first().waitFor();
    await wake();
    await bar(t["viewer.reading"]).click();
    await viewer().locator("[data-page]").first().waitFor();
    return "text reflowed";
  });

  await test("opened again, it goes back to the page where you stopped", async () => {
    let step = "scroll";
    try {
    // Leaving reading mode (the last test) goes back to the page you were on a frame later; let it, then scroll to the end.
    await page.waitForTimeout(500);
    await viewer().locator(".vw-scroll").evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    await viewer().getByText(fill(t["viewer.page"], { n: 3, total: 3 })).waitFor({ state: "attached" });
    // The place is kept a moment after scrolling stops.
    // (under the document's fingerprint, ?doc= in the address).
    await page.waitForFunction(() => localStorage.getItem(`nopload:viewer:${new URLSearchParams(location.search).get("doc")}`) === "2");
    await wake();
    step = "close";
    await bar(t["viewer.close"]).click();
    await viewer().waitFor({ state: "detached" });
    step = "reopen";
    await pick(page, ["report.pdf"]);
    step = "back at page 3";
    await viewer().getByText(fill(t["viewer.page"], { n: 3, total: 3 })).waitFor();
    return "page 3";
    } catch (e) {
      const where = await page.evaluate(() => [localStorage.getItem(`nopload:viewer:${new URLSearchParams(location.search).get("doc")}`), document.querySelector(".vw-count")?.textContent, !!document.querySelector(".vw")]).catch(() => null);
      throw new Error(`${step}: ${e.message.split("\n")[0]} ${JSON.stringify(where)}`);
    }
  });

  // Each from a freshly loaded page (the same browser profile, so Recent
  // holds what was opened above), not from whatever the last test left open.
  const fresh = async () => {
    await open(page, "/en/pdf-viewer");
    await page.waitForTimeout(300);
  };

  await test("Recent: the file is there to open again, at its page", async () => {
    let step = "list";
    try {
      await fresh();
      const recent = page.getByRole("region", { name: t["recent.title"] });
      const card = recent.locator(".recent-card", { hasText: "report.pdf" });
      await card.getByText(fill(t["recent.where"], { n: 3, total: 3 }), { exact: false }).waitFor();
      step = "open";
      await card.click();
      await viewer().waitFor();
      await viewer().getByText(fill(t["viewer.page"], { n: 3, total: 3 })).waitFor({ state: "attached" });
      // Download hands over the file as it is.
      step = "more";
      await wake();
      await bar(t["viewer.more"]).click();
      step = "download";
      const [dl] = await Promise.all([page.waitForEvent("download"), viewer().getByRole("menuitem", { name: t["viewer.download"] }).click()]);
      if (dl.suggestedFilename() !== "report.pdf") throw new Error(`downloaded ${dl.suggestedFilename()}`);
      return "listed at page 3, opened there, downloaded";
    } catch (e) {
      const state = await page.evaluate(() => [document.querySelectorAll(".vw").length, document.querySelector(".vw")?.hasAttribute("data-chrome") ?? null, location.pathname]).catch((x) => String(x));
      throw new Error(`${step}: ${e.message.split("\n")[0]} ${JSON.stringify(state)}`);
    }
  });

  await test("Back closes the viewer; from a tool it was handed to, Back opens it again", async () => {
    let step = "open";
    try {
      await fresh();
      await pick(page, ["report.pdf"]);
      await viewer().waitFor();
      await page.waitForFunction(() => new URLSearchParams(location.search).has("doc"));
      step = "back closes";
      await page.goBack();
      await viewer().waitFor({ state: "detached" });
      if (new URLSearchParams(new URL(page.url()).search).has("doc")) throw new Error(`still at ${page.url()}`);
      step = "to edit";
      await pick(page, ["report.pdf"]);
      await viewer().waitFor();
      await wake();
      await bar(t["viewer.more"]).click();
      await viewer().getByRole("menuitem", { name: t["tool.edit.name"] }).click();
      await page.waitForURL(/\/en\/edit-pdf/);
      step = "back reopens";
      await page.goBack();
      await viewer().waitFor();
      step = "cancel in the editor goes back";
      await wake();
      await bar(t["viewer.more"]).click();
      await viewer().getByRole("menuitem", { name: t["tool.edit.name"] }).click();
      await page.waitForURL(/\/en\/edit-pdf/);
      await page.locator(".pe2-page[data-ready]").first().waitFor();
      await page.getByRole("button", { name: t["pe2.close"], exact: true }).locator("visible=true").click();
      await viewer().waitFor();
      return "closed by Back, reopened from Edit, and again by the editor's Cancel";
    } catch (e) {
      throw new Error(`${step}: ${e.message.split("\n")[0]} at ${page.url()}`);
    }
  });

  await test("Do more: Compress opens with the file", async () => {
    await fresh();
    await pick(page, ["report.pdf"]);
    await viewer().waitFor();
    await wake();
    await bar(t["viewer.more"]).click();
    await viewer().getByRole("menuitem", { name: t["tool.compress.name"] }).click();
    await page.waitForURL(/\/en\/compress-pdf/);
    await page.getByText("report.pdf").first().waitFor();
    // The viewer gone, the page scrolls again.
    await page.waitForFunction(() => !("viewer" in document.documentElement.dataset), null, { timeout: 5000 }).catch(() => { throw new Error("page still locked"); });
    return "compress holds report.pdf";
  });
  await ctx.close();

  await test("Recent tells two files apart by their bytes, says it keeps them, and keeps nothing when turned off", async () => {
    // Another report.pdf of the very same size: one byte of its header comment differs.
    const dir = mkdtempSync(join(tmpdir(), "nopload-twin-"));
    const bytes = readFileSync(fixture("report.pdf"));
    bytes[10] = bytes[10] === 0x82 ? 0x83 : 0x82;
    const twin = join(dir, "report.pdf");
    writeFileSync(twin, bytes);
    const own = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 900 } });
    const p = await own.newPage();
    p.setDefaultTimeout(20000);
    const shown = () => p.getByRole("dialog", { name: "report.pdf" });
    const recent = () => p.getByRole("region", { name: t["recent.title"] });
    let step = "first file";
    try {
      await open(p, "/en/pdf-viewer");
      await pick(p, ["report.pdf"]);
      await shown().waitFor();
      // Said once, the first time a file is kept.
      step = "notice";
      const notice = shown().getByRole("status").filter({ hasText: fill(t["recent.keepNotice"], { name: "report.pdf" }) });
      await notice.waitFor();
      await notice.getByRole("button", { name: t["recent.keepOk"] }).click();
      step = "read to page 3";
      await p.evaluate(() => { const s = document.querySelector(".vw-scroll"); s.scrollTop = s.scrollHeight; });
      await p.mouse.move(600, 400);
      await p.mouse.wheel(0, 400);
      await shown().getByText(fill(t["viewer.page"], { n: 3, total: 3 })).waitFor({ state: "attached" });
      await p.waitForTimeout(900);
      await p.keyboard.press("Escape");
      await shown().waitFor({ state: "detached" });
      step = "the twin";
      await p.locator("input[type=file]").first().setInputFiles(twin);
      await shown().waitFor();
      await p.waitForTimeout(1200);
      if (await shown().getByText(fill(t["viewer.page"], { n: 3, total: 3 })).count()) throw new Error("the twin opened at the other file's page");
      if (await shown().getByRole("status").filter({ hasText: fill(t["recent.keepNotice"], { name: "report.pdf" }) }).count()) throw new Error("notice shown again");
      await p.keyboard.press("Escape");
      await shown().waitFor({ state: "detached" });
      step = "two entries";
      await p.waitForFunction(() => document.querySelectorAll(".recent-card").length === 2, null, { timeout: 5000 }).catch(async () => {
        throw new Error(`${await p.locator(".recent-card").count()} entries in Recent`);
      });
      step = "turned off";
      await recent().getByRole("switch", { name: t["recent.remember"] }).uncheck();
      await p.getByText(t["recent.off"]).waitFor();
      if (await p.locator(".recent-card").count()) throw new Error("files still listed after turning it off");
      await pick(p, ["report.pdf"]);
      await shown().waitFor();
      await p.waitForTimeout(1200);
      await p.keyboard.press("Escape");
      await shown().waitFor({ state: "detached" });
      const kept = await p.evaluate(() => new Promise((r) => { const o = indexedDB.open("nopload-library", 1); o.onsuccess = () => { const q = o.result.transaction("files").objectStore("files").count(); q.onsuccess = () => r(q.result); }; o.onerror = () => r(-1); }));
      if (kept !== 0) throw new Error(`${kept} file(s) kept while turned off`);
      return "two report.pdf kept apart, notice once, nothing kept when off";
    } catch (e) {
      throw new Error(`${step}: ${e.message.split("\n")[0]}`);
    } finally {
      await own.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  await test("a file kept before fingerprints keeps its place and moves over", async () => {
    const own = await browser.newContext({ locale: "en-US", viewport: { width: 1280, height: 900 } });
    const p = await own.newPage();
    p.setDefaultTimeout(20000);
    try {
      await open(p, "/en/pdf-viewer");
      // As an earlier version left it: the row and the place under name:size.
      const bytes = [...readFileSync(fixture("report.pdf"))];
      await p.evaluate((bytes) => new Promise((r) => {
        localStorage.setItem("nopload:viewer:report.pdf:3463", "2");
        const o = indexedDB.open("nopload-library", 1);
        o.onupgradeneeded = () => o.result.createObjectStore("files", { keyPath: "id" });
        o.onsuccess = () => {
          const tx = o.result.transaction("files", "readwrite");
          tx.objectStore("files").put({ id: "report.pdf:3463", name: "report.pdf", size: 3463, type: "application/pdf", opened: Date.now(), page: 2, pages: 3, data: new Uint8Array(bytes).buffer });
          tx.oncomplete = () => r();
        };
      }), bytes);
      await pick(p, ["report.pdf"]);
      await p.getByRole("dialog", { name: "report.pdf" }).getByText(fill(t["viewer.page"], { n: 3, total: 3 })).waitFor();
      await p.waitForTimeout(800);
      const ids = await p.evaluate(() => new Promise((r) => { const o = indexedDB.open("nopload-library", 1); o.onsuccess = () => { const q = o.result.transaction("files").objectStore("files").getAllKeys(); q.onsuccess = () => r(q.result); }; }));
      if (ids.length !== 1 || !String(ids[0]).startsWith("sha256:")) throw new Error(`library keys ${JSON.stringify(ids)}`);
      return "back at page 3, row moved to its fingerprint";
    } finally {
      await own.close();
    }
  });

  await test("phone: a tap shows and hides the controls", async () => {
    const phone = await browser.newContext({ locale: "en-US", viewport: { width: 390, height: 844 }, hasTouch: true });
    const p = await phone.newPage();
    p.setDefaultTimeout(20000);
    try {
      await open(p, "/en/pdf-viewer");
      await pick(p, ["report.pdf"]);
      const v = p.getByRole("dialog", { name: "report.pdf" });
      await v.waitFor();
      await p.waitForFunction(() => !document.querySelector(".vw")?.hasAttribute("data-chrome"), null, { timeout: 8000 });
      await p.mouse.click(195, 500);
      await p.waitForFunction(() => document.querySelector(".vw")?.hasAttribute("data-chrome"));
      // Apart enough not to be a double tap (which zooms).
      await p.waitForTimeout(450);
      await p.mouse.click(195, 500);
      await p.waitForFunction(() => !document.querySelector(".vw")?.hasAttribute("data-chrome"));
      const wide = await p.evaluate(() => document.querySelector(".vw-scroll").scrollWidth - innerWidth);
      if (wide > 1) throw new Error(`${wide}px sideways at fit width`);
      // A double tap zooms in, another zooms back out.
      await p.mouse.dblclick(195, 400);
      await v.getByRole("button", { name: t["viewer.fit"] }).getByText("200%").waitFor({ state: "attached" });
      await p.mouse.dblclick(195, 400);
      await v.getByRole("button", { name: t["viewer.fit"] }).getByText("100%").waitFor({ state: "attached" });
      return "hidden, shown, hidden; double tap 200% and back";
    } finally {
      await phone.close();
    }
  });
});
