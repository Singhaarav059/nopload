// QA_ICC_BASELINE=1 BASE_URL=<verified pinned origin> node tests/qa/exif-profile-native.mjs chromium webkit
// Candidate: omit QA_ICC_BASELINE. Requires Python Pillow with WebP/lcms; actual native ZIP downloads.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {open,suite} from "../e2e/kit.mjs";
const baseline=process.env.QA_ICC_BASELINE==="1";
const fixture=JSON.parse(execFileSync("python3",["-c","from PIL import Image,ImageCms,PngImagePlugin,TiffImagePlugin\nimport io,base64,json\nicc=ImageCms.ImageCmsProfile(ImageCms.createProfile(\"sRGB\")).tobytes()\ndef im(phase=0):\n a=Image.new(\"RGBA\",(9,7))\n a.putdata([((x*31+phase)%256,(y*43+phase*3)%256,(x*17+y*29+phase)%256,64+((x*17+y*13+phase)%192)) for y in range(7) for x in range(9)])\n return a\nexif=Image.Exif()\nexif[315]=\"Synthetic artist\"\nexif[306]=\"2024:02:29 10:11:12\"\nexif[270]=\"Synthetic caption\"\nexif[274]=1\nzero=TiffImagePlugin.IFDRational(0,1)\nexif[34853]={1:\"N\",2:(zero,zero,zero),3:\"E\",4:(zero,zero,zero)}\nxmp=b'<x:xmpmeta xmlns:x=\"adobe:ns:meta/\"><synthetic>test</synthetic></x:xmpmeta>'\nfixtures={}\nfor name,fmt,image,kw in [\n (\"photo.jpg\",\"JPEG\",im().convert(\"RGB\"),{\"quality\":95}),\n (\"alpha.png\",\"PNG\",im(),{\"pnginfo\":(lambda q:(q.add_text(\"Comment\",\"Synthetic PNG comment\"),q)[1])(PngImagePlugin.PngInfo())}),\n (\"alpha.webp\",\"WEBP\",im(),{\"lossless\":True,\"xmp\":xmp}),\n (\"animation.webp\",\"WEBP\",im(),{\"lossless\":True,\"save_all\":True,\"append_images\":[im(67)],\"duration\":[110,230],\"loop\":2,\"xmp\":xmp}),\n ]:\n b=io.BytesIO();image.save(b,format=fmt,icc_profile=icc,exif=exif,**kw)\n data=b.getvalue()\n with Image.open(io.BytesIO(data)) as dec:\n  assert dec.info.get(\"icc_profile\")==icc,(name,\"missing input ICC\")\n  assert dec.getexif().get(315)==\"Synthetic artist\",(name,\"missing EXIF\")\n  assert dec.getexif().get_ifd(34853)[1]==\"N\",(name,\"missing synthetic GPS\")\n fixtures[name]=base64.b64encode(data).decode()\nprint(json.dumps(fixtures))"],{encoding:"utf8"}));
const inputs=Object.entries(fixture).map(([name,data])=>({name,buffer:Buffer.from(data,"base64"),mimeType:name.endsWith(".jpg")?"image/jpeg":name.endsWith(".png")?"image/png":"image/webp"}));
const extract=path=>JSON.parse(execFileSync("python3",["-c",`import sys,zipfile,base64,json
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 print(json.dumps([[i.filename,base64.b64encode(z.read(i)).decode()] for i in z.infolist()]))`,path],{encoding:"utf8"}));
const options=[
 {id:"profile off",mode:"all",icc:false},
 {id:"profile keep default",mode:"all",icc:true},
 {id:"selective people with saved profile-off hidden",mode:"pick",icc:false},
 {id:"GPS only with saved profile-off hidden",mode:"gps",icc:false}
];
await suite(async({browser,name:engine,test})=>{
 for(const width of [390,1280])for(const q of (baseline?options.slice(0,1):options))await test(width+" EXIF "+q.id,async()=>{
  const page=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,isMobile:width===390,locale:"en-US",acceptDownloads:true});
  page.setDefaultTimeout(24000);
  try{
   await open(page,"/en/exif-remover");
   const w=page.locator('[data-kit-tool="exif-remover"]'),h=w.locator(".tk-grab");
   await page.waitForFunction(()=>{
    const root=document.querySelector('[data-kit-tool="exif-remover"]');
    return ["input[type=file]:not([webkitdirectory])","#opt-what"].every(s=>{const n=root?.querySelector(s);return n&&Object.keys(n).some(k=>k.startsWith("__reactProps"));});
   });
   if(await h.isVisible()&&await h.getAttribute("aria-expanded")!=="true"){await h.press("Enter");await w.locator('aside[data-sheet="open"]').waitFor();}
   const mode=w.locator("#opt-what");
   await mode.selectOption("all");assert.equal(await mode.inputValue(),"all");
   const icc=w.getByRole("checkbox",{name:"Keep the colour profile",exact:true});
   await icc.waitFor({state:"visible"});
   // Fresh context must default to preserving embedded profiles.
   assert.equal(await icc.isChecked(),true);
   if(!q.icc)await icc.press("Space");
   assert.equal(await icc.isChecked(),q.icc);
   if(q.mode!=="all"){
    await mode.selectOption(q.mode);assert.equal(await mode.inputValue(),q.mode);
    await icc.waitFor({state:"hidden"});
    if(q.mode==="pick"){
     for(const label of ["Location (GPS)","Camera, lens and serial numbers","Dates and times","Names, copyright, titles and comments","Editing software","Hidden preview thumbnail"]){
      const c=w.getByRole("checkbox",{name:label,exact:true});await c.waitFor({state:"visible"});
      const keep=label==="Names, copyright, titles and comments";
      if(await c.isChecked()!==keep)await c.press("Space");
      assert.equal(await c.isChecked(),keep);
     }
    }
   }
   if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true"){await h.press("Enter");await w.locator('aside[data-sheet="shut"]').waitFor();}
   // This is a live file tool; no explicit Run button.
   await w.locator("input[type=file]:not([webkitdirectory])").first().setInputFiles(inputs);
   const zip=w.locator("[data-gallery-zip]");
   await zip.waitFor({state:"visible"});assert.equal(await zip.isEnabled(),true);
   const [d]=await Promise.all([page.waitForEvent("download",{timeout:25000}),zip.press("Enter")]);
   assert.equal(await d.failure(),null);assert.equal(d.suggestedFilename(),"clean-photos.zip");
   const members=extract(await d.path()),expectedNames=Object.keys(fixture).map(name=>name.replace(/(\.\w+)$/,"-clean$1")).sort();
   assert.deepEqual(members.map(([name])=>name).sort(),expectedNames);
   const check={};
   for(const [name,data] of Object.entries(fixture)){
    const outname=name.replace(/(\.\w+)$/,"-clean$1"),output=members.find(([f])=>f===outname)[1];
    const keep=q.mode!=="all"||q.icc||(baseline&&!name.endsWith(".jpg"));
    check[name]={input:data,output,keep,mode:q.mode};
   }
   const receipts=execFileSync("python3",["-c","from PIL import Image,ImageSequence\nimport io,base64,struct,zlib,json,sys,hashlib\nj=json.loads(sys.stdin.read())\ndef chunks_png(d):\n assert d[:8]==b'\\x89PNG\\r\\n\\x1a\\n'\n p=8;out=[]\n while p<len(d):\n  n,tag=struct.unpack_from(\">I4s\",d,p);payload=d[p+8:p+8+n]\n  assert zlib.crc32(tag+payload)==struct.unpack_from(\">I\",d,p+8+n)[0]\n  out.append((tag,payload));p+=12+n\n assert p==len(d) and out[-1][0]==b'IEND'\n return out\ndef chunks_webp(d):\n assert d[:4]==b'RIFF' and d[8:12]==b'WEBP' and struct.unpack_from(\"<I\",d,4)[0]+8==len(d)\n p=12;out=[]\n while p<len(d):\n  tag,n=struct.unpack_from(\"<4sI\",d,p);payload=d[p+8:p+8+n]\n  assert len(payload)==n;out.append((tag,payload));p+=8+n+(n&1)\n assert p==len(d)\n return out\ndef jpeg_data(d):\n assert d[:2]==b'\\xff\\xd8'\n p=2;out=[]\n while p<len(d):\n  assert d[p]==255\n  kind=d[p+1]\n  if kind==0xda:return out,d[p:]\n  n=struct.unpack_from(\">H\",d,p+2)[0]\n  out.append((kind,d[p:p+2+n]));p+=2+n\n raise AssertionError(\"no JPEG image scan\")\ndef pick_image_chunks(chunks,tags):\n return [(tag,body) for tag,body in chunks if tag in tags]\nfor name,pair in j.items():\n a=base64.b64decode(pair['input']);b=base64.b64decode(pair['output']);want=pair['keep'];mode=pair['mode']\n with Image.open(io.BytesIO(a)) as old,Image.open(io.BytesIO(b)) as new:\n  old.load();new.load()\n  assert old.format==new.format and old.size==new.size and getattr(old,'n_frames',1)==getattr(new,'n_frames',1)\n  src=old.info.get('icc_profile');got=new.info.get('icc_profile')\n  assert bool(src),name\n  if want: assert got==src,(name,'profile retained exactly')\n  else: assert not got,(name,'unexpected profile retained')\n  if mode=='all': assert new.getexif().get(315) is None,(name,'author retained')\n  elif mode=='pick': assert new.getexif().get(315) is None and new.getexif().get(306)==\"2024:02:29 10:11:12\",(name,'selective metadata mismatch')\n  else: assert new.getexif().get(315)==\"Synthetic artist\",(name,'nonselected metadata removed')\n  assert old.getexif().get_ifd(34853)[1]==\"N\",(name,\"missing synthetic source GPS\")\n  if mode in (\"all\",\"gps\"): assert not new.getexif().get_ifd(34853),(name,\"GPS retained\")\n  else: assert new.getexif().get_ifd(34853)==old.getexif().get_ifd(34853),(name,\"nonselected GPS changed\")\n  # Decode every frame independently; compare raw decoded samples, not display colour-managed appearance.\n  for i in range(getattr(old,'n_frames',1)):\n   old.seek(i);new.seek(i)\n   assert old.convert('RGBA').tobytes()==new.convert('RGBA').tobytes(),(name,'changed decoded samples',i)\n   if getattr(old,'n_frames',1)>1: assert old.info.get('duration')==new.info.get('duration'),(name,'frame duration')\n  if getattr(old,'n_frames',1)>1: assert old.info.get('loop')==new.info.get('loop'),(name,'loop')\n  frame_count=getattr(old,'n_frames',1)\n if name.endswith('.png'):\n  p,q=chunks_png(a),chunks_png(b)\n  assert pick_image_chunks(p,{b'IHDR',b'IDAT',b'PLTE',b'tRNS',b'IEND'})==pick_image_chunks(q,{b'IHDR',b'IDAT',b'PLTE',b'tRNS',b'IEND'})\n  assert bool([1 for t,v in q if t==b'iCCP'])==want\n  if mode=='all': assert not any(t in {b'eXIf',b'tEXt',b'iTXt',b'zTXt',b'tIME'} for t,v in q)\n elif name.endswith('.webp'):\n  p,q=chunks_webp(a),chunks_webp(b)\n  assert pick_image_chunks(p,{b'VP8 ',b'VP8L',b'ALPH',b'ANIM',b'ANMF'})==pick_image_chunks(q,{b'VP8 ',b'VP8L',b'ALPH',b'ANIM',b'ANMF'})\n  oldflag=next(v[0] for t,v in p if t==b'VP8X')\n  flag=next(v[0] for t,v in q if t==b'VP8X')\n  assert bool(flag&0x20)==want,(name,'ICC flag')\n  assert (oldflag&0x12)==(flag&0x12),(name,'alpha/animation flags')\n  assert bool([1 for t,v in q if t==b'ICCP'])==want\n  if mode=='all': assert not any(t in {b'EXIF',b'XMP '} for t,v in q) and not flag&0x0c\n else:\n  p,ascan=jpeg_data(a);q,bscan=jpeg_data(b)\n  assert ascan==bscan,(name,'JPEG scan recompressed')\n  assert bool([1 for k,v in q if k==0xe2 and v[4:15]==b'ICC_PROFILE'])==want\n  if mode=='all': assert not any(k in {0xe1,0xed,0xfe} for k,v in q)\n print(name,mode,'ICC',len(got) if got else 0,'frames',frame_count,'sha256',hashlib.sha256(b).hexdigest())\n"],{input:JSON.stringify(check),encoding:"utf8"});
   console.log("EXIF_PROFILE_RECEIPT",engine,width,q.id,receipts.trim());
  }finally{await page.close();}
 });
});
