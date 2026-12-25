import assert from "node:assert/strict";
import {open,suite} from "../e2e/kit.mjs";
const baseline=process.env.QA_SAVINGS_BASELINE==="1";
const fixtures=[
  {
    "goal": 1000000,
    "have": 100000,
    "r": 7,
    "y": 5,
    "cur": "₹",
    "default": true
  },
  {
    "goal": 1000,
    "have": 100,
    "r": 0,
    "y": 0.5,
    "cur": "$"
  },
  {
    "goal": 1000,
    "have": 100,
    "r": 12,
    "y": 0.5,
    "cur": "$"
  },
  {
    "goal": 1000,
    "have": 1200,
    "r": 12,
    "y": 1,
    "cur": "$"
  },
  {
    "goal": 1000,
    "have": 1200,
    "r": 0,
    "y": 1,
    "cur": "$"
  },
  {
    "goal": 1000,
    "have": 100,
    "r": -12,
    "y": 0.5,
    "cur": "$"
  },
  {
    "goal": 1000,
    "have": 1200,
    "r": -12,
    "y": 1,
    "cur": "$"
  },
  {
    "goal": 1000,
    "have": 1200,
    "r": 12,
    "y": 0,
    "cur": "$"
  },
  {
    "goal": 1000,
    "have": 100,
    "r": 12,
    "y": 0,
    "cur": "$",
    "error": "Enter a positive number of years."
  },
  {
    "goal": 1000,
    "have": 100,
    "r": 1e-12,
    "y": 5,
    "cur": "$",
    "tiny": true
  },
  {
    "goal": 1000,
    "have": 100,
    "r": -1199,
    "y": 1,
    "cur": "$"
  },
  {
    "goal": 1000,
    "have": 100,
    "r": -1200,
    "y": 1,
    "cur": "$",
    "error": "Annual rate must be greater than −1200%."
  },
  {
    "goal": 1000,
    "have": 100,
    "r": -1201,
    "y": 1,
    "cur": "$",
    "error": "Annual rate must be greater than −1200%."
  },
  {
    "goal": 1000,
    "have": 1200,
    "r": 12,
    "y": -1,
    "cur": "$",
    "error": "Enter a positive number of years."
  },
  {
    "goal": 1000,
    "have": 100,
    "r": 12,
    "y": 0.08333333333333333,
    "cur": "$"
  },
  {
    "goal": 1e+308,
    "have": 1e+308,
    "r": 50,
    "y": 60,
    "cur": "$",
    "error": "The numbers got too big to keep exact.",
    "candidateOnly": true
  }
];
// Independent monthly rational recurrence: growth of initial principal and of a
// unit end-of-month deposit; integer-rate test fixtures only; exact cent rounding.
function expected({goal,have,r,y,cur},old=false){
 const n=BigInt(y*12), D=1200n, R=BigInt(r), H=BigInt(have), G=BigInt(goal);
 let a=1n,f=0n,d=1n;
 for(let i=0n;i<n;i++){a*=D+R;f=f*(D+R)+d*D;d*=D;}
 let need=G*d-H*a;if(need<0n)need=0n;
 const cash=(p,q)=>{let cents=(200n*p+q)/(2n*q);return cur+(Number(cents)/100).toLocaleString("en-US",{maximumFractionDigits:2})};
 if(n===0n){assert(H>=G);return {"Save each month":cash(0n,1n),"Your savings will grow to":cash(H,1n),"Total you put in":cash(H,1n)};}
 return {"Save each month":cash(need,f),"Your savings will grow to":cash(H*a+(old?0n:need),d),"Total you put in":cash(H*f+n*need,f)};
}
await suite(async({browser,test})=>{
 for(const width of [390,1280])for(const q of fixtures.filter(q=>!baseline||!q.candidateOnly))await test(width+" savings-goal "+JSON.stringify(q),async()=>{
 const p=await browser.newPage({viewport:{width,height:850},hasTouch:width===390,locale:"en-US"});
 try{
 await open(p,"/en/savings-goal");
 const w=p.locator('[data-kit-tool="savings-goal"]'),h=w.locator(".tk-grab");
 await p.waitForFunction(()=>["goal","have","r","y","cur"].every(k=>{
 const e=document.querySelector('[data-kit-tool="savings-goal"] #opt-'+k);
 return e&&Object.keys(e).some(k=>k.startsWith("__reactProps"));
 }),null,{timeout:15000});
 if(await h.isVisible()&&await h.getAttribute("aria-expanded")!=="true"){await h.tap();await w.locator('aside[data-sheet="open"]').waitFor();}
 for(const k of ["goal","have","r","y"]){
 const el=w.locator("#opt-"+k);
 if(!q.default)await el.fill(String(q[k]));
 assert.equal(Number(await el.inputValue()),q[k]);
 }
 const cur=w.locator("#opt-cur");if(!q.default)await cur.selectOption(q.cur);
 assert.equal(await cur.inputValue(),q.cur);
 if(await h.isVisible()&&await h.getAttribute("aria-expanded")==="true"){await h.tap();await w.locator('aside[data-sheet="shut"]').waitFor();}
 if(!baseline&&q.error){await w.locator("section.kw-out [role=alert]").filter({hasText:q.error}).waitFor({timeout:10000});return;}
 const normalized=baseline?{...q,r:Math.max(0,Math.min(q.r,50)),y:Math.max(0.5,Math.min(q.y,60))}:q;
 const want=q.tiny?(baseline?{"Save each month":"$14.07","Your savings will grow to":"$100","Total you put in":"$944.42"}:{"Save each month":"$15","Your savings will grow to":"$1,000","Total you put in":"$1,000"}):expected(normalized,baseline);
 await w.locator("section.kw-out").waitFor({state:"visible"});
 await p.waitForFunction(want=>{
 const out=document.querySelector('[data-kit-tool="savings-goal"] section.kw-out');
 if(!out||out.querySelector('[role=alert]'))return false;
 const stats=Object.fromEntries([...out.querySelectorAll("dt")].map(n=>[n.textContent,n.nextElementSibling?.textContent]));
 return Object.entries(want).every(([k,v])=>stats[k]===v);
 },want,{timeout:10000});
 console.log("SAVINGS_RECEIPT",width,JSON.stringify(q),JSON.stringify(want));
 }finally{await p.close();}
 });
});

