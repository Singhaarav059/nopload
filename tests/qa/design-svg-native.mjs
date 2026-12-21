import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { open, suite } from "../e2e/kit.mjs";
const cases = [
  {slug:"blob-generator", name:"blob", edits:{points:"9"}, view:"0 0 400 400", paths:1},
  {slug:"wave-generator", name:"wave", edits:{layers:"2",points:"7",flip:true}, view:"0 0 1440 320", paths:2},
  {slug:"squircle-generator",name:"squircle", edits:{n:"6",size:"180"}, view:"0 0 180 180",paths:1},
];
await suite(async ({browser,test}) => {
  for(const width of [390,1280]) for(const c of cases) await test(width+" native "+c.name+".svg", async () => {
    const page=await browser.newPage({viewport:{width,height:850},acceptDownloads:true});
    let phase="open";
    try {
      await open(page,"/en/"+c.slug);
      const root=page.locator('[data-kit-tool="'+c.slug+'"]');
      const handle=root.locator(".tk-grab");
      phase="options";
      if(await handle.isVisible() && await handle.getAttribute("aria-expanded")==="false") await handle.click();
      for(const [key,value] of Object.entries(c.edits)){
        const control=typeof value==="boolean"?root.locator("label").filter({hasText:"Flip (top edge)"}).locator('input[type="checkbox"]'):root.locator("#opt-"+key);
        if(typeof value==="boolean") await control.setChecked(value);
        else { await control.fill(value); assert.equal(await control.inputValue(),value); }
      }
      const run=root.locator("[data-kit-run]");
      phase="apply and verify selected settings";
      await run.waitFor();
      for(const [key,value] of Object.entries(c.edits)) {
        if(typeof value!=="boolean") assert.equal(Number(await root.locator("#opt-"+key).inputValue()), Number(value), key+" committed value");
      }
      await run.click();
      if(c.name==="squircle") await page.waitForFunction(() => {
        const img=document.querySelector('[data-kit-tool="squircle-generator"] img[alt="Result"]');
        return img?.naturalWidth===180 && img?.naturalHeight===180;
      }, null, {timeout:15000});
      if(await handle.isVisible() && await handle.getAttribute("aria-expanded")==="true") await handle.click();
      phase="native SVG";
      const btn=root.getByRole("button",{name:"SVG",exact:true});
      await btn.waitFor();
      const [file]=await Promise.all([page.waitForEvent("download"),btn.click()]);
      assert.equal(file.suggestedFilename(),c.name+".svg");
      const svg=await readFile(await file.path(),"utf8");
      phase="independent re-open and SVG geometry";
      const info=await page.evaluate((svg)=>{
        const doc=new DOMParser().parseFromString(svg,"image/svg+xml");
        if(doc.querySelector("parsererror")) return null;
        const node=document.importNode(doc.documentElement,true);
        node.style.position="absolute"; node.style.left="-3000px"; document.body.append(node);
        const result={view:node.getAttribute("viewBox"), transform:getComputedStyle(node).transform,
          size:[node.getAttribute("width"),node.getAttribute("height")],
          stops:[...node.querySelectorAll("stop")].map(e=>e.getAttribute("stop-color")),
          paths:[...node.querySelectorAll("path")].map(e=>{const b=e.getBBox();return {d:e.getAttribute("d"),fill:e.getAttribute("fill"),alpha:e.getAttribute("fill-opacity"),bbox:[b.x,b.y,b.width,b.height]};}) };
        node.remove();return result;
      },svg);
      assert.equal(info?.view,c.view,"exported viewBox: "+JSON.stringify(info));assert.equal(info.paths.length,c.paths);
      for(const x of info.paths) assert(x.bbox.every(Number.isFinite) && x.bbox[2]>0 && x.bbox[3]>0);
      if(c.name==="blob"){
        assert.deepEqual(info.stops,["#8b5cf6","#ec4899"]);
        assert.equal(info.paths[0].fill,"url(#g)");
        assert.equal((info.paths[0].d.match(/C/g)||[]).length,9);
        assert(info.paths[0].bbox.every(v=>v>0&&v<400));
      }else if(c.name==="wave"){
        assert.deepEqual(info.paths.map(x=>x.alpha),["0.68","1.00"]);
        assert(info.paths.every(x=>x.bbox[2]===1440 && (x.d.match(/ C/g)||[]).length===7));
        assert.match(info.transform,/^matrix\(-1,\s*0,\s*0,\s*-1,/);
      }else{
        assert.deepEqual(info.size,["180","180"]);
        assert.deepEqual(info.paths[0].bbox,[0,0,180,180]);
        assert.equal((info.paths[0].d.match(/L/g)||[]).length,127);
        assert.match(info.paths[0].d,/^M180\.00,90\.00L/);
        assert.equal(info.paths[0].fill,"#10b981");
      }
      return "download reopened as XML and independently rendered geometry checked";
    }catch(e){
      console.log("DESIGN_EXPORT_FAILURE", c.slug,width,phase, await page.evaluate(()=>[...document.querySelectorAll('[id^="opt-"]')].map(x=>[x.id,x.value,x.getBoundingClientRect().width]),null).catch(()=>[]), e.stack);
      throw new Error(phase+": "+e.message);
    }
    finally {await page.close();}
  });
});
