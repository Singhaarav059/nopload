// The launch intro (12-08, reference: docs/design/motion/launch-ref-rajzmotion.mp4): once per tab session,
// on whichever page loads first, a dot grows into the search pill, "compress pdf" types in, tool chips roll
// to the match, a few file cards fan in, the mark lands, and the layer dissolves into the page (on home the
// pill travels onto the real search). About 2.6 s; any click, tap, key, wheel or scroll skips it.
//
// Built for speed: the page renders underneath from the first paint. The layer is a few small elements an
// inline script adds at the top of <body> (an <allkit-intro> element React never claims, so hydration skips
// it), animated by CSS keyframes in intro.css (transform, opacity, filter: off the main thread), and removed
// from the DOM when it ends. No library, nothing to download.
//
// Never: with JS off, under prefers-reduced-motion, in the installed app (it has its own welcome), for bots
// and automated browsers (navigator.webdriver: the e2e suites), or once this tab has seen it
// (sessionStorage, so it comes back only in a new tab). ?intro=1 plays it regardless (captures);
// ?intro=0 never. INTRO_ON is the switch for the whole thing.
//
// Plain values and ES5 in the script: no TypeScript-only syntax inside the template.

import { BRAND_NAVY, markBody, MARK } from "./brand-art";

export const INTRO_ON = false;
export const INTRO_KEY = "allkit:intro";
// The timeline, in ms from the first frame (intro.css uses the same numbers).
export const INTRO = { typeAt: 760, typeSpan: 480, out: 2200, end: 2620 } as const;

export type IntroWords = {
  /** typed into the pill: the Compress tool's name, lowercased like a search */
  query: string;
  /** the chips that roll past, the last one the match */
  chips: [string, string, string];
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Scripts whose letters join or combine are revealed word by word (a letter on its own would lose its shape);
// the rest letter by letter (grapheme clusters, so accents stay on their letters).
function pieces(text: string, lang: string): string[] {
  const words = /[֐-ࣿऀ-෿฀-໿က-႟]/.test(text);
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: string }) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  if (!Seg) return words ? text.split(/(\s+)/).filter(Boolean) : Array.from(text);
  return Array.from(new Seg(lang, { granularity: words ? "word" : "grapheme" }).segment(text), (s) => s.segment);
}

// A beat's twins: the sharp copy and the blurred one it focuses out of (intro.css: blur is never animated).
const tw = (x: string, cls = "") => `<i class="lx-s${cls}">${x}</i><i class="lx-b${cls}">${x}</i>`;

function markup(w: IntroWords, lang: string) {
  const parts = pieces(w.query, lang);
  // the typing fits in INTRO.typeSpan whatever the length
  const step = Math.min(38, Math.round(INTRO.typeSpan / Math.max(1, parts.length - 1)));
  const q = parts.map((p, i) => `<span style="--i:${i}">${tw(esc(p))}</span>`).join("");
  const chips = w.chips.map((c, i) => `<span class="lx-cw lx-c${i}">${tw(`${i === 2 ? "<b></b>" : ""}${esc(c)}`, " lx-chip")}</span>`).join("");
  const cards = ["PDF", "JPG", "MP4"].map((c, i) => `<b class="lx-slot lx-k${i}">${tw(`<em>${c}</em><u></u><u></u><u></u>`, " lx-card")}</b>`).join("");
  return (
    `<div class="lx-bg"></div><div class="lx-glow"></div><div class="lx-stage">` +
    `<div class="lx-mark"><div class="lx-mark-t">${tw(`<svg viewBox="0 0 ${MARK.view} ${MARK.view}"><rect width="32" height="32" rx="${MARK.radius}" fill="${BRAND_NAVY}"/>${markBody()}</svg>`)}</div></div>` +
    `<div class="lx-pill"><div class="lx-surf"><i class="lx-l"></i><i class="lx-m"></i><i class="lx-r"></i></div><div class="lx-pill-t"><i class="lx-dot">${tw("<u></u>")}</i>` +
    `<span class="lx-icon">${tw(`<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>`)}</span>` +
    `<span class="lx-q" style="--st:${step}ms">${q}</span><i class="lx-caret"></i></div></div>` +
    `<div class="lx-chips"><div class="lx-chips-t"><div class="lx-roll">${chips}</div></div></div>` +
    `<div class="lx-cards">${cards}</div></div>`
  );
}

