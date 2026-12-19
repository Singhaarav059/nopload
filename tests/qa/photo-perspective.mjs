// Exercise the real Photo Editor; assert decoded exported pixels and intact undo.
import { readFileSync } from "node:fs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";
const server = await ensureServer();
const R = recorder("photo-perspective");
const cv = createCanvas(101, 101);
const g = cv.getContext("2d"), p = g.createImageData(101, 101);
for (let y = 0; y < 101; y++) for (let x = 0; x < 101; x++) p.data.set([x, y, 170, 255], (y * 101 + x) * 4);
g.putImageData(p, 0, 0);
try {
  for (const name of engines()) {
    const browser = await launch(name);
    try {
      for (const viewport of [{ width: 1120, height: 800 }, { width: 360, height: 720 }]) {
        await R.test(name, "perspective " + viewport.width, async () => {
          const page = await browser.newPage({ viewport, hasTouch: viewport.width < 500 });
          try {
            await page.goto(base + "/en/photo-editor", { waitUntil: "load" });
            const input = page.locator('main input[type="file"]').first();
            await input.waitFor();
            await page.waitForFunction(() => {
              const el = document.querySelector('main input[type="file"]');
              return el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
            });
            await input.setInputFiles({name:"grid.png",mimeType:"image/png",buffer:cv.toBuffer("image/png")});
            await page.getByRole("tab", { name: "Crop", exact:true }).click();
            await page.getByRole("button", { name: "Perspective correction" }).click();
            const panel = page.locator("[data-photo-perspective]");
            const apply = panel.getByRole("button", {name:"Apply",exact:true});
            must(await apply.isDisabled(), "identity should not change the photo");
            const corner = (id) => panel.locator('[data-photo-corner="' + id + '"]');
            await corner(1).scrollIntoViewIfNeeded();
            const hit = await corner(1).boundingBox();
            must(hit, "first corner has no pointer target");
            await page.mouse.move(hit.x + hit.width / 2 + 6, hit.y + hit.height / 2);
            await page.mouse.down();
            await page.mouse.move(hit.x + hit.width / 2 + 16, hit.y + hit.height / 2 + 8);
            await page.mouse.up();
            must(!(await apply.isDisabled()), "dragging a corner did not update the plan");
            await panel.getByRole("button",{name:"Reset",exact:true}).click();
            const adjust = async () => {
              await corner(1).press("Shift+ArrowRight"); await corner(1).press("Shift+ArrowRight"); await corner(1).press("Shift+ArrowDown");
              await corner(2).press("Shift+ArrowLeft"); await corner(2).press("Shift+ArrowLeft"); await corner(2).press("Shift+ArrowDown");
              await corner(3).press("Shift+ArrowUp"); await corner(4).press("Shift+ArrowUp");
            };
            await adjust();
            await panel.getByRole("button",{name:"Reset",exact:true}).click();
            must(await apply.isDisabled(), "reset did not restore the original corners");
            await adjust();
            await panel.locator("[data-perspective-size]").filter({hasText:"101 × 83"}).waitFor();
            must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "viewport overflows");
            await apply.click();
            await panel.waitFor({ state: "detached" });
            const saveAndRead = async () => {
              await page.getByRole("button", {name:"Save photo",exact:true}).click();
              const [dl] = await Promise.all([page.waitForEvent("download"), page.locator('main [data-gallery-bar]').getByRole("button", {name:"Download",exact:true}).click()]);
              return loadImage(readFileSync(await dl.path()));
            };
            const img = await saveAndRead();
            must(img.width === 101 && img.height === 83, "wrong exported dimensions " + img.width + " × " + img.height);
            const c = createCanvas(img.width,img.height), ctx = c.getContext("2d"); ctx.drawImage(img,0,0);
            const px = [...ctx.getImageData(50,41,1,1).data];
            must(px.join() === "50,40,170,255", "wrong projective center: " + px.join());
            await page.getByRole("button",{name:"Undo",exact:true}).click();
            const original = await saveAndRead();
            must(original.width === 101 && original.height === 101, "undo did not restore source size");
            return { ok: true, slug: "photo-editor", viewport: viewport.width < 768 ? "phone" : "desktop", detail: "corner drag and keyboard, reset, decoded 101 × 83 projective PNG, undo" };
          } finally { await page.close(); }
        });
      }
    } finally { await browser.close(); }
  }
} finally { server?.kill(); }
process.exitCode = R.finish() ? 1 : 0;
