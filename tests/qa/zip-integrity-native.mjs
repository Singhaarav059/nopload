// QA_ZIP_BASELINE=1 BASE_URL=<pinned base> node tests/qa/zip-integrity-native.mjs chromium webkit
// Candidate omit QA_ZIP_BASELINE. Python generates/refolds independent ZIP fixtures and checks actual browser downloads.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {open,suite} from "../e2e/kit.mjs";
const baseline=process.env.QA_ZIP_BASELINE==="1";
const fixture=JSON.parse(execFileSync("python3",["-c","import zipfile,io,struct,base64,json\ndef make():\n b=io.BytesIO()\n with zipfile.ZipFile(b,'w') as z:\n  z.writestr('good.txt',b'first good content',compress_type=zipfile.ZIP_STORED)\n  z.writestr('raw.bin',b'plain bytes\\x00\\xff',compress_type=zipfile.ZIP_STORED)\n  z.writestr('café.txt',b'cafe\\n'*200,compress_type=zipfile.ZIP_DEFLATED)\n  z.writestr('empty.bin',b'',compress_type=zipfile.ZIP_STORED)\n  z.writestr('empty.txt',b'',compress_type=zipfile.ZIP_DEFLATED)\n return b.getvalue()\norig=make()\n# Python oracle creates a valid archive, then models ordinary accidental data or metadata corruption on copied bytes.\nwith zipfile.ZipFile(io.BytesIO(orig)) as z:\n entries=z.infolist(); assert z.testzip() is None; stored=z.getinfo('raw.bin')\n dataoff=stored.header_offset+30+len(stored.filename.encode()) # plain filename, no extra fields\n expected={i.filename:base64.b64encode(z.read(i)).decode() for i in entries}\ncdstart=struct.unpack_from('<I',orig,len(orig)-6)[0]\ncentral={}\np=cdstart\nfor i in entries:\n assert orig[p:p+4]==b'PK\\x01\\x02'\n central[i.filename]=p\n nl,el,cl=struct.unpack_from('<HHH',orig,p+28)\n p+=46+nl+el+cl\ndef change(offset,x):\n b=bytearray(orig);b[offset]^=x;return bytes(b)\ndef count_change(n):\n b=bytearray(orig);struct.pack_into('<HH',b,len(b)-14,n,n);return bytes(b)\ncases={'count_low':count_change(len(entries)-1),'count_high':count_change(len(entries)+1),'valid':orig,'stored_byte':change(dataoff+2,1),'stored_crc':change(central['raw.bin']+16,1),'deflated_crc':change(central['café.txt']+16,1),'stored_size':change(central['raw.bin']+24,1),'deflated_size':change(central['café.txt']+24,1)}\nchecks={}\nfor key,value in cases.items():\n try:\n  with zipfile.ZipFile(io.BytesIO(value)) as z:\n   checks[key]=z.testzip()\n except (zipfile.BadZipFile, EOFError) as e: checks[key]=str(e)\nprint(json.dumps({'fixture':{k:base64.b64encode(v).decode() for k,v in cases.items()},'expected':expected,'oracle':checks}))\n"],{encoding:"utf8"}));
const expected=Object.fromEntries(Object.entries(fixture.expected).map(([key,b64])=>[key,Buffer.from(b64,"base64")]));
assert.equal(fixture.oracle.valid,null);
assert.equal(fixture.oracle.stored_byte,"raw.bin");
assert.equal(fixture.oracle.stored_crc,"raw.bin");
assert.equal(fixture.oracle.deflated_crc,"café.txt");
const unpack=path=>Object.fromEntries(JSON.parse(execFileSync("python3",["-c",`import sys,zipfile,json,base64
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 print(json.dumps([[i.filename,base64.b64encode(z.read(i)).decode("ascii")] for i in z.infolist()]))`,path],{encoding:"utf8"})).map(([key,b64])=>[key,Buffer.from(b64,"base64")]));
const damaged={
 stored_byte:"CRC-32 mismatch for raw.bin",
 stored_crc:"CRC-32 mismatch for raw.bin",
 deflated_crc:"CRC-32 mismatch for café.txt",
 stored_size:"unpacked size mismatch for raw.bin",
 deflated_size:"unpacked size mismatch for café.txt"
};
await suite(async({browser,name:engine,test})=>{
 for(const width of [390,1280])await test(width+" ZIP integrity and filtering",async()=>{
  const p=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390,locale:"en-US",acceptDownloads:true});
  p.setDefaultTimeout(24000);
  try{
   const run=async (key,filter="")=>{
    await open(p,"/en/zip-extractor");
    const w=p.locator('[data-kit-tool="zip-extractor"]'), h=w.locator(".tk-grab");
    await p.waitForFunction(()=>{
     const w=document.querySelector('[data-kit-tool="zip-extractor"]');
     return ["input[type=file]:not([webkitdirectory])","#opt-only"].every(s=>{const n=w?.querySelector(s);return n&&Object.keys(n).some(k=>k.startsWith("__reactProps"));});
    });
    if(await h.isVisible()&&await h.getAttribute("aria-expanded")!=="true"){await h.press("Enter");await w.locator('aside[data-sheet="open"]').waitFor();}
    await w.locator("#opt-only").fill(filter);
    assert.equal(await w.locator("#opt-only").inputValue(),filter);
    if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true"){await h.press("Enter");await w.locator('aside[data-sheet="shut"]').waitFor();}
    const keys=Array.isArray(key)?key:[key];
    await w.locator("input[type=file]:not([webkitdirectory])").first().setInputFiles(keys.map(k=>({name:k+".zip",mimeType:"application/zip",buffer:Buffer.from(fixture.fixture[k],"base64")})));
    // Extract ZIP is live (no Run button); wait for actual outputs or error below.
    return w;
   };

   const save=async(button,filename)=>{
    await button.waitFor({state:"visible"});assert.equal(await button.isEnabled(),true);
    const [d]=await Promise.all([p.waitForEvent("download",{timeout:25000}),button.press("Enter")]);
    assert.equal(await d.failure(),null);assert.equal(d.suggestedFilename(),filename);return d;
   };
   const archive=async(key,filter,want)=>{
    const w=await run(key,filter);
    const d=await save(w.locator("[data-gallery-zip]"),"files.zip");
    const got=unpack(await d.path());assert.deepEqual(got,want);
    console.log("ZIP_RECEIPT",engine,width,key,filter,Object.keys(got).join(","));
   };
   const single=async(key,filter)=>{
    const w=await run(key,filter);
    const d=await save(w.getByRole("button",{name:"Download "+filter,exact:true}),filter);
    assert.deepEqual(await readFile(await d.path()),expected[filter]);
    console.log("ZIP_FILTER_RECEIPT",engine,width,key,filter);
   };
   await archive("valid","",expected);
   if(baseline){
    await archive("count_low","",Object.fromEntries(Object.entries(expected).slice(0,-1)));
    await archive("count_high","",expected);
    for(const key of Object.keys(damaged)){
     const raw=Buffer.from(expected["raw.bin"]);if(key==="stored_byte")raw[2]^=1;
     await archive(key,"",{...expected,"raw.bin":raw});
    }
   }else{
    for(const key of ["count_low","count_high"]){
     for(const filter of ["","good.txt"]){
      const w=await run(key,filter);
      await w.locator(".kw-out [role=alert]").filter({hasText:"broken central directory"}).waitFor({state:"visible"});
      assert.equal(await w.locator(".kw-out").getByRole("button",{name:/^Download /}).count(),0);
      assert.equal(await w.locator("[data-gallery-zip]").count(),0);
      console.log("ZIP_DIRECTORY_REJECT",engine,width,key,filter);
     }
    }
    await archive("valid","*.txt",Object.fromEntries(Object.entries(expected).filter(([name])=>name.endsWith(".txt"))));
    await archive("valid","*.bin",Object.fromEntries(Object.entries(expected).filter(([name])=>name.endsWith(".bin"))));
    await single("valid","café.txt");
    for(const [key,message] of Object.entries(damaged)){
     const w=await run(key);
     await w.locator(".kw-out [role=alert]").filter({hasText:message}).waitFor({state:"visible"});
     assert.equal(await w.locator(".kw-out").getByRole("button",{name:/^Download /}).count(),0);
     assert.equal(await w.locator("[data-gallery-zip]").count(),0);
     console.log("ZIP_REJECT",engine,width,key,message);
     // Filter intentionally excludes damaged entry; every selected entry still verified.
     await single(key,"good.txt");
    }
    const mixed=await run(["valid","stored_byte"]);
    await mixed.locator('[data-tray-item="valid.zip"] [data-tray-status="done"]').waitFor();
    const failure=mixed.locator('[data-tray-item="stored_byte.zip"] [data-tray-status="failed"]');
    await failure.filter({hasText:damaged.stored_byte}).waitFor();
    const batch=await save(mixed.locator("[data-gallery-zip]"),"zip-extractor.zip");
    assert.deepEqual(unpack(await batch.path()),expected,"batch retains only valid archive outputs, corrupt file identified");
    console.log("ZIP_BATCH_RECEIPT",engine,width,"valid saved, corrupt identified");
   }
  }finally{await p.close();}
 });
});
