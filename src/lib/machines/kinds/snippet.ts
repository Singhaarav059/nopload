// Build a snippet (curl, fetch, UTM, links, .gitignore): a hand label maker.
// The dial clicks round, and the embossed strip of code feeds out of the side.
import { P, SH, eo, ph, pop, seg, tf, tx, xy, type Def } from "../core";

const TEXT: [RegExp, string][] = [[/curl/, "curl -X POST -H"], [/fetch/, "await fetch(url, {"], [/axios/, "axios.post(url, d)"], [/httpie/, "http POST :8080"], [/python|requests/, "requests.get(url)"],
  [/utm/, "?utm_source=mail"], [/gitignore/, "node_modules/ .env"], [/whatsapp/, "wa.me/91…?text="], [/youtube|embed/, "<iframe src=…>"], [/commit/, "feat(api): add"], [/query/, "?q=pdf&page=2"], [/branch/, "feat/pdf-split"]];
const def: Def = {
  cyc: 0.6,
  css: `.mx-snippet .tp{overflow:hidden}
.mx-snippet .st2{height:22px;border-radius:2px;background:linear-gradient(#26282C,#1A1B1E);box-shadow:0 2px 3px -1px var(--sh)}
.mx-snippet .st2 b{left:8px;top:6px;font-size:9.5px;letter-spacing:.1em;color:#F1EEE6;text-shadow:0 1px 0 #000,0 -1px 0 rgba(255,255,255,.25);white-space:nowrap}
.mx-snippet .dl{border-radius:50%;background:radial-gradient(circle at 50% 38%,var(--a1),var(--a2) 72%);box-shadow:inset 0 0 0 1px var(--lo),0 2px 3px var(--lo)}
.mx-snippet .dl b{left:20px;top:3px;width:4px;height:8px;border-radius:2px;background:var(--ac)}
.mx-snippet .gr{border-radius:16px 16px 24px 24px}`,
  html: (v) => {
    const t = TEXT.find(([re]) => re.test(v.slug))?.[1] ?? "?ref=allkit&id=42";
    let s = SH(30, 184, 266, 14);
    s += P("tp", 148, 98, 166, 26, "", "", P("st2", 0, 2, 170, 22, "sp", "", `<b>${t.replace(/</g, "&lt;")}</b>`));
    s += P("al", 40, 54, 118, 116, "", "border-radius:18px", P("lcd", 18, 14, 82, 16, "ct", "font-size:7.5px") + P("dl", 37, 42, 44, 44, "dl", "", "<b></b>") + P("sc", 10, 100, 4, 4) + P("sc", 104, 100, 4, 4));
    s += P("nv gr", 58, 160, 82, 30);
    return s + P("tag", 190, 140, 92, 16, "tag", `--mk:${v.mark};opacity:0`);
  },
  draw: (r, f, v) => {
    const c = ph(f, 0.6), step = Math.floor(f.t / 0.6);
    tf(r.dl[0], `rotate(${((step + (f.on ? eo(seg(c, 0, 0.3)) : 0)) * 30).toFixed(1)}deg)`);
    const out = f.d > 0 ? 1 : f.p, t = TEXT.find(([re]) => re.test(v.slug))?.[1] ?? "?ref=allkit&id=42";
    const typed = Math.round(out * t.length);
    tx(r.sp[0].firstElementChild as HTMLElement, t.slice(0, typed));
    tf(r.sp[0], xy(Math.min(-4, -170 + 22 + typed * 6.6), 0));
    tx(r.ct[0], `${typed} CH`);
    tx(r.tag[0], `${t.length} CH · ${v.to}`);
    pop(r.tag[0], f.d);
  },
};
export default def;
