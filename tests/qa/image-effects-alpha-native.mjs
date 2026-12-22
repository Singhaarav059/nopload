// Focused real native downloads for three alpha-sensitive image effects.
// BASE_URL=<immutable baseline> QA_EXPECT_ALPHA_BASELINE=1 node tests/qa/image-effects-alpha-native.mjs chromium
// node tests/qa/image-effects-alpha-native.mjs chromium webkit
import assert from "node:assert/strict";
import sharp from "sharp";
import { readFile } from "node:fs/promises";
import { open, suite } from "../e2e/kit.mjs";

const W = 96, H = 84, baseline = process.env.QA_EXPECT_ALPHA_BASELINE === "1";
const face = [80,120,160,255], partial = [64,128,192,128], clear = [0,0,0,0], blue = [14,165,233];
const raw = Buffer.alloc(W*H*4);
for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const hole=x>=38&&x<58&&y>=32&&y<52;
  raw.set(hole||(x<6&&y<6)?clear:x>=10&&x<30&&y>=14&&y<30?partial:face,(y*W+x)*4);
}
const fixture = await sharp(raw,{raw:{width:W,height:H,channels:4}}).png().toBuffer();
async function decode(bytes,w=W,h=H){
  const image=sharp(bytes); const meta=await image.metadata();
  assert.equal(meta.format,"png");
  const {data,info}=await image.ensureAlpha().raw().toBuffer({resolveWithObject:true});
  assert.deepEqual([info.width,info.height,info.channels],[w,h,4]);
  return {data,at:(x,y)=>Array.from(data.subarray((y*w+x)*4,(y*w+x)*4+4))};
}
const input=await decode(fixture);
assert.deepEqual(input.data,raw,"fixture itself must have original RGBA bytes");
const near=(a,b,tol=2)=>assert(a.length===b.length&&a.every((v,i)=>Math.abs(v-b[i])<=tol),"expected "+b+" got "+a);
function alphaMatches(got){
  for(let i=3;i<raw.length;i+=4) assert.equal(got.data[i],raw[i],"alpha at pixel "+((i-3)/4));
}
const ratio=(rgb)=>rgb.map(x=>x/255), lum=c=>.3*c[0]+.59*c[1]+.11*c[2];
function blend(back,src,mode,strength){
  const b=ratio(back),s=ratio(src);let result;
  if(mode==="overlay")result=b.map((v,i)=>v<=.5?2*v*s[i]:1-2*(1-v)*(1-s[i]));
  else{
    const d=lum(b)-lum(s);result=s.map(v=>v+d);
    const l=lum(result),n=Math.min(...result),x=Math.max(...result);
    if(n<0)result=result.map(v=>l+(v-l)*l/(l-n));
    if(x>1)result=result.map(v=>l+(v-l)*(1-l)/(x-l));
  }
  return b.map((v,i)=>255*(v*(1-strength)+result[i]*strength));
}
function tintCheck(mode,amt){
  return async bytes=>{
    const got=await decode(bytes);
    // On opaque source, old and corrected blend should both retain visible color semantics.
    near(got.at(70,40),[...blend(face.slice(0,3),blue,mode,amt),255],4);
    if(baseline&&amt>0){
      const transparent=got.at(48,42)[3],half=got.at(18,22)[3];
      assert(Math.abs(transparent-Math.round(255*amt))<=1,"unexpected old empty alpha "+transparent);
      assert(Math.abs(half-Math.round(255*amt+128*(1-amt)))<=1,"unexpected old partial alpha "+half);
      return "baseline native tint changed clear alpha 0→"+transparent+" and half alpha 128→"+half;
    }
    alphaMatches(got);
    near(got.at(18,22),[...blend(partial.slice(0,3),blue,mode,amt),128],5);
    return "all original alpha bytes exact; opaque and half-alpha colors follow blend";
  };
}
const vignetteCheck=(amt,white)=>async bytes=>{
  const got=await decode(bytes);
  if(amt===0){
    alphaMatches(got);
    near(got.at(95,42),face,0);near(got.at(18,22),partial,2);
    return "zero strength retains exact alpha and source colors";
  }
  near(got.at(35,42),face,2); // inside first gradient radius; point not in the clear hole
  const edge=got.at(95,42),corner=got.at(0,0);
  if(white)assert(edge.slice(0,3).every((v,i)=>v>face[i]+30),"light vignette must brighten edge "+edge);
  else assert(edge.slice(0,3).every((v,i)=>v<face[i]-8),"dark vignette must darken edge "+edge);
  if(baseline){
    assert(corner[3]>0,"old vignette did not tint transparent corner");
    return "baseline native vignette populated clear corner alpha "+corner[3];
  }
  alphaMatches(got);
  return "gradient changes edge color, center preserved; every alpha byte exact";
};
function shadowCheck(op,blur,r,y=15){
  return async bytes=>{
    const m=Math.ceil(blur*1.5+Math.abs(y)), got=await decode(bytes,W+2*m,H+2*m);
    const at=(x,z)=>got.at(x+m,z+m);
    if(r>0)assert.equal(at(W-1,0)[3],0,"rounded upper-right corner should remain clear");
    near(at(70,40),face,0);
    if(baseline&&r>0){
      assert.equal(at(48,42)[3],255,"baseline rounded shadow no longer opaque?");
      near(at(48,42),[255,255,255,255],0);
      assert.equal(at(18,22)[3],255,"baseline partial pixel should be made opaque");
      return "baseline native white silhouette filled hole and half-alpha pixels";
    }
    if(op===0){
      assert.equal(at(48,42)[3],0);
      near(at(18,22),partial,2);
      const data=got.data,w=W+2*m,h=H+2*m;
      for(let z=0;z<h;z++)for(let x=0;x<w;x++)if(x<m||x>=m+W||z<m||z>=m+H)
        assert.equal(data[(z*w+x)*4+3],0,"zero-opacity shadow must have no paint outside the image");
      return "zero shadow opacity; hole, half-alpha and fully clear padding retained";
    }
    // With no blur and positive vertical offset, black shadow is provably present
    // underneath the source and in the center hole (its source position y-15 is opaque).
    const expected=Math.round(op*255);
    near(at(70,H+5),[0,0,0,expected],1);
    near(at(48,42),[0,0,0,expected],1);
    assert(at(18,22)[3]<255,"shadow should not make the half-alpha strip opaque");
    return "actual black shadow follows clipped source alpha, no white fill";
  };
}
const flattenCheck=async bytes=>{
  const got=await decode(bytes); for(let i=3;i<got.data.length;i+=4)assert.equal(got.data[i],255);
  near(got.at(48,42),[255,255,255,255],0);
  near(got.at(18,22),partial.slice(0,3).map(x=>Math.round((x*128+255*127)/255)).concat(255),2);
  near(got.at(70,40),face,0);return "intentional flattening still fills all transparency";
};
const cases=[
 {slug:"tint-image",label:"color mode 40%",opts:{mode:"color",amt:"0.4",c:"#0ea5e9"},check:tintCheck("color",.4)},
 {slug:"tint-image",label:"overlay mode 100%",opts:{mode:"overlay",amt:"1",c:"#0ea5e9"},check:tintCheck("overlay",1)},
 {slug:"tint-image",label:"zero tint",opts:{mode:"overlay",amt:"0",c:"#0ea5e9"},check:tintCheck("overlay",0)},
 {slug:"vignette-image",label:"dark edges 50%",opts:{amt:"0.5",c:"#000000"},check:vignetteCheck(.5,false)},
 {slug:"vignette-image",label:"light edges 100%",opts:{amt:"1",c:"#ffffff"},check:vignetteCheck(1,true)},
 {slug:"vignette-image",label:"zero vignette",opts:{amt:"0",c:"#000000"},check:vignetteCheck(0,false)},
 {slug:"image-shadow",label:"square zero-opacity shadow",opts:{op:"0",blur:"30",x:"0",y:"15",r:"0",c:"#000000"},check:shadowCheck(0,30,0)},
 {slug:"image-shadow",label:"rounded zero-opacity shadow",opts:{op:"0",blur:"30",x:"0",y:"15",r:"18",c:"#000000"},check:shadowCheck(0,30,18)},
 {slug:"image-shadow",label:"rounded offset shadow",opts:{op:"0.35",blur:"0",x:"0",y:"15",r:"18",c:"#000000"},check:shadowCheck(.35,0,18)},
 {slug:"flatten-transparency",label:"intentional white background",opts:{c:"#ffffff"},check:flattenCheck},
];
async function setOption(q,v){
  const type=await q.evaluate(el=>el.tagName==="SELECT"?"select":el.type);
  if(type==="select")await q.selectOption(v);
  else if(type==="range"){
    const start=Number(await q.inputValue()), to=Number(v);
    if(start!==to){
      const min=Number(await q.getAttribute("min")),max=Number(await q.getAttribute("max"));
      const step=Number(await q.getAttribute("step")||1);
      if(to===min)await q.press("Home");
      else if(to===max)await q.press("End");
      else {
        const count=Math.round(Math.abs(to-start)/step), key=to>start?"ArrowRight":"ArrowLeft";
        for(let i=0;i<count;i++)await q.press(key);
      }
    }
    assert.equal(Number(await q.inputValue()),to);
    return;
  }else await q.fill(v);
  assert.equal(await q.inputValue(),v);
}
await suite(async({browser,test})=>{
 for(const width of [390,1280])for(const c of cases)await test(width+" "+c.slug+" "+c.label,async()=>{
  const page=await browser.newPage({viewport:{width,height:850},acceptDownloads:true,hasTouch:width===390,isMobile:width===390});
  let phase="open "+c.slug;
  try{
    await open(page,"/en/"+c.slug,{waitUntil:"domcontentloaded",timeout:30000});
    const ws=page.locator('[data-kit-tool="'+c.slug+'"]'),handle=ws.locator(".tk-grab");
    await ws.waitFor();
    await page.waitForFunction(([slug,key])=>{const el=document.querySelector('[data-kit-tool="'+slug+'"] #opt-'+key);return el&&Object.keys(el).some(k=>k.startsWith("__reactProps"));},[c.slug,Object.keys(c.opts)[0]],{timeout:30000});
    phase="settings";
    if(await handle.isVisible()&&await handle.getAttribute("aria-expanded")!=="true"){await handle.tap();await ws.locator('aside[data-sheet="open"]').waitFor();}
    for(const [key,value] of Object.entries(c.opts))await setOption(ws.locator("#opt-"+key),value);
    const format=ws.locator("#opt-fmt");
    if(await format.count())await setOption(format,"png");
    if(await handle.isVisible()&&await handle.getAttribute("aria-expanded")==="true")await handle.tap();
    phase="upload";
    await ws.locator('[data-tray] input[type=file]:not([webkitdirectory])').first().setInputFiles({name:"alpha-fixture.png",mimeType:"image/png",buffer:fixture});
    phase="download";
    const download=ws.locator("section.kw-out").getByRole("button",{name:"Download",exact:true});
    await download.waitFor({timeout:30000});
    // If mobile settings opened after upload, close only when it is visibly open.
    if(await handle.isVisible()&&await handle.getAttribute("aria-expanded")==="true")await handle.tap();
    const [file]=await Promise.all([page.waitForEvent("download",{timeout:30000}),width===390?download.tap():download.click()]);
    assert(/\.png$/i.test(file.suggestedFilename()),"unexpected filename "+file.suggestedFilename());
    for(const [key,value] of Object.entries(c.opts)){
      const q=ws.locator("#opt-"+key), actual=await q.inputValue();
      if(await q.getAttribute("type")==="range")assert.equal(Number(actual),Number(value),key+" changed after upload");
      else assert.equal(actual,value,key+" changed after upload");
    }
    assert(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=1),"workspace scrolls sideways");
    phase="independent PNG decode";
    return await c.check(await readFile(await file.path()));
  }catch(e){throw Error(phase+": "+e.message);}finally{await page.close();}
 });
});
