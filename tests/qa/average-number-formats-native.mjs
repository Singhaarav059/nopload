import assert from "node:assert/strict";
import {open,suite} from "../e2e/kit.mjs";
const baseline=process.env.QA_AVERAGE_BASELINE==="1";
const fixtures=[
  {
    "v": "4, 8, 15, 16, 23, 42",
    "f": "plain-dot",
    "values": [
      4,
      8,
      15,
      16,
      23,
      42
    ],
    "oldValues": [
      4,
      8,
      15,
      16,
      23,
      42
    ]
  },
  {
    "v": "100,200,300",
    "f": "plain-dot",
    "values": [
      100,
      200,
      300
    ],
    "oldValues": [
      100200300
    ]
  },
  {
    "v": "1,000 2,000 3,000",
    "f": "us",
    "values": [
      1000,
      2000,
      3000
    ],
    "oldValues": [
      1000,
      2000,
      3000
    ]
  },
  {
    "v": "1.234,56;2.345,67",
    "f": "eu",
    "values": [
      1234.56,
      2345.67
    ],
    "dp": 3,
    "oldValues": [
      1.234,
      56,
      2.345,
      67
    ]
  },
  {
    "v": "1,5;2,5;3,5",
    "f": "plain-comma",
    "values": [
      1.5,
      2.5,
      3.5
    ],
    "oldValues": [
      1,
      5,
      2,
      5,
      3,
      5
    ]
  },
  {
    "v": "+1e2,−2.5e1,0",
    "f": "plain-dot",
    "values": [
      100,
      -25,
      0
    ],
    "oldValues": [
      100,
      25,
      0
    ]
  },
  {
    "v": "0;10;20;30;100",
    "f": "plain-dot",
    "values": [
      0,
      10,
      20,
      30,
      100
    ],
    "sd": "pop",
    "trim": 20,
    "oldValues": [
      0,
      10,
      20,
      30,
      100
    ]
  },
  {
    "v": "0;10;20;30;100",
    "f": "plain-dot",
    "values": [
      0,
      10,
      20,
      30,
      100
    ],
    "sd": "sample",
    "trim": 20,
    "oldValues": [
      0,
      10,
      20,
      30,
      100
    ]
  },
  {
    "v": "1,23 2,000",
    "f": "us",
    "error": true,
    "oldValues": [
      1,
      23,
      2000
    ]
  },
  {
    "v": "12 34foo",
    "f": "plain-dot",
    "error": true,
    "oldValues": [
      12,
      34
    ]
  },
  {
    "v": "1e309,2",
    "f": "plain-dot",
    "error": true,
    "oldValues": [
      2
    ]
  },
  {
    "v": "1.234,56; 2.345,67",
    "f": "eu",
    "values": [
      1234.56,
      2345.67
    ],
    "sd": "pop",
    "dp": 3,
    "oldValues": [
      1.234,
      56,
      2.345,
      67
    ]
  },
  {
    "v": "1,234",
    "f": "plain-dot",
    "values": [
      1,
      234
    ],
    "oldValues": [
      1234
    ]
  },
  {
    "v": "1,234",
    "f": "us",
    "values": [
      1234
    ],
    "oldValues": [
      1234
    ]
  },
  {
    "v": "1,234.56",
    "f": "plain-dot",
    "values": [
      1,
      234.56
    ],
    "oldValues": [
      1234.56
    ]
  },
  {
    "v": "1,234.56",
    "f": "us",
    "values": [
      1234.56
    ],
    "oldValues": [
      1234.56
    ]
  },
  {
    "v": " +1.25, -2.5; .75\n4. ",
    "f": "plain-dot",
    "values": [
      1.25,
      -2.5,
      0.75,
      4
    ],
    "oldValues": [
      1.25,
      -2.5,
      0.75,
      4
    ]
  },
  {
    "v": "-1,234.50;+2,345.25\n3,000",
    "f": "us",
    "values": [
      -1234.5,
      2345.25,
      3000
    ],
    "oldValues": [
      -1234.5,
      2345.25,
      3000
    ]
  },
  {
    "v": "1,2;−3,4;+0,5",
    "f": "plain-comma",
    "values": [
      1.2,
      -3.4,
      0.5
    ],
    "oldValues": [
      1,
      2,
      3,
      4,
      0,
      5
    ]
  },
  {
    "v": "1.234,56 1,234.56",
    "f": "eu",
    "error": true,
    "oldValues": [
      1.234,
      56,
      1234.56
    ]
  },
  {
    "v": "1,234.56 1.234,56",
    "f": "us",
    "error": true,
    "oldValues": [
      1234.56,
      1.234,
      56
    ]
  },
  {
    "v": "1e-3,2.5E+2,-.5",
    "f": "plain-dot",
    "values": [
      0.001,
      250,
      -0.5
    ],
    "oldValues": [
      0.001,
      250,
      -0.5
    ]
  }
];
// Independent oracle: integer milliunits, pairwise variance identity, rational
// quartile interpolation and trim over named expected values, not input parser.
function oracle(q,old=false){
 const values=old?q.oldValues:q.values, n=BigInt(values.length), scale=1000n;
 const v=values.map(x=>BigInt(Math.round(x*Number(scale)))).sort((a,b)=>a<b?-1:a>b?1:0);
 const dp=q.dp??4, trim=q.trim??10, sum=v.reduce((a,b)=>a+b,0n);
 const fmt=(x)=>x.toLocaleString("en-US",{maximumFractionDigits:dp});
 const ratio=(a,b)=>Number(a)/Number(b), point=(p)=>{const t=(n-1n)*BigInt(p),i=Number(t/4n),w=t%4n;return fmt(ratio((4n-w)*v[i]+w*v[Math.min(i+1,v.length-1)],4n*scale))};
 let pair=0n;for(let i=0;i<v.length;i++)for(let j=i+1;j<v.length;j++)pair+=(v[j]-v[i])**2n;
 const dof=q.sd==="pop"?n:(n===1n?1n:n-1n), variance=ratio(pair,n*dof*scale*scale);
 const cut=Math.floor(values.length*trim/100),trimmed=v.slice(cut,v.length-cut), trimSum=trimmed.reduce((a,b)=>a+b,0n);
 return {"Count":String(n),"Sum":fmt(ratio(sum,scale)),"Mean":fmt(ratio(sum,n*scale)),"Median":point(2),"Min":fmt(ratio(v[0],scale)),"Max":fmt(ratio(v.at(-1),scale)),"Range":fmt(ratio(v.at(-1)-v[0],scale)),"Variance":fmt(variance),"Standard deviation":fmt(Math.sqrt(variance)),"Q1 / Q3":point(1)+" / "+point(3),[`Trimmed mean (${trim}%)`]:fmt(ratio(trimSum,BigInt(trimmed.length)*scale))};
}
await suite(async({browser,test,name})=>{
 for(const width of [390,1280])for(const q of fixtures)await test(width+" average-calculator "+JSON.stringify(q),async()=>{
 const p=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,locale:"en-US"});
 try{
 await open(p,"/en/average-calculator");
 const w=p.locator('[data-kit-tool="average-calculator"]'),h=w.locator(".tk-grab");
 const opts=baseline?["sd","trim","dp"]:["numFormat","sd","trim","dp"];
 await p.waitForFunction(opts=>{
  const w=document.querySelector('[data-kit-tool="average-calculator"]');
  return [...opts.map(k=>w?.querySelector("#opt-"+k)),w?.querySelector("textarea[id^=area-]")].every(e=>e&&Object.keys(e).some(k=>k.startsWith("__reactProps")));
 },opts,{timeout:15000});
 if(await h.isVisible()&&await h.getAttribute("aria-expanded")!=="true"){await h.tap();await w.locator('aside[data-sheet="open"]').waitFor();}
 if(!baseline){
 const format=w.locator("#opt-numFormat");
 assert.equal(await format.inputValue(),"plain-dot");
 await format.selectOption(q.f);assert.equal(await format.inputValue(),q.f);
 const choices=await format.locator("option").evaluateAll(xs=>xs.map(x=>x.value));
 assert.deepEqual(choices,["plain-dot","us","plain-comma","eu"]);
 }else assert.equal(await w.locator("#opt-numFormat").count(),0);
 const sd=w.locator("#opt-sd");await sd.selectOption(q.sd??"sample");assert.equal(await sd.inputValue(),q.sd??"sample");
 for(const [k,v] of [["trim",q.trim??10],["dp",q.dp??4]]){const el=w.locator("#opt-"+k);await el.fill(String(v));assert.equal(await el.inputValue(),String(v));}
 if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true"){await h.tap();await w.locator('aside[data-sheet="shut"]').waitFor();}
 const field=w.locator("textarea[id^=area-]").first();await field.fill(q.v);assert.equal(await field.inputValue(),q.v);
 if(!baseline&&q.error){
 const expected=q.f==="plain-dot"?"Enter some numbers, separated by commas, spaces or new lines.":"Separate numbers with spaces, semicolons or new lines. The 1234.56 format also accepts commas.";
 await w.locator("section.kw-out [role=alert]").filter({hasText:expected}).waitFor({timeout:10000});
 assert.equal(await w.locator("section.kw-out dt").count(),0);
 console.log("AVERAGE_ERROR",name,width,q.f,q.v,expected);
 return;
 }
 const want=oracle(q,baseline);
 await w.locator("section.kw-out").waitFor({state:"visible"});
 await p.waitForFunction(want=>{
 const out=document.querySelector('[data-kit-tool="average-calculator"] section.kw-out');
 if(!out||out.querySelector('[role=alert]'))return false;
 const stats=Object.fromEntries([...out.querySelectorAll("dt")].map(n=>[n.textContent,n.nextElementSibling?.textContent]));
 return Object.entries(want).every(([k,v])=>stats[k]===v);
 },want,{timeout:10000});
 console.log("AVERAGE_RECEIPT",name,width,q.f,JSON.stringify(q.v),JSON.stringify(want));
 }finally{await p.close();}
 });
});

