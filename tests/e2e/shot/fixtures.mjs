// Realistic UI screenshots for the Screenshot Editor's tests, drawn by this browser from known
// HTML so every edit can be checked against the truth: the same HTML with the new words (a
// retype), or without the moved part (a move). Each fixture names its lines and a few elements.
//
// `html(v)` builds the page; `v` swaps words in (by key) or hides an element (`hide`).

const page = (body, { w, bg, font }) => `<!doctype html><meta charset=utf-8><style>*{box-sizing:border-box;margin:0}body{background:#888}#s{width:${w}px;background:${bg};font-family:${font}}</style><div id=s>${body}</div>`;
const show = (v, k) => (v.hide === k ? "visibility:hidden;" : "");

export const FIXTURES = {
  settings: {
    words: { title: "Account settings", email: "priya@example.com", save: "Save changes", plan: "Pro plan" },
    html: (v) => page(`
      <div style="padding:28px 32px;border-bottom:1px solid #e5e7eb"><div style="font-size:26px;font-weight:700;color:#111827"><span data-k=title>${v.title}</span></div>
        <div style="font-size:13px;color:#6b7280;margin-top:6px">Manage how you sign in and get paid</div></div>
      <div style="padding:22px 32px;display:grid;grid-template-columns:160px 1fr;row-gap:18px;font-size:15px;color:#374151;align-items:center">
        <div>Email</div><div style="color:#111827"><span data-k=email>${v.email}</span></div>
        <div>Plan</div><div><span data-k=plan style="${show(v, "plan")}background:#eef2ff;color:#3730a3;border-radius:999px;padding:4px 12px;font-size:13px;font-weight:600">${v.plan}</span></div>
        <div>Alerts</div><div style="display:flex;align-items:center;gap:10px"><span data-k=toggle style="${show(v, "toggle")}display:inline-block;width:40px;height:22px;border-radius:11px;background:#2563eb;position:relative"><span style="position:absolute;right:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#fff"></span></span><span>Email me weekly</span></div>
      </div>
      <div style="padding:8px 32px 30px;display:flex;gap:12px"><span data-k=save style="${show(v, "save")}background:#2563eb;color:#fff;padding:10px 18px;border-radius:8px;font-size:15px;font-weight:600">${v.save}</span>
        <span style="border:1px solid #d1d5db;color:#374151;padding:9px 18px;border-radius:8px;font-size:15px">Cancel</span></div>`,
      { w: 640, bg: "#ffffff", font: "Arial, Helvetica, sans-serif" }),
    retype: [["title", "Billing settings"], ["email", "maya@example.org"]],
    move: "save",
  },
  chat: {
    words: { name: "Maya Chen", them: "Are we still on for lunch tomorrow?", me: "Yes! 12:30 at the usual place", time: "10:42" },
    html: (v) => page(`
      <div style="display:flex;align-items:center;gap:12px;padding:14px 18px;background:#f8fafc;border-bottom:1px solid #e2e8f0">
        <span data-k=avatar style="${show(v, "avatar")}width:38px;height:38px;border-radius:50%;background:linear-gradient(135deg,#f472b6,#a855f7);display:inline-block"></span>
        <div><div style="font-weight:600;font-size:16px;color:#0f172a"><span data-k=name>${v.name}</span></div><div style="font-size:12px;color:#64748b">online</div></div></div>
      <div style="padding:18px;display:flex;flex-direction:column;gap:10px;background:#ffffff;font-size:15px">
        <div data-k=them style="${show(v, "them")}align-self:flex-start;background:#f1f5f9;color:#0f172a;padding:10px 14px;border-radius:16px 16px 16px 4px">${v.them}</div>
        <div data-k=me style="${show(v, "me")}align-self:flex-end;background:#2563eb;color:#ffffff;padding:10px 14px;border-radius:16px 16px 4px 16px">${v.me}</div>
        <div style="align-self:flex-end;font-size:11px;color:#94a3b8"><span data-k=time>${v.time}</span></div></div>`,
      { w: 520, bg: "#ffffff", font: "-apple-system, system-ui, sans-serif" }),
    retype: [["name", "Maya Rivera"]],
    move: "avatar",
  },
  receipt: {
    words: { shop: "Corner Bakery", total: "$18.40", item: "Sourdough loaf", date: "8 Dec 2026, 09:14" },
    html: (v) => page(`
      <div style="padding:26px 30px;font-size:14px;color:#1f2937">
        <div style="font-size:22px;font-weight:700;text-align:center"><span data-k=shop>${v.shop}</span></div>
        <div style="text-align:center;color:#6b7280;font-size:12px;margin-top:4px"><span data-k=date>${v.date}</span></div>
        <div style="border-top:1px dashed #9ca3af;margin:16px 0"></div>
        <div style="display:flex;justify-content:space-between"><span data-k=item>${v.item}</span><span>$7.50</span></div>
        <div style="display:flex;justify-content:space-between;margin-top:8px"><span>Flat white x2</span><span>$10.90</span></div>
        <div style="border-top:1px dashed #9ca3af;margin:16px 0"></div>
        <div style="display:flex;justify-content:space-between;font-weight:700;font-size:16px"><span>Total</span><span data-k=total>${v.total}</span></div>
        <div style="padding-top:18px;text-align:center"><span data-k=stamp style="${show(v, "stamp")}display:inline-block;border:2px solid #dc2626;color:#dc2626;padding:4px 14px;border-radius:6px;font-weight:700;font-size:13px;font-family:Arial">PAID</span></div></div>`,
      { w: 380, bg: "#fffdf7", font: "Georgia, serif" }),
    retype: [["item", "Rye loaf"]],
    move: "stamp",
  },
  dark: {
    words: { head: "Welcome back, Priya", sub: "You have 12 open tasks", btn: "New project", side: "Projects" },
    html: (v) => page(`<div style="display:flex">
      <div style="width:170px;background:#111827;padding:18px;font-size:13px;line-height:2.3;color:#9ca3af"><div style="color:#fff;font-weight:700;font-size:17px">Acme</div><div>Overview</div>
        <div style="background:#1f2937;color:#fff;border-radius:6px;padding:0 8px"><span data-k=side>${v.side}</span></div><div>Team</div></div>
      <div style="flex:1;padding:26px;background:linear-gradient(180deg,#0b1220,#131c2e)">
        <div style="font-size:26px;font-weight:600;color:#f3f4f6"><span data-k=head>${v.head}</span></div>
        <div style="font-size:14px;color:#9ca3af;margin-top:6px"><span data-k=sub>${v.sub}</span></div>
        <div style="margin-top:22px;display:flex;gap:12px"><span data-k=btn style="${show(v, "btn")}background:#f59e0b;color:#111827;padding:10px 16px;border-radius:8px;font-weight:600;font-size:14px">${v.btn}</span></div>
        <div data-k=card style="${show(v, "card")}margin-top:22px;background:#1f2937;border-radius:10px;padding:16px;color:#e5e7eb;font-size:14px;width:260px">Sprint 14 - 8 of 11 done</div></div></div>`,
      { w: 640, bg: "#0b1220", font: "-apple-system, system-ui, sans-serif" }),
    retype: [["head", "Welcome back, Arjun"], ["sub", "You have 3 open tasks"]],
    move: "btn",
  },
  // A school poster: thick serif headings whose descenders reach the small word under them, light
  // words on a dark pill just over a heading, a red heading in a framed pill.
  poster: {
    words: { session: "SESSION : 2026-27", title: "Physics Project", on: "on", topic: "Magnetic Material", by: "Submitted By" },
    html: (v) => page(`<div style="padding:26px 20px 30px;text-align:center;background:linear-gradient(180deg,#fdf8ea,#f6efd9)">
      <div style="display:flex;align-items:center;gap:14px;justify-content:center"><span style="flex:1;height:3px;background:#c9a646"></span>
        <span style="background:#14505e;border:3px solid #d9b24c;border-radius:999px;padding:4px 22px;color:#fff;font:700 24px Arial, sans-serif"><span data-k=session>${v.session}</span></span>
        <span style="flex:1;height:3px;background:#c9a646"></span></div>
      <div style="font:italic 700 76px Georgia, serif;color:#123b54;line-height:0.95;margin-top:6px"><span data-k=title>${v.title}</span></div>
      <div style="display:flex;align-items:center;gap:12px;justify-content:center;margin-top:-6px"><span style="flex:1;height:3px;background:#123b54"></span>
        <span style="font:italic 700 34px Georgia, serif;color:#123b54"><span data-k=on>${v.on}</span></span><span style="flex:1;height:3px;background:#123b54"></span></div>
      <div style="display:inline-block;margin-top:10px;background:#fbefc8;border:3px solid #d9b24c;border-radius:22px;padding:2px 26px"><span data-k=topic style="font:700 58px 'Times New Roman', serif;color:#a3171b">${v.topic}</span></div>
      <div style="margin-top:22px"><span style="background:#14505e;border-radius:999px;padding:4px 18px;color:#fff;font:700 24px 'Times New Roman', serif"><span data-k=by>${v.by}</span> :</span></div></div>`,
      { w: 720, bg: "#fdf8ea", font: "Georgia, serif" }),
    retype: [["topic", "Electric Charges"]],
    move: "by",
  },
  // A project cover (as a person sent it in): a round logo with letters in it, a serif title
  // and subtitle (with a comma), a red Hindi title, English and Hindi name lines.
  cover: {
    words: { logo: "DPS", title: "CHEMISTRY PROJECT", sub: "Acids, Bases and Salts", hindi: "रसायन विज्ञान परियोजना", name: "Name: Aarav Singh", naam: "नाम: आरव सिंह" },
    html: (v) => page(`<div style="margin:20px;border:4px double #1b4d8f;padding:24px 0 40px;text-align:center">
      <div data-k=badge style="width:90px;height:90px;border-radius:50%;background:#1b4d8f;color:#fff;font:bold 34px Arial;line-height:90px;margin:0 auto 10px"><span data-k=logo>${v.logo}</span></div>
      <div style="font:bold 40px Georgia, serif;color:#1b4d8f;margin:10px 20px"><span data-k=title>${v.title}</span></div>
      <div style="font:bold 22px Georgia, serif;color:#444;margin-top:8px"><span data-k=sub>${v.sub}</span></div>
      <div style="font:bold 28px sans-serif;color:#b00020;margin-top:18px"><span data-k=hindi>${v.hindi}</span></div>
      <p style="font:19px Georgia, serif;text-align:left;margin:40px 40px 6px"><span data-k=name>${v.name}</span></p>
      <p style="font:19px sans-serif;text-align:left;margin:6px 40px"><span data-k=naam>${v.naam}</span></p></div>`,
      { w: 540, bg: "#f4efe3", font: "Georgia, serif" }),
  },
};

