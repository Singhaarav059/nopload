// Where a feed cuts a post and shows "…more", for the Social Media Character
// Counter's preview. The cuts are the ones the platforms' own apps show on a
// phone-width timeline in 2026; they are approximate (the real cut also depends
// on letter widths), so the cards say "about".
import { km } from "../msg";

export type FeedId = "x" | "instagram" | "linkedin";
export type FeedCut = {
  id: FeedId; shown: string; hidden: string; cut: boolean;
  chars: number; // graphemes shown before the cut
  inside: "" | "link" | "hashtag" | "word"; // what the cut lands in
};

const segs = (s: string) => { try { return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s)].map((x) => x.segment); } catch { return [...s]; } };

// `xLen`: the counter's own X length (links 23, emoji 2). X shows 280 of those in the timeline, then "Show more".
export function feedCuts(text: string, xLen: (s: string) => number): FeedCut[] {
  const g = segs(text.replace(/\r\n?/g, "\n"));
  const make = (id: FeedId, keep: (n: number, prefix: string) => boolean): FeedCut => {
    // The most graphemes whose prefix `keep` still accepts.
    let n = 0, prefix = "";
    for (; n < g.length; n++) { const next = prefix + g[n]; if (!keep(n + 1, next)) break; prefix = next; }
    if (n >= g.length) return { id, shown: text, hidden: "", cut: false, chars: g.length, inside: "" };
    const shown = prefix.replace(/\s+$/, ""), hidden = g.slice(n).join("");
    const before = g[n - 1] ?? "", after = g[n] ?? "";
    let inside: FeedCut["inside"] = "";
    if (before && after && !/\s/.test(before) && !/\s/.test(after)) {
      const word = (shown.match(/\S+$/)?.[0] ?? "") + (hidden.match(/^\S+/)?.[0] ?? "");
      inside = /^https?:\/\/|^www\./i.test(word) ? "link" : word.startsWith("#") ? "hashtag" : "word";
    }
    return { id, shown, hidden, cut: true, chars: segs(shown).length, inside };
  };
  const lines = (s: string) => (s.match(/\n/g) ?? []).length + 1;
  return [
    make("x", (_, p) => xLen(p) <= 280),
    make("instagram", (n, p) => n <= 125 && lines(p) <= 2),
    make("linkedin", (n, p) => n <= 210 && lines(p) <= 3),
  ];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Links, hashtags and mentions in the colour each platform gives them.
const tint = (s: string, c: string) => esc(s).replace(/(https?:\/\/[^\s<]+|#[\p{L}\p{N}_]+|@[\p{L}\p{N}_.]+)/gu, `<span style="color:${c}">$1</span>`);

// Three mock cards, each with the text up to its cut and the platform's own "more".
export function feedPreviewHtml(text: string, xLen: (s: string) => number): string {
  const cuts = feedCuts(text, xLen);
  const by = (id: FeedId) => cuts.find((c) => c.id === id)!;
  const note = (c: FeedCut) => !c.cut
    ? `<p class="n ok">${esc(km("All of it shows."))}</p>`
    : `<p class="n">${esc(km("Cuts after about {n} characters; {m} are hidden until someone taps.", { n: c.chars, m: segs(c.hidden).length }))}${c.inside ? ` <b>${esc(c.inside === "link" ? km("The cut lands inside a link.") : c.inside === "hashtag" ? km("The cut lands inside a hashtag.") : km("The cut lands inside a word."))}</b>` : ""}</p>`;
  const body = (c: FeedCut, more: string, link: string, extra = "") => `<div class="t">${tint(c.shown, link)}${c.cut ? `<span class="m">… ${esc(more)}</span>` : ""}${extra}</div>`;
  const head = (name: string, sub: string, mark: string) => `<div class="h"><i></i><div><b>${esc(name)}</b><small>${esc(sub)}</small></div><em>${mark}</em></div>`;
  const you = km("Your name");
  const x = by("x"), ig = by("instagram"), li = by("linkedin");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;padding:14px;font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#0f1419;background:#f4f3ee}
.w{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start}
.c{flex:1 1 290px;max-width:360px;background:#fff;border:1.5px solid #dedcd4;border-radius:14px;padding:12px}
.l{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#6b6a64;margin:0 0 8px}
.h{display:flex;gap:8px;align-items:center;margin-bottom:8px}.h i{width:36px;height:36px;border-radius:50%;background:#dedcd4;flex:none}
.h b{display:block;font-size:14px}.h small{display:block;color:#6b6a64;font-size:12px}.h em{margin-left:auto;font-style:normal;color:#6b6a64;font-size:18px}
.t{white-space:pre-wrap;overflow-wrap:anywhere;font-size:14.5px}.m{color:#6b6a64;font-weight:600;white-space:nowrap}
.ph{height:70px;margin:8px -12px 0;background:repeating-linear-gradient(135deg,#eceae2 0 8px,#f4f3ee 8px 16px);color:#6b6a64;font-size:11px;display:grid;place-items:center}
.n{margin:10px 0 0;padding-top:8px;border-top:1px dashed #dedcd4;font-size:12px;color:#6b6a64}.n b{display:block;color:#b42318;margin-top:2px}.n.ok{color:#1a7f37}
.li .t{font-size:14px}.ig .t{font-size:13.5px}.ig .t b{font-weight:700;margin-right:4px}
</style></head><body><div class="w">
<div class="c"><p class="l">X</p>${head(you, "@you · 1m", "···")}${body(x, km("Show more"), "#1d9bf0")}${note(x)}</div>
<div class="c ig"><p class="l">Instagram</p>${head("you", km("Original audio"), "···")}<div class="ph">${esc(km("your photo"))}</div><div style="margin-top:8px" class="t"><b>you</b>${tint(ig.shown, "#00376b")}${ig.cut ? `<span class="m">… ${esc(km("more"))}</span>` : ""}</div>${note(ig)}</div>
<div class="c li"><p class="l">LinkedIn</p>${head(you, km("Your headline · 1m"), "···")}${body(li, km("see more"), "#0a66c2")}${note(li)}</div>
</div></body></html>`;
}
