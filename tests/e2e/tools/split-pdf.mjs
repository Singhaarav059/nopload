// Split PDF: the default ranges fit the file (1-2, 3 for three pages) and
// give two files; "every 1 page" gives three; bookmarks give one file per
// chapter, named after it; a size in KB keeps every part under it.
import { PDFDocument, PDFHexString, PDFName, PDFNumber, StandardFonts } from "pdf-lib";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { must } from "./lib.mjs";

// Six pages with a photo each (about 12 KB a page) and a bookmark on pages 1, 3 and 5.
async function chapters() {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  let seed = 3;
  const pages = Array.from({ length: 6 }, (_, i) => {
    const page = doc.addPage([400, 600]);
    page.drawText(`PAGE${i + 1}`, { x: 40, y: 560, size: 14, font });
    const px = Uint8Array.from({ length: 64 * 64 * 3 }, () => ((seed = (Math.imul(seed, 1103515245) + 12345) | 0) >>> 16) & 0xff);
    page.node.setXObject(PDFName.of("Im1"), ctx.register(ctx.flateStream(px, { Type: "XObject", Subtype: "Image", Width: 64, Height: 64, ColorSpace: "DeviceRGB", BitsPerComponent: 8 })));
    page.node.addContentStream(ctx.register(ctx.stream("q 200 0 0 200 100 200 cm /Im1 Do Q")));
    return page;
  });
  const root = ctx.nextRef();
  const refs = [0, 1, 2].map(() => ctx.nextRef());
  ["Intro", "Methods", "Results"].forEach((title, i) => ctx.assign(refs[i], ctx.obj({
    Title: PDFHexString.fromText(title), Parent: root, Dest: [pages[i * 2].ref, PDFName.of("Fit")],
    ...(i ? { Prev: refs[i - 1] } : {}), ...(i < 2 ? { Next: refs[i + 1] } : {}),
  })));
  ctx.assign(root, ctx.obj({ Type: "Outlines", First: refs[0], Last: refs[2], Count: PDFNumber.of(3) }));
  doc.catalog.set(PDFName.of("Outlines"), root);
  const path = join(mkdtempSync(join(tmpdir(), "e2e-split-")), "paper.pdf");
  writeFileSync(path, await doc.save());
  return path;
}
const paper = await chapters();
// The line under an option that lists the files a split makes; its page
// numbers read the same in every language.
const note = (h, key) => h.page.locator(`main [id$="-${key}-note"]`).first().textContent({ timeout: 10000 });

