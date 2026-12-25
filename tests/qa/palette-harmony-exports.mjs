import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";
const engine = process.argv[2], base = process.env.BASE_URL ?? "http://localhost:3202";
const browser = await { chromium, webkit }[engine].launch({ executablePath: process.env[engine === "chromium" ? "CHROME_PATH" : "WEBKIT_PATH"] });
try {
  for (const width of [1280, 390]) {
    const p = await browser.newPage({ viewport: { width, height: 850 }, hasTouch: width === 390, isMobile: width === 390 });
    try {
      await p.goto(base + "/en/palette-generator", { waitUntil: "domcontentloaded" });
      const select = p.locator("#opt-h");
      await select.waitFor({ state: "attached" });
      const activate = el => width === 390 ? el.tap() : el.click();
      async function download(harmony, shades) {
        if (!await select.isVisible()) await activate(p.locator(".tk-grab"));
        await select.selectOption(harmony);
        await p.getByRole("checkbox", { name: "Add light and dark of each", exact: true }).setChecked(shades);
        await activate(p.getByRole("button", { name: "Generate", exact: true }).first());
        const result = p.getByRole("textbox", { name: "Result", exact: true });
        await result.waitFor();
        const shown = await result.inputValue();
        assert.match(shown, /^:root \{\n  --palette-1: #[0-9a-f]{6};/);
        const save = result.locator("..").getByRole("button", { name: "Save", exact: true });
        await save.waitFor();
        const settings = p.locator(".tk-grab");
        if (width === 390 && await settings.getAttribute("aria-expanded") === "true") await activate(settings);
        if (width === 390) assert.equal(await settings.getAttribute("aria-expanded"), "false");
        await save.scrollIntoViewIfNeeded();
        await save.evaluate(el => new Promise((resolve, reject) => {
          const deadline = performance.now() + 1500;
          const check = () => {
            const r = el.getBoundingClientRect();
            if (el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) resolve();
            else if (performance.now() < deadline) requestAnimationFrame(check);
            else reject(Error("Save button is still covered"));
          };
          check();
        }));
        const [file] = await Promise.all([p.waitForEvent("download"), activate(save)]);
        assert.equal(file.suggestedFilename(), "palette.css");
        const chunks = [];
        for await (const c of await file.createReadStream()) chunks.push(c);
        const css = Buffer.concat(chunks).toString();
        assert.equal(css, shown, "download must match the visible CSS result");
        const colors = [...css.matchAll(/^  --palette-(\d+): (#[0-9a-f]{6});$/gm)].map((m,i) => {
          assert.equal(+m[1], i+1);
          return m[2];
        });
        assert.equal(css, ":root {\n" + colors.map((c,i) => "  --palette-" + (i+1) + ": " + c + ";").join("\n") + "\n}");
        return colors;
      }
      const square = await download("square", false);
      const tetradic = await download("tetradic", false);
      assert.equal(square.length, 4);
      assert.equal(tetradic.length, 4);
      assert.equal(square[0], tetradic[0]);
      assert.equal(square[2], tetradic[2]);
      assert.notEqual(square[1], tetradic[1]);
      assert.notEqual(square[3], tetradic[3]);
      const shades = await download("tetradic", true);
      assert.equal(shades.length, 12);
      assert.deepEqual(shades.filter((_,i) => i%3 === 1), tetradic);
      assert.equal((await download("triadic", false)).length, 3);
      console.log("PASS", engine, width, "distinct square/rectangular palettes, exact CSS and centered shades");
    } finally { await p.close(); }
  }
} finally { await browser.close(); }
