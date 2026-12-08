/* Protect PDF: the file drops through the vault slot, the dial dials its code, the bolts throw. */
M.def("protect",{dur:5800,
css:`.mx-protect .fm{left:46px;top:12px;width:228px;height:196px;border-radius:20px}
.mx-protect .dr{left:58px;top:24px;width:204px;height:172px;border-radius:13px;background:repeating-linear-gradient(90deg,rgba(255,255,255,.0) 0 2px,rgba(255,255,255,.35) 2px 3px),linear-gradient(160deg,#f7f8fa,#cfd4db 55%,#b5bbc4)}
.mx-protect .dr:before{content:"";position:absolute;inset:6px;border-radius:9px;box-shadow:inset 0 1px 0 rgba(0,0,0,.12),inset 0 -1px 0 rgba(255,255,255,.8),0 1px 0 rgba(255,255,255,.7)}
.mx-protect .rv{width:7px;height:7px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,#a9afb8 60%,#6f7682)}
.mx-protect .sl{left:46px;top:14px;width:112px;height:7px;border-radius:4px;background:#0a0d13;box-shadow:inset 0 2px 2px #000,0 1px 0 #fff}
.mx-protect .doc{left:56px;top:-6px;width:92px;height:96px}
.mx-protect .doc u{left:10px;top:10px;width:40px;height:5px;border-radius:2px;background:#1F2B4D;opacity:.7}
.mx-protect .doc .ln{top:22px;bottom:10px}
.mx-protect .kn{left:20px;top:52px;width:100px;height:100px;border-radius:50%;background:repeating-conic-gradient(#8f96a1 0 1.5deg,#eef0f3 1.5deg 4deg);box-shadow:0 3px 6px rgba(15,20,35,.35),0 12px 20px -8px rgba(15,20,35,.45)}
.mx-protect .fc{inset:7px;border-radius:50%;background:radial-gradient(circle at 50% 50%,rgba(0,0,0,0) 56%,rgba(31,43,77,.55) 57% 58%,rgba(0,0,0,0) 59%),repeating-conic-gradient(rgba(31,43,77,.55) 0 .8deg,rgba(0,0,0,0) .8deg 9deg),radial-gradient(circle at 40% 32%,#fdfdfe,#d3d8df 60%,#aab1bb);-webkit-mask:radial-gradient(circle,#000 0 99%,#000 0);box-shadow:inset 0 1px 2px rgba(255,255,255,.9),inset 0 -2px 4px rgba(15,20,35,.25)}
.mx-protect .fc:before{content:"";position:absolute;inset:20px;border-radius:50%;background:radial-gradient(circle at 38% 30%,#596276,#1d222c 70%);box-shadow:0 2px 4px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.25)}
.mx-protect .fc:after{content:"";position:absolute;left:41px;top:9px;width:4px;height:9px;border-radius:2px;background:var(--ac)}
.mx-protect .ix{left:65px;top:43px;border:5px solid transparent;border-top:7px solid var(--ac);filter:drop-shadow(0 1px 0 rgba(0,0,0,.3))}
.mx-protect .cd{left:128px;top:74px;width:62px;height:20px;font-size:10px}
.mx-protect .st{left:130px;top:104px;color:#5d6579;font-size:8px;letter-spacing:.1em}
.mx-protect .st .led{left:52px;top:-1px}
.mx-protect .bo{width:20px;height:11px;border-radius:3px}
.mx-protect .rc{left:262px;width:14px;height:15px;border-radius:3px;background:#0a0d13;box-shadow:inset 0 2px 2px #000}
.mx-protect .out{left:170px;top:168px}`,
html:`<i class="sh" style="left:40px;top:186px;width:240px;height:30px"></i><i class="fm gr"></i>`+[44,96,148].map(y=>`<i class="rc" style="top:${y+4}px"></i><i class="bo ch" style="top:${y+6}px"></i>`).join("")
 +`<div class="dr"><i class="sl"></i><div class="doc pg mv"><u></u><i class="ln"></i></div>`+[[12,12],[185,12],[12,153],[185,153]].map(([x,y])=>`<i class="rv" style="left:${x}px;top:${y}px"></i>`).join("")
 +`<div class="kn"><i class="fc"></i></div><i class="ix"></i><span class="lcd cd"></span><span class="st">SEALED<i class="led"></i></span></div><span class="tag out mv">AES-256 · locked</span>`,
init(el,q){return{doc:q(".doc"),fc:q(".fc"),cd:q(".cd"),led:q(".led"),bo:[...el.querySelectorAll(".bo")],out:q(".out"),st:q(".st")}},
render(p,o,_,f){const{seg,io,eo,bk,lerp}=M;
  const d=io(seg(p,.02,.2));M.tf(o.doc,`translateY(${-40+d*100}px)`);o.doc.style.clipPath=`inset(0 0 ${M.cl(33+d*100,0,96)}px)`;
  const a=io(seg(p,.22,.36)),b=io(seg(p,.38,.5)),c=io(seg(p,.52,.62)),ang=a*432-b*250+c*118;M.tf(o.fc,`rotate(${ang}deg)`);
  const code=["12","40","07"].map((s,i)=>[a,b,c][i]>=1?s:"--");o.cd.textContent=code.join(" ");
  const t=bk(seg(p,.66,.78));o.bo.forEach(e=>{e.style.left=lerp(238,254,t)+"px"});
  const lk=p>.74;o.led.classList.toggle("on",lk||p>.2&&Math.sin(p*90)>0);
  o.st.firstChild.textContent=lk?"LOCKED":p>.2?"DIALING":"OPEN";
  const u=bk(seg(p,.8,.94));o.out.style.opacity=M.cl(u)*f;M.tf(o.out,`translateY(${(1-u)*8}px)`)}});
