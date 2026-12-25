// Native pageboard duplicate-self named/explicit action regression (separate from mix/subset).
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFString, PDFDict, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { suite,open } from "../e2e/kit.mjs";
const N=PDFName.of;
const src=await PDFDocument.create(),page=src.addPage([300,400]),ctx=src.context,font=await src.embedFont(StandardFonts.Helvetica);
page.drawText("SOURCE",{x:25,y:350,font});
src.catalog.set(N("Names"),ctx.obj({Dests:ctx.obj({Names:[PDFString.of("self"),ctx.obj([page.ref,N("Fit")])]})}));
const namedAct=ctx.register(ctx.obj({S:"GoTo",D:PDFString.of("self"),Next:ctx.obj({S:"URI",URI:PDFString.of("https://example.com/")})}));
const directAct=ctx.register(ctx.obj({S:"GoTo",D:[page.ref,N("Fit")]}));
for(const [k,body] of [{A:namedAct},{Dest:PDFString.of("self")},{A:directAct},{Dest:[page.ref,N("Fit")]}].entries())page.node.addAnnot(ctx.register(ctx.obj({Type:"Annot",Subtype:"Link",Rect:[10,20+k*20,80,35+k*20],Border:[0,0,0],...body})));
const button=src.getForm().createButton("same-action-button");button.addToPage("Open",page,{x:170,y:20,width:70,height:25});
button.acroField.getWidgets()[0].dict.set(N("A"),namedAct);
const file={name:"duplicate.pdf",mimeType:"application/pdf",buffer:Buffer.from(await src.save())};
async function inspect(buffer){
 const loading=getDocument({data:new Uint8Array(buffer),verbosity:0,isEvalSupported:false}),d=await loading.promise;
 try {
  assert.equal(d.numPages,2);
  for(let i=0;i<2;i++){
   const p=await d.getPage(i+1);assert.deepEqual(p.view,[0,0,300,400]);assert.equal(p.rotate,i?90:0);
   assert.equal((await p.getTextContent()).items.map(x=>x.str).join(" ").trim(),"SOURCE");
   const links=(await p.getAnnotations()).filter(a=>a.subtype==="Link");assert.equal(links.length,4);
   const targets=[];
   for(let k=0;k<4;k++){const a=links[k];assert.deepEqual(a.rect,[10,20+k*20,80,35+k*20]);assert(Array.isArray(a.dest));assert.equal(a.dest[1].name,"Fit");targets.push(await d.getPageIndex(a.dest[0]));}
   assert.deepEqual(targets,i?[1,1,0,1]:[0,0,0,0]); // explicit indirect action keeps pre-existing first-copy behavior
  }
 }finally{await loading.destroy();}
 // Supplemental structural check of action entries not surfaced by PDF.js.
 const doc=await PDFDocument.load(buffer);
 for(let i=0;i<2;i++){
  const annots=doc.getPage(i).node.Annots().asArray().map(r=>doc.context.lookup(r,PDFDict));
  const links=annots.filter(a=>a.get(N("Subtype"))===N("Link")),widgets=annots.filter(a=>a.get(N("Subtype"))===N("Widget"));
  const act=links[0].lookup(N("A"),PDFDict);
  assert.equal(act.lookup(N("Next"),PDFDict).lookup(N("URI"),PDFString).decodeText(),"https://example.com/");
  assert.equal(widgets.length,1);assert.equal(widgets[0].lookup(N("A"),PDFDict).lookup(N("D"),PDFString).decodeText(),"self");
 }
}
await suite(async({browser,test,name})=>{
 for(const width of [390,1280])await test(`Organize duplicate named self links ${width}px`,async()=>{
  const p=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390&&name!=="firefox"});
  try{
   await open(p,"/en/organize-pdf");await p.locator(".dropzone input[type=file]").first().setInputFiles(file);
   const cards=p.locator("main ul li").filter({has:p.locator("button.page-swipe")});
   await cards.first().waitFor();
   await p.waitForFunction(()=>{const x=document.querySelector("main button.page-swipe img");return x&&x.naturalWidth>0;});
   assert.equal(await cards.count(),1);
   if(width>640)await cards.first().hover();
   await cards.first().getByRole("button",{name:"Duplicate",exact:true}).click();
   await cards.nth(1).waitFor();assert.equal(await cards.count(),2);
   if(width>640)await cards.nth(1).hover();
   await cards.nth(1).getByRole("button",{name:"Rotate right",exact:true}).click();
   await p.getByRole("button",{name:"Save PDF",exact:true}).click();
   const dl=p.getByRole("button",{name:/^download$/i}).first();await dl.waitFor({timeout:60000});
   const [f]=await Promise.all([p.waitForEvent("download",{timeout:60000}),dl.click()]);
   const chunks=[];for await(const x of await f.createReadStream())chunks.push(x);
   const bytes=Buffer.concat(chunks);assert.equal(f.suggestedFilename(),"duplicate-organised.pdf");
   await inspect(bytes);console.log("PDF_NAMED_DUPLICATE_RECEIPT",name,width,bytes.length);
   return "Two actual pages; correct named per-copy self destinations; direct controls and shared widget action unchanged";
  }finally{await p.close();}
 });
});