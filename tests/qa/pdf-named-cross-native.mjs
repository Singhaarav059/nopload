// Named destination cross-tool witness: Merge all/ranges (bookmarks on/off) and Split fixed ranges/size.
// QA_NAMED_SOURCE_ONLY=1 runs same independent oracle on exact source loader, not mounted UI.
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFString, PDFHexString, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import JSZip from "jszip";
import { suite,open } from "../e2e/kit.mjs";
const N=PDFName.of, limit=30*1024;
const expected=new Map();
async function fixture(label,count,pictures){
 const doc=await PDFDocument.create(),ctx=doc.context,font=await doc.embedFont(StandardFonts.Helvetica);
 let seed=label.charCodeAt(0);const pages=[];
 for(let i=0;i<count;i++){
  const p=doc.addPage([400+i,600+i]);pages.push(p);p.drawText(label+(i+1),{x:40,y:560,size:14,font});
  if(pictures){const px=Uint8Array.from({length:64*64*3},()=>((seed=(Math.imul(seed,1103515245)+12345)|0)>>>16)&255);p.node.setXObject(N("Im1"),ctx.register(ctx.flateStream(px,{Type:"XObject",Subtype:"Image",Width:64,Height:64,ColorSpace:"DeviceRGB",BitsPerComponent:8})));p.node.addContentStream(ctx.register(ctx.stream("q 200 0 0 200 100 200 cm /Im1 Do Q")));}
 }
 const names=[];
 for(let i=0;i<count;i++){
  const p=pages[i],peer=(i%2===0&&i+1<count)?i+1:i%2?i-1:i;
  const labelId=label+(i+1);expected.set(labelId,{size:[0,0,400+i,600+i],target:label+(peer+1),last:label+count});
  names.push(PDFString.of("peer"+i),ctx.obj([pages[peer].ref,N("XYZ"),17+i,32,1.25]));
  const add=(k,body)=>p.node.addAnnot(ctx.register(ctx.obj({Type:"Annot",Subtype:"Link",Rect:[10,20+k*20,80,35+k*20],Border:[0,0,0],...body})));
  add(0,{Dest:PDFString.of("peer"+i)});add(1,{A:{S:"GoTo",D:PDFString.of("same")}});add(2,{Dest:[p.ref,N("Fit")]});
  if(i===0){add(3,{Dest:PDFString.of("missing")});add(4,{A:{S:"GoToR",F:PDFString.of("other.pdf"),D:PDFString.of("same")}});}
 }
 names.push(PDFString.of("same"),ctx.obj([pages.at(-1).ref,N("FitH"),100]));
 ctx.obj(names);doc.catalog.set(N("Names"),ctx.obj({Dests:ctx.obj({Names:names})}));
 const root=ctx.nextRef(),ref=ctx.nextRef();ctx.assign(root,ctx.obj({Type:"Outlines",First:ref,Last:ref,Count:1}));ctx.assign(ref,ctx.obj({Title:PDFHexString.fromText(label+" bookmark"),Parent:root,Dest:PDFString.of("same")}));doc.catalog.set(N("Outlines"),root);
 return {name:label+".pdf",mimeType:"application/pdf",buffer:Buffer.from(await doc.save())};
}
const mergeFiles=await Promise.all([fixture("A",4,false),fixture("B",3,false)]);
const splitFile=await fixture("S",6,true);
assert(splitFile.buffer.length>limit*2,"size fixture must exceed two caps");
async function inspect(bytes,fn){const task=getDocument({data:new Uint8Array(bytes),verbosity:0,isEvalSupported:false}),d=await task.promise;try{return await fn(d);}finally{await task.destroy();}}
async function audit(bytes,want,mergeBookmarks=null){
 return inspect(bytes,async d=>{
 const labels=[];for(let i=1;i<=d.numPages;i++)labels.push((await (await d.getPage(i)).getTextContent()).items.map(x=>x.str).join(" ").trim());
 if(want)assert.deepEqual(labels,want);
 for(let i=0;i<labels.length;i++){
  const label=labels[i],q=expected.get(label);assert(q);const p=await d.getPage(i+1);assert.deepEqual(p.view,q.size);
  const actual=(await p.getAnnotations()).filter(a=>a.subtype==="Link");
  const expectedKeys=[...(labels.includes(q.target)?[0]:[]),...(labels.includes(q.last)?[1]:[]),2,...(label.endsWith("1")?[3,4]:[])];
  const byRect=a=>(a.rect[1]-20)/20;
  assert.deepEqual(actual.map(byRect),expectedKeys,label+": exact retained link count/order");
  for(const a of actual){const k=byRect(a);assert.deepEqual(a.rect,[10,20+k*20,80,35+k*20]);if(k===3){assert.equal(a.dest,"missing");continue;}if(k===4){assert.equal(a.url||a.unsafeUrl,"other.pdf#same");continue;}
   assert(Array.isArray(a.dest));const target=labels[await d.getPageIndex(a.dest[0])];
   assert.equal(target,k===0?q.target:k===1?q.last:label);
   assert.deepEqual([a.dest[1].name,...a.dest.slice(2)],k===0?["XYZ",17+Number(label.slice(1))-1,32,1.25]:k===1?["FitH",100]:["Fit"]);
  }
 }
 const outline=await d.getOutline(),flat=[];
 async function walk(items){for(const x of items||[]){const dest=x.dest;assert(Array.isArray(dest));flat.push([x.title,labels[await d.getPageIndex(dest[0])]]);await walk(x.items);}}
 await walk(outline);
 const files=[...new Set(labels.map(x=>x[0]))],outlines=[];
 for(const f of files){const first=labels.find(x=>x.startsWith(f)),last=expected.get(first).last;if(mergeBookmarks===true)outlines.push([f,first]);if(labels.includes(last))outlines.push([f+" bookmark",last]);}
 // Split uses subset(), which intentionally only copies pages (no output outline); merge carries source outlines.
 assert.deepEqual(flat,mergeBookmarks===null?[]:outlines);
 return labels;
 });
}
const cases=[{kind:"merge",bookmarks:true,ranges:false},{kind:"merge",bookmarks:false,ranges:true},{kind:"split",size:false},{kind:"split",size:true}];
const mergeWant=q=>q.ranges?["A1","A2","A3","B1","B2","B3"]:["A1","A2","A3","A4","B1","B2","B3"];
async function auditParts(parts,q){
 assert(parts.length>=2);
 const seen=[];
 for(const [i,part] of parts.entries()){
  if(q.size)assert(part.bytes.length<=limit,part.name+" beyond cap");
  const actual=await audit(part.bytes,q.size?null:[["S1","S2"],["S3","S4"],["S5","S6"]][i]);
  seen.push(...actual);console.log("NAMED_SPLIT_PART",q.size,part.name,part.bytes.length,actual);
 }
 assert.deepEqual(seen,["S1","S2","S3","S4","S5","S6"]);assert.equal(q.size?parts.length>=3:parts.length===3,true);
}
if(process.env.QA_NAMED_SOURCE_ONLY==="1"){
 const {load}=await import("../lib/load.mjs"),{merge,split,buildFromPlan}=await load("organize");
 const file=f=>new File([f.buffer],f.name);
 for(let i=0;i<6;i++){const b=await buildFromPlan([file(splitFile)],[{file:0,page:i,rotate:0}],{extract:true});assert(b.size<limit);console.log("CAP_SINGLE",i+1,b.size);}
 console.log("CAP_INPUT",splitFile.buffer.length);
 for(const q of cases){
  if(q.kind==="merge"){const [out]=await merge(mergeFiles.map(file),{bookmarks:q.bookmarks,ranges:q.ranges?["1-3","all"]:[]});await audit(Buffer.from(await out.blob.arrayBuffer()),mergeWant(q),q.bookmarks);}
  else{const out=await split(file(splitFile),{splitMode:q.size?"size":"ranges",ranges:"1-2,3-4,5-6",every:1,maxSize:30,sizeUnit:"KB",mergeRanges:false,allowCompression:false});await auditParts(await Promise.all(out.map(async x=>({name:x.name,bytes:Buffer.from(await x.blob.arrayBuffer())}))),q);}
  console.log("NAMED_CROSS_SOURCE_PASS",q);
 }
}else{
 async function reveal(p,c){const grab=p.locator('button[aria-controls="ws-opts"]');if(await grab.isVisible()&&await grab.getAttribute("aria-expanded")!=="true"){await grab.click();await p.locator('aside#ws-opts[data-sheet="open"]').waitFor({state:"attached"});}await c.waitFor();}
 async function close(p){const grab=p.locator('button[aria-controls="ws-opts"][aria-expanded="true"]');if(await grab.isVisible()){await grab.click();await p.locator('aside#ws-opts[data-sheet="shut"]').waitFor({state:"attached"});}}
 await suite(async({browser,test,name})=>{
  for(const width of [390,1280])for(const q of cases)await test(`Named cross tool ${q.kind} ${JSON.stringify(q)} ${width}px`,async()=>{
   const p=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390&&name!=="firefox"});
   try{
    await open(p,q.kind==="merge"?"/en/merge-pdf":"/en/split-pdf");
    const files=q.kind==="merge"?mergeFiles:[splitFile];
    await p.locator(".dropzone input[type=file]").first().setInputFiles(files);
    await p.locator("main [data-files-heading]").waitFor();for(const f of files)await p.getByText(f.name,{exact:true}).first().waitFor({state:"visible"});
    if(q.kind==="merge"){
     const label=p.locator('main label[for$="-bookmarks"]'),input=p.locator('main input[id$="-bookmarks"]');await reveal(p,label);if(await input.isChecked()!==q.bookmarks)await label.click();assert.equal(await input.isChecked(),q.bookmarks);
     if(q.ranges){const f=p.locator('main textarea[id$="-mergePages"]');await f.fill("1-3\nall");assert.equal(await f.inputValue(),"1-3\nall");}
    }else{
     const mode=p.locator('main select[id$="-splitMode"]');await reveal(p,mode);await mode.selectOption(q.size?"size":"ranges");assert.equal(await mode.inputValue(),q.size?"size":"ranges");
     if(q.size){
      const f=p.locator('main input[id$="-maxSize"]');await f.fill("30");await f.press("Tab");assert.equal(await f.inputValue(),"30");
      const unit=p.locator('main label[id$="-sizeUnit-label"] + [role=radiogroup] [data-choice="KB"]');await unit.click();assert.equal(await unit.getAttribute("aria-checked"),"true");
      assert.equal(await p.locator('main input[id$="-allowCompression"]').isChecked(),false);
     }else{const f=p.locator('main input[id$="-ranges"]');await f.waitFor();await f.fill("1-2,3-4,5-6");assert.equal(await f.inputValue(),"1-2,3-4,5-6");}
    }
    await close(p);await p.getByRole("button",{name:q.kind==="merge"?"Merge PDFs":"Split PDF",exact:true}).click();
    const dl=p.getByRole("button",{name:q.kind==="merge"?/^download$/i:/download all/i}).first();await dl.waitFor({timeout:60000});
    const [f]=await Promise.all([p.waitForEvent("download",{timeout:60000}),dl.click()]);const chunks=[];for await(const x of await f.createReadStream())chunks.push(x);const bytes=Buffer.concat(chunks);
    if(q.kind==="merge"){assert.equal(f.suggestedFilename(),"A-merged.pdf");await audit(bytes,mergeWant(q),q.bookmarks);}
    else{assert.match(f.suggestedFilename(),/\.zip$/);const zip=await JSZip.loadAsync(bytes,{checkCRC32:true});const files=Object.values(zip.files).filter(x=>!x.dir);const parts=await Promise.all(files.map(async x=>({name:x.name,bytes:Buffer.from(await x.async("uint8array"))})));await auditParts(parts,q);}
    console.log("NAMED_CROSS_NATIVE_PASS",name,width,q,bytes.length);
   }finally{await p.close();}
  });
 });
}