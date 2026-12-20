// Run with a built local site: node tests/qa/pdf-bookmarks-no-headings.mjs webkit
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFHexString } from "pdf-lib";
import { suite, open } from "../e2e/kit.mjs";

const pdf = await PDFDocument.create();
const blank = pdf.addPage();
const c = pdf.context;
const outlines = c.nextRef(), bookmark = c.nextRef();
const N = PDFName.of;
c.assign(outlines, c.obj({Type:"Outlines", First:bookmark, Last:bookmark, Count:1}));
c.assign(bookmark, c.obj({ Title:PDFHexString.fromText("Existing navigation"), Parent:outlines, Dest:[blank.ref,N("Fit")] }));
pdf.catalog.set(N("Outlines"),outlines);
pdf.catalog.set(N("PageMode"),N("UseOutlines"));
const bytes = Buffer.from(await pdf.save());

await suite(async ({browser,test,name}) => {
  for (const width of [1280,390]) {
    for (const remove of [false,true]) {
      await test((remove ? "remove existing bookmarks" : "empty detection preserves existing bookmarks") + ": " + width + "px", async () => {
        const p = await browser.newPage({viewport:{width,height:850}, acceptDownloads:true, hasTouch:width===390, isMobile:width===390 && name!=="firefox"});
        try {
          await open(p,"/en/pdf-bookmarks");
          await p.locator(".dropzone input[type=file]").first().setInputFiles({name:"existing.pdf",mimeType:"application/pdf",buffer:bytes});
          const run = p.getByRole("button",{name:"Update bookmarks",exact:true});
          await run.waitFor();
          if (remove) {
            const choice = p.getByRole("radio",{name:"Remove them all",exact:true});
            if (!(await choice.isVisible())) await p.locator('button[aria-controls="ws-opts"]').click();
            await choice.click();
          }
          const [download] = await Promise.all([p.waitForEvent("download",{timeout:60000}),run.click()]);
          assert.equal(download.suggestedFilename(),"existing-bookmarks.pdf");
          const chunks=[];
          for await (const data of await download.createReadStream()) chunks.push(data);
          const actual = Buffer.concat(chunks);
          const reopened = await PDFDocument.load(actual);
          assert.equal(reopened.getPageCount(),1);
          if (!remove) {
            assert.deepEqual(actual,bytes);
            assert.ok(reopened.catalog.has(N("Outlines")));
            assert.equal(reopened.catalog.get(N("PageMode")).toString(),"/UseOutlines");
          } else {
            assert.ok(!reopened.catalog.has(N("Outlines")));
            assert.ok(!reopened.catalog.has(N("PageMode")));
          }
          return remove ? "Outline and PageMode removed; page retained" : "Byte-identical PDF with outline and PageMode intact";
        } finally { await p.close(); }
      });
    }
  }
});