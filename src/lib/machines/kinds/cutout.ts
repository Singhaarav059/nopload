// Cut out: a reading loupe passes over the photo; where it has been, the
// background is gone (a checkerboard shows through) and the subject stays. At the
// end the subject lifts off the print.
import { P, clip, SH, eo, io, lerp, op, ph, pop, seg, tf, tx, xy, type Def } from "../core";

const def: Def = {
  cyc: 2.6,
  css: `.mx-cutout .ph{border:4px solid var(--pp);border-bottom-width:12px;border-radius:2px;background:linear-gradient(#BCC6CF,#D9DEE3 58%,#8C96A2 58%);box-shadow:0 0 0 .5px var(--lo),0 2px 4px -1px var(--cs),0 12px 20px -14px var(--sh);overflow:hidden}
.mx-cutout .hi{background:#6F7A88;clip-path:polygon(0 100%,0 50%,24% 22%,44% 48%,66% 8%,100% 58%,100% 100%)}
.mx-cutout .ck{background:repeating-conic-gradient(#E9EAEC 0 25%,#FFFFFF 0 50%) 0 0/12px 12px}
:root[data-theme=dark] .mx-cutout .ck{background:repeating-conic-gradient(#BDBFC3 0 25%,#D8DADD 0 50%) 0 0/12px 12px}
.mx-cutout .sb{border-radius:44% 44% 30% 30%/58% 58% 26% 26%;background:linear-gradient(90deg,var(--n2),var(--n1) 40%,#3A4870 55%,var(--n2))}
.mx-cutout .sb:before{content:"";position:absolute;left:30%;right:30%;top:-28%;height:34%;border-radius:3px 3px 0 0;background:inherit}
.mx-cutout .ln{border-radius:50%;background:rgba(240,244,248,.18);box-shadow:inset 0 0 0 4px var(--a2),inset 0 0 0 5px var(--lo),inset 6px 8px 14px -8px rgba(255,255,255,.8),0 6px 12px -6px var(--sh)}
.mx-cutout .hd{border-radius:4px;transform-origin:left center}`,
  html: () => {
    let s = SH(70, 174, 180, 18);
    s += P("ph", 82, 26, 156, 152, "", "", P("hi", 0, 74, 148, 62) + P("ck", 0, 0, 148, 136, "ck") + P("sh", 50, 112, 48, 10, "ss", "opacity:0") + P("sb", 56, 52, 36, 66, "sb"));
    s += P("", 0, 0, 0, 0, "lp", "", P("rb hd", 40, 34, 56, 11, "", "transform:rotate(38deg)") + P("ln", -6, -6, 62, 62));
    return s + P("tag", 210, 150, 70, 16, "tag", "opacity:0");
  },
  draw: (r, f, v) => {
    const k = f.d > 0 ? 1 : io(f.p); // how much background is gone
    const sweep = f.on ? Math.sin(ph(f, 2.6) * Math.PI * 2) * 6 : 0;
    clip(r.ck[0], `inset(0 ${((1 - k) * 100).toFixed(1)}% 0 0)`);
    const x = lerp(68, 222, k) + sweep, y = 60 + Math.sin(f.t * 1.7) * 10 * (f.on ? 1 : 0);
    const away = eo(seg(f.d, 0, 0.5));
    tf(r.lp[0], xy(x + away * 60, y - away * 40));
    op(r.lp[0], 1 - away);
    const lift = eo(seg(f.d, 0.3, 0.8));
    tf(r.sb[0], xy(0, -4 * lift));
    op(r.ss[0], lift);
    tx(r.tag[0], `${v.to === "JPG" ? "PNG" : v.to} · α`);
    pop(r.tag[0], f.d);
  },
};
export default def;
