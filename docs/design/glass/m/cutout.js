/* Remove background: a loupe sweeps the photo; behind it the scene breaks into dust and the subject lifts free. */
M.def("cutout",{dur:5600,
css:`.mx-cutout .fr{left:36px;top:26px;width:200px;height:166px;border-radius:10px;padding:7px;background:linear-gradient(#fff,#f3f2ee);box-shadow:0 1px 2px rgba(20,25,40,.25),0 14px 24px -12px rgba(20,25,40,.45)}
.mx-cutout .ck,.mx-cutout .sc{inset:7px;border-radius:5px}
.mx-cutout .ck{background:repeating-conic-gradient(#e3e6eb 0 25%,#fbfbfc 0 50%) 0 0/12px 12px}
.mx-cutout .sc{overflow:hidden;background:radial-gradient(circle at 72% 30%,#fff3dc 0 9%,rgba(255,243,220,0) 10%),linear-gradient(#bfd8ef,#f4dcc4 62%,#e9b892)}
.mx-cutout .sc i{border-radius:50%}
.mx-cutout .vs{left:86px;top:52px;width:72px;height:112px;filter:drop-shadow(0 2px 2px rgba(15,20,35,.25))}
.mx-cutout .vs i{left:50%;transform:translateX(-50%)}
.mx-cutout .vb{bottom:0;width:66px;height:74px;border-radius:46% 46% 40% 40%/50% 50% 34% 34%;background:radial-gradient(circle at 34% 30%,#8aa0d6,#3a4f86 38%,#1F2B4D 70%,#141c33)}
.mx-cutout .vn{bottom:66px;width:22px;height:34px;border-radius:4px 4px 10px 10px;background:linear-gradient(90deg,#1a2442,#4b5f99 40%,#2a3a66 70%,#172040)}
.mx-cutout .vr{bottom:98px;width:30px;height:8px;border-radius:50%;background:linear-gradient(#5a6ea6,#1F2B4D)}
.mx-cutout .vh{left:18px;bottom:22px;width:7px;height:34px;border-radius:50%;background:linear-gradient(rgba(255,255,255,.65),rgba(255,255,255,0));transform:rotate(14deg)}
.mx-cutout .ed{top:33px;width:2px;height:152px;background:linear-gradient(rgba(255,255,255,0),#fff 20%,#fff 80%,rgba(255,255,255,0));box-shadow:0 0 8px 2px rgba(247,148,29,.55)}
.mx-cutout .du{width:4px;height:4px;border-radius:50%;background:#e9b892}
.mx-cutout .ln{left:0;top:0;width:66px;height:66px;border-radius:50%;background:radial-gradient(circle at 32% 28%,rgba(255,255,255,.75),rgba(255,255,255,.08) 34%,rgba(255,255,255,0) 60%),radial-gradient(circle,rgba(200,225,255,.05) 55%,rgba(31,43,77,.22));box-shadow:0 0 0 5px #e4e7eb,0 0 0 6px #9aa1ab,inset 0 0 0 1px rgba(255,255,255,.7),inset 0 -6px 10px rgba(31,43,77,.12),0 12px 18px -6px rgba(15,20,35,.45)}
.mx-cutout .hn{left:56px;top:58px;width:13px;height:46px;border-radius:7px;transform-origin:50% 0;transform:rotate(-42deg)}
.mx-cutout .out{left:196px;top:176px}`,
html:`<i class="sh" style="left:30px;top:178px;width:214px;height:30px"></i><div class="fr"><i class="ck"></i><div class="sc"><i style="left:-30px;top:104px;width:160px;height:90px;background:#e7ad87"></i><i style="left:90px;top:112px;width:170px;height:80px;background:#dd9b78"></i><i style="left:70px;top:142px;width:60px;height:10px;background:rgba(80,40,30,.25);filter:blur(3px)"></i></div></div><i class="ed mv"></i><div class="dz"></div><div class="vs"><i class="vn"></i><i class="vr"></i><i class="vb"><i class="vh"></i></i></div><div class="lz mv"><i class="hn gr"></i><i class="ln"></i></div><span class="tag out mv">PNG · transparent</span>`,
init(el,q){const z=q(".dz"),d=[];for(let i=0;i<30;i++){const e=document.createElement("i");e.className="du";e.style.background=["#e9b892","#bfd8ef","#dd9b78","#f4dcc4"][i%4];z.append(e);
  d.push({e,y:40+((i*53)%140),dx:-10-(i*37)%34,dy:-14-(i*29)%30,s:.6+(i%5)*.22})}
  return{sc:q(".sc"),ed:q(".ed"),lz:q(".lz"),vs:q(".vs"),out:q(".out"),d}},
render(p,o,_,f){const{seg,io,eo,bk,lerp}=M,w=seg(p,.12,.72),x=lerp(43,229,io(w));
  o.sc.style.clipPath=`inset(0 0 0 ${M.cl(x-43,0,186)}px)`;o.ed.style.left=x+"px";o.ed.style.opacity=w>0&&w<1?f:0;
  const li=seg(p,0,.12),lo=seg(p,.74,.88),lx=x-33+(1-eo(li))*-40+eo(lo)*90,ly=100+Math.sin(w*Math.PI*2)*28-(1-eo(li))*20;
  M.tf(o.lz,`translate(${lx}px,${ly-33}px) rotate(${(w-.5)*10}deg)`);o.lz.style.opacity=f*M.cl(li*2)*(1-M.cl(lo*3));
  o.d.forEach((d,i)=>{const px=43+(i*41)%186,t=M.cl((x-px)/70),a=t>0&&t<1?(1-t*t)*f:0;d.e.style.opacity=a;M.tf(d.e,`translate(${px+d.dx*eo(t)}px,${d.y+d.dy*eo(t)}px) scale(${d.s*(1-t*.5)})`)});
  const u=bk(seg(p,.8,.94));M.tf(o.vs,`translateY(${-7*u}px)`);o.vs.style.filter=`drop-shadow(0 ${2+10*u}px ${2+7*u}px rgba(15,20,35,${.25+.1*u}))`;
  o.out.style.opacity=M.cl(u)*f;M.tf(o.out,`translateY(${(1-u)*8}px)`)}});
