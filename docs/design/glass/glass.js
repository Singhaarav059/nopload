/* Theme (?theme=dark|light, saved choice, else the system) and machine mounting:
   <div data-m="compress" data-s="1.4" data-ac="#F7941D" data-p=".66"></div> */
(()=>{
  const r=document.documentElement,q=new URLSearchParams(location.search).get("theme");
  let t=q;try{t=t||localStorage.getItem("ak-theme")}catch(e){}
  r.dataset.theme=t||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");
  addEventListener("click",e=>{if(!e.target.closest(".tog"))return;r.dataset.theme=r.dataset.theme==="dark"?"light":"dark";try{localStorage.setItem("ak-theme",r.dataset.theme)}catch(e){}});
  addEventListener("DOMContentLoaded",()=>{document.querySelectorAll("i.apex").forEach(e=>e.outerHTML=APEX);document.querySelectorAll("i.cup").forEach(e=>e.outerHTML=CUP);document.querySelectorAll("[data-m]").forEach(b=>{
    const pw=b.parentElement.clientWidth,s=Math.min(+(b.dataset.s||1),pw?(pw-16)/320:9),e=document.createElement("div");b.classList.add("mbox");b.style.width=320*s+"px";b.style.height=220*s+"px";b.append(e);
    const m=M.mount(e,b.dataset.m);e.style.transform=`scale(${s})`;if(b.dataset.ac)e.style.setProperty("--ac",b.dataset.ac);
    if(b.dataset.off)m.t0-=+b.dataset.off;if(b.dataset.p)m.set(+b.dataset.p);b._m=m})});
})();
const APEX=`<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#1F2B4D"/><path d="M12 18.7h8" stroke="#F7941D" stroke-width="3"/><path d="M9.6 23.4 16 8.9l6.4 14.5" fill="none" stroke="#fff" stroke-width="3.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CUP=`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V9Z"/><path d="M16 11h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M9 3.5c0 1-1 1.2-1 2.2M12.5 3.5c0 1-1 1.2-1 2.2" stroke="#F7941D"/></svg>`;