// The inline script, placed first in <body> (layout.tsx). It decides, adds the layer, glides the caret
// behind the letters (positions measured, so any font and language), on home carries the pill into the
// real search (a FLIP from both measured boxes, scheduled on the same clock as the CSS), and handles skip
// and removal.
export function introScript(w: IntroWords, lang: string): string {
  const html = JSON.stringify(markup(w, lang));
  return `(function(){try{
var d=document,r=d.documentElement,s=location.search,K=${JSON.stringify(INTRO_KEY)};
if(/[?&]intro=0/.test(s))return;
var F=/[?&]intro=1/.test(s);
if(!F){
if(sessionStorage.getItem(K))return;
sessionStorage.setItem(K,"1");
var n=navigator;
if(n.webdriver||/bot|crawl|spider|slurp|headlesschrome|facebookexternalhit|embedly|quora link|whatsapp|preview/i.test(n.userAgent))return;
if(!window.matchMedia||matchMedia("(prefers-reduced-motion: reduce)").matches||r.dataset.app!==undefined)return;
}
var el=d.createElement("allkit-intro");el.setAttribute("aria-hidden","true");el.innerHTML=${html};
d.body.insertBefore(el,d.body.firstChild);
var pill=el.querySelector(".lx-pill"),qq=el.querySelector(".lx-q"),done=0,flown=0,t0=null,out=${INTRO.out};
if(qq.scrollWidth>qq.clientWidth+1)qq.style.fontSize=parseFloat(getComputedStyle(qq).fontSize)*qq.clientWidth/qq.scrollWidth*0.96+"px";
function now(){var a=el.getAnimations?el.getAnimations({subtree:true}):[];for(var i=0;i<a.length;i++){if(a[i].startTime!=null){t0=a[i].startTime;break}}return t0==null?0:d.timeline.currentTime-t0}
function bye(){if(done)return;done=1;el.remove();off()}
function skip(e){if(done||now()>=out)return;if(e&&e.type==="pointerdown")e.preventDefault();el.style.pointerEvents="none";el.className="lx-skip"}
var ev=["pointerdown","keydown","wheel","touchstart"];
function off(){for(var i=0;i<ev.length;i++)removeEventListener(ev[i],skip,true);removeEventListener("scroll",skip,true)}
for(var i=0;i<ev.length;i++)addEventListener(ev[i],skip,{capture:true,passive:ev[i]!=="pointerdown"});
addEventListener("scroll",skip,{capture:true,passive:true});
el.addEventListener("animationend",function(e){if(e.animationName==="lx-bg-out"||(e.animationName==="lx-fade-out"&&e.target===el))bye()});
function caret(){var c=el.querySelector(".lx-caret"),q=el.querySelectorAll(".lx-q > span");if(!c||!q.length||!c.animate)return;
var p=pill.getBoundingClientRect(),rtl=getComputedStyle(pill).direction==="rtl",b=q[0].getBoundingClientRect(),st=parseFloat(getComputedStyle(el.querySelector(".lx-q")).getPropertyValue("--st"))||38,k=[],T=${INTRO.typeAt},L=(q.length-1)*st+160;
var z=p.width/(pill.offsetWidth||p.width);
k.push({transform:"translateX("+((rtl?b.right:b.left)-p.left)/z+"px)",offset:0});
for(var j=0;j<q.length;j++){var x=q[j].getBoundingClientRect();k.push({transform:"translateX("+((rtl?x.left:x.right)-p.left)/z+"px)",offset:Math.min(1,(j*st+120)/L)})}
var a=c.animate(k,{duration:L,delay:T,fill:"both",easing:"linear"});if(t0!=null)a.startTime=t0}
function aim(){if(done||flown||!pill.animate||now()>=out-30)return;var h=d.querySelector(".tk-home .hs"),i=h&&h.querySelector("input");if(!i)return;
var a=h.getBoundingClientRect(),b=pill.getBoundingClientRect(),c=getComputedStyle(h),ic=getComputedStyle(i),qr=qq.getBoundingClientRect(),rtl=getComputedStyle(pill).direction==="rtl";
if(!a.width||a.bottom<0||a.top>innerHeight)return;
flown=1;var T=t0+out,E="cubic-bezier(0.65,0,0.35,1)",D=460;
var g=d.createElement("i");g.className="lx-ghost";
g.style.cssText="left:"+a.left+"px;top:"+a.top+"px;width:"+a.width+"px;height:"+a.height+"px;border-radius:"+c.borderRadius+";background:"+c.backgroundColor+";box-shadow:"+c.boxShadow;
el.insertBefore(g,el.querySelector(".lx-stage"));
var ga=g.animate([{opacity:1,transform:"translate("+(b.left-a.left)+"px,"+(b.top-a.top)+"px) scale("+b.width/a.width+","+b.height/a.height+")"},{opacity:1,transform:"none",offset:.75},{opacity:0,transform:"none"}],{duration:D,easing:E,fill:"forwards"});ga.startTime=T;
var ir=i.getBoundingClientRect(),ox=rtl?qr.right:qr.left,tx=rtl?ir.right-parseFloat(ic.paddingRight):ir.left+parseFloat(ic.paddingLeft),sc=parseFloat(ic.fontSize)/parseFloat(getComputedStyle(qq).fontSize);
var pt=el.querySelector(".lx-pill-t");pt.style.transformOrigin=(ox-b.left)+"px 50%";
var pa=pt.animate([{transform:"none"},{transform:"translate("+(tx-ox)+"px,"+(a.top+a.height/2-b.top-b.height/2)+"px) scale("+sc+")"}],{duration:D,easing:E,fill:"forwards"});pa.startTime=T;
var pf=pill.animate([{opacity:1},{opacity:1,offset:.45},{opacity:0}],{duration:D,easing:E,fill:"forwards"});pf.startTime=T;
var sa=el.querySelector(".lx-surf").animate([{opacity:0},{opacity:0}],{duration:D,fill:"forwards"});sa.startTime=T;
el.classList.add("lx-home")}
setTimeout(function(){now();caret()},${INTRO.typeAt - 200});
setTimeout(aim,${INTRO.out - 260});
setTimeout(function(){el.style.pointerEvents="none"},out);
if(!F)setTimeout(bye,${INTRO.end + 1500});
}catch(e){}})()`;
}
