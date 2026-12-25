import { type KitTool, type Opt, type Out, type Vals, fmt, sel, tog, nm, rg, tx, ta, col, bytes, num, own, batchSome } from "./types";
import { canvas, ctx, decode, resample, encode, encodeUnder, rename, roundRect, wrap, extOf, type Cv, type Fmt, prepareImageCode } from "./lib/img";
import { encFrom, imgFmt } from "./fmtopts";
import { CARD_FONTS, cardFont, hasBold } from "./lib/fonts";
import { qrSvg } from "./lib/qr";
import { feedPreviewHtml } from "./lib/feedcut";
import { FANCY } from "./text";
import { km } from "./msg";
import { smsResult } from "./sms-result";

const so = (x: Omit<KitTool, "family" | "input"> & Partial<Pick<KitTool, "input">>): KitTool => ({ family: "social", input: "text", ...x });
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

// Platform sizes (2026). w × h in px.
const SIZES: Record<string, [string, number, number][]> = {
  Instagram: [["Post (square)", 1080, 1080], ["Post (portrait 4:5)", 1080, 1350], ["Post (landscape)", 1080, 566], ["Story / Reel", 1080, 1920], ["Profile picture", 320, 320]],
  Facebook: [["Post", 1200, 630], ["Cover photo", 1640, 624], ["Story", 1080, 1920], ["Event cover", 1920, 1005], ["Profile picture", 720, 720]],
  "X (Twitter)": [["Post image", 1600, 900], ["Header", 1500, 500], ["Profile picture", 400, 400]],
  LinkedIn: [["Post", 1200, 627], ["Square post", 1080, 1080], ["Personal banner", 1584, 396], ["Company cover", 1128, 191], ["Profile picture", 400, 400]],
  YouTube: [["Thumbnail", 1280, 720], ["Channel banner", 2560, 1440], ["Profile picture", 800, 800], ["Shorts", 1080, 1920], ["Video / end screen", 1920, 1080]],
  TikTok: [["Video / photo", 1080, 1920], ["Profile picture", 200, 200]],
  Pinterest: [["Pin (2:3)", 1000, 1500], ["Square pin", 1000, 1000], ["Board cover", 600, 600]],
  Threads: [["Post", 1080, 1350], ["Square", 1080, 1080]],
  WhatsApp: [["Status", 1080, 1920], ["Profile picture", 500, 500]],
  Website: [["Open Graph / link preview", 1200, 630], ["Email header", 600, 200]],
  Discord: [["Server banner", 960, 540], ["Profile banner", 680, 240]],
  Snapchat: [["Story / Spotlight", 1080, 1920]],
  Reddit: [["Banner", 1920, 384], ["Avatar", 256, 256]],
  Twitch: [["Profile banner", 1200, 480], ["Offline screen", 1920, 1080], ["Profile picture", 256, 256]],
  Telegram: [["Sticker", 512, 512], ["Channel photo", 640, 640]],
  Mastodon: [["Header", 1500, 500], ["Profile picture", 400, 400]],
  Bluesky: [["Banner", 3000, 1000], ["Profile picture", 1000, 1000]],
};
const ALL = Object.entries(SIZES).flatMap(([p, list]) => list.map(([n, w, h]) => [`${p}|${n}`, `${p}: ${n} (${w}×${h})`, w, h] as const));
// A preset by key, or a custom "WxH" in pixels (up to the canvas limit, 16,384 a side).
const sizeOf = (key: string) => {
  const x = ALL.find((a) => a[0] === key);
  if (x) return [x[2], x[3]];
  const m = /^\s*(\d+)\s*[x×*]\s*(\d+)\s*$/i.exec(key);
  return m ? [Math.min(16384, Math.max(1, +m[1])), Math.min(16384, Math.max(1, +m[2]))] : [1080, 1080];
};

