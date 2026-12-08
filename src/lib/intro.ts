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

export const INTRO_ON = true;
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

function markup(w: IntroWords, lang: string) {
  const parts = pieces(w.query, lang);
  // the typing fits in INTRO.typeSpan whatever the length
  const step = Math.min(38, Math.round(INTRO.typeSpan / Math.max(1, parts.length - 1)));
  const q = parts.map((p, i) => `<span style="--i:${i}">${esc(p)}</span>`).join("");
  const chips = w.chips.map((c, i) => `<span class="lx-chip lx-c${i}">${i === 2 ? "<i></i>" : ""}${esc(c)}</span>`).join("");
  const cards = ["PDF", "JPG", "MP4"].map((c, i) => `<b class="lx-card lx-k${i}"><i>${c}</i><u></u><u></u><u></u></b>`).join("");
  return (
    `<div class="lx-bg"></div><div class="lx-stage">` +
    `<div class="lx-mark"><svg viewBox="0 0 ${MARK.view} ${MARK.view}"><rect width="32" height="32" rx="${MARK.radius}" fill="${BRAND_NAVY}"/>${markBody()}</svg></div>` +
    `<div class="lx-pill"><div class="lx-surf"><i class="lx-l"></i><i class="lx-m"></i><i class="lx-r"></i></div><i class="lx-dot"></i>` +
    `<svg class="lx-icon" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>` +
    `<span class="lx-q" style="--st:${step}ms">${q}</span><i class="lx-caret"></i></div>` +
    `<div class="lx-chips"><div class="lx-roll">${chips}</div></div>` +
    `<div class="lx-cards">${cards}</div></div>`
  );
}

// The inline script, placed first in <body> (layout.tsx). It decides, adds the layer, glides the caret
// behind the letters (positions measured, so any font and language), points the pill at home's search,
// and handles skip and removal.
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
var pill=el.querySelector(".lx-pill"),done=0,t0=null,out=${INTRO.out};
function now(){var a=el.getAnimations?el.getAnimations({subtree:true}):[];for(var i=0;i<a.length;i++){if(a[i].startTime!=null){t0=a[i].startTime;break}}return t0==null?0:d.timeline.currentTime-t0}
function bye(){if(done)return;done=1;el.remove();off()}
function skip(e){if(done||now()>=out)return;if(e&&e.type==="pointerdown")e.preventDefault();el.style.pointerEvents="none";el.className="lx-skip"}
var ev=["pointerdown","keydown","wheel","touchstart"];
function off(){for(var i=0;i<ev.length;i++)removeEventListener(ev[i],skip,true);removeEventListener("scroll",skip,true)}
for(var i=0;i<ev.length;i++)addEventListener(ev[i],skip,{capture:true,passive:ev[i]!=="pointerdown"});
addEventListener("scroll",skip,{capture:true,passive:true});
el.addEventListener("animationend",function(e){if(e.animationName==="lx-bg-out"||e.animationName==="lx-skip")bye()});
function caret(){var c=el.querySelector(".lx-caret"),q=el.querySelectorAll(".lx-q span");if(!c||!q.length||!c.animate)return;
var p=pill.getBoundingClientRect(),rtl=getComputedStyle(pill).direction==="rtl",b=q[0].getBoundingClientRect(),st=parseFloat(getComputedStyle(el.querySelector(".lx-q")).getPropertyValue("--st"))||38,k=[],T=${INTRO.typeAt},L=(q.length-1)*st+160;
var z=p.width/(pill.offsetWidth||p.width);
k.push({transform:"translateX("+((rtl?b.right:b.left)-p.left)/z+"px)",offset:0});
for(var j=0;j<q.length;j++){var x=q[j].getBoundingClientRect();k.push({transform:"translateX("+((rtl?x.left:x.right)-p.left)/z+"px)",offset:Math.min(1,(j*st+120)/L)})}
var a=c.animate(k,{duration:L,delay:T,fill:"both",easing:"linear"});if(t0!=null)a.startTime=t0}
function aim(){if(done||now()>=out-30)return;var h=d.querySelector(".tk-home .hs");if(!h)return;var a=h.getBoundingClientRect(),b=pill.getBoundingClientRect();
if(!a.width||a.bottom<0||a.top>innerHeight)return;
var z=b.width/(pill.offsetWidth||b.width);
pill.style.setProperty("--dx",(a.left+a.width/2-b.left-b.width/2)/z+"px");pill.style.setProperty("--dy",(a.top+a.height/2-b.top-b.height/2)/z+"px");pill.style.setProperty("--s",String(Math.max(.6,Math.min(1.8,a.width/b.width))))}
setTimeout(function(){now();caret();aim()},${INTRO.typeAt - 200});
setTimeout(aim,${INTRO.out - 260});
setTimeout(function(){el.style.pointerEvents="none"},out);
if(!F)setTimeout(bye,${INTRO.end + 1500});
}catch(e){}})()`;
}
