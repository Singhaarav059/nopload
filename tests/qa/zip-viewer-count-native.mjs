// Mounted ZIP Viewer regression. Python creates a normal stored/deflated archive,
// then changes only the EOCD entry-count fields to model accidental metadata damage.
// QA_ZIP_VIEWER_BASELINE=1 asserts the old partial/misreported listing; omit for fix.
// BASE_URL=<exact preview> node tests/qa/zip-viewer-count-native.mjs chromium webkit
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {open,suite} from "../e2e/kit.mjs";
const baseline=process.env.QA_ZIP_VIEWER_BASELINE==="1";
const fixture=JSON.parse(execFileSync("python3",["-c",`
import io,zipfile,struct,json,base64
b=io.BytesIO()
with zipfile.ZipFile(b,'w') as z:
 z.writestr('a.txt',b'A',compress_type=zipfile.ZIP_STORED)
 z.writestr('b.txt',b'B'*80,compress_type=zipfile.ZIP_DEFLATED)
valid=b.getvalue()
end=len(valid)-22
assert valid[end:end+4]==b'PK\\x05\\x06'
assert struct.unpack_from('<HH',valid,end+8)==(2,2)
def damaged(n):
 out=bytearray(valid);struct.pack_into('<HH',out,end+8,n,n);return bytes(out)
cases={'valid':valid,'count_low':damaged(1),'count_high':damaged(3)}
for key,data in cases.items():
 # Independent decoder sees both intact entries, even if EOCD count is wrong.
 with zipfile.ZipFile(io.BytesIO(data)) as z:
  assert z.namelist()==['a.txt','b.txt'] and z.testzip() is None
  assert z.read('a.txt')==b'A' and z.read('b.txt')==b'B'*80
print(json.dumps({key:base64.b64encode(data).decode() for key,data in cases.items()}))
`],{encoding:"utf8"}));
await suite(async({browser,name:engine,test})=>{
 for(const width of [390,1280])for(const key of ["valid","count_low","count_high"])await test(width+" ZIP Viewer "+key,async()=>{
  const p=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390,locale:"en-US",acceptDownloads:true});
  p.setDefaultTimeout(24000);
  try{
   await open(p,"/en/zip-viewer");
   assert.equal(new URL(p.url()).pathname.replace(/\/$/,""),"/en/zip-viewer");
   const w=p.locator('[data-kit-tool="zip-viewer"]');
   await p.waitForFunction(()=>{
    const root=document.querySelector('[data-kit-tool="zip-viewer"]');
    const el=root?.querySelector('input[type=file]:not([webkitdirectory])');
    return el&&Object.keys(el).some(k=>k.startsWith("__reactProps"));
   });
   const input=w.locator('input[type=file]:not([webkitdirectory])');
   assert.equal(await input.count(),1);
   await input.setInputFiles({name:key+".zip",mimeType:"application/zip",buffer:Buffer.from(fixture[key],"base64")});
   const out=w.locator("section.kw-out");
   if(key==="valid"||baseline){
    const expected=key==="count_low"?["a.txt"]:["a.txt","b.txt"];
    const rows=out.locator("table tbody tr");
    await p.waitForFunction(names=>{
     const out=document.querySelector('[data-kit-tool="zip-viewer"] section.kw-out');
     if(!out||out.getAttribute("aria-busy")!=="false"||out.querySelector('[role=alert]'))return false;
     const got=[...out.querySelectorAll("table tbody tr")].map(tr=>tr.cells[0].textContent);
     return JSON.stringify(got)===JSON.stringify(names);
    },expected);
    assert.deepEqual(await rows.locator("td:first-child").allTextContents(),expected);
    assert.deepEqual(await rows.locator("td:last-child").allTextContents(),expected.length===1?["Stored"]:["Stored","Deflate"]);
    assert.equal(await out.locator("dt").filter({hasText:/^Files$/}).locator("xpath=following-sibling::dd").textContent(),String(expected.length));
    console.log("ZIP_VIEWER_LIST_RECEIPT",engine,width,key,expected.join(","));
   }else{
    await out.locator('[role="alert"]').filter({hasText:"broken central directory"}).waitFor({state:"visible"});
    await p.waitForFunction(()=>{
     const o=document.querySelector('[data-kit-tool="zip-viewer"] section.kw-out');
     return o?.getAttribute("aria-busy")==="false";
    });
    assert.equal(await out.locator("table,dl").count(),0,"no partial listing or statistics");
    assert.equal(await out.getByRole("button",{name:"CSV",exact:true}).count(),0,"no partial data export");
    console.log("ZIP_VIEWER_COUNT_REJECT",engine,width,key,"broken central directory; no listing, stats or CSV");
   }
  }finally{await p.close();}
 });
});
