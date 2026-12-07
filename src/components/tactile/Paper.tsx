// A tool as a paper object on the desk (docs/design/tactile/a.html): a small
// drawing of what the tool does: a stack of pages, a film strip, a receipt,
// a padlock. Picked from the tool's name and family (paperKind), drawn from a
// seed so every page gets the same picture, and plain SVG so nothing is
// downloaded for it. Colours come from classes (tactile.css .pp-*), so the
// paper turns into a dark card at night. Decorative: always aria-hidden.

export type PaperKind =
  | "sheet" | "stack" | "merge" | "split" | "comp" | "sign" | "word" | "cut" | "photo" | "film" | "tape" | "index"
  | "type" | "csv" | "chart" | "term" | "b64" | "sw" | "grad" | "env" | "hash" | "qr" | "calc" | "inv" | "rec"
  | "post" | "key" | "lock" | "pw";

const RULES: [RegExp, PaperKind][] = [
  [/merge|combine|join|mix|append/, "merge"],
  [/split|extract-page|separate|burst/, "split"],
  [/compress|shrink|optimi|reduce|smaller|exact-size|target/, "comp"],
  [/sign(?!al)|signature|initials/, "sign"],
  [/word|docx|\bdoc\b|rtf|odt|ppt|powerpoint|slides?/, "word"],
  [/background|cutout|transparent|remove-bg|erase|bg-remov/, "cut"],
  [/gif|video|mp4|webm|movie|frames?|film|mov\b|avi|clip|screen/, "film"],
  [/audio|mp3|wav|voice|sound|music|ogg|flac|record|speech|tts|listen|metronome|tone/, "tape"],
  [/password|passphrase|\bpin\b/, "pw"],
  [/encrypt|decrypt|lock|protect|redact|permission|secure/, "lock"],
  [/hash|checksum|sha|md5|crc|integrity/, "hash"],
  [/\bkey|token|jwt|uuid|otp|totp|secret|ssh|pgp/, "key"],
  [/base64|encode|decode|url-enc|binary|hex|escape|ascii|unicode|morse/, "b64"],
  [/json|xml|yaml|toml|html|css(?!-grad)|javascript|\bjs\b|code|minif|beautif|regex|sql|markdown|diff|http|api|cron|playground|lint|format/, "term"],
  [/csv|excel|xlsx|spreadsheet|sheet|table|tsv|pivot|dedupe|column/, "csv"],
  [/chart|graph|plot|stat|average|histogram|data-viz/, "chart"],
  [/palette|colou?r|swatch|contrast|pantone|hex-to|rgb/, "sw"],
  [/gradient|shadow|blur|glass|filter|border-radius|effect|pattern|noise/, "grad"],
  [/zip|archive|unzip|\btar\b|rar|7z|bundle|folder/, "env"],
  [/qr|barcode/, "qr"],
  [/invoice|quote|estimate|proposal|letterhead|contract/, "inv"],
  [/receipt|expense|budget|payslip|salary|tax|vat|margin|profit|discount|price|tip/, "rec"],
  [/post|instagram|tweet|twitter|social|story|thumbnail|youtube|caption|hashtag|bio|linkedin|tiktok|emoji/, "post"],
  [/unit|calculat|percent|\bage\b|date|time|timer|clock|loan|bmi|convert-length|weight|temperature|countdown|stopwatch|random|dice|number/, "calc"],
  [/count|essay|draft|grammar|spell|write|note|lorem|summar|readab|word-count|sentence|paragraph/, "index"],
  [/case|upper|lower|slug|camel|font|typing|text-format|reverse|replace|trim|whitespace|line|sort/, "type"],
  [/image|photo|picture|jpe?g|png|webp|avif|heic|bmp|tiff|resize|crop|rotate|flip|svg|icon|favicon|watermark|meme|collage|upscale|scan/, "photo"],
  [/pdf/, "sheet"],
];
const FAMILY: Record<string, PaperKind> = {
  images: "photo", pdf: "sheet", media: "film", text: "index", data: "csv", developer: "term", design: "sw",
  files: "env", utilities: "calc", business: "inv", social: "post", security: "lock",
};

