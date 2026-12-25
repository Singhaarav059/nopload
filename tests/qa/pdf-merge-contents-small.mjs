// Run against exact built candidate: node tests/qa/pdf-merge-contents-small.mjs chromium (then webkit).
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFHexString, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { suite, open } from "../e2e/kit.mjs";
const N=PDFName.of;
const longName="Café receipt "+"long title ".repeat(10).trim();
async function fixture(tiny) {
  const a=await PDFDocument.create(), b=await PDFDocument.create();
  const dims=tiny?[72,72]:[612,792];
  a.addPage(dims); // deliberately no text on first three pages, to keep default 11pt TOC body face
  a.addPage([110,150]); a.addPage([120,160]);
  const af=await a.embedFont(StandardFonts.Helvetica);
  for(let i=3;i<6;i++) a.addPage([300+i,400+i]).drawText("SOURCE A "+(i+1),{x:15,y:40,size:12,font:af});
  const bp=b.addPage([500,700]), bf=await b.embedFont(StandardFonts.Helvetica);
  bp.drawText("SOURCE B",{x:20,y:40,size:12,font:bf});
  const c=a.context, root=c.nextRef(), refs=a.getPages().map(()=>c.nextRef());
  c.assign(root,c.obj({Type:"Outlines",First:refs[0],Last:refs.at(-1),Count:refs.length}));
  refs.forEach((ref,i)=>c.assign(ref,c.obj({Title:PDFHexString.fromText("Café section "+(i+1)),Parent:root,Dest:[a.getPage(i).ref,N("Fit")],...(i?{Prev:refs[i-1]}:{}),...(i+1<refs.length?{Next:refs[i+1]}:{})})));
  a.catalog.set(N("Outlines"),root);
  return {dims, files:[{name:longName+".pdf",mimeType:"application/pdf",buffer:Buffer.from(await a.save())},{name:"Second document.pdf",mimeType:"application/pdf",buffer:Buffer.from(await b.save())}]};
}
async function reveal(p,c) {
 const grab=p.locator('button[aria-controls="ws-opts"]');
 if(await grab.isVisible()) {
  if(await grab.getAttribute("aria-expanded")!=="true") await grab.click();
  await p.locator('aside#ws-opts[data-sheet="open"]').waitFor({state:"attached"});
 }
 await c.waitFor({state:"visible"});
}
await suite(async({browser,test,name})=>{
 for(const width of [390,1280]) for(const tiny of (process.env.QA_TOC_NORMAL_ONLY==="1"?[false]:[true,false])) for(const bookmarks of [true,false]) await test(`Merge linked contents ${width}px ${tiny?"tiny":"normal"} ${bookmarks?"bookmarks":"names"}`,async()=>{
  const {dims,files}=await fixture(tiny);
  const p=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390&&name!=="firefox"});
  try{
   await open(p,"/en/merge-pdf");
   await p.locator(".dropzone input[type=file]").first().setInputFiles(files);
   // File intake is asynchronous; wait for the real workspace before opening options.
   await p.locator("main [data-files-heading]").waitFor();
   for(const f of files) await p.getByText(f.name,{exact:true}).first().waitFor({state:"visible"});
   const toggle=p.locator('main label[for$="-mergeContents"]').first();
   await reveal(p,toggle);await toggle.click();
   const input=p.locator('main input[id$="-mergeContents"]'); assert.equal(await input.count(),1);assert.equal(await input.isChecked(),true);
   let choice=p.locator('main select[id$="-mergeContentsFrom"]');
   if(await choice.count()){await choice.selectOption(bookmarks?"bookmarks":"names");assert.equal(await choice.inputValue(),bookmarks?"bookmarks":"names");}
   else { choice=p.locator('main label[id$="-mergeContentsFrom-label"] + [role=radiogroup] [data-choice="'+(bookmarks?"bookmarks":"names")+'"]');await reveal(p,choice);await choice.click();assert.equal(await choice.getAttribute("aria-checked"),"true");}
   const drawer=p.locator('button[aria-controls="ws-opts"][aria-expanded="true"]').first();
   if(await drawer.isVisible()){await drawer.click();await p.locator('aside#ws-opts[data-sheet="shut"]').waitFor({state:"attached"});}
   assert.equal(await input.isChecked(),true);
   await p.getByRole("button",{name:"Merge PDFs",exact:true}).click();
   const download=p.getByRole("button",{name:/^download$/i}).first();
   await download.waitFor({timeout:60000});
   const [f]=await Promise.all([p.waitForEvent("download",{timeout:60000}),download.click()]);
   const chunks=[];for await(const x of await f.createReadStream())chunks.push(x);
   const raw=Buffer.concat(chunks);
   assert.match(f.suggestedFilename(),/-merged\.pdf$/);
   // Independently reopen with PDF.js, not the production PDF-lib writer.
   const loading=getDocument({data:new Uint8Array(raw),verbosity:0,isEvalSupported:false});const d=await loading.promise;
   try {
    const c=tiny&&bookmarks?2:1;
    assert.equal(d.numPages,c+7);
    const entries=[];
    for(let k=1;k<=c;k++){
      const page=await d.getPage(k), expected=tiny?[260,260]:dims;
      assert.deepEqual(page.view,[0,0,...expected]);
      const text=(await page.getTextContent()).items;
      const all=text.map(x=>x.str).join(" ");
      if(k===1){assert.match(all,/Contents/);assert.match(all,/Café receipt/);}
      if(k===c)assert.match(all,/Second document/);
      if(bookmarks&&k===1)assert.match(all,/Café section 1/);
      for(const item of text.filter(x=>x.str.trim())) {
       const [, , , , x,y]=item.transform;
       assert(x>=0&&y>=0&&x+item.width<=expected[0]+1&&y+item.height<=expected[1]+1, "Text outside TOC page");
      }
      const links=(await page.getAnnotations()).filter(x=>x.subtype==="Link");
      for(const link of links){
       const [x1,y1,x2,y2]=link.rect;
       assert(x1>=0&&y1>=0&&x2<=expected[0]&&y2<=expected[1]&&x1<x2&&y1<y2);
       assert(Array.isArray(link.dest));
       const destination=await d.getPageIndex(link.dest[0]);
       entries.push(destination);
      }
      const nums=text.map(x=>x.str.trim()).filter(x=>/^\d+$/.test(x)).map(Number);
      assert.deepEqual(nums,entries.slice(-links.length).map(x=>x+1),"TOC printed numbers must agree with actual links");
    }
    const targets=bookmarks?[c,...Array.from({length:6},(_,i)=>c+i),c+6]:[c,c+6];
    assert.deepEqual(entries,targets);
    const sizes=[dims,[110,150],[120,160],...[3,4,5].map(i=>[300+i,400+i]),[500,700]];
    for(let i=0;i<7;i++){
      const page=await d.getPage(c+i+1);assert.deepEqual(page.view,[0,0,...sizes[i]]);
      const text=(await page.getTextContent()).items.map(x=>x.str).join(" ").trim();
      assert.equal(text,i<3?"":i===6?"SOURCE B":"SOURCE A "+(i+1));
    }
    console.log("MERGE_TOC_RECEIPT",name,width,tiny,bookmarks,c,entries,sizes);
    return "Generated TOC links, page numbers, geometry and source pages independently reopened";
   }finally{await loading.destroy();}
  }finally{await p.close();}
 });
});