// Run against the static build: node tests/qa/smart-split-qr-native.mjs chromium
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDocument, rgb } from "pdf-lib";
import JSZip from "jszip";
import ts from "typescript";
import { suite, open } from "../e2e/kit.mjs";

// Reuse the known-good local encoder only to create synthetic input. No URLs.
const input = readFileSync(new URL("../../src/lib/kit/lib/qr.ts", import.meta.url), "utf8")
  .replace('import { km } from "../msg";', 'const km = (key) => key;');
const js = ts.transpileModule(input,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {qrMatrix} = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
const matrix = qrMatrix("ALLKIT QA PAGE MARKER");
async function source(flags) {
  const pdf=await PDFDocument.create();
  for (const [i,flag] of flags.entries()) {
    const p=pdf.addPage([612+i,792]);
    if (flag) matrix.forEach((row,y)=>row.forEach((on,x)=>{
      if(on) p.drawRectangle({x:24+4*x,y:764-4*y,width:4,height:4,color:rgb(0,0,0)});
    }));
  }
  return Buffer.from(await pdf.save());
}
const marked=await source([true,false,true,false,true]);
const empty=await source([false,false,false,false,false]);
const long=await source(Array.from({length:70},(_,i)=>i%2===0));
await suite(async ({browser,test}) => {
  for(const width of [1280,390]) {
    await test("Smart Split QR native ZIP: "+width+"px",async()=>{
      const mobile=width===390;
      const p=await browser.newPage({viewport:{width,height:850},hasTouch:mobile,isMobile:mobile,acceptDownloads:true});
      const click=l=>mobile?l.tap():l.click();
      const scan=p.getByRole("button",{name:"Scan for QR page starts",exact:true});
      const reset=p.getByRole("button",{name:"Return to automatic text detection",exact:true});
      const qr=p.locator("[data-smart-qr-scan]");
      async function upload(bytes,name) {
        await open(p,"/en/split-pdf");
        await p.locator(".dropzone input[type=file]").first().setInputFiles({name,mimeType:"application/pdf",buffer:bytes});
        const run=p.getByRole("button",{name:"Split PDF",exact:true});
        await run.waitFor();
        assert.equal(await scan.count(),0,"QR must not run or show in default mode");
        const select=p.locator('main select[id$="-splitMode"]');
        if(!(await select.isVisible()))await click(p.locator('button[aria-controls="ws-opts"]'));
        await select.selectOption("smart");
        await scan.waitFor();
        if(mobile) {
          const toggle=p.locator('button[aria-controls="ws-opts"]');
          if(await toggle.getAttribute("aria-expanded")==="true")await click(toggle);
        }
        return run;
      }
      try {
        await upload(long,"cancel.pdf");
        await click(scan);
        await click(qr.getByRole("button",{name:"Cancel",exact:true}));
        await scan.waitFor();
        assert.equal(await reset.count(),0,"cancel must not accept a partial plan");
        await upload(empty,"empty.pdf");
        await click(scan);
        await qr.getByText("No QR page starts found.",{exact:true}).waitFor();
        assert.equal(await reset.count(),0,"empty QR search must not replace text detection");
        const run=await upload(marked,"marked.pdf");
        await click(scan);
        await reset.waitFor();
        await click(reset);
        await scan.waitFor();
        assert.equal(await reset.count(),0,"reset must restore text detection");
        await click(scan);
        await reset.waitFor();
        await click(run);
        const dl=p.getByRole("button",{name:"Download all (ZIP)",exact:true});
        await dl.waitFor({timeout:60000});
        const [download]=await Promise.all([p.waitForEvent("download",{timeout:60000}),click(dl)]);
        const chunks=[];
        for await (const data of await download.createReadStream())chunks.push(data);
        const zip=await JSZip.loadAsync(Buffer.concat(chunks),{checkCRC32:true});
        const parts=Object.values(zip.files).filter(entry=>!entry.dir);
        assert.equal(parts.length,3);
        const widths=[];
        for(const part of parts) {
          assert.match(part.name,/\.pdf$/i);
          const pdf=await PDFDocument.load(await part.async("uint8array"));
          widths.push(pdf.getPages().map(page=>page.getWidth()));
        }
        const expected=[[612,613],[614,615],[616]];
        assert.deepEqual(widths,expected,"Decoded ZIP pages: "+JSON.stringify(parts.map((part,i)=>[part.name,widths[i]]))+"; expected groups "+JSON.stringify(expected));
        return "Three decoded PDFs preserve all five page positions; cancel, empty and reset passed";
      } finally {await p.close();}
    });
  }
});