async function fitTo(img: ImageBitmap | Cv, w: number, h: number, fit: string, bg: string, focus = "c"): Promise<Cv> {
  const c = canvas(w, h), g = ctx(c);
  if (fit === "blur") { const sm = resample(img, 48, 48); g.filter = "blur(2px)"; g.drawImage(sm, -w * 0.1, -h * 0.1, w * 1.2, h * 1.2); g.filter = "none"; g.fillStyle = "rgb(0 0 0 / .12)"; g.fillRect(0, 0, w, h); }
  else if (fit === "color") { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  const s = fit === "cover" ? Math.max(w / img.width, h / img.height) : Math.min(w / img.width, h / img.height), iw = img.width * s, ih = img.height * s;
  // Where the crop keeps the picture: the centre, or an edge (a face near the top, a horizon).
  const fx = focus.includes("l") ? 0 : focus.includes("r") ? 1 : 0.5, fy = focus.startsWith("t") ? 0 : focus.startsWith("b") ? 1 : 0.5;
  g.drawImage(resample(img, iw, ih), (w - iw) * fx, (h - ih) * fy);
  return c;
}
const fitOpts: Opt[] = [sel("fit", "Fit", [["cover", "Fill and crop"], ["blur", "Fit, blurred background"], ["color", "Fit, colour background"]]), { ...sel("focus", "Keep when cropping", [["c", "The middle"], ["t", "The top (faces, heads)"], ["b", "The bottom"], ["l", "The left"], ["r", "The right"]]), when: { key: "fit", is: ["cover"] } }, { ...col("bg", "Background", "#ffffff"), when: { key: "fit", is: ["color"] } }, ...imgFmt("Save as", "jpeg")];

const resizer = (slug: string, name: string, platform: string | null, featured = false): KitTool => ({
  slug, family: "social", name, featured, input: "files", accept: "image/*,.heic,.heif", live: true,
  desc: platform ? `Resize photos to every ${platform} size without distortion` : "One photo, sized for every network: Instagram, X, LinkedIn, YouTube and more",
  opts: [tog("every", platform ? `Every ${platform} size at once` : "Every size below at once (one ZIP)"), { ...own(sel("size", "Size", ALL.filter((a) => !platform || a[0].startsWith(platform)).map((a) => [a[0], a[1]] as [string, string])), { kind: "text", placeholder: "W x H in px, like 1080x1350", default: "1200x1500" }), when: { key: "every", is: [false] } } as Opt, ...fitOpts],
  run: async ({ files, o, progress }) => {
    const [sw, sh] = sizeOf(String(o.size));
    const list: [number, number, string][] = o.every ? ALL.filter((a) => !platform || a[0].startsWith(platform)).map((a) => [a[2], a[3], a[0].split("|")[1].toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")]) : [[sw, sh, ""]];
    const out = [];
    for (let i = 0; i < files.length; i++) {
      const img = await decode(files[i]);
      try {
        for (const [w, h, tag] of list) {
          const frame = await fitTo(img, w, h, String(o.fit), String(o.bg), String(o.focus ?? "c"));
          const name = rename(files[i].name, extOf(o.fmt as Fmt), `-${tag ? `${tag}-` : ""}${w}x${h}`);
          try {
            const blob = await encode(frame, o.fmt as Fmt, Number(o.q ?? 0.9), true, encFrom(o, files[i]));
            out.push({ name, blob });
          } finally { frame.width = frame.height = 1; }
          progress(out.length / (files.length * list.length));
        }
      } finally { img.close(); }
    }
    return out.length === 1 ? { image: out[0].blob, name: out[0].name, note: `${list[0][0]} × ${list[0][1]} · ${bytes(out[0].blob.size)}` } : { files: out, zip: "social.zip", note: o.every ? km("{n|one:# picture|other:# pictures} in {sizes} sizes", { n: out.length, sizes: list.length }) : km("{n|one:# picture|other:# pictures}", { n: out.length }) };
  },
});

// X counts each URL as 23 characters and most emoji and CJK as 2.
// Like twitter-text: a bare domain on a common gTLD is a link too, and a whole
// emoji (skin tone, ZWJ family, flag) counts 2, not 2 per code point.
const X_URL = /https?:\/\/\S+|(?<![\w@.\/-])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|org|net|edu|gov|info|biz|dev|app|xyz|online|site|blog|shop|tech)\b(?:\/\S*)?/gi;
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
function* segments(text: string) {
  if (!segmenter) { yield* text; return; }
  for (const part of segmenter.segment(text)) yield part.segment;
}
function xLength(s: string) {
  const urls = s.match(X_URL) ?? [];
  const t = s.replace(X_URL, "");
  let n = urls.length * 23;
  for (const g of segments(t)) {
    if (/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(g) && g.codePointAt(0)! > 0x10ff) { n += 2; continue; }
    for (const ch of g) { const k = ch.codePointAt(0)!; n += k <= 0x10ff || (k >= 0x2000 && k <= 0x200d) || (k >= 0x2010 && k <= 0x201f) || (k >= 0x2032 && k <= 0x2037) ? 1 : 2; }
  }
  return n;
}
const graphemes = (s: string) => {
  let length = 0;
  for (const part of segments(s)) if (part) length++;
  return length;
};

// Match whole user-visible emoji, not arbitrary runs of emoji code points.
function emojiParts(text: string): { value: string; index: number }[] {
  const isEmoji = (g: string) => !g.includes("\uFE0E") && (
    /^[#*0-9]\uFE0F?\u20E3$/u.test(g) || /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/u.test(g)
  );
  if (typeof Intl.Segmenter === "function") {
    const parts: { value: string; index: number }[] = [];
    for (const { segment, index } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) {
      if (isEmoji(segment)) parts.push({ value: segment, index });
    }
    return parts;
  }
  // Older engines: retain common flags, keycaps, skin tones and joined emoji.
  const fallback = /\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|(?:\p{Emoji_Presentation}\uFE0F?|\p{Extended_Pictographic}\uFE0F)\p{Emoji_Modifier}?(?:\u200D(?:\p{Emoji_Presentation}\uFE0F?|\p{Extended_Pictographic}\uFE0F)\p{Emoji_Modifier}?)*/gu;
  return [...text.matchAll(fallback)].filter((m) => text[m.index + m[0].length] !== "\uFE0E")
    .map((m) => ({ value: m[0], index: m.index }));
}

function timestampSeconds(text: string): number {
  if (/^\d+(?:\.\d+)?$/.test(text)) return +text;
  if (/^\d+:[0-5]?\d(?::[0-5]?\d)?$/.test(text)) return text.split(":").reduce((total, part) => total * 60 + +part, 0);
  const units = /^(?:(\d+)\s*h\s*)?(?:(\d+)\s*m\s*)?(?:(\d+)\s*s)?$/.exec(text);
  return units && (units[1] || units[2] || units[3])
    ? 3600 * +(units[1] ?? 0) + 60 * +(units[2] ?? 0) + +(units[3] ?? 0)
    : NaN;
}

// The counter's table, under mock feed cards that show where "…more" cuts the post.
const withFeed = (text: string, table: Out): Out => ({ parts: [...(text.trim() ? [{ html: feedPreviewHtml(text, xLength) }] : []), table, smsResult(text)] });
const LIMITS = (): [string, number, string, (s: string) => number][] => [
  [km("X post"), 280, km("X counts links as 23 and emoji as 2"), xLength], [km("X Premium post"), 25000, "", xLength], ["Threads", 500, "", graphemes], ["Bluesky", 300, km("graphemes"), graphemes], ["Mastodon", 500, "", graphemes],
  [km("Instagram caption"), 2200, km("first 125 show before “more”"), graphemes], [km("Instagram bio"), 150, "", graphemes], [km("LinkedIn post"), 3000, km("first ~210 show before “see more”"), graphemes], [km("LinkedIn headline"), 220, "", graphemes],
  [km("Facebook post"), 63206, km("first ~80 show best"), graphemes], [km("YouTube title"), 100, km("about 60 show in search"), graphemes], [km("YouTube description"), 5000, "", graphemes], [km("TikTok caption"), 4000, "", graphemes], [km("Pinterest description"), 500, "", graphemes],
  [km("Meta description (SEO)"), 160, "", (s) => [...s].length], [km("Page title (SEO)"), 60, "", (s) => [...s].length],
];

function splitThread(text: string, limit: number, number: boolean, style: string) {
  if (!text.trim()) return [];
  const count=limit===280?xLength:graphemes;
  const words=text.trim().split(/\s+/);
  let reserve=number ? (style==="slash"?4:style==="emoji"?4:3) : 0;
  for(;;){
    const room=limit-reserve;
    if(room<1)throw new Error(km("The number alone uses this limit. Turn numbering off or increase the limit."));
    const posts:string[]=[];
    let cur="",length=0;
    for(const word of words){
      const size=count(word);
      if(cur && length+1+size>room){posts.push(cur);cur="";length=0}
      if(size<=room){
        if(cur){cur+=" ";length++}
        cur+=word;length+=size;
      }else{
        if(!segmenter || (limit===280 && word.match(X_URL)))throw new Error(km("A word or link cannot fit safely. Increase the limit."));
        for(const cluster of segments(word)){
          const units=count(cluster);
          if(units>room)throw new Error(km("One character exceeds this limit. Increase the limit."));
          if(length+units>room){posts.push(cur);cur="";length=0}
          cur+=cluster;length+=units;
        }
      }
    }
    if(cur)posts.push(cur);
    if(!number)return posts;
    const numbered=posts.map((p,i)=>style==="slash"?`${p} ${i+1}/${posts.length}`:style==="emoji"?`${p} 🧵${i+1}`:`${i+1}. ${p}`);
    const needed=count(numbered.at(-1)!)-count(posts.at(-1)!);
    if(needed<=reserve)return numbered;
    reserve=needed;
  }
}

// A card: background (theme, own colours or a photo), big text, a second line, a handle and a logo.
// With the defaults it draws exactly as it did before these options existed.
async function card(o: Vals, w: number, h: number) {
  const c = canvas(w, h), g = ctx(c);
  const theme = { sunrise: ["#ff9a8b", "#ff6a88"], ocean: ["#2193b0", "#6dd5ed"], grape: ["#5b247a", "#1bcedf"], forest: ["#134e5e", "#71b280"], night: ["#0f172a", "#334155"], paper: ["#fdfbf7", "#f1ece1"] }[String(o.theme) as "ocean"] ?? ["#2193b0", "#6dd5ed"];
  const bk = String(o.bgk || "theme"), lum = (hex: string) => { const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16); return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
  let dark = o.theme === "paper";
  if (bk === "photo" && o.photo) {
    const img = await decode(await (await fetch(String(o.photo))).blob()), k = Math.max(w / img.width, h / img.height);
    g.drawImage(resample(img, img.width * k, img.height * k), (w - img.width * k) / 2, (h - img.height * k) / 2);
    g.fillStyle = `rgb(0 0 0 / ${num(o.dim, 0.45)})`; g.fillRect(0, 0, w, h); dark = false;
  } else {
    const [a, b] = bk === "colors" ? [String(o.c1 || "#111827"), String(o.c2 || "#4f46e5")] : theme, dir = bk === "colors" ? String(o.dir || "diag") : "diag";
    if (dir === "solid") g.fillStyle = a;
    else { const gr = dir === "v" ? g.createLinearGradient(0, 0, 0, h) : dir === "h" ? g.createLinearGradient(0, 0, w, 0) : g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; }
    g.fillRect(0, 0, w, h);
    if (bk === "colors") dark = (lum(a) + (dir === "solid" ? lum(a) : lum(b))) / 2 > 0.6;
  }
  const ink = o.inkk === "own" ? String(o.ink || "#ffffff") : dark ? "#1c1917" : "#ffffff", m = w * 0.08;
  const title = String(o.title ?? ""), sub = String(o.sub ?? ""), handle = String(o.handle ?? "");
  const fk = String(o.font || "system"), wt = o.weight === "regular" || !hasBold(fk) ? 400 : 800, ff = await cardFont(fk, title + sub + handle, wt), sw = hasBold(fk) ? 500 : 400;
  let fs = Math.min(w, h) * 0.085 * (num(o.tsize, 100) / 100); g.font = `${wt} ${fs}px ${ff}`;
  let ls = wrap(g, title, w - 2 * m);
  while ((ls.length * fs * 1.15 > h * 0.55 || ls.some((l) => g.measureText(l).width > w - 2 * m)) && fs > 14) { fs *= 0.9; g.font = `${wt} ${fs}px ${ff}`; ls = wrap(g, title, w - 2 * m); }
  const sfs = fs * 0.42, total = ls.length * fs * 1.15 + (sub ? sfs * 2.2 : 0);
  let y = (h - total) / 2;
  g.fillStyle = ink; g.textBaseline = "top"; g.textAlign = o.align === "left" ? "left" : "center";
  const x = o.align === "left" ? m : w / 2;
  for (const l of ls) { g.fillText(l, x, y); y += fs * 1.15; }
  if (sub) { g.font = `${sw} ${sfs}px ${ff}`; g.globalAlpha = 0.85; g.fillText(sub, x, y + sfs * 0.8); g.globalAlpha = 1; }
  if (handle) { const hf = Math.min(w, h) * 0.032; g.font = `600 ${hf}px ${FONT}`; g.textAlign = "left"; g.globalAlpha = 0.9; roundRect(g, m - hf * 0.6, h - m - hf * 1.1, g.measureText(handle).width + hf * 1.2, hf * 1.9, hf); g.fillStyle = dark ? "rgb(0 0 0 / .08)" : "rgb(255 255 255 / .18)"; g.fill(); g.fillStyle = ink; g.fillText(handle, m, h - m - hf * 0.65); g.globalAlpha = 1; }
  if (o.logo) {
    // The logo fits a box an eighth of the shorter side, in the corner asked for.
    const lg = await decode(await (await fetch(String(o.logo))).blob()), box = Math.min(w, h) * (num(o.lsize, 12) / 100), k = Math.min(box / lg.width, box / lg.height), lw = lg.width * k, lh = lg.height * k, p = String(o.lpos || "tr");
    const lx = p.endsWith("l") ? m * 0.6 : p === "tc" ? (w - lw) / 2 : w - m * 0.6 - lw, ly = p.startsWith("b") ? h - m * 0.6 - lh : m * 0.6;
    g.drawImage(resample(lg, lw, lh), lx, ly);
  }
  return c;
}
// The options every card maker shares, after its own text options.
const cardLook = (theme = "ocean"): Opt[] => [
  { ...sel("bgk", "Background", [["theme", "A theme"], ["colors", "My colours"], ["photo", "A photo"]]), group: "Background" },
  { ...sel("theme", "Theme", THEMES, theme), when: { key: "bgk", is: ["theme"] } },
  { ...col("c1", "Colour", "#111827"), when: { key: "bgk", is: ["colors"] } }, { ...col("c2", "Second colour", "#4f46e5"), when: { key: "bgk", is: ["colors"] } },
  { ...sel("dir", "Blend", [["diag", "Diagonal"], ["v", "Top to bottom"], ["h", "Left to right"], ["solid", "No blend (first colour)"]]), when: { key: "bgk", is: ["colors"] } },
  { key: "photo", label: "Photo", type: "image", default: "", maxBytes: 12 * 1024 * 1024, when: { key: "bgk", is: ["photo"] } },
  { ...rg("dim", "Darken the photo", 0.45, 0, 0.9, 0.05), when: { key: "bgk", is: ["photo"] }, help: "So white text stays readable." },
  { ...sel("font", "Font", CARD_FONTS), group: "Text" },
  sel("weight", "Weight", [["bold", "Bold"], ["regular", "Regular"]]),
  { ...rg("tsize", "Text size", 100, 50, 160, 1, "%"), help: "The text still shrinks to fit when it's long." },
  sel("inkk", "Text colour", [["auto", "Automatic (dark or white)"], ["own", "My colour"]]), { ...col("ink", "Colour", "#ffffff"), when: { key: "inkk", is: ["own"] } },
  { key: "logo", label: "Logo (PNG or JPG)", type: "image", default: "", maxBytes: 4 * 1024 * 1024, group: "Logo" },
  sel("lpos", "Logo place", [["tr", "Top right"], ["tl", "Top left"], ["tc", "Top centre"], ["br", "Bottom right"], ["bl", "Bottom left"]]),
  { ...rg("lsize", "Logo size", 12, 4, 40, 1, "%"), help: "Of the card's shorter side." },
  { ...sel("scale", "Pixels", [["1", "1× (the size above)"], ["2", "2× (sharper on high-density screens)"], ["3", "3×"]]), group: "Export" },
  ...imgFmt("Save as", "png"),
];
// Draws at the asked scale and encodes in the chosen format.
async function cardOut(o: Vals, w: number, h: number) {
  const k = Math.max(1, Math.min(3, Math.round(num(o.scale, 1)))), c = await card(o, w * k, h * k), f = (o.fmt as Fmt) || "png";
  return { blob: await encode(c, f, num(o.q, 0.92), true, encFrom(o)), w: w * k, h: h * k, ext: extOf(f) };
}

const THEMES: [string, string][] = [["ocean", "Ocean"], ["sunrise", "Sunrise"], ["grape", "Grape"], ["forest", "Forest"], ["night", "Night"], ["paper", "Paper"]];

const toUnicode = (s: string, bullets = true) => (bullets ? s : s.replace(/^([-*]) /gm, "\u0000$1 "))
  .replace(/\*\*\*(.+?)\*\*\*/g, (_, t) => FANCY.boldItalic(t))
  .replace(/\*\*(.+?)\*\*/g, (_, t) => FANCY.bold(t))
  .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, (_, p, t) => p + FANCY.italic(t))
  .replace(/__(.+?)__/g, (_, t) => FANCY.underline(t))
  .replace(/~~(.+?)~~/g, (_, t) => FANCY.strike(t))
  .replace(/`(.+?)`/g, (_, t) => FANCY.monospace(t))
  .replace(/^[-*] /gm, "• ").replace(/\u0000/g, "");

export const SOCIAL_TOOLS: KitTool[] = [
  resizer("social-media-image-resizer", "Social Media Image Resizer", null, true),
  resizer("instagram-image-resizer", "Instagram Image Resizer", "Instagram"),
  resizer("youtube-thumbnail-resizer", "YouTube Thumbnail and Banner Resizer", "YouTube"),
  resizer("linkedin-image-resizer", "LinkedIn Banner and Post Resizer", "LinkedIn"),
  resizer("twitter-image-resizer", "X (Twitter) Header and Post Resizer", "X (Twitter)"),
  resizer("facebook-cover-resizer", "Facebook Cover and Post Resizer", "Facebook"),
  so({ slug: "social-character-counter", name: "Social Media Character Counter", desc: "Live limits for X, Threads, Instagram, LinkedIn, YouTube, TikTok and SMS", featured: true, sample: "Just moved every PDF tool I use to one that never uploads my files 🔒 https://allkit.site #privacy", opts: [nm("own", "Your own limit (0 = none)", 0, 0, 10000000)], run: ({ text, o }) => {
    // Most networks count the same graphemes. Segment a long paste once.
    const lengths = new Map<(s: string) => number, number>();
    return withFeed(text, { table: { head: [km("Where"), km("Used"), km("Limit"), km("Left"), km("Note")], rows: [...(num(o.own) > 0 ? [[km("Your limit"), Math.floor(num(o.own)), "", graphemes] as const] : []), ...LIMITS()].map(([n, lim, note, count]) => { const u = lengths.get(count) ?? count(text); lengths.set(count, u); return [n, u, fmt(lim, 0), u > lim ? `${fmt(lim - u, 0)} ✗` : fmt(lim - u, 0), note]; }) } }); } }),
  so({ slug: "thread-splitter", name: "Thread Splitter", desc: "Split long text into a numbered thread for X, Threads, Bluesky or Mastodon", featured: true, sample: "Privacy online starts with a simple question: where do my files go? Most PDF sites upload every document to their servers, process it there and promise to delete it later. That promise is hard to check. A tool that runs in your browser never sends the file anywhere, so there is nothing to delete and nothing to leak. You can even switch off your internet connection and it keeps working. That is the difference between a privacy policy and privacy by design.", opts: [own(sel("limit", "Platform", [["280", "X (280)"], ["500", "Threads / Mastodon (500)"], ["300", "Bluesky (300)"]]), { kind: "number", min: 1, max: 1000000, default: "1000" }), tog("num", "Number the posts", true), sel("style", "Numbering", [["slash", "1/5 at the end"], ["dot", "1. at the start"], ["emoji", "🧵1"]])], run: ({ text, o }) => { const posts = splitThread(text, +o.limit, !!o.num, String(o.style)); return { parts: [{ stats: [[km("Posts"), posts.length], [km("Longest"), `${posts.reduce((max,p)=>Math.max(max,+o.limit===280?xLength(p):graphemes(p)),0)} / ${o.limit}`]] }, posts.join("\n\n———\n\n")] }; } }),
  so({ slug: "instagram-line-break", name: "Instagram Line Break Generator", desc: "Keep blank lines and spacing in Instagram captions and bios, with hashtags tucked below", sample: "First line\n\nA new paragraph that Instagram normally squashes.\n\n#tags #go #here", opts: [sel("fill", "Blank lines become", [["⠀", "Invisible braille blank (recommended)"], ["ㅤ", "Hangul filler"], [".", "A dot"], ["·", "A middle dot"]]), tog("tags", "Move hashtags to the end, below a gap"), { ...nm("gap", "Gap lines before hashtags", 4, 1, 10), when: { key: "tags", is: [true] } }, tog("indent", "Keep spaces at the start of lines")], run: ({ text, o }) => {
    let body = text.replace(/\r/g, ""), tags: string[] = [];
    if (o.tags) { tags = [...new Set(body.match(/#[\p{L}\p{N}_]+/gu) ?? [])]; body = body.replace(/#[\p{L}\p{N}_]+/gu, "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim(); }
    const fill = String(o.fill);
    let out = body.split("\n").map((l) => (l.trim() ? (o.indent ? l.replace(/^ +/, (m) => "⠀".repeat(m.length)) : l).replace(/\s+$/, "") : fill)).join("\n");
    if (tags.length) out += "\n" + Array.from({ length: +o.gap }, () => fill).join("\n") + "\n" + tags.join(" ");
    const n = [...out].length;
    return { parts: [{ text: out, name: "caption.txt" }, { stats: [[km("Characters"), km("{n} of {total}", { n, total: "2,200" })], [km("Hashtags"), km("{n} of {total}", { n: (out.match(/#[\p{L}\p{N}_]+/gu) ?? []).length, total: 30 })], [km("Lines"), out.split("\n").length]] }] };
  } }),
  so({ slug: "social-text-formatter", name: "Bold and Italic Text for LinkedIn and X", desc: "Write **bold**, *italic*, __underline__ and ~~strike~~; get Unicode that pastes anywhere", featured: true, sample: "**Big news:** we just shipped *offline* PDF tools.\n\n- No uploads\n- No sign-up\n- ~~Ads~~ None\n\n__Try it today__", opts: [sel("all", "Whole text style", [["none", "Only what I marked"], ["bold", "All bold"], ["italic", "All italic"], ["boldItalic", "All bold italic"], ["monospace", "All monospace"]]), tog("bullets", "Turn - and * lists into •", true)], run: ({ text, o }) => ({ parts: [o.all !== "none" && FANCY[o.all as "bold"] ? FANCY[o.all as "bold"](toUnicode(text, !!o.bullets).replace(/\*\*|__|~~|`/g, "")) : toUnicode(text, !!o.bullets), { stats: [[km("Note"), km("Screen readers may read styled letters oddly; use them for a few words, not whole posts.")]] }] }) }),
  so({ slug: "hashtag-formatter", name: "Hashtag Generator and Formatter", desc: "Turn words into clean #hashtags: dedupe, camelCase, count limits", sample: "privacy, pdf tools, no upload, open source, Privacy, web app", opts: [sel("case", "Style", [["camel", "#CamelCase (more readable)"], ["lower", "#lowercase"], ["keep", "#Keep as typed"]]), nm("max", "Limit", 30, 1, 100), sel("sep", "Separate with", [["space", "Spaces"], ["line", "New lines"]])], run: ({ text, o }) => {
    const seen = new Set<string>();
    const tags = text.split(/[,\n#]+/).map((t) => t.trim()).filter(Boolean).map((t) => { const words = t.normalize("NFKD").replace(/[̀-ͯ]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean); return "#" + (o.case === "camel" ? words.map((w) => w[0].toUpperCase() + w.slice(1)).join("") : o.case === "lower" ? words.join("").toLowerCase() : words.join("")); }).filter((t) => { const k = t.toLowerCase(); if (t.length < 2 || seen.has(k)) return false; seen.add(k); return true; }).slice(0, +o.max);
    return { parts: [{ stats: [[km("Hashtags"), tags.length], [km("Instagram allows"), km("30 per post (3–5 work best)")], ["X", km("1–2 per post")]] }, tags.join(o.sep === "line" ? "\n" : " ")] };
  } }),
  so({ slug: "hashtag-counter", name: "Hashtag and Mention Counter", desc: "Count and list hashtags, mentions, links and emoji in a post", sample: "Loving the new #PDF tools from @allkit 🎉 #privacy #NoUpload #pdf https://allkit.site", opts: [sel("list", "List", [["written", "Each as written"], ["top", "Each once, most used first"]]), { ...tog("ci", "Count #PDF and #pdf as one", true), when: { key: "list", is: ["top"] } }], run: ({ text, o }) => {
    // Links go first, so a URL's #fragment isn't a hashtag; an email's @ (a word character before it) isn't a mention.
    const bare = text.replace(/https?:\/\/\S+/g, " ");
    const tags = bare.match(/(?<![\p{L}\p{N}_&])#[\p{L}\p{N}_]+/gu) ?? [], ments = bare.match(/(?<![\w.+-])@\w(?:[\w.]*\w)?/g) ?? [], links = text.match(/https?:\/\/\S+/g) ?? [], emo = emojiParts(text);
    const stats = { stats: [[km("Hashtags"), tags.length], [km("Mentions"), ments.length], [km("Links"), links.length], [km("Emoji"), emo.length], [km("Characters"), graphemes(text)], [km("Words"), text.split(/\s+/).filter(Boolean).length]] as [string, number][] };
    if (o.list === "top") {
      const count = (xs: string[]) => { const m = new Map<string, [string, number]>(); for (const x of xs) { const k = o.ci ? x.toLowerCase() : x; const c = m.get(k); m.set(k, [c?.[0] ?? x, (c?.[1] ?? 0) + 1]); } return [...m.values()].sort((a, b) => b[1] - a[1]); };
      const rows = [...count(tags).map(([x, n]) => [km("Hashtag"), x, n]), ...count(ments).map(([x, n]) => [km("Mention"), x, n])];
      return { parts: [stats, ...(rows.length ? [{ table: { head: [km("Kind"), km("Text"), km("Times")], rows } }] : [])] };
    }
    return { parts: [stats, [tags.join(" "), ments.join(" "), links.join("\n")].filter(Boolean).join("\n\n")] };
  } }),
  so({ slug: "emoji-remover", name: "Emoji Remover", desc: "Strip emoji from text, or keep only the emoji", sample: "Great day 🌞 at the beach 🏖️ with friends 👨‍👩‍👧!", opts: [sel("mode", "Mode", [["remove", "Remove emoji"], ["keep", "Keep only emoji"], ["count", "Count each emoji"]]), { ...tog("tidy", "Tidy the spaces left behind", true), when: { key: "mode", is: ["remove"] } }], run: ({ text, o }) => {
    const parts = emojiParts(text);
    if (o.mode === "count") {
      const counts = new Map<string, number>();
      for (const { value } of parts) counts.set(value, (counts.get(value) ?? 0) + 1);
      return counts.size ? { table: { head: [km("Emoji"), km("Times")], rows: [...counts].sort((a, b) => b[1] - a[1]) } } : km("No emoji in this text.");
    }
    if (o.mode === "keep") return parts.map(({ value }) => value).join(" ");
    let last = 0;
    const kept = parts.map(({ value, index }) => {
      const prefix = text.slice(last, index);
      last = index + value.length;
      return prefix;
    });
    const out = kept.join("") + text.slice(last);
    return o.tidy === false ? out : out.replace(/[ \t]{2,}/g, " ").replace(/ +([.,!?;:])/g, "$1").replace(/^[ \t]+|[ \t]+$/gm, "");
  } }),
  so({ slug: "invisible-text", name: "Invisible Character Generator", desc: "Blank characters for empty names, messages and spacing", input: "none", opts: [sel("ch", "Character", [["ㅤ", "Hangul filler (works for most names)"], ["⠀", "Braille blank"], ["​", "Zero-width space"], [" ", "Non-breaking space"], [" ", "Em space"]]), nm("n", "How many", 1, 1, 100)], run: ({ o }) => ({ parts: [String(o.ch).repeat(+o.n), { stats: [[km("Code point"), `U+${String(o.ch).codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`], [km("Tip"), km("Use Copy: it's there even though you can't see it.")]] }] }) }),
  so({ slug: "whatsapp-link-generator", name: "WhatsApp Link Generator", desc: "A wa.me chat link with a pre-filled message, and its QR code", input: "none", opts: [tx("phone", "Phone with country code", "+91 98765 43210"), ta("msg", "Message (optional)", "Hi! I found you on your website.", 3)], run: ({ o }) => {
    const num = String(o.phone).replace(/\D/g, "").replace(/^0+/, "");
    if (num.length < 8) return { error: km("Enter the full number with country code, e.g. +91 98765 43210.") };
    const url = `https://wa.me/${num}${String(o.msg).trim() ? `?text=${encodeURIComponent(String(o.msg))}` : ""}`;
    return { parts: [url, { svg: qrSvg(url, { scale: 8, ecc: "M" }), name: "whatsapp-qr.svg" }, { text: `<a href="${url}" target="_blank" rel="noopener">Chat on WhatsApp</a>`, lang: "html" }] };
  } }),
  so({ slug: "share-link-generator", name: "Social Share Link Generator", desc: "Share links for X, Facebook, LinkedIn, WhatsApp, Telegram, Reddit and email, with hashtags and tracking tags", input: "none", opts: [tx("url", "Page URL", "https://allkit.site"), tx("t", "Text / title", "Private PDF tools that never upload your files"), tx("tags", "Hashtags for X (comma-separated, no #)", ""), tx("via", "Via (X account, no @)", ""), tog("utm", "Add utm_source for each network")], run: ({ o }) => {
    let page: URL; try { page = new URL(String(o.url).trim()); } catch { return { error: km("Enter the full page address, starting with https://") }; }
    const withUtm = (net: string) => { if (!o.utm) return page.href; const x = new URL(page.href); x.searchParams.set("utm_source", net); x.searchParams.set("utm_medium", "social"); return x.href; };
    const t = encodeURIComponent(String(o.t)), tagq = String(o.tags).replace(/#/g, "").split(",").map((x) => x.trim()).filter(Boolean).join(","), via = String(o.via).replace(/^@/, "").trim();
    const U = (net: string) => encodeURIComponent(withUtm(net));
    const rows = [["X", `https://x.com/intent/post?url=${U("x")}&text=${t}${tagq ? `&hashtags=${encodeURIComponent(tagq)}` : ""}${via ? `&via=${encodeURIComponent(via)}` : ""}`], ["Facebook", `https://www.facebook.com/sharer/sharer.php?u=${U("facebook")}`], ["LinkedIn", `https://www.linkedin.com/sharing/share-offsite/?url=${U("linkedin")}`], ["WhatsApp", `https://wa.me/?text=${t}%20${U("whatsapp")}`], ["Telegram", `https://t.me/share/url?url=${U("telegram")}&text=${t}`], ["Reddit", `https://www.reddit.com/submit?url=${U("reddit")}&title=${t}`], ["Pinterest", `https://pinterest.com/pin/create/button/?url=${U("pinterest")}&description=${t}`], ["Bluesky", `https://bsky.app/intent/compose?text=${t}%20${U("bluesky")}`], ["Threads", `https://www.threads.net/intent/post?text=${t}%20${U("threads")}`], [km("Email"), `mailto:?subject=${t}&body=${U("email")}`]];
    return { parts: [{ table: { head: [km("Network"), km("Share link")], rows } }, { text: rows.map(([n, l]) => `<a href="${l.replace(/&/g, "&amp;")}" target="_blank" rel="noopener">${n}</a>`).join("\n"), lang: "html" }] };
  } }),
  so({ slug: "youtube-timestamp-link", name: "YouTube Timestamp Link", desc: "Link to an exact moment in a YouTube video, short or full, plus chapter lines", input: "none", opts: [tx("url", "Video URL", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"), tx("t", "Time (1:23 or 1h2m3s)", "1:23"), tx("label", "Chapter title (optional)", "")], run: ({ o }) => {
    const id = String(o.url).match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/)?.[1];
    if (!id) return { error: km("That doesn't look like a YouTube link.") };
    let sec = timestampSeconds(String(o.t).trim().toLowerCase());
    if (!Number.isFinite(sec) || sec < 0) return { error: km("Write the time like 1:23, 1:02:03 or 1h2m3s.") };
    sec = Math.floor(sec);
    const chapter = sec >= 3600 ? `${Math.floor(sec / 3600)}:${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}` : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    return { parts: [{ table: { head: [km("Kind"), km("Link")], rows: [[km("Short"), `https://youtu.be/${id}?t=${sec}`], [km("Full"), `https://www.youtube.com/watch?v=${id}&t=${sec}s`], [km("Embed (starts there)"), `https://www.youtube-nocookie.com/embed/${id}?start=${sec}`]] } }, { stats: [[km("Seconds"), sec], [km("Chapter line"), `${chapter} ${String(o.label).trim() || km("Chapter title")}`]] }] };
  } }),
  so({ slug: "youtube-embed-code", name: "YouTube Embed Code Generator", desc: "Responsive, privacy-enhanced YouTube embed code with start, autoplay and loop", input: "none", opts: [tx("url", "Video URL", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"), nm("start", "Start at (seconds)", 0, 0), tog("nocookie", "Privacy-enhanced (youtube-nocookie.com)", true), tog("autoplay", "Autoplay (muted)"), tog("loop", "Loop"), tog("controls", "Show controls", true)], run: ({ o }) => {
    const id = String(o.url).match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/)?.[1];
    if (!id) return { error: km("That doesn't look like a YouTube link.") };
    const p = new URLSearchParams(); if (+o.start) p.set("start", String(o.start)); if (o.autoplay) { p.set("autoplay", "1"); p.set("mute", "1"); } if (o.loop) { p.set("loop", "1"); p.set("playlist", id); } if (!o.controls) p.set("controls", "0");
    const src = `https://www.${o.nocookie ? "youtube-nocookie" : "youtube"}.com/embed/${id}${p.size ? `?${p}` : ""}`;
    return { text: `<div style="position:relative;aspect-ratio:16/9">\n  <iframe src="${src}" title="YouTube video" style="position:absolute;inset:0;width:100%;height:100%;border:0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen loading="lazy"></iframe>\n</div>`, lang: "html" };
  } }),
  so({ slug: "engagement-rate-calculator", name: "Engagement Rate Calculator", desc: "Engagement by followers, reach or impressions, with benchmarks", input: "none", opts: [nm("likes", "Likes", 420, 0), nm("comments", "Comments", 38, 0), nm("shares", "Shares / reposts", 12, 0), nm("saves", "Saves", 25, 0), nm("followers", "Followers", 12000, 1), nm("reach", "Reach (optional)", 0, 0), nm("posts", "Posts (for averages)", 1, 1)], run: ({ o }) => {
    const e = (+o.likes + +o.comments + +o.shares + +o.saves) / +o.posts, byF = (e / +o.followers) * 100;
    return { stats: [[km("Engagement per post"), fmt(e, 0)], [km("Rate by followers"), `${fmt(byF, 2)}%`], [km("Rate by reach"), +o.reach ? `${fmt((e / +o.reach) * 100, 2)}%` : "—"], [km("Rough verdict"), byF >= 6 ? km("Excellent") : byF >= 3 ? km("Good") : byF >= 1 ? km("Average") : km("Low")]], note: km("Typical rates: Instagram 1–3%, TikTok 3–9%, LinkedIn 1–4%, X under 1%.") };
  } }),
  {
    slug: "quote-card-maker", family: "social", name: "Quote and Post Card Maker", desc: "Quotes, announcements and tips as post images, on a theme, your colours or a photo, with your font and logo", featured: true, input: "none", live: true,
    opts: [ta("title", "Text", "Your files never leave your device.", 3), tx("sub", "Second line", "— AllKit"), tx("handle", "Handle", "@allkit"), sel("align", "Align", [["center", "Centre"], ["left", "Left"]]), own(sel("size", "Size", ALL.map((a) => [a[0], a[1]] as [string, string])), { kind: "text", placeholder: "W x H in px, like 1080x1350", default: "1200x1500" }), ...cardLook()],
    run: async ({ o }) => { const [w, h] = sizeOf(String(o.size)), r = await cardOut(o, w, h); return { image: r.blob, name: `post-${w}x${h}${r.w !== w ? `@${r.w / w}x` : ""}.${r.ext}`, note: `${r.w} × ${r.h} px` }; },
  },
  {
    slug: "og-image-generator", family: "social", name: "Open Graph Image Generator", desc: "1200×630 link preview images for websites and blog posts, with your colours or photo, font and logo, at 1× or 2×", input: "none", live: true,
    opts: [ta("title", "Title", "How to compress a PDF without uploading it", 2), tx("sub", "Subtitle", "allkit.site/blog"), tx("handle", "Site", "AllKit"), sel("align", "Align", [["left", "Left"], ["center", "Centre"]]), ...cardLook("night")],
    run: async ({ o }) => { const r = await cardOut(o, 1200, 630), name = `og-image.${r.ext}`; return { parts: [{ image: r.blob, name, note: `${r.w} × ${r.h} px` }, { text: `<meta property="og:image" content="https://example.com/${name}">\n<meta property="og:image:width" content="${r.w}">\n<meta property="og:image:height" content="${r.h}">\n<meta name="twitter:card" content="summary_large_image">`, lang: "html" }] }; },
  },
  {
    slug: "youtube-thumbnail-maker", family: "social", name: "YouTube Thumbnail Maker", desc: "Bold-text 1280×720 thumbnails from your own frame or photo, with your font, colours and logo", input: "file", accept: "image/*,.heic", live: true,
    opts: [tx("t", "Big text", "I TRIED IT"), tx("t2", "Small line (optional)", ""), col("c", "Text colour", "#ffe600"), col("stroke", "Outline", "#000000"),
      sel("pos", "Text side", [["left", "Left"], ["right", "Right"], ["bottom", "Bottom"], ["top", "Top"], ["center", "Centre"]]), rg("dark", "Darken photo", 0.2, 0, 0.8, 0.05),
      { ...sel("font", "Font", CARD_FONTS, "impact"), group: "Text" }, { ...rg("tsize", "Text size", 100, 40, 160, 1, "%"), help: "The text still shrinks to fit." }, tog("caps", "Capital letters", true),
      { key: "logo", label: "Logo (PNG or JPG)", type: "image", default: "", maxBytes: 4 * 1024 * 1024, group: "Logo" } as Opt, sel("lpos", "Logo place", [["tr", "Top right"], ["tl", "Top left"], ["br", "Bottom right"], ["bl", "Bottom left"]]),
      ...imgFmt("Save as", "jpeg")],
    run: async ({ files, o }) => {
      const img = await decode(files[0]), c = await fitTo(img, 1280, 720, "cover", "#000"), g = ctx(c), W = 1280, H = 720, p = String(o.pos);
      g.fillStyle = `rgb(0 0 0 / ${o.dark})`; g.fillRect(0, 0, W, H);
      const txt = o.caps === false ? String(o.t) : String(o.t).toUpperCase(), small = String(o.t2 ?? "").trim(), fk = String(o.font || "impact"), wt = hasBold(fk) ? 900 : 400, ff = await cardFont(fk, txt + small, wt);
      const side = p === "left" || p === "right", area = side ? 620 : 1180, maxH = side ? 620 : p === "center" ? 520 : 300;
      let fs = 150 * (num(o.tsize, 100) / 100); g.font = `${wt} ${fs}px ${ff}`;
      let ls = wrap(g, txt, area); while ((ls.length * fs * 1.02 > maxH || ls.some((l) => g.measureText(l).width > area)) && fs > 30) { fs -= 6; g.font = `${wt} ${fs}px ${ff}`; ls = wrap(g, txt, area); }
      const sfs = small ? Math.max(24, fs * 0.36) : 0, block = ls.length * fs * 1.02 + (small ? sfs * 1.5 : 0);
      const x = p === "right" ? W - 50 : p === "center" || p === "top" ? W / 2 : 50;
      const y0 = p === "bottom" ? H - 40 - block : p === "top" ? 40 : (H - block) / 2;
      g.textAlign = p === "right" ? "right" : p === "center" || p === "top" ? "center" : "left"; g.textBaseline = "top"; g.lineJoin = "round"; g.lineWidth = fs / 6; g.strokeStyle = String(o.stroke); g.fillStyle = String(o.c);
      ls.forEach((l, i) => { g.strokeText(l, x, y0 + i * fs * 1.02); g.fillText(l, x, y0 + i * fs * 1.02); });
      if (small) { g.font = `${hasBold(fk) ? 700 : 400} ${sfs}px ${ff}`; g.lineWidth = sfs / 5; const ys = y0 + ls.length * fs * 1.02 + sfs * 0.3; g.strokeText(small, x, ys); g.fillStyle = "#ffffff"; g.fillText(small, x, ys); }
      if (o.logo) {
        const lg = await decode(await (await fetch(String(o.logo))).blob()), k = Math.min(110 / lg.width, 110 / lg.height), lw = lg.width * k, lh = lg.height * k, lp = String(o.lpos || "tr");
        g.drawImage(resample(lg, lw, lh), lp.endsWith("l") ? 30 : W - 30 - lw, lp.startsWith("b") ? H - 30 - lh : 30);
      }
      const f = (o.fmt as Fmt) || "jpeg", LIMIT = 2 * 1024 * 1024;
      let blob = await encode(c, f, num(o.q, 0.92), true, encFrom(o));
      // YouTube takes thumbnails up to 2 MB: a lossy format is brought under it; a lossless one is only flagged.
      let squeezed = false;
      if (blob.size > LIMIT && (f === "jpeg" || f === "webp")) { blob = (await encodeUnder(c, f, LIMIT, encFrom(o))).blob; squeezed = true; }
      return { image: blob, name: `thumbnail.${extOf(f)}`, note: blob.size > LIMIT ? km("1280 × 720 · {size} · over YouTube's 2 MB limit: save as JPG or WebP", { size: bytes(blob.size) }) : squeezed ? km("1280 × 720 · {size} · lowered quality to fit YouTube's 2 MB limit", { size: bytes(blob.size) }) : km("1280 × 720 · {size} · under YouTube's 2 MB limit", { size: bytes(blob.size) }) };
    },
  },
  {
    slug: "profile-picture-maker", family: "social", name: "Profile Picture Maker", desc: "Round, bordered profile pictures sized for every network", input: "file", accept: "image/*,.heic", live: true,
    opts: [nm("size", "Size", 800, 100, 2000, 1, "px"), rg("zoom", "Zoom", 1, 1, 3, 0.01),
      { ...rg("px", "Move left / right", 0, -50, 50, 1, "%"), help: "Which part of the photo is in the middle when zoomed in." }, rg("py", "Move up / down", 0, -50, 50, 1, "%"),
      sel("shape", "Shape", [["circle", "Circle"], ["rounded", "Rounded square"], ["square", "Square"]]), sel("bg", "Ring", [["none", "None"], ["solid", "Solid colour"], ["gradient", "Gradient (story style)"], ["two", "Gradient of my two colours"]]),
      { ...col("ring", "Ring colour", "#22c55e"), when: { key: "bg", is: ["solid", "two"] } }, { ...col("ring2", "Second ring colour", "#3b82f6"), when: { key: "bg", is: ["two"] } },
      { ...rg("ringw", "Ring width", 4.5, 1, 15, 0.5, "%"), when: { key: "bg", is: ["solid", "gradient", "two"] } }, { ...col("gapc", "Gap inside the ring", "#ffffff"), when: { key: "bg", is: ["solid", "gradient", "two"] } },
      { ...sel("out", "Outside the shape", [["clear", "See-through"], ["color", "A colour"]]), when: { key: "shape", is: ["circle", "rounded"] } }, { ...col("outc", "Colour", "#ffffff"), when: { key: "out", is: ["color"] } },
      { ...tog("every", "Every network's profile size, in a ZIP"), help: "Instagram, Facebook, X, LinkedIn, YouTube, TikTok, WhatsApp and the rest, each at its own size." },
      ...imgFmt("Save as", "png")],
    run: async ({ files, o }) => {
      const img = await decode(files[0]), f = (o.fmt as Fmt) || "png";
      const one = (S: number) => {
        const c = canvas(S, S), g = ctx(c), ring = o.bg === "none" ? 0 : S * (num(o.ringw, 4.5) / 100), inner = S - 2 * ring;
        const clip = (x: number, s: number) => { if (o.shape === "circle") { g.beginPath(); g.arc(x + s / 2, x + s / 2, s / 2, 0, Math.PI * 2); } else roundRect(g, x, x, s, s, o.shape === "rounded" ? s * 0.22 : 0); };
        if (o.out === "color" && o.shape !== "square") { g.fillStyle = String(o.outc || "#ffffff"); g.fillRect(0, 0, S, S); }
        if (ring) {
          clip(0, S);
          if (o.bg === "gradient" || o.bg === "two") { const gr = g.createLinearGradient(0, S, S, 0); (o.bg === "two" ? [String(o.ring), String(o.ring2)] : ["#feda75", "#fa7e1e", "#d62976", "#962fbf", "#4f5bd5"]).forEach((s, i, a) => gr.addColorStop(i / (a.length - 1), s)); g.fillStyle = gr; } else g.fillStyle = String(o.ring);
          g.fill(); clip(ring * 0.6, S - ring * 1.2); g.fillStyle = String(o.gapc || "#ffffff"); g.fill();
        }
        g.save(); clip(ring, inner); g.clip();
        const s = Math.max(inner / img.width, inner / img.height) * +o.zoom, w = img.width * s, h = img.height * s, spareX = (w - inner) / 2, spareY = (h - inner) / 2;
        g.drawImage(resample(img, w, h), ring + (inner - w) / 2 - spareX * (num(o.px, 0) / 50), ring + (inner - h) / 2 - spareY * (num(o.py, 0) / 50));
        g.restore();
        return c;
      };
      if (!o.every) return { image: await encode(one(+o.size), f, num(o.q, 0.92), true, encFrom(o)), name: `profile.${extOf(f)}` };
      const list = Object.entries(SIZES).flatMap(([net, l]) => l.filter(([n]) => /profile/i.test(n)).map(([, w]) => [net, w] as const));
      const out = [];
      for (const [net, S] of list) out.push({ name: `profile-${net.toLowerCase().replace(/[^a-z]+/g, "-").replace(/-+$/, "")}-${S}.${extOf(f)}`, blob: await encode(one(S), f, num(o.q, 0.92), true, encFrom(o)) });
      return { files: out, zip: "profile-pictures.zip", note: km("{n} sizes: {list}", { n: out.length, list: list.map(([n, S]) => `${n} ${S}`).join(", ") }) };
    },
  },
];

// What this family's tools load on demand, for the offline warm-up (components/kit/KitWorkspace.tsx).
export const prepare = prepareImageCode;
// One-file tools that make files take many: each is done on its own with the same settings.
batchSome(SOCIAL_TOOLS, ["youtube-thumbnail-maker", "profile-picture-maker"]);
