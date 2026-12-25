import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { edTool, open, suite } from "../e2e/kit.mjs";

const baseline=process.env.QA_SHEET_FIND_BASELINE==="1";
const fixture=new ExcelJS.Workbook(), input=fixture.addWorksheet("Input Data"), other=fixture.addWorksheet("Other");
const oldFormula='IF(A1="old","yes","no")';
const newFormula='IF(A1="NEW","yes","no")';
const init=["old",{formula:oldFormula,result:"yes"},{formula:'"old"',result:"old"},{formula:"1+1",result:2},2,"Old","old town","oldold","a.b","axb","old\n"];
init.forEach((v,i)=>{input.getCell("A"+(i+1)).value=v;});
input.getCell("A1").font={bold:true};
input.getCell("A5").numFmt="0.00";
input.getCell("B1").value="unrelated";
other.getCell("A1").value="old";
other.getCell("B1").value={formula:"2+3",result:5};
const bytes=Buffer.from(await fixture.xlsx.writeBuffer());
const verify=async (book,mode)=>{
  assert.deepEqual(book.worksheets.map(s=>s.name),["Input Data","Other"]);
  const sh=book.getWorksheet("Input Data"), untouched=book.getWorksheet("Other");
  const v=i=>sh.getCell("A"+i).value;
  const formulaMode=mode==="include"||mode==="baseline", changed=mode==="safe"||formulaMode;
  const whole=mode==="whole";
  assert.equal(v(1),changed||whole?"NEW":"old");
  assert.deepEqual(v(2),{formula:formulaMode?newFormula:oldFormula,result:changed&&!formulaMode||whole?"no":"yes"});
  assert.deepEqual(v(3),{formula:formulaMode?'"NEW"':'"old"',result:formulaMode?"NEW":"old"});
  assert.deepEqual(v(4),{formula:"1+1",result:2});
  assert.equal(v(5),2);
  assert.equal(sh.getCell("A5").numFmt,"0.00");
  assert.equal(v(6),changed?"NEW":"Old");
  assert.equal(v(7),changed?"NEW town":"old town");
  assert.equal(v(8),changed?"NEWNEW":"oldold");
  assert.equal(v(9),whole?"literal $&":"a.b");
  assert.equal(v(10),"axb");
  assert.equal(v(11),changed?"NEW\n":"old\n");
  assert.equal(sh.getCell("A1").font.bold,true);
  assert.equal(sh.getCell("B1").value,"unrelated");
  assert.equal(untouched.getCell("A1").value,"old");
  assert.deepEqual(untouched.getCell("B1").value,{formula:"2+3",result:5});
};
await verify(fixture,"unchanged");

