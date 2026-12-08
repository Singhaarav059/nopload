/* PDF to JPG: a print head feeds each page out as a photo print; it develops, tears off and lands on the pile. */
M.def("tojpg",{dur:6000,
css:`.mx-tojpg .bd{left:26px;top:16px;width:196px;height:66px;border-radius:18px;z-index:2}
.mx-tojpg .bd:before{content:"";position:absolute;left:10px;right:10px;top:4px;height:18px;border-radius:12px 12px 6px 6px;background:linear-gradient(rgba(255,255,255,.16),rgba(255,255,255,0))}
.mx-tojpg .pc{left:16px;top:14px;width:86px;height:22px;font-size:10px}
.mx-tojpg .bt{top:19px;width:20px;height:12px;border-radius:6px}
.mx-tojpg .go{left:166px;top:15px;width:18px;height:18px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffd6a0,var(--ac) 55%,#b75f00);box-shadow:0 1px 2px rgba(0,0,0,.6),inset 0 -1px 1px rgba(0,0,0,.25)}
.mx-tojpg .sl{left:18px;right:18px;bottom:9px;height:6px;border-radius:3px;background:#05070a;box-shadow:inset 0 2px 2px #000,0 1px 0 rgba(255,255,255,.14)}
.mx-tojpg .pr{left:56px;top:68px;width:136px;height:118px;padding:7px;background:linear-gradient(#fff,#f5f4f0);border-radius:2px;box-shadow:0 1px 1.5px rgba(20,25,40,.22),0 8px 14px -8px rgba(20,25,40,.4);transform-origin:50% 0}
.mx-tojpg .ph{left:7px;right:7px;top:7px;bottom:22px;border-radius:1px;overflow:hidden;background:linear-gradient(#fdfcfa,#f1efe9)}
.mx-tojpg .ph u{left:8px;top:7px;width:46px;height:5px;border-radius:2px;background:#1F2B4D}
.mx-tojpg .ph em{left:8px;top:17px;width:56px;height:52px;border-radius:2px}
.mx-tojpg .ph .ln{left:70px;right:8px;top:17px;height:52px}
.mx-tojpg .dv{inset:7px 7px 22px;background:#ece9e2}
.mx-tojpg .pr s{left:8px;bottom:7px;text-decoration:none;color:#9aa1ae;font-size:7px;letter-spacing:.08em}`,
html:`<i class="sh pl" style="left:166px;top:166px;width:120px;height:30px"></i><i class="sh" style="left:20px;top:70px;width:210px;height:22px;opacity:.6"></i>`
 +[0,1].map(i=>`<div class="pr mv"><div class="ph"><u></u><em style="background:${i?"linear-gradient(#9cc4ea,#f2d2b4 70%,#d9967a)":"linear-gradient(#f6c48a,#e5634d 60%,#7d3a3a)"}"></em><i class="ln"></i></div><i class="dv"></i><s>PAGE ${i+1} · JPG</s></div>`).join("")
 +`<div class="bd gr"><span class="lcd pc"></span><i class="bt al" style="left:112px"></i><i class="bt al" style="left:138px"></i><i class="go"></i><i class="sl"></i></div>`,
init(el,q){return{pr:[...el.querySelectorAll(".pr")],dv:[...el.querySelectorAll(".dv")],pc:q(".pc"),go:q(".go"),pl:q(".pl")}},
render(p,o,_,f){const{seg,io,eo,ei,lerp}=M;let pg=0,act=0;
  o.pr.forEach((e,i)=>{const b=i*.44,t=seg(p,.04+b,.34+b),st=t-Math.sin(t*Math.PI*14)/(Math.PI*14),d=seg(p,.36+b,.5+b),dd=io(d);
    if(t>0)pg=i+1;if(t>0&&t<1)act=1;
    const hid=(1-st)*118,x=lerp(0,128+i*4,dd),y=lerp(-hid,92-i*3,dd)+Math.sin(d*Math.PI)*-16,r=lerp(0,i?-5:7,eo(d)),s=lerp(1,.52,dd);
    e.style.clipPath=d>0?"none":`inset(${hid}px 0 0)`;e.style.opacity=t>0?f:0;e.style.zIndex=d>0?1+i:0;
    M.tf(e,`translate(${x}px,${y}px) rotate(${r}deg) scale(${s})`);o.dv[i].style.opacity=1-M.cl(t*1.25-.1)});
  o.pl.style.opacity=f*M.seg(p,.36,.5);o.pc.textContent=`PG ${Math.max(pg,1)}/2 → JPG`;o.go.style.filter=act?"brightness(1.15) drop-shadow(0 0 5px #F7941D)":"none"}});
