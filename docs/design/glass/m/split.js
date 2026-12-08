/* Split PDF: a trimmer rail comes down on the page strip, the cutter runs the line, the halves part. */
M.def("split",{dur:5600,
css:`.mx-split .mt{left:18px;top:16px;width:284px;height:186px;border-radius:12px;background:linear-gradient(90deg,rgba(31,43,77,.06) 1px,transparent 1px) 6px 0/12px 12px,linear-gradient(rgba(31,43,77,.06) 1px,transparent 1px) 0 6px/12px 12px,linear-gradient(#fbfbfc,#eceef1);box-shadow:inset 0 1px 0 #fff,inset 0 0 0 1px rgba(31,43,77,.08),0 1px 2px rgba(20,25,40,.2),0 14px 26px -12px rgba(20,25,40,.4)}
.mx-split .mt:before{content:"";position:absolute;left:14px;right:14px;top:8px;height:6px;background:repeating-linear-gradient(90deg,rgba(31,43,77,.35) 0 1px,transparent 1px 6px)}
.mx-split .gd{left:159px;top:30px;width:2px;height:158px;background:repeating-linear-gradient(var(--ac) 0 4px,transparent 4px 8px);opacity:.5}
.mx-split .hf{top:66px;height:84px;display:flex;filter:drop-shadow(0 1px 1px rgba(20,25,40,.18)) drop-shadow(0 6px 8px rgba(20,25,40,.12))}
.mx-split .hf .pg{position:relative;width:52px;height:84px;margin-right:2px}
.mx-split .hf u{left:7px;top:8px;width:24px;height:4px;border-radius:2px;background:#1F2B4D;opacity:.65}
.mx-split .hf .ln{top:18px;bottom:16px}
.mx-split .hf s{left:0;right:0;bottom:5px;text-align:center;text-decoration:none;color:#9aa1ae;font-size:7px}
.mx-split .cut{left:159px;top:62px;width:2px;background:linear-gradient(#fff,#ffd9a8);box-shadow:0 0 6px rgba(247,148,29,.8)}
.mx-split .rl{left:148px;top:6px;width:24px;height:208px}
.mx-split .rl i.r{left:3px;top:0;width:18px;height:208px;border-radius:5px;background:linear-gradient(90deg,#b9bfc8,#fafbfc 40%,#d6dae0 60%,#9ea5b0);box-shadow:inset 0 1px 0 #fff,0 2px 3px rgba(20,25,40,.3)}
.mx-split .hd{left:-3px;width:30px;height:38px;border-radius:8px}
.mx-split .hd:after{content:"";position:absolute;left:8px;top:12px;width:14px;height:14px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffd6a0,var(--ac) 55%,#b75f00);box-shadow:0 1px 2px rgba(0,0,0,.5)}
.mx-split .rs{left:150px;top:10px;width:30px;height:206px;border-radius:12px;background:rgba(15,20,35,.28);filter:blur(5px)}
.mx-split .lb{top:160px}`,
html:`<i class="mt"></i><i class="gd"></i><div class="hf a mv" style="left:52px"></div><div class="hf b mv" style="left:162px"></div><i class="cut"></i><i class="rs"></i><div class="rl"><i class="r"></i><i class="hd gr"></i></div><span class="tag lb a2 mv" style="left:72px">pp 1–2</span><span class="tag lb b2 mv" style="left:184px">pp 3–4</span>`,
init(el,q){const a=q(".hf.a"),b=q(".hf.b");[1,2,3,4].forEach(n=>(n<3?a:b).insertAdjacentHTML("beforeend",`<i class="pg"><u></u><i class="ln"></i><s>${n}</s></i>`));
  return{a,b,cut:q(".cut"),rl:q(".rl"),rs:q(".rs"),hd:q(".hd"),l:[q(".a2"),q(".b2")]}},
render(p,o,_,f){const{seg,io,eo,ei,bk,lerp}=M;
  const s=eo(seg(p,0,.14)),dn=eo(seg(p,.12,.26)),run=io(seg(p,.28,.6)),up=ei(seg(p,.6,.72)),pt=bk(seg(p,.7,.84));
  const y=(1-s)*150;o.a.style.top=o.b.style.top=66+y+"px";
  M.tf(o.a,`translateX(${-14*pt}px) rotate(${-1.5*pt}deg)`);M.tf(o.b,`translateX(${14*pt}px) rotate(${1.5*pt}deg)`);
  const ry=p<.6?(dn-1)*230:-230*up,lift=p<.6?1-dn:up;
  M.tf(o.rl,`translateY(${ry}px) scale(${1+.05*lift})`);M.tf(o.rs,`translate(${8+18*lift}px,${ry+10+16*lift}px)`);o.rs.style.opacity=(1-lift)*f;
  o.hd.style.top=lerp(8,166,run)+"px";
  o.cut.style.height=M.cl(lerp(8,166,run)+14-62,0,88)+"px";o.cut.style.opacity=f*(1-seg(p,.66,.72));
  o.l.forEach(e=>{const t=bk(seg(p,.84,.96));e.style.opacity=M.cl(t)*f;M.tf(e,`translateY(${(1-t)*8}px)`)})}});
