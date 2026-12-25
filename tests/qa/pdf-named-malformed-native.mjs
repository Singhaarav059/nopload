// Native malformed local named-destination regression; run exact candidate chromium/webkit.
// Syntactically valid PDFs with wrong-type optional destination metadata only; no external link clicked.
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFString, PDFDict, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { suite,open } from "../e2e/kit.mjs";
const N=PDFName.of;
async function fixture(label,shape){
 const d=await PDFDocument.create(),p=d.addPage([label==="A"?301:401,500]),q=d.addPage([label==="A"?302:402,501]),c=d.context,font=await d.embedFont(StandardFonts.Helvetica);
 p.drawText(label+"1",{x:20,y:40,font});q.drawText(label+"2",{x:20,y:40,font});
 const local=[q.ref,N("Fit")];let name=PDFString.of("same");
 if(shape==="bad names")d.catalog.set(N("Names"),c.obj({Dests:c.obj({Names:PDFString.of("malformed")})}));
 else if(shape==="bad legacy"){d.catalog.set(N("Dests"),PDFString.of("malformed"));name=N("same");}
 else d.catalog.set(N("Names"),c.obj({Dests:c.obj({Names:[PDFString.of("same"),c.obj(local)]})}));
 for(const [i,body] of [{Dest:name},{A:{S:"GoTo",D:name}},{Dest:local},{A:{S:"URI",URI:PDFString.of("https://example.com/")}}].entries())p.node.addAnnot(c.register(c.obj({Type:"Annot",Subtype:"Link",Rect:[10,20+i*20,80,35+i*20],Border:[0,0,0],...body})));
 const buffer=Buffer.from(await d.save());
 // Independently ensure the fixture is loadable and the specific wrong type is present.
 const pre=await PDFDocument.load(buffer);assert.equal(pre.getPageCount(),2);
 if(shape==="bad names")assert(pre.catalog.lookup(N("Names"),PDFDict).lookup(N("Dests"),PDFDict).lookup(N("Names")) instanceof PDFString);
 if(shape==="bad legacy")assert(pre.catalog.lookup(N("Dests")) instanceof PDFString);
 return {name:label+".pdf",mimeType:"application/pdf",buffer};
}
async function inspect(buffer){
 const loading=getDocument({data:new Uint8Array(buffer),verbosity:0,isEvalSupported:false}),d=await loading.promise;
 try {
  assert.equal(d.numPages,4);
  const expected=["A1","B1","A2","B2"],sizes=[[301,500],[401,500],[302,501],[402,501]];
  for(let i=0;i<4;i++){
   const p=await d.getPage(i+1);assert.equal((await p.getTextContent()).items.map(x=>x.str).join(" ").trim(),expected[i]);assert.deepEqual(p.view,[0,0,...sizes[i]]);
   const links=(await p.getAnnotations()).filter(a=>a.subtype==="Link");assert.equal(links.length,i<2?4:0);
   if(i>1)continue;
   for(let j=0;j<4;j++)assert.deepEqual(links[j].rect,[10,20+j*20,80,35+j*20]);
   if(i===0){assert.equal(links[0].dest,"same");assert.equal(links[1].dest,"same");assert.equal(await d.getDestination("same"),null);}
   else for(const link of links.slice(0,2)){assert(Array.isArray(link.dest));assert.equal(await d.getPageIndex(link.dest[0]),3);assert.equal(link.dest[1].name,"Fit");}
   assert.equal(await d.getPageIndex(links[2].dest[0]),i+2);assert.equal(links[2].dest[1].name,"Fit");
   assert.equal(links[3].url,"https://example.com/");
  }
 }finally{await loading.destroy();}
}
await suite(async({browser,test,name})=>{
 for(const width of [390,1280])for(const shape of ["bad names","bad legacy"])await test(`Malformed named destination ${shape} ${width}px`,async()=>{
  const files=await Promise.all([fixture("A",shape),fixture("B","valid")]);
  const p=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390&&name!=="firefox"});
  try {
   await open(p,"/en/alternate-mix-pdf");
   await p.locator(".dropzone input[type=file]").first().setInputFiles(files);
   await p.locator("main [data-files-heading]").waitFor();
   for(const f of files)await p.getByText(f.name,{exact:true}).first().waitFor({state:"visible"});
   // Explicitly validate the mounted default controls (step 1/1; neither reversed).
   const grab=p.locator('button[aria-controls="ws-opts"]');
   if(await grab.isVisible()){await grab.click();await p.locator('aside#ws-opts[data-sheet="open"]').waitFor({state:"attached"});}
   assert.equal(await p.locator('main input[id$="-mixStep"]').inputValue(),"1");
   assert.equal(await p.locator('main input[id$="-mixStep2"]').inputValue(),"1");
   for(const key of ["mixReverseFirst","mixReverse"])assert.equal(await p.locator('main input[id$="-'+key+'"]').isChecked(),false);
   if(await grab.isVisible()){await grab.click();await p.locator('aside#ws-opts[data-sheet="shut"]').waitFor({state:"attached"});}
   await p.getByRole("button",{name:"Mix PDFs",exact:true}).click();
   const dl=p.getByRole("button",{name:/^download$/i}).first();await dl.waitFor({timeout:60000});
   const [f]=await Promise.all([p.waitForEvent("download",{timeout:60000}),dl.click()]);
   const chunks=[];for await(const x of await f.createReadStream())chunks.push(x);
   const bytes=Buffer.concat(chunks);assert.equal(f.suggestedFilename(),"A-mixed.pdf");
   await inspect(bytes);console.log("PDF_NAMED_MALFORMED_RECEIPT",name,width,shape,bytes.length);
   return "All source pages retained; malformed names unresolved; valid local, direct and URI controls preserved";
  }finally{await p.close();}
 });
});