// Renders a fixture (with `v` changes) at `scale`; returns the PNG and each data-k element's box
// in the picture's pixels.
export async function render(browser, name, v = {}, scale = 1) {
  const f = FIXTURES[name];
  const p = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: scale });
  await p.setContent(f.html({ ...f.words, ...v }));
  await p.evaluate(() => document.fonts.ready);
  const buffer = await p.locator("#s").screenshot({ animations: "disabled" });
  const boxes = await p.evaluate((s) => {
    const o = document.querySelector("#s").getBoundingClientRect(), out = {};
    for (const e of document.querySelectorAll("[data-k]")) { const r = e.getBoundingClientRect(); out[e.dataset.k] = { x: (r.x - o.x) * s, y: (r.y - o.y) * s, w: r.width * s, h: r.height * s }; }
    return out;
  }, scale);
  await p.close();
  return { buffer, boxes, name: `${name}@${scale}x.png`, mimeType: "image/png" };
}

// Pixel comparison of two PNGs (Buffers) over a box, in a browser page: mean absolute difference
// per channel (0–255) and the share of pixels differing by more than 40 in any channel.
export async function diff(page, a, b, box) {
  return page.evaluate(async ({ a, b, box }) => {
    const load = async (s) => { const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()); const c = new OffscreenCanvas(bm.width, bm.height); c.getContext("2d").drawImage(bm, 0, 0); return c; };
    const A = await load(a), B = await load(b);
    const x = Math.max(0, Math.floor(box?.x ?? 0)), y = Math.max(0, Math.floor(box?.y ?? 0));
    const w = Math.min(A.width, B.width, Math.ceil(box?.w ?? A.width)) - 0, h = Math.min(A.height, B.height, Math.ceil(box?.h ?? A.height));
    const da = A.getContext("2d").getImageData(x, y, w, h).data, db = B.getContext("2d").getImageData(x, y, w, h).data;
    let sum = 0, bad = 0;
    for (let i = 0; i < da.length; i += 4) {
      const d = [0, 1, 2].map((k) => Math.abs(da[i + k] - db[i + k]));
      sum += d[0] + d[1] + d[2]; if (Math.max(...d) > 40) bad++;
    }
    const n = da.length / 4;
    return { mean: +(sum / n / 3).toFixed(3), bad: +((bad / n) * 100).toFixed(3), size: [A.width, A.height, B.width, B.height] };
  }, { a: a.toString("base64"), b: b.toString("base64"), box });
}
