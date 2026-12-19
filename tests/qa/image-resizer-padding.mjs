// Independent decoded-output coverage of the Image Resizer tool.
//   node tests/qa/image-resizer-padding.mjs --browsers chromium,webkit [--only regex]
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { bundleKit } from "./lib/bundle.mjs";
import { arg, base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";

const slug = "image-resizer", r = recorder("image-resizer-padding");
const server = await ensureServer();
const only = arg("only") ? new RegExp(arg("only")) : null;
const source = await sharp({ create: { width: 24, height: 12, channels: 4, background: "#e01a3f" } }).png().toBuffer();
const files = { "icon.png": source };
const baseOpts = {mode:"exact", w:64, h:64, method:"nearest", fit:"pad-alpha", noUp:true, fmt:"png"};
const check = (w,h,fmt,corner,edge) => async (bytes) => {
  const image = sharp(bytes), meta = await image.metadata();
  const {data} = await image.ensureAlpha().raw().toBuffer({resolveWithObject:true});
  must(meta.width===w && meta.height===h && meta.format===fmt, "wrong geometry or format");
  const pixel = (x,y) => [...data.subarray((y*w+x)*4,(y*w+x)*4+4)];
  for (const [x,y] of [[0,0],[w-1,0],[0,h-1],[w-1,h-1]]) {
    const p = pixel(x,y);
    must(p.every((v,i)=>Math.abs(v-corner[i]) <= (fmt==="jpeg"?8:0)), "wrong corner " + p);
  }
  const center = pixel(Math.floor(w/2),Math.floor(h/2));
  must(center.every((v,i)=>Math.abs(v-[224,26,63,255][i]) <= (fmt==="jpeg"?8:0)), "foreground changed " + center);
  if (edge) for (const [x,y,a] of edge) must(pixel(x,y)[3]===a, "wrong centered edge " + [x,y,a]);
  return w+"×"+h+" "+fmt+" with matching corners and centered foreground";
};
const transparent = check(64,64,"png",[0,0,0,0],[[19,26,0],[20,26,255],[43,37,255],[44,37,0]]);
const white = check(64,64,"jpeg",[255,255,255,255]);
const cases = [
  ["transparent padding without enlargement",baseOpts,transparent],
  ["JPEG uses the white matte", {...baseOpts,fmt:"jpeg",q:1},white],
  ["solid padding without enlargement", {...baseOpts,fit:"pad",padc:"#119944"},check(64,64,"png",[17,153,68,255])],
  ["transparent padding with enlargement", {...baseOpts,noUp:false},check(64,64,"png",[0,0,0,0],[[0,15,0],[0,16,255],[63,47,255],[63,48,0]])],
  ["legacy no-shrink keeps the original", {...baseOpts,w:10,h:10,noUp:false,noDown:true},check(24,12,"png",[224,26,63,255])],
];
try {
  const code = await bundleKit();
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      const ctx = await browser.newContext({ bypassCSP: true });
      await ctx.route("**/__qa/harness", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Image Resizer Padding QA</title>" }));
      await ctx.route("**/__qa/fx/*.png", (route) => {
        const name = new URL(route.request().url()).pathname.split("/").pop();
        return files[name] ? route.fulfill({ body: files[name], contentType: "image/png" }) : route.fulfill({ status: 404 });
      });
      const page = await ctx.newPage(); await page.goto(base + "/__qa/harness");
      await page.addScriptTag({ content: code });
      await page.waitForFunction(() => !!window.QA?.blobs);
      for (const [name, o, check, file = "icon.png"] of cases) {
        if (only && !only.test(name)) continue;
        await r.test(engine, name, async () => {
          const got = await page.evaluate(([slug, o, file]) => window.QA.blobs(slug, { o, files: [file] }), [slug, o, file]);
          must(got.files?.length === 1, got.error ?? "no image was exported");
          return { ok: true, slug, scope: "engine-decoded-output", optionKeys: Object.keys(o), optionValues: o,
            detail: await check(Buffer.from(got.files[0].b64, "base64")) };
        });
      }
      await ctx.close();
      for (const [label, viewport, fmt] of [["desktop", { width: 1280, height: 900 }, "png"], ["phone", { width: 390, height: 844 }, "jpeg"]]) {
        if (only && !only.test("ui " + label)) continue;
        await r.test(engine, "ui " + label + ": transparent padding download", async () => {
          const c = await browser.newContext({ viewport, hasTouch: label === "phone", isMobile: label === "phone" && engine !== "firefox", acceptDownloads: true });
          try {
            const p = await c.newPage();
            await p.goto(base + "/en/" + slug);
            const ws = p.locator('[data-kit-tool="' + slug + '"]');
            await ws.waitFor();
            await p.waitForFunction((s) => {
              const i = document.querySelector('[data-kit-tool="' + s + '"] #opt-mode');
              return !!i && Object.keys(i).some((key) => key.startsWith("__reactProps"));
            }, slug);
            const drawer = ws.locator(".kw-panel .tk-grab");
            if (await drawer.isVisible() && await drawer.getAttribute("aria-expanded") === "false") await (label === "phone" ? drawer.tap() : drawer.click());
            await ws.locator("#opt-mode").selectOption("exact");
            await ws.locator("#opt-w").fill("64");
            await ws.locator("#opt-h").fill("64");
            await ws.locator("#opt-fit").selectOption("pad-alpha");
            await ws.locator("#opt-fmt").selectOption(fmt);
            const noUp = ws.getByRole("checkbox", { name: "Don't enlarge small images" });
            if (!(await noUp.isChecked())) await (label === "phone" ? noUp.tap() : noUp.check());
            if (await drawer.isVisible() && await drawer.getAttribute("aria-expanded") === "true") await (label === "phone" ? drawer.tap() : drawer.click());
            await ws.locator('[data-tray] input[type=file]:not([webkitdirectory])').first().setInputFiles({ name: "icon.png", mimeType: "image/png", buffer: files["icon.png"] });
            const download = ws.locator("section.kw-out").getByRole("button", { name: "Download", exact: true });
            const [file] = await Promise.all([p.waitForEvent("download", { timeout: 25000 }), download.click({ timeout: 24000 })]);
            const detail = await (fmt === "png" ? transparent : white)(readFileSync(await file.path()));
            const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
            must(overflow <= 1, "workspace scrolls sideways");
            return { ok: true, slug, scope: "browser-ui-decoded-download", viewport: label, optionKeys: ["mode","w","h","fit","fmt","noUp"], detail };
          } finally { await c.close(); }
        });
      }
    } finally { await browser.close(); }
  }
} finally { server?.kill(); }
process.exitCode = r.finish() ? 1 : 0;