const spec = {
  slug: "split-pdf",
  files: ["report.pdf"],
  variants: {
    defaults: {
      set: async (h) => {
        await h.page.waitForFunction(() => document.querySelector('main input[id$="-ranges"]')?.value === "1-2, 3", null, { timeout: 15000 });
        const line = await note(h, "ranges");
        must(line.includes("1-2, 3"), `preview "${line}"`);
      },
      check: (r) => {
        must(r.type === "zip", `${r.type}, expected a zip`);
        must(r.entries.map((e) => e.pages).join() === "2,1", `pages per file ${r.entries.map((e) => e.pages)}`);
      },
    },
    "custom ranges and output names": {
      set: async (h) => {
        await h.fill("ranges", "3, 1-2");
        const names = h.page.locator("main [data-split-names]");
        await names.locator("summary").click();
        await names.locator("textarea").fill("Last page\nFirst two");
      },
      check: (r) => {
        const got = r.entries?.map((e) => `${e.name}:${e.pages}`).join();
        must(r.type === "zip" && got === "Last page.pdf:1,First two.pdf:2", `${r.type}: ${got}`);
      },
    },
    "import output names from a text file": {
      set: async (h) => {
        await h.fill("ranges", "3, 1-2");
        const names = h.page.locator("main [data-split-names]");
        await names.locator("summary").click();
        const input = names.locator("[data-split-name-import]");
        const upload = (buffer) => input.setInputFiles({name:"names.txt", mimeType:"text/plain", buffer});
        await upload(Buffer.from("\uFEFFRésumé\r\nRÉSUMÉ.pdf\r\n"));
        await names.locator("td").filter({ hasText: "RÉSUMÉ (2).pdf" }).waitFor();
        // An unreadable list leaves the current names intact, including the preview.
        await upload(Buffer.from([0xc0, 0x80]));
        await names.getByRole("alert").waitFor();
        must((await names.locator("textarea").inputValue()).startsWith("Résumé"), "import failure replaced the names");
      },
      check: (r) => {
        const got = r.entries?.map((e) => `${e.name}:${e.pages}`).join();
        must(r.type === "zip" && got === "Résumé.pdf:1,RÉSUMÉ (2).pdf:2", `${r.type}: ${got}`);
      },
    },
    "every page": {
      set: async (h) => {
        await h.select("splitMode", "every");
        await h.fill("every", "1");
        const line = await note(h, "every");
        must(line.includes("1, 2, 3"), `preview "${line}"`);
      },
      check: (r) => {
        must(r.type === "zip" && r.entries.length === 3, `${r.type} with ${r.entries?.length} files, expected 3`);
        must(r.entries.every((e) => e.pages === 1), "a file has more than one page");
      },
    },
    bookmarks: {
      files: [paper],
      set: async (h) => { await h.select("splitMode", "bookmarks");
        const settings = h.page.locator(".tk-grab-ws[aria-expanded=true]:visible");
        if(await settings.count()) await settings.click();
        await h.page.locator("[data-plan-split]").click();
        await h.page.locator("[data-part-name]").nth(2).waitFor();
        const names=await h.page.locator("[data-part-name]").allTextContents();
        must(names.join()==="Intro.pdf,Methods.pdf,Results.pdf",names.join()); },
      check: (r) => {
        const got = r.entries?.map((e) => `${e.name}:${e.pages}`).join();
        must(r.type === "zip" && got === "Intro.pdf:2,Methods.pdf:2,Results.pdf:2", `${r.type}: ${got}`);
      },
    },
    "size in KB": {
      files: [paper],
      set: async (h) => {
        await h.select("splitMode", "size");
        await h.fill("maxSize", "30");
        await h.radio("sizeUnit", 1);
        const settings = h.page.locator(".tk-grab-ws[aria-expanded=true]:visible");
        if(await settings.count()) await settings.click();
        await h.page.locator("[data-plan-split]").click();
        await h.page.locator("[data-part-name]").nth(2).waitFor();
        h.state.preview=await h.page.locator("[data-part-name]").allTextContents();
      },
      check: (r,h) => {
        must(r.entries?.map(e=>e.name).join()===h.state.preview.join(),"filename preview differs");
        must(r.type === "zip" && r.entries.length >= 3, `${r.type} with ${r.entries?.length} files, expected 3 or more`);
        must(r.entries.every((e) => e.bytes <= 30 * 1024), `sizes ${r.entries.map((e) => e.bytes)}`);
        must(r.entries.reduce((n, e) => n + e.pages, 0) === 6, "pages over all files");
      },
    },
  },
};
if (process.env.QA_SPLIT_CAP === "1") {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const ctx = doc.context;
  let seed=173;
  for (let i=1;i<=3;i++) {
    const p=doc.addPage([400,600]);p.drawText("CAP"+i,{x:40,y:560,size:14,font});
    if(i===2){
      const px=Uint8Array.from({length:128*128*3},()=>((seed=(Math.imul(seed,1103515245)+12345)|0)>>>16)&255);
      p.node.setXObject(PDFName.of("Im1"),ctx.register(ctx.flateStream(px,{Type:"XObject",Subtype:"Image",Width:128,Height:128,ColorSpace:"DeviceRGB",BitsPerComponent:8})));
      p.node.addContentStream(ctx.register(ctx.stream("q 240 0 0 240 80 200 cm /Im1 Do Q")));
    }
  }
  const file=join(mkdtempSync(join(tmpdir(),"split-cap-")),"cap.pdf");writeFileSync(file,await doc.save());
  const baseline=process.env.QA_SPLIT_EXPECT_BASELINE==="1";
  for(const width of [390,1280]) for(const mode of ["lossless","compress","within"]){
    const max=mode==="within"?100:10,limit=max*1024;
    spec.variants[`size cap ${mode} ${width}px`]={
      viewport:{width,height:width===390?844:900},files:[file],
      set:async h=>{
        await h.select("splitMode","size");
        await h.fill("maxSize",String(max));
        await h.radio("sizeUnit",1);
        const field=h.page.locator('main input[id$="-maxSize"]');
        await field.press("Tab");
        must(await field.inputValue()===String(max),"size did not commit");
        const unit=h.page.locator('main label[id$="-sizeUnit-label"] + [role=radiogroup] [data-choice="KB"]');
        must(await unit.getAttribute("aria-checked")==="true","KB did not commit");
        const tog=h.page.locator('main input[id$="-allowCompression"]');
        if(mode==="compress") await h.toggle("allowCompression");
        must(await tog.isChecked()===(mode==="compress"),"compression option did not commit");
      },
      check:async(r,h)=>{
        const warn=h.page.locator('main [data-split-oversize]');
        if(mode==="within"){
          must(r.type==="pdf"&&r.pages===3&&r.bytes<=limit&&r.pageText.join(",")==="CAP1,CAP2,CAP3","within-cap output, order or size failed");
          must(await warn.count()===0,"within-cap incorrectly warned");
          return "within-cap file retained all three pages without warning";
        }
        must(r.type==="zip"&&r.entries.length===3,"three independent outputs required");
        const z=await (await import("jszip")).default.loadAsync((await import("node:fs")).readFileSync(r.path),{checkCRC32:true});
        must(Object.keys(z.files).filter(n=>!z.files[n].dir).length===3,"invalid CRC or member count");
        const rows=r.entries.map(e=>[e.name,e.pages,e.text,e.bytes]);
        must(JSON.stringify(rows.map(e=>e.slice(0,3)))===JSON.stringify([["cap-1.pdf",1,"CAP1"],["cap-2.pdf",1,"CAP2"],["cap-3.pdf",1,"CAP3"]]),"wrong order or names "+JSON.stringify(rows));
        must(rows[0][3]<=limit&&rows[2][3]<=limit,"small parts exceed cap");
        if(mode==="lossless") must(rows[1][3]>limit,"oversized fixture lost irreducible edge");
        const missed=rows.filter(e=>e[3]>limit);
        const receipt=await h.page.locator("main .receipt").innerText();
        console.log("SPLIT_CAP_RECEIPT",width,mode,JSON.stringify(rows),JSON.stringify(receipt));
        if(baseline){
          must(await warn.count()===0,"baseline unexpectedly has named cap warning");
          if(missed.length) must(!/exceed|over (?:the )?(?:limit|cap|maximum)|larger than (?:the )?(?:limit|cap|maximum)/i.test(receipt),"baseline already warns: "+receipt);
          return "baseline receipt logged with independently verified final sizes";
        }
        if(!missed.length){must(await warn.count()===0,"false warning after successful compression"); return "all final compressed parts fit without warning";}
        must(await warn.isVisible(),"missing explicit cap warning");
        const listed=await warn.locator("li").evaluateAll(li=>li.map(e=>[e.querySelector("bdi")?.textContent,Number(e.dataset.splitSize),Number(e.dataset.splitLimit)]));
        must(JSON.stringify(listed)===JSON.stringify(missed.map(e=>[e[0],e[3],limit])),"warning not aligned to actual final sizes "+JSON.stringify(listed));
        const message=await warn.innerText();
        for(const item of missed){
          must(message.includes(item[0])&&message.includes(item[3].toLocaleString("en"))&&message.includes(limit.toLocaleString("en")),"exact filename, actual bytes or limit not visible");
        }
        for(const row of rows.filter(e=>e[3]<=limit))must(!message.includes(row[0]),"within-cap file wrongly named");
        return "warning exactly matches final oversized ZIP members; all pages kept";
      }
    };
  }
}
export default spec;
