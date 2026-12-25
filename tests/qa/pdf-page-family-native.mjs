// One fixture, independently reopened native downloads across three document tools.
import assert from "node:assert/strict";
import { PDFDocument, degrees } from "pdf-lib";
import JSZip from "jszip";
import { suite, open } from "../e2e/kit.mjs";
const source = await PDFDocument.create();
for (let i = 1; i <= 5; i++) {
  const page = source.addPage([300 + i, 420 + i]);
  if (i % 2 === 0) page.setRotation(degrees(90));
}
const files = [{name:"mixed-size.pdf",mimeType:"application/pdf",buffer:Buffer.from(await source.save())}];
const rows = async bytes => (await PDFDocument.load(bytes)).getPages().map(p => [p.getWidth()-300,p.getHeight()-420,p.getRotation().angle]);
const expected = i => [i,i,i % 2 === 0 ? 90 : 0];
async function reveal(page, control) {
  if (await control.isVisible()) return;
  const details=page.locator("main details[data-editor-options]:not([open]) summary").first();
  if (await details.isVisible()) { await details.click(); if (await control.isVisible()) return; }
  const drawer=page.locator('button[aria-controls="ws-opts"][aria-expanded="false"]').first();
  if (await drawer.isVisible()) await drawer.click();
}
await suite(async ({browser,test,name}) => {
  for (const width of [1280,390]) {
    for (const {slug, action} of [
      {slug:"extract-pages",action:"Extract pages"}, {slug:"remove-pages",action:"Remove pages"}, {slug:"rotate-pdf",action:"Rotate PDF"}
    ]) {
      await test(slug + ": exact mixed-page output at " + width + "px", async () => {
        const page = await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390&&name!=="firefox"});
        try {
          if (slug === "remove-pages") {
            await page.addInitScript(() => {
              const original = File.prototype.arrayBuffer;
              let release;
              const gate = new Promise(resolve => { release = resolve; });
              window.releasePagePlanFixture = release;
              File.prototype.arrayBuffer = async function (...args) {
                if (this.name === "mixed-size.pdf") await gate;
                return original.apply(this, args);
              };
            });
          }
          await open(page,"/en/"+slug);
          await page.locator(".dropzone input[type=file]").first().setInputFiles(files);
          if (slug === "extract-pages") {
            const thumbs = page.locator("main .page-swipe[aria-pressed]");
            await thumbs.nth(4).waitFor();
            for (const index of [0,2,4]) {
              await thumbs.nth(index).click();
              await thumbs.nth(index).and(page.locator('[aria-pressed="true"]')).waitFor();
            }
            const separate = page.locator('main label[for$="-separate"]').first();
            await reveal(page,separate);
            await separate.click();
          } else if (slug === "remove-pages") {
            const range = page.locator('main input[placeholder="1-3, 7"]');
            const thumbs = page.locator("main .page-swipe[aria-pressed]");
            await range.waitFor();
            assert.equal(await thumbs.count(), 0, "Fixture must still be waiting for its page plan");
            const disabledWhileLoading = await range.isDisabled();
            if (!disabledWhileLoading) await range.fill("2,4");
            await page.evaluate(() => window.releasePagePlanFixture());
            await thumbs.nth(4).waitFor();
            if (!disabledWhileLoading) {
              const states = await thumbs.evaluateAll(nodes => nodes.map(node => node.getAttribute("aria-pressed")));
              assert.fail("Range accepted input before the plan was ready: " + (await range.inputValue()) + "; shown selection: " + JSON.stringify(states));
            }
            await thumbs.nth(4).waitFor();
            await page.locator('main input[placeholder="1-3, 7"]').fill("2,4");
            for (const index of [1,3]) {
              await thumbs.nth(index).and(page.locator('[aria-pressed="true"]')).waitFor();
            }
            assert.deepEqual(await thumbs.evaluateAll(nodes => nodes.map(node => node.getAttribute("aria-pressed"))),
              ["false", "true", "false", "true", "false"], "Typed remove range must visibly select exactly pages 2 and 4");
          } else {
            const odd=page.locator('main button[data-turn="odd"]');
            await odd.waitFor();
            const selects=page.locator('main select[id$="-angle"]');
            const native=await selects.count()>0;
            const angle=native?selects.first():page.locator('main label[id$="-angle-label"] + [role=radiogroup] [data-choice="0"]').first();
            await reveal(page,angle);
            if(native) await angle.selectOption("0");
            else await angle.click();
            await odd.click();
          }
          await page.getByRole("button",{name:action,exact:true}).click();
          const download=page.getByRole("button",{name:slug==="extract-pages"?/download all/i:/^download$/i}).first();
          await download.waitFor();
          const [file] = await Promise.all([
            page.waitForEvent("download", {timeout:60000}),
            download.click()
          ]);
          const chunks=[];
          for await(const chunk of await file.createReadStream()) chunks.push(chunk);
          const bytes=Buffer.concat(chunks);
          let actual, want;
          if (slug === "extract-pages") {
            assert.match(file.suggestedFilename(), /\.zip$/i);
            const zip = await JSZip.loadAsync(bytes,{checkCRC32:true});
            const entries=Object.values(zip.files).filter(x=>!x.dir);
            assert.equal(entries.length,3);
            actual=await Promise.all(entries.map(async x=>rows(await x.async("uint8array"))));
            want=[1,3,5].map(i=>[expected(i)]);
          } else {
            assert.match(file.suggestedFilename(), /\.pdf$/i);
            actual=await rows(bytes);
            want=slug==="remove-pages"?[1,3,5].map(expected):[1,2,3,4,5].map(i=>[i,i,90]);
          }
          assert.deepEqual(actual,want,slug+": actual "+JSON.stringify(actual)+", wanted "+JSON.stringify(want));
          return file.suggestedFilename()+" reopened: exact page dimensions, sequence and rotation";
        } finally { await page.close(); }
      });
    }
  }
});
