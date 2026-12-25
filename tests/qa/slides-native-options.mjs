import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import PptxGenJS from "pptxgenjs";
import { open, suite } from "../e2e/kit.mjs";

const image = await readFile(new URL("../fixtures/images/bengali-scan.png", import.meta.url));
const standard = new PptxGenJS();
standard.defineLayout({name:"QA_STANDARD",width:10,height:7.5});
standard.layout = "QA_STANDARD";
standard.addSlide().addText("Imported standard deck", { x:1, y:1, w:7, h:1 });
const fourThree = Buffer.from(await standard.write({ outputType:"nodebuffer" }));
async function contents(zip, name) {
  const item = zip.file(name);
  assert(item, "Missing PPTX member: " + name);
  return item.async("string");
}
function target(rels, type) {
  const match = rels.match(new RegExp('<Relationship\\b[^>]*Type="[^"]*/' + type + '"[^>]*>'));
  assert(match, "Missing relationship: " + type);
  const dest = match[0].match(/\bTarget="([^"]+)"/)?.[1];
  assert(dest?.startsWith("../"), "Expected package-relative target");
  return "ppt/" + dest.slice(3);
}

await suite(async ({ browser, test }) => {
  for (const width of [390, 1280]) for (const [ratio, x, y] of [["4:3",4,3],["16:9",16,9]]) {
    await test("native PPTX " + width + " " + ratio + " picture and duplicated notes", async () => {
      const page = await browser.newPage({ viewport: { width, height: 850 } });
      let phase = "load";
      try {
        await open(page, "/en/slides-editor");
        const stage = page.locator(".sl-stage");
        await stage.waitFor();
        const toolbar = page.getByRole("toolbar", { name: "Slide tools", exact: true });
        const size = toolbar.getByRole("combobox",{name:"Slide size", exact:true});
        const more = toolbar.getByRole("button", {name:"More tools",exact:true});
        const pop = toolbar.getByRole("group", {name:"More tools",exact:true});
        const stageRatio = (wanted) => page.waitForFunction(({wanted}) => {
          const node = document.querySelector(".sl-stage");
          const x = parseFloat(node?.style.width), y = parseFloat(node?.style.height);
          return Number.isFinite(x) && x > 0 && Math.abs(y / x - wanted) <= .002;
        }, {wanted});
        phase = "verify opposite aspect ratio";
        if (ratio === "16:9") {
          await page.getByLabel("Open a presentation", {exact:true}).setInputFiles({
            name:"standard.pptx",mimeType:"application/vnd.openxmlformats-officedocument.presentationml.presentation",buffer:fourThree
          });
          await stage.getByText("Imported standard deck", {exact:true}).waitFor();
        }
        await stageRatio(ratio === "4:3" ? 9/16 : 3/4);

        phase = "locate slide size control";
        // Desktop may overflow after the toolbar's ResizeObserver measures. Wait for
        // either the real inline control or the real disclosure, not an inert duplicate.
        await size.or(more).first().waitFor();
        if (await more.isVisible() && !(await size.isVisible())) {
          await more.click();
          await pop.waitFor();
        }
        phase = "select " + ratio;
        await size.selectOption(ratio);
        if (await pop.isVisible()) await pop.waitFor({state:"detached"});
        await stageRatio(y / x);
        phase = "picture and duplicate";
        await page.getByLabel("Add pictures", {exact:true}).setInputFiles({name:"qa-picture.png", mimeType:"image/png", buffer:image});
        await stage.locator("img.sl-el").waitFor();
        const notes = page.getByRole("textbox", {name:"Speaker notes"});
        await notes.fill("Original speaker cue");
        await page.getByRole("button",{name:"Duplicate slide", exact:true}).click();
        assert.equal(await notes.inputValue(), "Original speaker cue");
        await notes.fill("Duplicate speaker cue");
        await stage.locator("img.sl-el").waitFor();
        phase = "download";
        await page.getByRole("combobox",{name:"Save as", exact:true}).selectOption("pptx");
        await page.getByRole("button",{name:"Save", exact:true}).click();
        const dl = page.locator("section[aria-live]").last().getByRole("button",{name:/download/i}).first();
        await dl.waitFor({timeout:45000});
        const [file] = await Promise.all([page.waitForEvent("download"),dl.click()]);
        assert.match(file.suggestedFilename(), /\.pptx$/i);
        phase = "independent package inspection";
        const zip = await JSZip.loadAsync(await readFile(await file.path()),{checkCRC32:true});
        const pres = await contents(zip,"ppt/presentation.xml");
        const sizeTag = pres.match(/<p:sldSz\b[^>]+>/)?.[0];
        assert(sizeTag);
        const cx = Number(sizeTag.match(/\bcx="(\d+)"/)?.[1]), cy = Number(sizeTag.match(/\bcy="(\d+)"/)?.[1]);
        assert(cx > 0 && cy > 0);
        assert(Math.abs(cx * y - cy * x) <= 10, "Unexpected slide dimensions " + cx + "×" + cy);
        for (const [index,cue] of [[1,"Original speaker cue"],[2,"Duplicate speaker cue"]]) {
          const xml = await contents(zip,"ppt/slides/slide"+index+".xml");
          assert.match(xml, /<p:pic\b/);
          const rels = await contents(zip,"ppt/slides/_rels/slide"+index+".xml.rels");
          const imageMember = zip.file(target(rels,"image"));
          assert(imageMember);
          assert.deepEqual(await imageMember.async("nodebuffer"), image);
          const note = await contents(zip,target(rels,"notesSlide"));
          assert(note.includes(cue), "Speaker cue missing or assigned to wrong slide");
          assert(!note.includes(index===1 ? "Duplicate speaker cue" : "Original speaker cue"));
        }
        return "decoded ZIP with matching picture bytes on both slides, distinct associated notes, and " + ratio + " slide dimensions";
      } catch (e) {
        const diagnostic = await page.evaluate(() => {
          const bar = document.querySelector(".ed-bar");
          const rect = (e) => e ? [Math.round(e.getBoundingClientRect().left),Math.round(e.getBoundingClientRect().width)] : null;
          const stage = document.querySelector(".sl-stage");
          const pop = bar?.querySelector(".ed-more-pop");
          return { viewport: innerWidth, toolbar:rect(bar), row:rect(bar?.querySelector(".ed-bar-row")),
            stage:stage && [stage.style.width,stage.style.height],
            more:bar?.querySelector(".ed-more")?.getAttribute("aria-expanded"),
            popup:pop && { rect:rect(pop), leaving:pop.hasAttribute("data-leaving") },
            selections:[...bar?.querySelectorAll('select[aria-label="Slide size"]') ?? []].map(el => ({
              value:el.value, inert:!!el.closest("[inert]"), rect:rect(el), insidePopup:!!el.closest(".ed-more-pop")
            })) };
        }).catch(() => null);
        console.error("SLIDES_SIZE_DIAGNOSTIC", width, ratio, phase, JSON.stringify(diagnostic));
        throw new Error(phase + ": " + e.message,{cause:e});
      } finally { await page.close(); }
    });
  }
});
