// A small Markdown renderer (CommonMark's everyday subset plus GFM tables,
// task lists and strikethrough) and the way back from HTML. Output is escaped
// first, so user text can't inject markup; links are limited to safe schemes.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const safeUrl = (u: string) => (/^(https?:|mailto:|#|\/|\.\/|\.\.\/)/i.test(u.trim()) || !/^[a-z][a-z0-9+.-]*:/i.test(u.trim()) ? u.trim() : "#");

export function slugify(s: string) {
  return s.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s+/g, "-");
}

function inline(src: string): string {
  const codes: string[] = [];
  // Code, tags and URLs are set aside so emphasis can't reach inside them (https://x.io/__init__).
  const keep = (h: string) => `\u0000${codes.push(h) - 1}\u0000`;
  let s = src.replace(/`([^`]+)`/g, (_, c) => keep(`<code>${esc(c)}</code>`));
  s = esc(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, alt, url, title) =>
    keep(`<img src="${esc(safeUrl(url))}" alt="${alt}"${title ? ` title="${title}"` : ""}>`));
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, text, url, title) =>
    `${keep(`<a href="${esc(safeUrl(url))}"${title ? ` title="${title}"` : ""}>`)}${text}</a>`);
  s = s.replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, (_, u) => keep(`<a href="${u}">${u}</a>`));
  s = s.replace(/https?:\/\/[^\s<\u0000]*[^\s<\u0000*.,;:!?)~]/g, keep);
  // The spans can't contain their own delimiter, so an unclosed "**" or "_" fails fast
  // instead of rescanning the rest of the paragraph (quadratic on long text).
  s = s.replace(/\*\*(?=\S)((?:[^*]|\*(?!\*))*?\S)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^\w])__(?=\S)((?:[^_]|_(?!_))*?\S)__(?!\w)/g, "$1<strong>$2</strong>"); // not inside words: snake__case
  s = s.replace(/(^|[^*\w])\*(?=[^\s*])([^*]*?[^\s*])\*(?![*\w])/g, "$1<em>$2</em>");
  s = s.replace(/(^|[^\w])_(?=[^\s_])([^_]*?[^\s_])_(?!\w)/g, "$1<em>$2</em>");
  s = s.replace(/~~(?=\S)((?:[^~]|~(?!~))*?\S)~~/g, "<del>$1</del>");
  s = s.replace(/ {2,}\n/g, "<br>\n");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[+i]);
}

type Heading = { level: number; label: string; id: string };
type HeadingState = { headings: Heading[]; used: Set<string>; nextSuffix: Map<string, number> };

function addHeading(state: HeadingState, level: number, source: string): Heading {
  const label = source.replace(/!?\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[\x60*~]/g, "").replace(/(^|\W)_+(?=\S)|_+(?=\W|$)/g, "$1").trim();
  const key = slugify(label.normalize("NFKC")) || "section";
  let id = key;
  if (state.used.has(id)) {
    let n = state.nextSuffix.get(key) ?? 1;
    while (state.used.has(`${key}-${n}`)) n++;
    id = `${key}-${n}`;
    state.nextSuffix.set(key, n + 1);
  }
  state.used.add(id);
  const heading = { level, label: label || source, id };
  state.headings.push(heading);
  return heading;
}

const headingState = (): HeadingState => ({ headings: [], used: new Set(), nextSuffix: new Map() });
function renderMarkdown(md: string, state: HeadingState): string {
  const L = md.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;
  const isBlank = (l: string) => /^\s*$/.test(l);
  const openingFence = /^ {0,3}(`{3,}|~{3,})\s*([\w+-]*)/;
  const listRe = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const isTable = (j: number) => L[j].includes("|") && j + 1 < L.length && /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(L[j + 1]);
  while (i < L.length) {
    const line = L[i];
    if (isBlank(line)) { i++; continue; }
    let m: RegExpMatchArray | null;
    if ((m = line.match(openingFence))) {
      const fence = m[1];
      const body: string[] = [];
      i++;
      while (i < L.length) {
        const closing = L[i].match(/^ {0,3}(`{3,}|~{3,})\s*$/)?.[1];
        if (closing?.[0] === fence[0] && closing.length >= fence.length) break;
        body.push(L[i++]);
      }
      i++;
      out.push(`<pre><code${m[2] ? ` class="language-${esc(m[2])}"` : ""}>${esc(body.join("\n"))}</code></pre>`);
      continue;
    }
    if ((m = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) {
      const h = inline(m[2]);
      const { level, id } = addHeading(state, m[1].length, m[2]);
      out.push(`<h${level} id="${id}">${h}</h${level}>`);
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push("<hr>"); i++; continue; }
    if (/^\s*>/.test(line)) {
      const body: string[] = [];
      while (i < L.length && /^\s*>/.test(L[i])) body.push(L[i++].replace(/^\s*>\s?/, ""));
      out.push(`<blockquote>${renderMarkdown(body.join("\n"), state)}</blockquote>`);
      continue;
    }
    // A table: a header row, then a |---| row.
    if (isTable(i)) {
      const cells = (r: string) => {
        const row = r.trim(), parts: string[] = [];
        let cell = "", slashes = 0;
        for (let j = row.startsWith("|") ? 1 : 0; j < row.length; j++) {
          const c = row[j];
          if (c === "|" && slashes % 2 === 1) {
            // GFM table escapes apply even inside inline code.
            cell = cell.slice(0, -1) + "|";
          } else if (c === "|") {
            parts.push(cell.trim());
            cell = "";
            if (j === row.length - 1) return parts;
          } else {
            cell += c;
          }
          slashes = c === "\\" ? slashes + 1 : 0;
        }
        parts.push(cell.trim());
        return parts;
      };
      const aligns = cells(L[i + 1]).map((c) => (c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : c.startsWith(":") ? "left" : ""));
      const al = (j: number) => (aligns[j] ? ` style="text-align:${aligns[j]}"` : "");
      const head = cells(line).map((c, j) => `<th${al(j)}>${inline(c)}</th>`).join("");
      i += 2;
      const rows: string[] = [];
      while (i < L.length && L[i].includes("|") && !isBlank(L[i])) rows.push(`<tr>${cells(L[i++]).map((c, j) => `<td${al(j)}>${inline(c)}</td>`).join("")}</tr>`);
      out.push(`<table><thead><tr>${head}</tr></thead><tbody>${rows.join("")}</tbody></table>`);
      continue;
    }
    if (listRe.test(line)) {
      const ordered = /\d/.test(line.match(listRe)![2]);
      const items: string[] = [];
      const base = line.match(listRe)![1].length;
      // "- a" then "1. b" are two lists: an item of the other kind ends this one.
      const same = (l?: string) => { const lm = l?.match(listRe); return !!lm && lm[1].length === base && /\d/.test(lm[2]) === ordered; };
      while (i < L.length) {
        const lm = L[i].match(listRe);
        if (lm && same(L[i])) {
          const body = [lm[3]];
          i++;
          while (i < L.length && !isBlank(L[i]) && !(L[i].match(listRe)?.[1].length === base)) body.push(L[i++].replace(/^ {2,4}/, ""));
          let text = body.join("\n");
          let task = "";
          const tm = text.match(/^\[([ xX])\]\s+/);
          if (tm) { task = `<input type="checkbox" disabled${tm[1] !== " " ? " checked" : ""}> `; text = text.slice(tm[0].length); }
          const nested = text.split("\n");
          const first = nested[0];
          const rest = nested.slice(1).join("\n");
          items.push(`<li>${task}${inline(first)}${rest ? renderMarkdown(rest, state) : ""}</li>`);
          continue;
        }
        if (i < L.length && isBlank(L[i]) && same(L[i + 1])) { i++; continue; }
        break;
      }
      out.push(ordered ? `<ol>${items.join("")}</ol>` : `<ul>${items.join("")}</ul>`);
      continue;
    }
    const para: string[] = [];
    while (i < L.length && !isBlank(L[i]) && !/^(#{1,6}\s|\s*>)/.test(L[i]) && !openingFence.test(L[i]) && !listRe.test(L[i]) && !(para.length && isTable(i))) para.push(L[i++]); // a table may follow a paragraph line directly
    if (!para.length) para.push(L[i++]);
    out.push(`<p>${inline(para.join("\n"))}</p>`);
  }
  return out.join("\n");
}

export function markdownToHtml(md: string): string {
  return renderMarkdown(md, headingState());
}

const headingsToList = (headings: Heading[], min: number, max: number) => headings.filter(({ level }) => level >= min && level <= max)
  .map(({ level, label, id }) => `${"  ".repeat(level - 1)}- [${label.replace(/[[\]]/g, "")}](#${id})`).join("\n");

// Use the same heading allocator as the exported HTML, including repeated titles.
export function markdownToc(md: string, maxLevel = 3, minLevel = 1) {
  const state = headingState();
  renderMarkdown(md, state);
  return headingsToList(state.headings, minLevel, maxLevel);
}

export function markdownWithToc(md: string, separator: string) {
  const state = headingState(), html = renderMarkdown(md, state);
  const contents = headingsToList(state.headings, 1, 3);
  return contents ? markdownToHtml(contents) + separator + html : html;
}

// HTML to Markdown by walking the parsed document (browser only).
export function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const walk = (n: Node, ctx: { list?: "ul" | "ol"; idx?: number; depth: number }): string => {
    if (n.nodeType === 3) return (n.textContent ?? "").replace(/\s+/g, " ");
    if (n.nodeType !== 1) return "";
    const el = n as Element;
    const kids = (c = ctx) => Array.from(el.childNodes).map((k) => walk(k, c)).join("");
    const tag = el.tagName.toLowerCase();
    switch (tag) {
      case "script": case "style": case "head": return "";
      case "h1": case "h2": case "h3": case "h4": case "h5": case "h6": return `\n\n${"#".repeat(+tag[1])} ${kids().trim()}\n\n`;
      case "p": case "div": case "section": case "article": return `\n\n${kids().trim()}\n\n`;
      case "br": return "  \n";
      case "hr": return "\n\n---\n\n";
      case "strong": case "b": return `**${kids()}**`;
      case "em": case "i": return `_${kids()}_`;
      case "del": case "s": return `~~${kids()}~~`;
      case "code": return el.parentElement?.tagName === "PRE" ? kids() : `\`${el.textContent}\``;
      case "pre": return `\n\n\`\`\`\n${el.textContent?.replace(/\n$/, "")}\n\`\`\`\n\n`;
      case "a": return `[${kids()}](${el.getAttribute("href") ?? ""})`;
      case "img": return `![${el.getAttribute("alt") ?? ""}](${el.getAttribute("src") ?? ""})`;
      case "blockquote": return `\n\n${kids().trim().split("\n").map((l) => `> ${l}`).join("\n")}\n\n`;
      case "ul": case "ol": {
        let idx = 0;
        const items = Array.from(el.children).filter((c) => c.tagName === "LI").map((li) =>
          `${"  ".repeat(ctx.depth)}${tag === "ol" ? `${++idx}.` : "-"} ${Array.from(li.childNodes).map((k) => walk(k, { list: tag, depth: ctx.depth + 1 })).join("").trim()}`);
        return `\n${ctx.depth ? "" : "\n"}${items.join("\n")}\n${ctx.depth ? "" : "\n"}`;
      }
      case "table": {
        const rows = Array.from(el.querySelectorAll("tr")).map((tr) => Array.from(tr.children).map((c) => (c.textContent ?? "").trim().replace(/\|/g, "\\|")));
        if (!rows.length) return "";
        const w = Math.max(...rows.map((r) => r.length));
        const line = (r: string[]) => `| ${Array.from({ length: w }, (_, j) => r[j] ?? "").join(" | ")} |`;
        return `\n\n${line(rows[0])}\n| ${Array(w).fill("---").join(" | ")} |\n${rows.slice(1).map(line).join("\n")}\n\n`;
      }
      default: return kids();
    }
  };
  return walk(doc.body, { depth: 0 }).replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

// Tidy Markdown: one blank line between blocks, "-" bullets, "#" headings with a space.
// Tidies Markdown: a space after heading marks, one bullet mark, no trailing
// spaces, at most one blank line. Options: the bullet, how numbered lists are
// numbered, a blank line around headings, and list indents as spaces.
export type MdFormat = { bullet?: "-" | "*" | "+"; numbers?: "keep" | "renumber" | "ones"; headingGap?: boolean; indent?: "keep" | "2" | "4" };
export function formatMarkdown(md: string, o: MdFormat = {}) {
  const bullet = o.bullet ?? "-";
  let fence = false;
  const counters: number[] = [];
  const widths: number[] = [];
  const out: string[] = [];
  for (const raw of md.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; out.push(raw); continue; }
    if (fence) { out.push(raw); continue; }
    let l = raw.replace(/\s+$/, "");
    // List indents: tabs and odd widths to steps of 2 or 4 spaces.
    if (o.indent && o.indent !== "keep") {
      const m = l.match(/^([ \t]*)(?=([-*+]|\d+[.)])\s)/);
      if (m) {
        // Each deeper indent seen is one level more, however wide it was typed.
        const w = m[1].replace(/\t/g, "    ").length;
        while (widths.length && widths[widths.length - 1] > w) widths.pop();
        if (!widths.length || widths[widths.length - 1] < w) widths.push(w);
        l = " ".repeat((widths.length - 1) * Number(o.indent)) + l.slice(m[1].length);
      } else if (l.trim() && !/^\s/.test(l)) widths.length = 0;
    }
    l = l.replace(/^(#{1,6})([^#\s])/, "$1 $2").replace(/^(\s*)[-*+]\s+/, `$1${bullet} `);
    const num = l.match(/^(\s*)(\d+)([.)])\s+/);
    if (num) {
      const depth = num[1].length;
      counters.length = depth + 1;
      counters[depth] = (counters[depth] ?? 0) + 1;
      if (o.numbers === "renumber") l = l.replace(/^(\s*)\d+/, `$1${counters[depth]}`);
      else if (o.numbers === "ones") l = l.replace(/^(\s*)\d+/, "$11");
    } else if (l.trim() && !/^\s/.test(l)) counters.length = 0;
    if (o.headingGap && /^#{1,6}\s/.test(l)) { if (out.length && out[out.length - 1] !== "") out.push(""); out.push(l, ""); continue; }
    out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export const MD_CSS = `body{font:15px/1.6 system-ui,sans-serif;color:#1d1d1b;max-width:760px;margin:0 auto;padding:16px}
h1,h2,h3{line-height:1.25}pre{background:#f4f3ef;padding:12px;border-radius:8px;overflow:auto}code{background:#f4f3ef;padding:1px 4px;border-radius:4px}
pre code{background:none;padding:0}blockquote{margin:0;padding-left:12px;border-left:3px solid #ddd;color:#555}
table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:4px 8px}img{max-width:100%}
@media (prefers-color-scheme:dark){body{color:#eee;background:#1b1b1a}pre,code{background:#2a2a28}}`;
