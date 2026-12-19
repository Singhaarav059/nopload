// JSON's grammar is validated by the browser, but formatting must not use
// the parsed JavaScript values: they round large/precise numbers, collapse
// repeated keys, turn overflowing exponents into null, and erase -0.
type Scalar = { token: string };
type Entry = { key: string; rawKey: string; node: JsonNode };
export type JsonNode = Scalar | { array: JsonNode[] } | { entries: Entry[] };

type JsonSortOptions = { compare: (a: string, b: string) => number; nested: boolean; arrays: boolean };
export type JsonPrintOptions = { indent?: string | number; sort?: boolean; dropNulls?: boolean; ascii?: boolean; organize?: JsonSortOptions };

function sortJsonNodes(root: JsonNode, { compare, nested, arrays }: JsonSortOptions) {
  const work = [root];
  const plainText = ({ token }: Scalar) => token.startsWith('"') ? JSON.parse(token) as string : token;
  while (work.length) {
    const node = work.pop()!;
    if ("entries" in node) {
      if (nested || node === root) {
        // The stable sort preserves the effective last occurrence for duplicate keys.
        node.entries.sort((a, b) => compare(a.key, b.key));
        for (const entry of node.entries) work.push(entry.node);
      }
    } else if ("array" in node) {
      // Only arrays entirely made of plain values are sorted. Decode strings
      // for collation, but compare numbers by their exact source spelling.
      if (arrays && node.array.every((child): child is Scalar => "token" in child)) {
        node.array = node.array.map((child) => ({ child, text: plainText(child) }))
          .sort((a, b) => compare(a.text, b.text)).map(({ child }) => child);
      } else if (nested) {
        for (const child of node.array) work.push(child);
      }
    }
  }
}

export function parseJsonLossless(source: string): JsonNode {
  JSON.parse(source);
  const token = /[ \r\n\t]*("(?:[^"\\]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}\[\],:])/y;
  let at = 0;
  const next = () => {
    token.lastIndex = at;
    const m = token.exec(source);
    if (!m) throw new SyntaxError("Expected a JSON value");
    at = token.lastIndex;
    return m[1];
  };
  type Container = Exclude<JsonNode, Scalar>;
  const read = (first: string): JsonNode => first === "{" ? { entries: [] } : first === "[" ? { array: [] } : { token: first };
  const root = read(next());
  // Use explicit stacks so valid deeply nested JSON doesn't acquire a new
  // JavaScript call-stack limit. The prior native parse validates punctuation.
  const pending: Container[] = [];
  if (!("token" in root)) pending.push(root);
  while (pending.length) {
    const container = pending[pending.length - 1], item = next();
    if (item === "}" || item === "]") { pending.pop(); continue; }
    if (item === ",") continue;
    if ("array" in container) {
      const child = read(item);
      container.array.push(child);
      if (!("token" in child)) pending.push(child);
    } else {
      next(); // colon
      const child = read(next());
      container.entries.push({ key: JSON.parse(item) as string, rawKey: item, node: child });
      if (!("token" in child)) pending.push(child);
    }
  }
  return root;
}

export function formatJsonLossless(source: string, o: JsonPrintOptions = {}): string {
  return printJsonLossless(parseJsonLossless(source), o, source.length);
}

export function printJsonLossless(root: JsonNode, o: JsonPrintOptions = {}, sourceLength = 0): string {
  if (o.organize) sortJsonNodes(root, o.organize);
  const step = typeof o.indent === "string" ? o.indent.slice(0, 10) : " ".repeat(Math.max(0, Math.min(10, Math.floor(o.indent ?? 0) || 0)));
  const isNull = (node: JsonNode) => "token" in node && node.token === "null";
  const sortedEntries = (source: Entry[]) => {
    let entries = source;
    if (o.dropNulls) {
      // A trailing duplicate null means the effective member is null.
      // Drop every occurrence so a discarded older value cannot reappear.
      const last = new Map(entries.map(({ key, node }) => [key, node]));
      entries = entries.filter(({ key, node }) => !isNull(node) && !isNull(last.get(key)!));
    }
    return o.sort ? entries.slice().sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : entries;
  };
  const chunks: string[] = [];
  // Indentation grows quadratically with depth. Bound only new expansion,
  // not already-large inputs or compact output that do not need extra memory.
  const prettyLimit = Math.max(sourceLength, 32 * 1024 * 1024);
  let length = 0;
  const check = (size: number) => {
    if (step && length + size > prettyLimit) {
      throw new RangeError("Formatted JSON is too large. Use less indentation or minify it.");
    }
  };
  const write = (...parts: string[]) => {
    const size = parts.reduce((n, p) => n + p.length, 0);
    check(size);
    length += size;
    chunks.push(...parts);
  };
  const newline = (depth: number) => {
    check(1 + depth * step.length);
    write("\n", step.repeat(depth));
  };
  const work: ({ array: JsonNode[]; at: number } | { entries: Entry[]; at: number })[] = [];
  const emit = (node: JsonNode) => {
    if ("token" in node) write(node.token);
    else if ("array" in node) {
      if (!node.array.length) write("[]");
      else { write("["); work.push({ array: node.array, at: 0 }); }
    } else {
      const entries = sortedEntries(node.entries);
      if (!entries.length) write("{}");
      else { write("{"); work.push({ entries, at: 0 }); }
    }
  };
  emit(root);
  while (work.length) {
    const t = work[work.length - 1], n = "array" in t ? t.array.length : t.entries.length;
    if (t.at === n) {
      work.pop();
      if (step) newline(work.length);
      write("array" in t ? "]" : "}");
      continue;
    }
    if (t.at) write(",");
    if (step) newline(work.length);
    const i = t.at++;
    if ("array" in t) emit(t.array[i]);
    else {
      const e = t.entries[i];
      write(e.rawKey, step ? ": " : ":");
      emit(e.node);
    }
  }
  const text = chunks.join("");
  return o.ascii ? text.replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")) : text;
}

// The Beautifier's optional relaxed input accepts only the existing
// conveniences (comments, single quotes, bare keys, trailing commas).
// Token boundaries keep those substitutions out of quoted values.
export function relaxJsonSource(source: string): string {
  const pieces = source.match(/"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|\s+|[A-Za-z_$][\w$]*|[\s\S]/g) ?? [];
  const trivia = (p: string) => /^\s/.test(p) || p.startsWith("//") || p.startsWith("/*");
  let prior = "";
  return pieces.map((p, i) => {
    if (trivia(p)) return p.startsWith("/") ? p.replace(/[^\r\n]/g, " ") : p;
    const previous = prior;
    let j = i + 1;
    if (p === "," || /^[A-Za-z_$]/.test(p)) while (j < pieces.length && trivia(pieces[j])) j++;
    const after = pieces[j];
    if (p === "," && (after === "]" || after === "}")) return " ";
    prior = p;
    if ((previous === "{" || previous === ",") && after === ":" && /^[A-Za-z_$][\w$]*$/.test(p)) return JSON.stringify(p);
    if (p.startsWith("'") && p.length > 1) {
      return '"' + p.slice(1, -1).replace(/\\[\s\S]|["\u0000-\u001f]/g, (c) => {
        if (c === "\\'") return "'";
        if (c.startsWith("\\")) return c;
        return JSON.stringify(c).slice(1, -1);
      }) + '"';
    }
    return p;
  }).join("");
}