await suite(async ({ browser,test,name })=>{
 for(const width of [390,1280]) {
  const cases=baseline?["baseline"]:["safe","include","whole","shown","undo"];
  for(const mode of cases) await test("native spreadsheet find "+mode+" "+width,async()=>{
   const ctx=await browser.newContext({viewport:{width,height:850},isMobile:width===390,hasTouch:width===390,acceptDownloads:true});
   const p=await ctx.newPage();
   try {
    await open(p,"/en/spreadsheet-editor",{waitUntil:"domcontentloaded"});
    const app=p.locator('[data-kit-tool=spreadsheet-editor]');
    const grid=app.getByRole("application",{name:"Spreadsheet, Input Data"});
    await p.waitForFunction(()=>{const n=document.querySelector('[data-kit-tool=spreadsheet-editor] input[type=file]');return n&&Object.keys(n).some(k=>k.startsWith("__reactProps")&&n[k]?.onChange);},null,{timeout:45000});
    await app.getByLabel("Open a workbook").setInputFiles({name:"find-audit.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",buffer:bytes});
    await grid.waitFor();
    await grid.getByText("old town",{exact:true}).waitFor();
    const box=app.getByRole("textbox",{name:"Name box"});
    await box.fill("A1");await box.press("Enter");
    assert.equal(await box.inputValue(),"A1");
    const showFind=async()=>{
      const btn=await edTool(p,"Find and replace");
      if(width===390) await btn.tap(); else await btn.click();
      const dlg=app.getByRole("dialog",{name:"Find and replace"});await dlg.waitFor();
      return dlg;
    };
    const dlg=await showFind();
    const q=dlg.getByRole("textbox",{name:"Find",exact:true});
    const r=dlg.getByRole("textbox",{name:"Replace with",exact:true});
    const next=dlg.getByRole("button",{name:"Next",exact:true});
    const all=dlg.getByRole("button",{name:"Replace all",exact:true});
    const search=dlg.getByRole("combobox",{name:"Search in"});
    const status=async txt=>await dlg.getByText(txt,{exact:true}).waitFor({timeout:10000});
    const click=async l=>{if(width===390)await l.tap();else await l.click();};
    const setMode=async v=>{await search.selectOption(v);assert.equal(await search.inputValue(),v);};
    const searchText=async txt=>{await q.fill(txt);assert.equal(await q.inputValue(),txt);};
    const replace=async (txt,to,count)=>{
      await searchText(txt);await r.fill(to);assert.equal(await r.inputValue(),to);
      await click(all);await status(count+(baseline?" found":" replaced"));
    };
    const nextAndCount=async (txt,count,addr)=>{
      await searchText(txt);await click(next);await status(count+" found");
      await p.waitForFunction(({addr})=>document.querySelector(".sx-name")?.value===addr,{addr});
    };
    const checkVisible=async control=>{
      await control.scrollIntoViewIfNeeded();
      const q=await control.boundingBox();
      assert(q&&q.width>0&&q.height>0&&q.x>=0&&q.x+q.width<=width+1,"control horizontal clipping");
      const hit=await control.evaluate(e=>{const b=e.getBoundingClientRect(), at=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return at===e||e.contains(at);});
      assert(hit,"control hit target obstructed");
    };
    if(baseline){
      await nextAndCount("2.00",1,"A5");
      await replace("2.00","NEW",0);
      await searchText("old");await click(next);await status("7 found");
      await replace("old","NEW",8);
    }else{
      assert.equal(await search.inputValue(),"contents","safe default excludes formulas");
      await checkVisible(search);
      await checkVisible(next);
      if(mode==="safe"||mode==="undo"){
        await nextAndCount("old",5,"A6");
        await replace("old","NEW",6);
        if(mode==="undo"){
          await replace("does-not-exist","unused",0);
          // Replacing identical text should be a zero-change operation and not add history.
          await replace("NEW","NEW",0);
        }
      }else if(mode==="include"){
        await setMode("formulas");
        await nextAndCount("old",7,"A2");
        await replace("old","NEW",8);
      }else if(mode==="whole"){
        const mc=dlg.getByRole("checkbox",{name:"Match case"});
        const whole=dlg.getByRole("checkbox",{name:"Match entire cell contents"});
        await mc.check();await whole.check();
        assert(await mc.isChecked());assert(await whole.isChecked());
        await nextAndCount("old",1,"A1");
        await replace("old","NEW",1);
        await nextAndCount("a.b",1,"A9");
        await replace("a.b","literal $&",1);
      }else{
        await setMode("shown");
        await nextAndCount("2.00",1,"A5");
        assert(await r.isDisabled());assert(await all.isDisabled());
        await dlg.getByRole("checkbox",{name:"Match entire cell contents"}).check();
        await nextAndCount("2",1,"A4");
        assert(await all.isDisabled());
      }
    }
    // Keyboard dismisses the modal. Do not use force or DOM-injected events.
    await q.focus();await p.keyboard.press("Escape");
    await dlg.waitFor({state:"detached"});
    if(mode==="undo"){
      const undo=await edTool(p,"Undo");await click(undo);
      await grid.getByText("old town",{exact:true}).waitFor();
    }
    await app.getByRole("combobox",{name:"Save as"}).selectOption("xlsx");
    await app.getByRole("button",{name:"Save",exact:true}).click();
    const dl=app.getByRole("button",{name:"Download find-audit.xlsx",exact:true});
    await dl.waitFor({timeout:35000});
    const [d]=await Promise.all([p.waitForEvent("download"),dl.click()]);
    assert.equal(d.suggestedFilename(),"find-audit.xlsx");
    const got=new ExcelJS.Workbook();await got.xlsx.readFile(await d.path());
    await verify(got,mode==="shown"||mode==="undo"?"unchanged":mode);
    console.log("SHEET_FIND_NATIVE",name,width,mode,JSON.stringify({
      A1:got.getWorksheet("Input Data").getCell("A1").value,
      A2:got.getWorksheet("Input Data").getCell("A2").value,
      A3:got.getWorksheet("Input Data").getCell("A3").value,
      numFmt:got.getWorksheet("Input Data").getCell("A5").numFmt,other:got.getWorksheet("Other").getCell("A1").value
    }));
    return "actual XLSX reopened, literal values/formulas/format/other sheet and scope semantics confirmed";
   }finally{await ctx.close();}
  });
 }
});
