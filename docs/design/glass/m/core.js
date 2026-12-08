/* AllKit machines: shared core (clock, loop, progress, materials).
   M.def(name,{css,html,init,render,dur,still}); M.mount(el,name,opts) -> {set(p),play()}.
   render(p) draws the job at progress p (0 = file arrives, 1 = result handed over). */
(()=>{
const M=window.M={defs:{},list:[],manual:null,reduce:matchMedia("(prefers-reduced-motion: reduce)").matches};
M.now=()=>M.manual??performance.now();
M.def=(n,d)=>{M.defs[n]=d};
M.cl=(x,a=0,b=1)=>x<a?a:x>b?b:x;
M.seg=(p,a,b)=>M.cl((p-a)/(b-a));
M.io=x=>x<.5?4*x*x*x:1-(-2*x+2)**3/2;
M.eo=x=>1-(1-x)**3;
M.ei=x=>x*x*x;
M.bk=x=>1+2.2*(x-1)**3+1.2*(x-1)**2;
M.lerp=(a,b,t)=>a+(b-a)*t;
M.tf=(e,s)=>{e.style.transform=s};
let css=0;
M.mount=(el,n,o={})=>{
  const d=M.defs[n];
  if(!css){css=document.createElement("style");document.head.append(css);css.textContent=M.base}
  if(!d.on){d.on=1;css.textContent+=d.css}
  el.classList.add("mx","mx-"+n);el.innerHTML=d.html;
  const q=s=>el.querySelector(s),st=d.init?d.init(el,q,o):{q};st.q=q;
  const m={el,d,st,p:0,loop:!M.reduce,dur:d.dur||5200,t0:M.now(),
    draw(p,f=1){m.p=p;el.style.setProperty("--fd",f);d.render(p,st,o,f)},
    set(p){m.loop=0;m.draw(p)},
    play(){m.loop=1;m.t0=M.now()-m.p*m.dur}};
  M.list.push(m);m.draw(M.reduce?(d.still??1):0);return m};
/* loop: run the job, hold the result, fade it, start again */
M.tick=()=>{const t=M.now();for(const m of M.list)if(m.loop){
  const c=m.dur+1400,k=((t-m.t0)%c+c)%c,p=M.cl(k/m.dur),f=k<250?k/250:k>c-350?(c-k)/350:1;m.draw(p,f)}};
const f=()=>{if(M.manual==null)M.tick();requestAnimationFrame(f)};requestAnimationFrame(f);
})();
M.base=`.mx{position:relative;width:320px;height:220px;--fd:1;--ac:#F7941D;font:600 9px/1 "Geist Mono",ui-monospace,Menlo,monospace;color:#1F2B4D;user-select:none;-webkit-user-select:none;contain:layout paint}
.mx *{position:absolute;box-sizing:border-box}
.mx>*{left:0;top:0}
.mx .mv{opacity:var(--fd)}
.mx .sh{border-radius:50%;background:radial-gradient(closest-side,rgba(15,20,35,.32),rgba(15,20,35,0));filter:blur(1px)}
.mx .lcd{background:linear-gradient(#141a26,#0b0f17);color:#FFB45C;border-radius:4px;box-shadow:inset 0 1px 3px #000,inset 0 0 0 1px rgba(255,255,255,.04),0 1px 0 rgba(255,255,255,.55);text-shadow:0 0 6px rgba(247,148,29,.55);display:flex;align-items:center;justify-content:center;letter-spacing:.06em;font-variant-numeric:tabular-nums;white-space:nowrap}
.mx .pg{background:linear-gradient(#fff,#f4f3ef);border-radius:2px;box-shadow:0 1px 1.5px rgba(20,25,40,.2),0 0 0 .5px rgba(20,25,40,.1)}
.mx .ln{left:12%;right:12%;background:repeating-linear-gradient(#cfd3db 0 1.5px,transparent 1.5px 5px)}
.mx .al{background:linear-gradient(#f7f8fa,#d9dde3 55%,#c3c8d0);box-shadow:inset 0 1px 0 #fff,inset 0 -1px 0 rgba(0,0,0,.12),0 1px 2px rgba(20,25,40,.25),0 6px 14px -6px rgba(20,25,40,.35)}
.mx .gr{background:linear-gradient(#3a4150,#1d222c);box-shadow:inset 0 1px 0 rgba(255,255,255,.18),inset 0 -1px 0 rgba(0,0,0,.5),0 2px 4px rgba(10,14,22,.35),0 10px 20px -8px rgba(10,14,22,.45)}
.mx .ch{background:linear-gradient(90deg,#7d848f,#f4f6f8 38%,#b6bcc5 62%,#6a717d)}
.mx .led{width:6px;height:6px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff 0 12%,#5a6070 40%,#2b303a);box-shadow:inset 0 0 0 .5px rgba(0,0,0,.5)}
.mx .led.on{background:radial-gradient(circle at 35% 30%,#fff 0 14%,#FFB45C 40%,#E07F10);box-shadow:0 0 8px 1px rgba(247,148,29,.7)}
.mx .tag{border-radius:999px;padding:5px 8px;background:rgba(255,255,255,.86);box-shadow:0 0 0 .5px rgba(31,43,77,.14),0 4px 10px -4px rgba(31,43,77,.35),inset 0 1px 0 #fff;white-space:nowrap;letter-spacing:.02em}
`;
