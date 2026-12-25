// Run against exact candidate: node tests/qa/pdf-mix-named-destinations-native.mjs chromium webkit
// Unresolved/remote links are inert fixtures; no link is clicked or fetched.
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFHexString, PDFString, StandardFonts, degrees } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { suite, open } from "../e2e/kit.mjs";
const N=PDFName.of;
const configs=[{label:"A",count:4,base:300,legacy:false,view:["XYZ",17,32,1.25]},{label:"B",count:3,base:400,legacy:true,view:["FitH",100]},{label:"C",count:3,base:500,legacy:false,view:["Fit"]}];
const sizes=new Map();
async function fixture(q) {
 const {label,count,base,legacy,view}=q;
 const d=await PDFDocument.create(), font=await d.embedFont(StandardFonts.Helvetica);
 for(let j=0;j<count;j++){
  const p=d.addPage([base+j,700+j]);p.setRotation(degrees(j%2?90:0));
  p.drawText(label+(j+1),{x:20,y:40,font,size:12});
  sizes.set(label+(j+1),{view:[0,0,base+j,700+j],rotate:j%2?90:0});
 }
 const pages=d.getPages(),c=d.context,dest=[pages.at(-1).ref,N(view[0]),...view.slice(1)];
 // All three independent documents deliberately use the same destination name.
 if(legacy)d.catalog.set(N("Dests"),c.obj({same:dest}));
 else d.catalog.set(N("Names"),c.obj({Dests:c.obj({Names:[PDFString.of("same"),c.obj(dest)]})}));
 const name=legacy?N("same"):label==="C"?PDFHexString.fromText("same"):PDFString.of("same");
 const link=(page,rect,body)=>pages[page].node.addAnnot(c.register(c.obj({Type:"Annot",Subtype:"Link",Rect:rect,Border:[0,0,0],...body})));
 const rect=[10,20,80,50],extra=[90,20,160,50];
 link(0,rect,{Dest:name});link(1,rect,{A:{S:"GoTo",D:name}});link(2,rect,{Dest:[pages[0].ref,N("Fit")]});
 if(label==="A"){
  link(0,extra,{Dest:PDFString.of("missing")});
  link(1,extra,{A:{S:"URI",URI:PDFString.of("https://example.com/")}});
  link(2,extra,{A:{S:"GoToR",F:PDFString.of("other.pdf"),D:PDFString.of("same")}});
 }
 const root=c.nextRef(), bookmark=c.nextRef();
 c.assign(root,c.obj({Type:"Outlines",First:bookmark,Last:bookmark,Count:1}));
 c.assign(bookmark,c.obj({Title:PDFHexString.fromText(label+" named bookmark"),Parent:root,Dest:name}));
 d.catalog.set(N("Outlines"),root);
 return {name:label+".pdf",mimeType:"application/pdf",buffer:Buffer.from(await d.save())};
}
const files=await Promise.all(configs.map(fixture));
async function inspect(raw,fn){
 const task=getDocument({data:new Uint8Array(raw),verbosity:0,isEvalSupported:false}),d=await task.promise;
 try{return await fn(d);}finally{await task.destroy();}
}
const textOf=async p=>(await p.getTextContent()).items.map(x=>x.str).join(" ").trim();
const viewTail=d=>[d[1].name,...d.slice(2)];
const expectOrder=["A4","A3","B3","B2","B1","C1","A2","A1","C2","C3"];
const expectedLinks={A1:["A4",...configs[0].view],A2:["A4",...configs[0].view],A3:["A1","Fit"],B1:["B3",...configs[1].view],B2:["B3",...configs[1].view],B3:["B1","Fit"],C1:["C3",...configs[2].view],C2:["C3",...configs[2].view],C3:["C1","Fit"]};
const originalUrls={A2:"https://example.com/",A3:"other.pdf#same"};
for(const [i,f] of files.entries())await inspect(f.buffer,async d=>{
 const q=configs[i], named=await d.getDestination("same");assert(named);
 assert.equal(await d.getPageIndex(named[0]),q.count-1);assert.deepEqual(viewTail(named),q.view);
 const anns0=(await (await d.getPage(1)).getAnnotations()).filter(a=>a.subtype==="Link");
 const anns1=(await (await d.getPage(2)).getAnnotations()).filter(a=>a.subtype==="Link");
 assert.equal(anns0[0].dest,"same");assert.equal(anns1[0].dest,"same");
});
async function reveal(p,c) {
 const grab=p.locator('button[aria-controls="ws-opts"]');
 if(await grab.isVisible()){
  if(await grab.getAttribute("aria-expanded")!=="true")await grab.click();
  await p.locator('aside#ws-opts[data-sheet="open"]').waitFor({state:"attached"});
 }
 await c.waitFor({state:"visible"});
}
async function closeDrawer(p) {
 const grab=p.locator('button[aria-controls="ws-opts"][aria-expanded="true"]');
 if(await grab.isVisible()){await grab.click();await p.locator('aside#ws-opts[data-sheet="shut"]').waitFor({state:"attached"});}
}
async function download(p,action){
 await p.getByRole("button",{name:action,exact:true}).click();
 const control=p.getByRole("button",{name:/^download$/i}).first();await control.waitFor({timeout:60000});
 const [f]=await Promise.all([p.waitForEvent("download",{timeout:60000}),control.click()]);
 const chunks=[];for await(const x of await f.createReadStream())chunks.push(x);
 return {name:f.suggestedFilename(),bytes:Buffer.concat(chunks)};
}
async function audit(d,order,subset=false){
 assert.equal(d.numPages,order.length);
 const labels=await Promise.all(order.map(async (_,i)=>textOf(await d.getPage(i+1))));
 assert.deepEqual(labels,order);
 for(let i=0;i<labels.length;i++){
  const label=labels[i],p=await d.getPage(i+1),geometry=sizes.get(label);
  assert.deepEqual(p.view,geometry.view);assert.equal(p.rotate,geometry.rotate);
  const links=(await p.getAnnotations()).filter(a=>a.subtype==="Link"),map=[];
  const expected=expectedLinks[label];
  const shouldHaveLocal=!!expected&&(!subset||label==="A3");
  const expectedExtras=["A1","A2","A3"].includes(label)?1:0;
  assert.equal(links.length,(shouldHaveLocal?1:0)+expectedExtras,label+": exact count");
  for(const link of links){
   // PDF.js exposes PDF-space /Rect, independent of display rotation.
   assert.deepEqual(link.rect,link.rect[0]===90?[90,20,160,50]:[10,20,80,50]);
   if(link.dest==="missing"){assert.equal(label,"A1");assert.equal(await d.getDestination("missing"),null);map.push("missing");continue;}
   if(label in originalUrls && (link.url||link.unsafeUrl)){assert.equal(link.url||link.unsafeUrl,originalUrls[label]);map.push("external");continue;}
   assert(shouldHaveLocal&&Array.isArray(link.dest),label+": same-document name not converted to explicit destination");
   const target=labels[await d.getPageIndex(link.dest[0])];
   assert.deepEqual([target,...viewTail(link.dest)],expected,label+": exact destination/view");
   map.push("local");
  }
  assert.equal(map.filter(x=>x==="local").length,shouldHaveLocal?1:0);
  assert.equal(map.filter(x=>x!=="local").length,expectedExtras);
 }
 const outlines=await d.getOutline();
 if(subset)assert.equal(outlines,null);
 else {
  assert.deepEqual(outlines.map(x=>x.title),configs.map(q=>q.label+" named bookmark"));
  for(let i=0;i<outlines.length;i++){
   const q=configs[i],dest=outlines[i].dest;
   assert(Array.isArray(dest));assert.equal(labels[await d.getPageIndex(dest[0])],q.label+q.count);
   assert.deepEqual(viewTail(dest),q.view);
  }
 }
}
await suite(async({browser,test,name})=>{
 for(const width of [390,1280])for(const subset of [false,true])await test(`PDF named destinations ${subset?"subset":"mix"} ${width}px`,async()=>{
  const p=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390&&name!=="firefox"});
  try{
   await open(p,subset?"/en/extract-pages":"/en/alternate-mix-pdf");
   await p.locator(".dropzone input[type=file]").first().setInputFiles(subset?[files[0]]:files);
   if(subset){
    const thumbs=p.locator("main .page-swipe[aria-pressed]");await thumbs.nth(3).waitFor();
    for(const i of [0,1,2]){const t=thumbs.nth(i);if(await t.getAttribute("aria-pressed")!=="true")await t.click();assert.equal(await t.getAttribute("aria-pressed"),"true");}
    assert.equal(await thumbs.nth(3).getAttribute("aria-pressed"),"false");
   }else{
    await p.locator("main [data-files-heading]").waitFor();
    for(const f of files)await p.getByText(f.name,{exact:true}).first().waitFor({state:"visible"});
    const step=p.locator('main input[id$="-mixStep"]'),step2=p.locator('main input[id$="-mixStep2"]');
    await reveal(p,step);await step.fill("2");await step2.fill("3");
    assert.equal(await step.inputValue(),"2");assert.equal(await step2.inputValue(),"3");
    for(const key of ["mixReverseFirst","mixReverse"]){
     const label=p.locator('main label[for$="-'+key+'"]'),input=p.locator('main input[id$="-'+key+'"]');
     if(!await input.isChecked())await label.click();assert.equal(await input.isChecked(),true);
    }
    await closeDrawer(p);
   }
   const f=await download(p,subset?"Extract pages":"Mix PDFs");
   assert.equal(f.name,subset?"A-extracted.pdf":"A-mixed.pdf");
   await inspect(f.bytes,d=>audit(d,subset?["A1","A2","A3"]:expectOrder,subset));
   console.log("PDF_NAMED_DEST_RECEIPT",name,width,subset,f.name,f.bytes.length);
   return "Exact page order, geometry, intra-document destination/view, bookmark and non-local controls";
  }finally{await p.close();}
 });
});