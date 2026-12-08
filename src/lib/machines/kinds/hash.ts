// Hash / checksum / HMAC: the file feeds into the housing while the handwheel
// turns, and a steel tag slides out with its fingerprint stamped in, digit by digit.
import { P, SH, doc, eo, io, lerp, op, ph, pop, seg, tf, tx, on, xy, type Def } from "../core";

const def: Def = {
  cyc: 1.4,
  css: `.mx-hash .sl{border-radius:2px;background:#0E0F11;box-shadow:inset 0 1px 2px #000,0 1px 0 rgba(255,255,255,.12)}
.mx-hash .tg{border-radius:4px;background:linear-gradient(var(--s1),var(--s2));box-shadow:inset 0 1px 0 var(--hi),inset 0 -1px 0 var(--lo),0 2px 4px -1px var(--sh)}
.mx-hash .hx{left:20px;top:10px;font-size:8px;letter-spacing:.1em;color:var(--c4);text-shadow:0 1px 0 rgba(255,255,255,.55);white-space:nowrap}
.mx-hash .hl{left:7px;top:11px;width:7px;height:7px;border-radius:50%;background:var(--bed);box-shadow:inset 0 1px 1px var(--lo)}
.mx-hash .wh{border-radius:50%}
.mx-hash .sp{width:3px;border-radius:2px}`,
  html: (v) => {
    let s = SH(40, 184, 250, 16);
    s += P("", 110, -70, 70, 98, "", "overflow:hidden", doc(v, 56, 70, 7, 20, "dc"));
    s += P("", 196, 108, 120, 32, "", "overflow:hidden", P("tg", 0, 2, 112, 28, "tg", "", P("hl", 7, 11, 7, 7) + P("hx", 20, 9, 90, 10, "hx")));
    s += P("rb", 84, 28, 124, 156, "", "border-radius:12px", P("sl", 22, 2, 80, 4) + P("al", 16, 20, 92, 26, "", "border-radius:5px", P("lcd", 30, 5, 56, 16, "ct", "font-size:7.5px") + P("led", 12, 10.5, 5, 5, "led")) + P("sl", 108, 82, 4, 32));
    s += P("al wh", 44, 82, 52, 52, "wh", "", P("rod sp", 24.5, 4, 3, 44) + P("rod sp", 24.5, 4, 3, 44, "", "transform:rotate(60deg)") + P("rod sp", 24.5, 4, 3, 44, "", "transform:rotate(-60deg)") + P("rb", 20, 20, 12, 12, "", "border-radius:50%"));
    return s + P("tag", 196, 150, 98, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const hex = Array.from({ length: 12 }, (_, i) => "0123456789abcdef"[Math.floor((((v.seed * 9973 + i * 0.618) % 1) * 16))]).join("");
    const c = ph(f, 1.4);
    tf(r.dc[0], xy(0, f.on ? lerp(0, 76, io(seg(c, 0, 0.8))) : 76));
    op(r.dc[0], f.on ? 1 - seg(c, 0.75, 0.8) : 0);
    tf(r.wh[0], `rotate(${(f.t * 160).toFixed(1)}deg)`);
    const shown = f.d > 0 ? 12 : Math.floor(f.p * 12);
    tx(r.hx[0], hex.slice(0, shown).replace(/(.{4})/g, "$1 ").trim());
    tf(r.tg[0], xy(lerp(-112, -8, Math.max(f.p, eo(seg(f.d, 0, 0.5)))), 0));
    const algo = /md5/.test(v.slug) ? "MD5" : /hmac/.test(v.slug) ? "HMAC" : /crc/.test(v.slug) ? "CRC32" : "SHA-256";
    tx(r.ct[0], algo);
    on(r.led[0], "on", f.on);
    tx(r.tag[0], `${hex.slice(0, 8)}…`);
    pop(r.tag[0], f.d);
  },
};
export default def;
