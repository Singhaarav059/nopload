// While a tool works it plays a little scene of its job (components/WorkScene.tsx):
// Compress PDF's press squeezes the page, JPG to PDF flips your own photo into
// a PDF. The scene fits a phone, moves only transforms, opacity and the pen's
// stroke, and holds still for people who turn motion off. The machine is slowed
// down (CPU throttling) so the work lasts long enough to look at.
//
//   node tests/e2e/scenes.mjs chromium
import { open, suite } from "./kit.mjs";

const OK = new Set(["translate", "rotate", "scale", "transform", "opacity", "strokeDashoffset", "offset", "easing", "composite", "computedOffset"]);

// Starts a tool on files with the CPU slowed, and returns the scene once it shows.
async function catchScene(page, path, files) {
  await open(page, path);
  const cdp = await page.context().newCDPSession(page);
  await page.locator("input[type=file]:not([webkitdirectory])").first().setInputFiles(files);
  await page.waitForTimeout(800);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 30 });
  await page.locator("aside button.btn-primary:visible, main button.btn-primary:visible").first().click();
  const scene = page.locator(".sc[data-scene]");
  await scene.waitFor({ timeout: 30000 });
  return { scene, cdp };
}

await suite(async ({ name, browser, test }) => {
  if (name !== "chromium") return; // CPU throttling is Chromium's

  await test("Compress PDF: the press scene, on a phone, moving only transforms, opacity and stroke", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "en-US" });
    const page = await ctx.newPage();
    try {
      const { scene, cdp } = await catchScene(page, "/en/compress-pdf", ["tests/fixtures/scanned.pdf", "tests/fixtures/report.pdf"]);
      const kind = await scene.getAttribute("data-scene");
      if (kind !== "squeeze") throw new Error(`scene ${kind}`);
      const r = await scene.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const anims = el.getAnimations({ subtree: true });
        const props = new Set(anims.flatMap((a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k))));
        return { w: box.width, left: box.left, right: box.right, running: anims.filter((a) => a.playState === "running").length, props: [...props], vw: innerWidth };
      });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      if (r.left < 0 || r.right > r.vw || r.w < 200) throw new Error(`doesn't fit: ${JSON.stringify(r)}`);
      if (r.running < 3) throw new Error(`${r.running} animations running`);
      const bad = r.props.filter((p) => !OK.has(p));
      if (bad.length) throw new Error(`animates ${bad.join(", ")}`);
      return `squeeze, ${Math.round(r.w)} px wide, ${r.running} animations of ${r.props.filter((p) => !["offset", "easing", "composite", "computedOffset"].includes(p)).join("/")}`;
    } finally {
      await ctx.close();
    }
  });

  await test("JPG to PDF: your own photo is the one that turns into a PDF", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "en-US" });
    const page = await ctx.newPage();
    try {
      const imgs = ["motion.jpg", "orient-1.jpg", "orient-2.jpg", "orient-3.jpg", "orient-4.jpg", "orient-5.jpg", "orient-6.jpg"].map((f) => `tests/fixtures/images/${f}`);
      const { scene, cdp } = await catchScene(page, "/en/jpg-to-pdf", imgs);
      const kind = await scene.getAttribute("data-scene");
      const photo = await scene.locator("image").first().getAttribute("href").catch(() => null);
      const tags = await scene.locator(".sc-tag text").allTextContents();
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      if (kind !== "convert") throw new Error(`scene ${kind}`);
      if (!photo?.startsWith("blob:")) throw new Error(`no photo in the scene (${photo})`);
      if (tags.join() !== "JPG,PDF") throw new Error(`tags ${tags}`);
      return `convert, the photo from ${photo.slice(0, 22)}…, tags ${tags.join(" → ")}`;
    } finally {
      await ctx.close();
    }
  });

  await test("motion turned off: the scene holds still", async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
    const page = await ctx.newPage();
    try {
      const { scene, cdp } = await catchScene(page, "/en/compress-pdf", ["tests/fixtures/scanned.pdf", "tests/fixtures/report.pdf"]);
      const n = await scene.evaluate((el) => el.getAnimations({ subtree: true }).length);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      if (n) throw new Error(`${n} animations with reduced motion`);
      return "no animations";
    } finally {
      await ctx.close();
    }
  });
});