export function paperKind(slug: string, name: string, family: string): PaperKind {
  const hay = `${slug} ${name}`.toLowerCase();
  for (const [re, kind] of RULES) if (re.test(hay)) return kind;
  return FAMILY[family] ?? "sheet";
}

// a small seeded generator: the same tool always gets the same drawing
function seeded(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  let x = (h >>> 0) % 2147483646 + 1;
  return () => (x = (x * 16807) % 2147483647) / 2147483647;
}

type R = () => number;
const L = (x: number, y: number, w: number, c = "l", h = 2.4) => <rect x={x} y={y} width={Math.max(4, w)} height={h} rx={1} className={`pp-${c}`} />;
const lines = (r: R, x: number, y: number, n: number, maxw: number, gap = 6.5) => Array.from({ length: n }, (_, i) => <g key={i}>{L(x, y + i * gap, Math.round(maxw * (0.55 + r() * 0.45)))}</g>);
const paper = (x: number, y: number, w: number, h: number, c = "p") => <rect x={x} y={y} width={w} height={h} rx={2} className={`pp-${c}`} />;
const tag = (x: number, y: number, t: string) => (
  <g>
    <rect x={x} y={y} width={t.length * 5.6 + 8} height={11} rx={2.5} className="pp-t" />
    <text x={x + 4} y={y + 8.3} className="pp-tagt">{t}</text>
  </g>
);
const PALETTES = [
  ["#FBD9B0", "#F7B56A", "#FFF4E2", "#2F3E66", "#1F2B4D"],
  ["#CFE0F7", "#9DB9E3", "#FFFFFF", "#5B79B0", "#2B3F6E"],
  ["#F9D3C9", "#F28C7B", "#FFF0E0", "#B8584A", "#7A3A33"],
];
function scene(id: string, x: number, y: number, w: number, h: number, p: string[]) {
  return (
    <g>
      <defs>
        <clipPath id={`c${id}`}><rect x={x} y={y} width={w} height={h} /></clipPath>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={p[0]} /><stop offset="1" stopColor={p[1]} /></linearGradient>
      </defs>
      <g clipPath={`url(#c${id})`}>
        <rect x={x} y={y} width={w} height={h} fill={`url(#g${id})`} />
        <circle cx={x + w * 0.68} cy={y + h * 0.42} r={h * 0.16} fill={p[2]} />
        <path d={`M${x} ${y + h * 0.78} Q${x + w * 0.3} ${y + h * 0.5} ${x + w * 0.55} ${y + h * 0.72} T${x + w} ${y + h * 0.62} V${y + h} H${x}Z`} fill={p[3]} />
        <path d={`M${x} ${y + h * 0.9} Q${x + w * 0.5} ${y + h * 0.7} ${x + w} ${y + h * 0.88} V${y + h} H${x}Z`} fill={p[4]} />
      </g>
    </g>
  );
}
const page = (r: R, x: number, y: number, rot: number, key: string) => (
  <g key={key} transform={`rotate(${rot} ${x + 16} ${y + 20})`}>
    {paper(x, y, 32, 40)}{L(x + 5, y + 6, 15, "n", 2.5)}{lines(r, x + 5, y + 12, 4, 22, 4.5)}
  </g>
);
const arrow = (x: number, y: number) => <path d={`M${x} ${y}h12m-4-4 4 4-4 4`} className="pp-ts" strokeWidth={2} fill="none" strokeLinecap="round" />;

