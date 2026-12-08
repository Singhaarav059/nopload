/* Merge PDF: three files drop into a jogger tray, square up, and a binder clip snaps shut on them. */
M.def("merge",{dur:5400,
css:`.mx-merge .tr{left:92px;top:22px;width:136px;height:160px;border-radius:12px}
.mx-merge .tr:before{content:"";position:absolute;inset:7px;border-radius:7px;background:linear-gradient(160deg,rgba(255,255,255,.7),rgba(255,255,255,0) 40%),linear-gradient(#e9ecf0,#d4d9e0);box-shadow:inset 0 1px 3px rgba(20,25,40,.25)}
.mx-merge .bs{left:78px;top:172px;width:164px;height:22px;border-radius:7px}
.mx-merge .ct{left:47px;top:5px;width:70px;height:12px;font-size:8px}
.mx-merge .d{left:110px;top:44px;width:100px;height:128px;transform-origin:50% 100%}
.mx-merge .d b{top:-5px;width:22px;height:8px;border-radius:2px 2px 0 0}
.mx-merge .d u{left:12%;top:12px;width:46%;height:5px;border-radius:2px;background:#1F2B4D;opacity:.7}
.mx-merge .d .ln{top:24px;bottom:16px}
.mx-merge .cl{left:124px;top:26px;width:72px;height:56px}
.mx-merge .bd{left:0;bottom:0;width:72px;height:28px;clip-path:polygon(9% 0,91% 0,100% 100%,0 100%);background:linear-gradient(#41485a,#12151c 70%,#2a2f3a);transform-origin:50% 0}
.mx-merge .bd:after{content:"";position:absolute;left:12%;right:12%;top:3px;height:2px;border-radius:2px;background:rgba(255,255,255,.35)}
.mx-merge .hd{bottom:22px;width:30px;height:30px;border:3px solid #d7dbe1;border-bottom:0;border-radius:15px 15px 2px 2px;box-shadow:inset 0 1px 0 rgba(0,0,0,.25),0 1px 0 rgba(255,255,255,.8);transform-origin:50% 100%}
.mx-merge .out{left:198px;top:150px}`,
html:`<i class="sh" style="left:62px;top:182px;width:196px;height:24px"></i><i class="tr al"></i><i class="d pg mv"><b style="left:10px;background:#E5634D"></b><u></u><i class="ln"></i></i><i class="d pg mv"><b style="left:40px;background:#3A8DDE"></b><u></u><i class="ln"></i></i><i class="d pg mv"><b style="left:70px;background:var(--ac)"></b><u></u><i class="ln"></i></i><div class="cl mv"><i class="bd"></i><i class="hd" style="left:7px"></i><i class="hd" style="right:7px"></i></div><div class="bs gr"><span class="lcd ct"></span></div><span class="tag out mv">merged.pdf · 12 pp</span>`,
init(el,q){return{d:[...el.querySelectorAll(".d")],cl:q(".cl"),bd:q(".bd"),h:[...el.querySelectorAll(".hd")],ct:q(".ct"),out:q(".out"),
  from:[[-170,10,-16],[0,-190,7],[170,-10,14]],rest:[[-5,3,-2.5],[4,-2,2],[-1,1,-1]]}},
render(p,o,_,f){const{seg,io,eo,bk,lerp}=M;let n=0;
  const jog=seg(p,.5,.6),sh=Math.sin(jog*Math.PI*5)*1.6*(1-jog);
  o.d.forEach((e,i)=>{const t=seg(p,.04+i*.15,.2+i*.15),k=bk(t),a=o.from[i],r=o.rest[i],j=io(jog);if(t>0)n=i+1;
    e.style.opacity=t>0?f:0;
    M.tf(e,`translate(${lerp(a[0],r[0]*(1-j)+sh,k)+i*1.4}px,${lerp(a[1],r[1]*(1-j),k)+i*1.4}px) rotate(${lerp(a[2],r[2]*(1-j),eo(t))}deg)`)});
  const c=eo(seg(p,.6,.72)),s=seg(p,.72,.8),fo=io(seg(p,.74,.86));
  M.tf(o.cl,`translateY(${(c-1)*110}px)`);M.tf(o.bd,`scaleY(${1-.12*Math.sin(s*Math.PI)})`);
  o.h.forEach((e,i)=>M.tf(e,`rotate(${(i?7:-7)*(1-fo)}deg) scaleY(${lerp(1,-.85,fo)})`));
  o.ct.textContent=p<.72?`FILES ${n}/3`:"1 PDF · 12P";
  const t=bk(seg(p,.86,.98));o.out.style.opacity=M.cl(t)*f;M.tf(o.out,`translateY(${(1-t)*8}px)`)}});
