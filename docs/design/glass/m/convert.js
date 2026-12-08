/* Convert image: a split-flap format board clatters from JPG to PNG while the photo waits beneath it. */
M.def("convert",{dur:5600,
css:`.mx-convert .hs{left:42px;top:14px;width:236px;height:118px;border-radius:16px}
.mx-convert .hs b{left:16px;top:9px;color:rgba(255,255,255,.4);letter-spacing:.16em;font-size:7.5px}
.mx-convert .hs .led{right:16px;top:9px}
.mx-convert .md{top:26px;width:60px;height:80px;border-radius:6px;background:#0c0f15;box-shadow:inset 0 1px 2px #000,0 1px 0 rgba(255,255,255,.12);perspective:220px}
.mx-convert .h{left:3px;right:3px;height:37px;overflow:hidden;border-radius:4px;background:linear-gradient(#2a303c,#1b2029);backface-visibility:hidden}
.mx-convert .h.t{top:3px;border-radius:4px 4px 1px 1px;transform-origin:50% 100%}
.mx-convert .h.b{top:40px;border-radius:1px 1px 4px 4px;transform-origin:50% 0;background:linear-gradient(#1d222b,#161a22)}
.mx-convert .h span{left:0;right:0;height:74px;text-align:center;font:700 52px/74px "Geist Mono",ui-monospace,monospace;color:#f3efe7;text-shadow:0 1px 0 rgba(0,0,0,.5)}
.mx-convert .h.b span{top:-37px}
.mx-convert .md:after{content:"";position:absolute;left:0;right:0;top:39.5px;height:1px;background:#000;box-shadow:0 1px 0 rgba(255,255,255,.06)}
.mx-convert .ax{top:37px;width:4px;height:6px;border-radius:1px;background:linear-gradient(#cfd4db,#7d848f)}
.mx-convert .cd{left:104px;top:150px;width:112px;height:66px;border-radius:7px;padding:5px;background:#fff;box-shadow:0 1px 2px rgba(20,25,40,.25),0 10px 18px -10px rgba(20,25,40,.45)}
.mx-convert .cd i{inset:5px;border-radius:3px}
.mx-convert .im{background:radial-gradient(circle at 70% 34%,#fff4dc 0 8%,rgba(0,0,0,0) 9%),linear-gradient(#f6c48a,#e5634d 62%,#8a3f40)}
.mx-convert .ck{background:repeating-conic-gradient(#e3e6eb 0 25%,#fbfbfc 0 50%) 0 0/8px 8px}
.mx-convert .nm{right:-10px;top:-9px}`,
html:`<i class="sh" style="left:96px;top:202px;width:128px;height:22px"></i><i class="sh" style="left:34px;top:120px;width:252px;height:24px;opacity:.7"></i><div class="cd mv"><i class="ck"></i><i class="im"></i><span class="tag nm"></span></div><div class="hs gr"><b>FORMAT</b><i class="led"></i></div>`,
init(el,q){const hs=q(".hs"),A="ABCDEFGHIJKLMNOPQRSTUVWXYZ",seq=(a,b)=>{const s=[];let i=A.indexOf(a);while(A[i]!=b){s.push(A[i]);i=(i+1)%26}s.push(b);return s},
  m=[seq("J","P"),seq("P","N"),seq("G","G")].map((s,i)=>{hs.insertAdjacentHTML("beforeend",`<div class="md" style="left:${22+i*68}px"><i class="h t s1"><span></span></i><i class="h b s2"><span></span></i><i class="h t fa"><span></span></i><i class="h b fb"><span></span></i></div>`);
   const d=hs.lastChild;return{s,t:d.querySelector(".s1 span"),b:d.querySelector(".s2 span"),fa:d.querySelector(".fa"),fb:d.querySelector(".fb"),a1:d.querySelector(".fa span"),b1:d.querySelector(".fb span")}});
  [0,1].forEach(i=>hs.insertAdjacentHTML("beforeend",`<i class="ax" style="left:${82+i*68}px"></i>`));
  return{m,cd:q(".cd"),im:q(".im"),nm:q(".nm"),led:q(".led")}},
render(p,o,_,f){const{seg,io,eo,bk}=M,w=seg(p,.22,.7);
  o.m.forEach((m,i)=>{const n=m.s.length-1,t=seg(w,i*.12,i*.12+.62),x=t*n,k=Math.min(Math.floor(x),n-1),r=n?x-k:1;
    const cur=n?m.s[k]:m.s[0],nxt=n?m.s[k+1]:m.s[0],done=!n||t>=1;
    m.t.textContent=done?m.s[n]:nxt;m.b.textContent=done?m.s[n]:cur;m.a1.textContent=cur;m.b1.textContent=nxt;
    m.fa.style.display=m.fb.style.display=done||t<=0?"none":"block";
    if(t<=0){m.t.textContent=m.b.textContent=m.s[0]}
    M.tf(m.fa,`rotateX(${-90*M.cl(r*2)}deg)`);M.tf(m.fb,`rotateX(${90-90*M.cl(r*2-1)}deg)`);
    m.fa.style.visibility=r<.5?"visible":"hidden";m.fb.style.visibility=r>=.5?"visible":"hidden"});
  const a=eo(seg(p,0,.18)),v=seg(p,.72,.86);M.tf(o.cd,`translateX(${(a-1)*200}px) translateY(${-3*bk(v)*(1-v)}px)`);
  o.im.style.clipPath=v>0?`inset(0 round ${3+20*io(v)}px)`:"inset(0 round 3px)";o.im.style.opacity=1-.08*v;
  o.nm.textContent=p<.7?"IMG_2041.jpg":"IMG_2041.png";o.nm.style.color=p<.7?"#1F2B4D":"#C76A00";o.led.classList.toggle("on",w>0&&w<1)}});
