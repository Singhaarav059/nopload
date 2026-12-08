/* OCR: the scan bar sweeps the page; each printed line lifts off as it is read and types itself into the text card. */
M.def("ocr",{dur:6200,
css:`.mx-ocr .bd{left:12px;top:14px;width:178px;height:194px;border-radius:15px}
.mx-ocr .gl{left:22px;top:24px;width:158px;height:174px;border-radius:7px;background:linear-gradient(135deg,rgba(255,255,255,.12),rgba(255,255,255,0) 30%),linear-gradient(#2b3447,#171d29);box-shadow:inset 0 2px 4px rgba(0,0,0,.6),0 1px 0 #fff}
.mx-ocr .pp{left:34px;top:32px;width:134px;height:158px}
.mx-ocr .pp b{left:12px;height:5px;border-radius:3px;background:#3d4556;filter:blur(.5px);opacity:.75}
.mx-ocr .lo{left:12px;top:12px;width:18px;height:18px;border-radius:4px;background:var(--ac);opacity:.85}
.mx-ocr .br{left:22px;width:158px;height:3px;border-radius:2px;background:linear-gradient(90deg,rgba(255,255,255,0),#fff 15%,#fff 85%,rgba(255,255,255,0));box-shadow:0 0 10px 3px rgba(255,190,120,.65)}
.mx-ocr .wa{left:22px;width:158px;height:34px;background:linear-gradient(rgba(255,214,160,.32),rgba(255,214,160,0))}
.mx-ocr .fl{height:5px;border-radius:3px;background:var(--ac);box-shadow:0 0 6px rgba(247,148,29,.6)}
.mx-ocr .cd{left:198px;top:30px;width:112px;height:162px;border-radius:12px;padding:30px 10px 0;background:linear-gradient(rgba(255,255,255,.95),rgba(248,249,251,.9));box-shadow:inset 0 1px 0 #fff,0 0 0 .5px rgba(31,43,77,.14),0 1px 2px rgba(20,25,40,.15),0 14px 24px -12px rgba(20,25,40,.4)}
.mx-ocr .cd h6{left:10px;top:11px;margin:0;font:600 8px "Geist Mono",monospace;color:#9aa1ae;letter-spacing:.08em}
.mx-ocr .cd h6:before{content:"";display:inline-block;width:6px;height:6px;border-radius:2px;background:var(--ac);margin-right:5px;vertical-align:-1px}
.mx-ocr .cd p{position:relative;height:22px;margin:0;font:600 8.5px/22px "Geist Mono",monospace;color:#1F2B4D;white-space:nowrap;border-bottom:1px solid #eef0f3}
.mx-ocr .cd p:after{content:"";display:inline-block;width:1px;height:10px;background:var(--ac);vertical-align:-2px;margin-left:1px;opacity:var(--k,0)}
.mx-ocr .out{left:212px;top:197px}`,
html:`<i class="sh" style="left:6px;top:190px;width:310px;height:28px"></i><i class="bd al"></i><i class="gl"></i><div class="pp pg mv"><i class="lo"></i></div><i class="wa mv"></i><i class="br mv"></i><div class="fz"></div><div class="cd mv"><h6>SCAN.TXT</h6></div><span class="tag out mv">5 lines · 99%</span>`,
init(el,q){const T=["INVOICE 2041","08 Dec 2026","Desk lamp ×2","Shipping  120","TOTAL 4,820"],Y=[44,70,90,108,132],W=[72,50,92,76,86],pp=q(".pp"),cd=q(".cd"),fz=q(".fz");
  const L=T.map((t,i)=>{pp.insertAdjacentHTML("beforeend",`<b style="top:${Y[i]}px;width:${W[i]}px${i==4?";height:7px":""}"></b>`);
   const p=document.createElement("p");cd.append(p);const g=document.createElement("i");g.className="fl";g.style.width=W[i]+"px";fz.append(g);return{t,y:Y[i],p,g}});
  return{L,br:q(".br"),wa:q(".wa"),pp,cd,out:q(".out")}},
render(p,o,_,f){const{seg,io,eo,ei,lerp}=M,s=seg(p,.1,.72),by=p<.72?lerp(32,190,io(s)):lerp(190,32,io(seg(p,.74,.86)));
  o.br.style.top=by+"px";const wt=Math.max(24,by-34);o.wa.style.top=wt+"px";o.wa.style.height=by-wt+"px";const sw=p>.1&&p<.86;o.br.style.opacity=o.wa.style.opacity=sw?f:0;
  o.cd.style.opacity=f*eo(seg(p,0,.1));M.tf(o.cd,`translateX(${(1-eo(seg(p,0,.1)))*16}px)`);
  o.L.forEach((l,i)=>{const ly=32+l.y,t0=.1+.62*io.inv(ly),fl=seg(p,t0,t0+.09),ty=seg(p,t0+.06,t0+.2),n=Math.round(l.t.length*ty);
    l.p.textContent=l.t.slice(0,n);l.p.style.setProperty("--k",ty>0&&ty<1?1:0);
    const tx=208,tyy=30+30+i*23+8;l.g.style.opacity=fl>0&&fl<1?(1-fl)*f:0;M.tf(l.g,`translate(${lerp(46,tx,eo(fl))}px,${lerp(ly,tyy,eo(fl))-Math.sin(fl*Math.PI)*14}px) scaleX(${1-.5*fl})`)});
  const u=M.bk(seg(p,.88,.98));o.out.style.opacity=M.cl(u)*f;M.tf(o.out,`translateY(${(1-u)*6}px)`)}});
/* when does the bar (io-eased from y 32 to 190) reach y: invert numerically */
M.io.inv=y=>{let a=0,b=1;const v=(y-32)/158;for(let i=0;i<18;i++){const m=(a+b)/2;M.io(m)<v?a=m:b=m}return a};
