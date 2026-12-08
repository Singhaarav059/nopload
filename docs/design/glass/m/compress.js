/* Compress PDF: a bench press squeezes the loose stack flat while the size readout falls. */
M.def("compress",{dur:5600,still:.66,
css:`.mx-compress .bs{left:34px;top:166px;width:252px;height:24px;border-radius:6px;background:linear-gradient(#fdfdfe 0 5px,#b9bfc8 5px 6px,#e6e9ed 6px,#aeb4be);box-shadow:inset 0 -1px 0 rgba(0,0,0,.15),0 1px 1px rgba(20,25,40,.2),0 10px 18px -8px rgba(20,25,40,.45)}
.mx-compress .col{top:34px;width:10px;height:134px;border-radius:3px}
.mx-compress .bm{left:38px;top:16px;width:244px;height:32px;border-radius:9px}
.mx-compress .bm b{left:14px;top:12px;color:rgba(255,255,255,.42);letter-spacing:.14em;font-size:8px}
.mx-compress .bm .led{left:94px;top:13px}
.mx-compress .sz{right:9px;top:7px;width:78px;height:18px;font-size:10px}
.mx-compress .rod{left:153px;top:47px;width:14px;border-radius:0 0 2px 2px}
.mx-compress .pl{left:46px;width:228px;height:15px;border-radius:4px}
.mx-compress .pl:after{content:"";position:absolute;left:30px;right:30px;bottom:-1px;height:2px;border-radius:2px;background:var(--ac);box-shadow:0 0 6px var(--ac)}
.mx-compress .pl i{top:2px;width:22px;height:11px;border-radius:3px;background:linear-gradient(#4a5160,#262b35);box-shadow:inset 0 1px 0 rgba(255,255,255,.25)}
.mx-compress .s{left:0;width:132px;height:4px;border-radius:2px;background:linear-gradient(#fff,#e4e3de);box-shadow:0 .5px 0 rgba(20,25,40,.28),0 0 0 .4px rgba(20,25,40,.12)}
.mx-compress .stk{left:94px;top:0;width:132px;height:168px}
.mx-compress .out{left:124px;top:126px;font-size:9px}
.mx-compress .out em{font-style:normal;color:#C76A00}`,
html:`<i class="sh" style="left:26px;top:178px;width:268px;height:26px"></i><i class="bs"></i><i class="col ch" style="left:54px"></i><i class="col ch" style="left:256px"></i><i class="rod ch"></i><div class="stk mv"></div><div class="pl al"><i style="left:4px"></i><i style="right:4px"></i></div><div class="bm gr"><b>AK·PRESS</b><i class="led"></i><span class="lcd sz"></span></div><span class="tag out mv"></span>`,
init(el,q){const k=q(".stk"),s=[];for(let i=0;i<7;i++){const e=document.createElement("i");e.className="s";k.append(e);s.push(e)}
  return{s,k,pl:q(".pl"),rod:q(".rod"),sz:q(".sz"),led:q(".led"),out:q(".out"),fx:[-5,4,-2,6,-4,3,-1],fr:[-1.6,1.2,-.6,1.8,-1.1,.7,0]}},
render(p,o,_,f){const{seg,io,eo,bk,lerp}=M,a=eo(seg(p,0,.14)),b=io(seg(p,.14,.3)),c=io(seg(p,.3,.62)),d=io(seg(p,.7,.84)),e=seg(p,.84,1);
  const g=lerp(7,2.2,c),H=4+6*g,top=168-H,open=70,contact=168-(4+6*7);
  let pb=p<.3?lerp(open,contact,b):p<.7?top:lerp(top,open,d);
  if(p>.62&&p<.7)pb+=Math.sin(seg(p,.62,.7)*Math.PI)*1.2;
  o.k.style.transform=`translateX(${(a-1)*170}px)`;
  o.s.forEach((e,i)=>{M.tf(e,`translate(${o.fx[i]*(1-c)}px,${168-4-i*g}px) rotate(${o.fr[i]*(1-c)}deg)`)});
  o.pl.style.top=pb-15+"px";o.rod.style.height=pb-15-47+"px";
  o.sz.textContent=lerp(4.82,1.21,c).toFixed(2)+" MB";
  o.led.classList.toggle("on",p>.14&&p<.72);
  const t=bk(seg(e,0,.6));o.out.innerHTML="1.21 MB&nbsp; <em>−75%</em>";o.out.style.opacity=M.cl(t)*f;M.tf(o.out,`translateY(${(1-t)*8}px) scale(${.9+.1*t})`)}});