// [width, height, body]
function draw(kind: PaperKind, r: R, id: string): [number, number, React.ReactNode] {
  switch (kind) {
    case "stack":
      return [96, 118, <>{paper(10, 10, 80, 104, "p3")}{paper(5, 5, 80, 104, "p2")}{paper(0, 0, 80, 104)}{L(9, 11, 38, "n", 4)}{lines(r, 9, 22, 6, 60)}<rect x={9} y={66} width={62} height={22} rx={1} className="pp-b" />{tag(50, 90, "PDF")}</>];
    case "sheet":
      return [84, 108, <>{paper(0, 0, 84, 108)}{L(9, 11, 44, "n", 4)}{lines(r, 9, 22, 11, 64)}{tag(55, 93, "PDF")}</>];
    case "merge":
      return [120, 60, <>{page(r, 4, 12, -8, "a")}{page(r, 28, 8, 5, "b")}{arrow(70, 30)}{paper(91, 16, 32, 40, "p3")}{page(r, 88, 12, 0, "c")}</>];
    case "split":
      return [120, 60, <>{page(r, 4, 10, 0, "a")}<path d="M44 6v50" className="pp-ts" strokeWidth={2} strokeDasharray="3 3" />{page(r, 52, 10, -6, "b")}{page(r, 82, 12, 7, "c")}</>];
    case "comp":
      return [120, 60, <>{page(r, 4, 8, 0, "a")}{arrow(48, 28)}<g transform="translate(76 18) scale(.62)">{page(r, 0, 0, 0, "b")}</g><g transform="translate(74 4)">{tag(0, 0, "−70%")}</g></>];
    case "sign":
      return [120, 60, <>{page(r, 4, 8, 0, "a")}<path d="M50 40c8-12 12 8 20-4s10-4 16 2 8-8 18-2" fill="none" className="pp-ns" strokeWidth={1.8} strokeLinecap="round" /><path d="M50 49h56" className="pp-ls" /></>];
    case "word":
      return [84, 108, <>{paper(0, 0, 84, 108)}<rect x={0} y={0} width={84} height={16} rx={2} fill="#2B5BB8" /><text x={8} y={11.5} className="pp-mono" fill="#fff" fontSize={8}>.DOCX</text>{lines(r, 9, 26, 10, 64)}</>];
    case "cut":
      return [84, 108, <>
        {paper(0, 0, 84, 108)}
        <defs><pattern id={`k${id}`} width={8} height={8} patternUnits="userSpaceOnUse"><rect width={8} height={8} className="pp-p" /><rect width={4} height={4} className="pp-c" /><rect x={4} y={4} width={4} height={4} className="pp-c" /></pattern></defs>
        <rect x={6} y={6} width={72} height={72} fill={`url(#k${id})`} />
        <path d="M28 74 C24 54 30 36 42 30 C54 36 60 54 56 74Z" fill="#F7941D" /><ellipse cx={42} cy={30} rx={9} ry={6} fill="#E07F10" /><path d="M42 24 v-8" className="pp-ns" strokeWidth={2} />
        {L(8, 88, 40, "n", 3)}{L(8, 96, 26)}
      </>];
    case "photo":
      return [86, 100, <>{paper(0, 0, 86, 100)}{scene(id, 6, 6, 74, 70, PALETTES[Math.floor(r() * 3)])}{L(8, 84, 36)}</>];
    case "film": {
      const holes = Array.from({ length: 12 }, (_, i) => <g key={i}><rect x={4 + i * 10} y={4} width={5} height={4} rx={1} className="pp-hole" /><rect x={4 + i * 10} y={46} width={5} height={4} rx={1} className="pp-hole" /></g>);
      return [122, 54, <><rect x={0} y={0} width={122} height={54} rx={3} fill="#1F2B4D" />{holes}{["#F7B56A", "#8FB3E6", "#F28C7B", "#F2D28A"].map((c, i) => <rect key={c} x={5 + i * 29} y={12} width={25} height={30} rx={1.5} fill={c} />)}</>];
    }
    case "tape":
      return [100, 64, <><rect x={0} y={0} width={100} height={64} rx={5} fill="#F4E3CB" stroke="#E0CDB2" /><rect x={10} y={9} width={80} height={22} rx={2} fill="#fff" /><rect x={16} y={15} width={44} height={3} rx={1} fill="#1F2B4D" /><rect x={16} y={22} width={30} height={2.4} rx={1} fill="#C9CCD3" /><rect x={22} y={36} width={56} height={18} rx={9} fill="#1F2B4D" /><circle cx={34} cy={45} r={6} fill="#F4E3CB" /><circle cx={66} cy={45} r={6} fill="#F4E3CB" /></>];
    case "index":
      return [110, 72, <>
        <rect width={110} height={72} rx={2} className="pp-p" /><path d="M0 14H110" stroke="#F08A7E" />
        {[24, 34, 44, 54, 64].map((y) => <path key={y} d={`M0 ${y}H110`} className="pp-rule" />)}
        {L(8, 7, 52, "n", 3)}{L(8, 27, 70, "i", 2.2)}{L(8, 37, 82, "i", 2.2)}<rect x={38} y={45} width={34} height={7} fill="#FFD49A" opacity={0.85} />{L(8, 47, 60, "i", 2.2)}{L(8, 57, 44, "i", 2.2)}
      </>];
    case "type":
      return [80, 102, <>{paper(0, 0, 80, 102)}<text x={8} y={18} className="pp-mono pp-nt" fontSize={8}>Aa Bb</text><text x={8} y={31} className="pp-mono pp-mt" fontSize={8}>AA BB</text><text x={8} y={44} className="pp-mono pp-mt" fontSize={8}>aa-bb</text><text x={8} y={57} className="pp-mono pp-mt" fontSize={8}>aaBb</text>{lines(r, 8, 68, 4, 60)}</>];
    case "csv": {
      const cells = [];
      for (let i = 0; i < 9; i++) {
        cells.push(<g key={`h${i}`}><circle cx={5} cy={8 + i * 12} r={2} className="pp-hole2" /><circle cx={99} cy={8 + i * 12} r={2} className="pp-hole2" />{i % 2 ? <rect x={11} y={4 + i * 12} width={82} height={10} className="pp-b" /> : null}</g>);
        for (let j = 0; j < 3; j++) cells.push(<g key={`${i}-${j}`}>{L(14 + j * 27, 8 + i * 12, i ? 12 + Math.round(r() * 8) : 16, i ? "m" : "n", 2.2)}</g>);
      }
      return [104, 112, <><rect width={104} height={112} className="pp-p" />{cells}</>];
    }
    case "chart":
      return [96, 84, <>{paper(0, 0, 96, 84)}{L(8, 9, 40, "n", 3.5)}{[30, 46, 22, 52, 38].map((h, i) => <rect key={i} x={12 + i * 15} y={74 - h} width={10} height={h} rx={1} fill={i === 3 ? "#F7941D" : "#9DB5DA"} />)}<path d="M8 74H88" className="pp-ls" /></>];
    case "term":
      return [112, 80, <>
        <rect width={112} height={80} rx={6} fill="#1F2B4D" /><circle cx={9} cy={8} r={2.2} fill="#F28C7B" /><circle cx={16} cy={8} r={2.2} fill="#F2D28A" /><circle cx={23} cy={8} r={2.2} fill="#8FB3E6" />
        <text className="pp-mono" fontSize={7} fill="#C9D3EA"><tspan x={8} y={26}>{"{"}</tspan><tspan x={14} y={36}><tspan fill="#F7B56A">&quot;a&quot;</tspan>: 4021,</tspan><tspan x={14} y={46}><tspan fill="#F7B56A">&quot;b&quot;</tspan>: true,</tspan><tspan x={14} y={56}><tspan fill="#F7B56A">&quot;c&quot;</tspan>: [1, 2]</tspan><tspan x={8} y={66}>{"}"}</tspan></text>
      </>];
    case "b64":
      return [84, 74, <>{paper(0, 0, 84, 74)}<text className="pp-mono pp-mt" fontSize={6.6}><tspan x={7} y={16}>SGVsbG8sIEFs</tspan><tspan x={7} y={26}>bEtpdCEgTm90</tspan><tspan x={7} y={36}>aGluZyBsZWF2</tspan><tspan x={7} y={46}>ZXMgdGhpcyB0</tspan></text>{tag(7, 56, "B64")}</>];
    case "sw":
      return [110, 96, <>{["#F7941D", "#1F2B4D", "#F28C7B", "#8FB3E6", "#F2D28A"].map((c, i) => <g key={c} transform={`rotate(${-24 + i * 12} 30 90)`}><rect x={22} y={6} width={26} height={84} rx={3} className="pp-p" /><rect x={25} y={9} width={20} height={52} rx={1.5} fill={c} /></g>)}</>];
    case "grad":
      return [84, 84, <><defs><linearGradient id={`gr${id}`} x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#F7941D" /><stop offset="1" stopColor="#F2D28A" /></linearGradient></defs><rect width={84} height={84} rx={4} className="pp-p" /><rect x={6} y={6} width={72} height={56} rx={2} fill={`url(#gr${id})`} />{L(8, 70, 44, "n", 3)}</>];
    case "env":
      return [112, 76, <><rect width={112} height={76} rx={3} fill="#E7CFA6" /><path d="M0 0 L56 40 L112 0" fill="#DDBE8D" /><path d="M56 40 V76" stroke="#C9A26B" strokeDasharray="3 2.5" /><rect x={50} y={36} width={12} height={12} rx={2} fill="#1F2B4D" /><text x={8} y={68} className="pp-mono" fontSize={7} fill="#6B5330">.zip</text></>];
    case "hash":
      return [84, 80, <>{paper(0, 0, 84, 80)}<text className="pp-mono pp-mt" fontSize={6.4}><tspan x={7} y={16} className="pp-nt">SHA-256</tspan><tspan x={7} y={28}>9f86d081884c</tspan><tspan x={7} y={37}>7d659a2feaa0</tspan><tspan x={7} y={46}>c55ad015a3bf</tspan></text><circle cx={66} cy={62} r={9} fill="none" className="pp-ts" strokeWidth={2} /><path d="M62 62l3 3 5-6" className="pp-ts" strokeWidth={2} fill="none" /></>];
    case "qr": {
      const q = [];
      for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) {
        const f = (i < 3 && j < 3) || (i < 3 && j > 9) || (i > 9 && j < 3);
        if (f || r() > 0.55) q.push(<rect key={`${i}-${j}`} x={10 + j * 4.6} y={10 + i * 4.6} width={4.6} height={4.6} className="pp-q" />);
      }
      return [80, 96, <><rect width={80} height={96} rx={3} className="pp-p" />{q}{[[10, 10], [51.4, 10], [10, 51.4]].map(([x, y]) => <rect key={`${x}${y}`} x={x} y={y} width={13.8} height={13.8} fill="none" className="pp-qs" strokeWidth={2.6} />)}{L(10, 82, 42)}</>];
    }
    case "calc":
      return [76, 104, <><rect width={76} height={104} rx={8} fill="#F4E3CB" stroke="#E0CDB2" /><rect x={8} y={8} width={60} height={22} rx={3} fill="#1F2B4D" /><text x={62} y={23} textAnchor="end" className="pp-mono" fontSize={10} fill="#F7B56A">12.7</text>{[0, 1, 2].map((i) => [0, 1, 2].map((j) => <rect key={`${i}${j}`} x={8 + j * 21} y={38 + i * 21} width={17} height={17} rx={4} fill={i === 2 && j === 2 ? "#F7941D" : "#fff"} />))}</>];
    case "inv":
      return [90, 114, <>{paper(0, 0, 90, 114)}{L(9, 11, 30, "n", 5)}{L(66, 12, 15, "m", 3)}{lines(r, 9, 28, 3, 50)}<path d="M9 52H81" className="pp-ls" />{[0, 1, 2].map((i) => <g key={i}>{L(9, 58 + i * 8, 40)}{L(66, 58 + i * 8, 15)}</g>)}<g transform="rotate(-14 56 96)"><rect x={38} y={86} width={36} height={17} rx={3} fill="none" className="pp-ts" strokeWidth={2} /><path d="M49 94.5l4 4 8-8" className="pp-ts" strokeWidth={2} fill="none" strokeLinecap="round" /></g></>];
    case "rec":
      return [64, 110, <><path d="M0 0H64V104l-5.3 6-5.3-6-5.3 6-5.3-6-5.3 6-5.3-6-5.3 6-5.3-6-5.3 6-5.3-6-5.3 6L0 104Z" className="pp-p" />{L(18, 9, 28, "n", 3)}{[0, 1, 2, 3, 4].map((i) => <g key={i}>{L(7, 24 + i * 9, 28)}{L(44, 24 + i * 9, 13)}</g>)}<path d="M7 72H57" className="pp-ns" strokeDasharray="2 2" />{L(7, 78, 22, "n", 3)}{L(40, 78, 17, "n", 3)}</>];
    case "post":
      return [74, 118, <><rect width={74} height={118} rx={11} fill="#1F2B4D" /><rect x={4} y={4} width={66} height={110} rx={8} className="pp-p0" /><circle cx={13} cy={15} r={4} fill="#F7B56A" />{L(20, 13, 24, "n", 3)}{scene(id, 4, 24, 66, 66, PALETTES[Math.floor(r() * 3)])}{L(8, 96, 40)}{L(8, 103, 28)}</>];
    case "key":
      return [96, 80, <><path d="M20 22 C40 6 70 10 80 30" fill="none" stroke="#8B92A3" strokeWidth={1.4} /><g transform="rotate(-10 40 50)"><path d="M14 30 H70 L84 44 L70 58 H14Z" fill="#F7D9A8" stroke="#E2BE85" /><circle cx={70} cy={44} r={4} className="pp-c" stroke="#E2BE85" /><rect x={22} y={41} width={32} height={3.5} rx={1.5} fill="#1F2B4D" /></g></>];
    case "lock":
      return [70, 86, <><path d="M20 38 V26 a15 15 0 0 1 30 0 V38" fill="none" stroke="#8B92A3" strokeWidth={6} /><rect x={8} y={36} width={54} height={46} rx={7} fill="#1F2B4D" /><circle cx={35} cy={54} r={5} fill="#F7941D" /><rect x={33} y={56} width={4} height={12} rx={2} fill="#F7941D" /></>];
    case "pw":
      return [96, 58, <><rect width={96} height={58} rx={6} className="pp-p" /><text x={8} y={22} className="pp-mono pp-nt" fontSize={9}>v7#Qe!pL2x</text><rect x={8} y={32} width={80} height={5} rx={2.5} className="pp-c" /><rect x={8} y={32} width={66} height={5} rx={2.5} fill="#F7941D" />{L(8, 45, 40)}</>];
  }
}

// `fit`: the drawing's box (width, height); the object keeps its proportions inside it.
export function Paper({ kind, seed, tilt = 0, fit, className = "" }: { kind: PaperKind; seed: string; tilt?: number; fit?: [number, number]; className?: string }) {
  const r = seeded(seed);
  const id = seed.replace(/[^a-z0-9]/gi, "").slice(0, 24) + kind;
  const [w, h, body] = draw(kind, r, id);
  const k = fit ? Math.min(fit[0] / w, fit[1] / h, 1.4) : 1;
  return (
    <svg aria-hidden viewBox={`0 0 ${w} ${h}`} width={Math.round(w * k)} height={Math.round(h * k)} className={`pp ${className}`} style={tilt ? { rotate: `${tilt}deg` } : undefined} focusable="false">
      {body}
    </svg>
  );
}

// A tilt between -4 and 4 degrees, steady per tool.
export const tiltOf = (seed: string) => Math.round((seeded(seed)() * 8 - 4) * 2) / 2;
