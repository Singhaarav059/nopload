"use client";

import { usePanels } from "@/components/panels";
import { pm } from "@/lib/panels/words";
import { useRef, useState } from "react";
import type { KitTool, Out, Vals } from "@/lib/kit/types";
import { runKitTool, shownOpts } from "@/lib/kit/types";
import type { FileState } from "./Tray";
import { trayId } from "./Tray";

export function downloadReport(filename: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.download = filename;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function conversionRisk(to: string, from: string) {
  if (!to || to === from) return "";
  if (/^(jpg|jpeg|bmp)$/.test(to)) return pm("Transparency will be flattened. Check edges against the background.");
  if (/^(png|webp|avif|gif|jxl|ico|icns|tga)$/.test(to))
    return pm("Check colour, animation and metadata before replacing the original.");
  if (/^(csv|tsv|txt|text|md|markdown)$/.test(to)) return pm("Plain text can lose layout, formulas and nested fields.");
  if (/^(mp3|wav|flac|m4a|ogg|aac|opus)$/.test(to))
    return pm("Only the audio track will be exported. Check the channel and sample rate settings.");
  if (/^(webm|mp4|mov|mkv)$/.test(to))
    return pm("Some tracks may need re-encoding. Check sound and playback before sharing.");
  if (/^(pdf|docx|epub|html|rtf)$/.test(to))
    return pm("Check fonts, page breaks and embedded objects in the exported document.");
  return "";
}

function parts(x: Out): Out[] {
  return typeof x === "object" && "parts" in x ? x.parts.flatMap(parts) : [x];
}
function textOf(x: Out): string | undefined {
  for (const p of parts(x)) {
    if (typeof p === "string") return p;
    if ("text" in p) return p.text;
    if ("html" in p) return p.html;
    if ("svg" in p) return p.svg;
  }
}
function report(x: Out) {
  return parts(x)
    .map((p) =>
      typeof p === "string"
        ? p
        : "stats" in p
          ? p.stats.map((row) => row.join(" = ")).join("\n")
          : "table" in p
            ? [p.table.head, ...p.table.rows].map((row) => row.join("\t")).join("\n")
            : "text" in p
              ? p.text
              : "",
    )
    .filter(Boolean)
    .join("\n");
}

type Props = {
  tool: KitTool;
  o: Vals;
  text: string;
  text2: string;
  out: Out;
  setText: (s: string) => void;
  files: File[];
  status: Record<string, FileState>;
  retry: (f: File | File[]) => Promise<void>;
};

function selectInput(el: HTMLElement | null, start: number, end: number) {
  const box = el?.closest("[data-kit-tool]")?.querySelector<HTMLTextAreaElement>("textarea:not([readonly])");
  if (!box) return;
  box.focus();
  box.setSelectionRange(start, end);
  box.scrollTop = Math.max(
    0,
    (box.value.slice(0, start).split("\n").length - 3) * parseFloat(getComputedStyle(box).lineHeight),
  );
  box.scrollIntoView({ block: "center" });
}
function diagnosis(text: string, message: string) {
  const location = /line\s+(\d+)[^\d]+(?:column|col)\s+(\d+)/i.exec(message);
  const position = /position\s+(\d+)/i.exec(message);
  if (!location && !position) return;
  const start = location
    ? text
        .split("\n")
        .slice(0, +location[1] - 1)
        .reduce((n, s) => n + s.length + 1, 0) +
      (+location[2] - 1)
    : Number(position?.[1]);
  if (start < 0 || start > text.length) return;
  const locationOf = (i: number) => {
    const line = text.slice(0, i).split("\n");
    return { line: line.length, column: line.at(-1)!.length + 1 };
  };
  // Suggest only a single, validated edit. Do not rewrite strings or whitespace.
  const comma = /,\s*$/.exec(text.slice(0, start));
  const offset = comma && /[}\]]/.test(text[start]) ? comma.index : start;
  const candidate = text.slice(0, offset) + text.slice(offset + 1);
  try {
    JSON.parse(candidate);
    return { start: offset, fix: candidate, ...locationOf(offset) };
  } catch {
    return { start, fix: undefined, ...locationOf(start) };
  }
}

type Edit = { start: number; before: string; after: string };
async function differences(a: string, b: string, refine = false): Promise<Edit[]> {
  const { diffWordsWithSpace, diffLines, diffChars } = await import("diff");
  const limit = { timeout: 180, maxEditLength: 1200 };
  const d = refine
    ? diffChars(a, b, limit)
    : a.length + b.length > 50000
      ? diffLines(a, b, limit)
      : diffWordsWithSpace(a, b, limit);
  if (!d) {
    let start = 0,
      end = 0;
    while (start < a.length && a[start] === b[start]) start++;
    while (end < Math.min(a.length, b.length) - start && a[a.length - end - 1] === b[b.length - end - 1]) end++;
    return [{ start, before: a.slice(start, a.length - end), after: b.slice(start, b.length - end) }];
  }
  const edits: Edit[] = [];
  let pos = 0;
  for (const p of d) {
    if (p.added || p.removed) {
      let edit = edits.at(-1);
      if (!edit || edit.start + edit.before.length !== pos) {
        edit = { start: pos, before: "", after: "" };
        edits.push(edit);
      }
      if (p.added) edit.after += p.value;
      else edit.before += p.value;
    }
    if (!p.added) pos += p.value.length;
  }
  return edits;
}
function Changes({ a, b, apply }: { a: string; b: string; apply: (s: string) => void }) {
  const pm = usePanels();
  const [edits, setEdits] = useState<Edit[]>([]);
  const [index, go] = useState(0);
  const [accepted, choose] = useState(new Set<number>());
  const [notice, say] = useState("");
  const edit = edits[index];
  function jump(n: number) {
    go((n + edits.length) % edits.length);
  }
  return (
    <div
      className="grid gap-2"
      onKeyDown={(e) => {
        if (!edit || !e.altKey || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
        e.preventDefault();
        jump(index + (e.key === "ArrowDown" ? 1 : -1));
      }}
    >
      {!edit && (
        <button
          type="button"
          className="btn btn-sm"
          onClick={async () => {
            say(pm("Comparing…"));
            const list = await differences(a, b);
            setEdits(list);
            say(list.length ? "" : pm("No changes"));
          }}
        >
          {pm("Review changes")}
        </button>
      )}
      <span role="status">{notice}</span>
      {edit && (
        <>
          <div className="flex flex-wrap gap-2 items-center">
            <button type="button" className="btn btn-sm" onClick={() => jump(index - 1)}>
              {pm("Previous")}
            </button>
            <span aria-live="polite">
              {index + 1} / {edits.length}
            </span>
            <button type="button" className="btn btn-sm" onClick={() => jump(index + 1)}>
              {pm("Next")}
            </button>
            <span>Alt + ↑ / ↓</span>
          </div>
          <div className="max-h-56 overflow-auto whitespace-pre-wrap break-words font-mono">
            <del className="bg-red-500/15">{edit.before}</del>
            <ins className="bg-green-500/15">{edit.after}</ins>
          </div>
          <div className="flex flex-wrap gap-2">
            {edit.before && edit.after && edit.before.length + edit.after.length > 8 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={async () => {
                  const fine = await differences(edit.before, edit.after, true);
                  if (
                    !fine.length ||
                    (fine.length === 1 && fine[0].before === edit.before && fine[0].after === edit.after)
                  ) {
                    say(pm("No finer changes found within the comparison limit."));
                    return;
                  }
                  const next = edits.slice();
                  next.splice(index, 1, ...fine.map((x) => ({ ...x, start: x.start + edit.start })));
                  choose(
                    new Set(
                      [...accepted].flatMap((i) =>
                        i < index ? [i] : i > index ? [i + fine.length - 1] : fine.map((_, j) => index + j),
                      ),
                    ),
                  );
                  setEdits(next);
                  say("");
                }}
              >
                {pm("Refine change")}
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              onClick={(e) => selectInput(e.currentTarget, edit.start, edit.start + edit.before.length)}
            >
              {pm("Show in source")}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                const next = new Set(accepted);
                if (next.has(index)) next.delete(index);
                else next.add(index);
                choose(next);
              }}
            >
              {accepted.has(index) ? pm("Undo acceptance") : pm("Accept change")}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!accepted.size}
              onClick={() => {
                let value = "",
                  last = 0;
                edits.forEach((x, i) => {
                  if (accepted.has(i)) {
                    value += a.slice(last, x.start) + x.after;
                    last = x.start + x.before.length;
                  }
                });
                apply(value + a.slice(last));
              }}
            >
              {pm("Apply {n} to source", { n: accepted.size })}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function Review({ tool, o, text, text2, out, setText, files, status, retry }: Props) {
  const pm = usePanels();
  const [version, reset] = useState({ text, text2, out, o, n: 0 });
  if (version.text !== text || version.text2 !== text2 || version.out !== out || version.o !== o)
    reset({ text, text2, out, o, n: version.n + 1 });
  const [message, show] = useState({ n: 0, msg: "" });
  const say = (msg: string) => show({ n: version.n, msg });
  const msg = message.n === version.n ? message.msg : "";
  const [undo, remember] = useState<{ before: string; after: string }>();
  const [pending, setPending] = useState(false);
  const undoRef = useRef<HTMLButtonElement>(null);
  const error = typeof out === "object" && "error" in out ? out.error : "";
  const problem = error && text ? diagnosis(text, error) : undefined;
  const result = tool.input === "two" ? text2 : textOf(out);
  const rows = files.map((file, index) => ({
    index: index + 1,
    name: file.name,
    bytes: file.size,
    ...(status[trayId(file)] ?? { state: "unknown" }),
  }));
  const failed = files.filter((f) => status[trayId(f)]?.state === "failed");
  const conv = tool.convert,
    from = conv?.from,
    to = conv?.to;
  const options = tool.opts ?? [];
  const supports = (key: string, value: unknown) =>
    options.some(
      (x) =>
        x.key === key && x.type === "select" && x.choices.some((c) => (typeof c === "string" ? c : c[0]) === value),
    );
  const canReverse =
    from &&
    to &&
    text &&
    result &&
    !files.length &&
    supports(from, o[to]) &&
    supports(to, o[from]) &&
    !conv?.files?.includes(String(o[to]));
  const changes =
    text &&
    result !== undefined &&
    text !== result &&
    text.length + result.length <= 2000000 &&
    !conv &&
    !/hash|counter|analyzer|extractor|checker|generator/.test(tool.slug) &&
    ["text", "developer", "data", "social"].includes(tool.family);
  const calc =
    ["business", "utilities"].includes(tool.family) &&
    !files.length &&
    options.some((x) => x.type === "number" || x.type === "range");
  function apply(next: string) {
    remember({ before: text, after: next });
    setText(next);
  }
  const example = calc
    ? [
        tool.name,
        ...shownOpts(options, o)
          .filter((x) => ["number", "select", "range", "toggle"].includes(x.type))
          .map((x) => x.label + " = " + o[x.key] + ("unit" in x && x.unit ? " " + x.unit : "")),
        formula(tool.slug, o),
        report(out),
      ].join("\n")
    : "";
  return (
    <div className="grid gap-2 text-[13px] min-w-0" data-review>
      {undo && undo.after === text && (
        <button
          ref={undoRef}
          type="button"
          className="btn btn-sm"
          onClick={() => {
            setText(undo.before);
            remember(undefined);
          }}
        >
          {pm("Undo source edit")}
        </button>
      )}
      {problem && (
        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-sm"
            type="button"
            onClick={(e) => selectInput(e.currentTarget, problem.start, problem.start + 1)}
          >
            {pm("Go to line {line}, column {column}", { line: problem.line, column: problem.column })}
          </button>
          {problem.fix !== undefined && (
            <button className="btn btn-sm" type="button" onClick={() => apply(problem.fix!)}>
              {pm("Remove {what} and validate", { what: JSON.stringify(text[problem.start]) })}
            </button>
          )}
        </div>
      )}
      {changes && <Changes key={version.n} a={text} b={result} apply={apply} />}
      {from &&
        to &&
        result &&
        text &&
        !files.length &&
        [o[from], o[to]].every((v) => ["csv", "json", "tsv", "ndjson"].includes(String(v))) && (
          <Schema key={version.n} a={text} b={result} from={String(o[from])} to={String(o[to])} />
        )}
      {canReverse && (
        <button
          type="button"
          disabled={pending}
          className="btn btn-sm"
          onClick={async () => {
            setPending(true);
            try {
              const r = await runKitTool(tool, {
                text: result,
                text2: "",
                files: [],
                o: { ...o, [from]: o[to], [to]: o[from] },
                progress: () => {},
              });
              const back = textOf(r);
              if (back === undefined) say(pm("Reverse conversion did not produce comparable text."));
              else if (back === text) say(pm("Exact match after converting back."));
              else {
                let i = 0;
                while (i < text.length && text[i] === back[i]) i++;
                say(
                  pm("First difference at character {n}. Original {before} · Returned {after}", {
                    n: i + 1,
                    before: JSON.stringify(text.slice(i, i + 40)),
                    after: JSON.stringify(back.slice(i, i + 40)),
                  }),
                );
              }
            } catch {
              say(pm("Reverse conversion unavailable for these settings."));
            } finally {
              setPending(false);
            }
          }}
        >
          {pm("Convert back and compare")}
        </button>
      )}
      {tool.family === "business" && typeof o.items === "string" && tool.slug !== "packing-slip" && (
        <InvoiceTrace o={o} />
      )}
      {calc && (
        <details>
          <summary className="cursor-pointer">{pm("Inputs and result")}</summary>
          <pre className="whitespace-pre-wrap break-words max-h-56 overflow-auto">{example}</pre>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              navigator.clipboard.writeText(example).then(
                () => say(pm("Copied")),
                () => say(pm("Clipboard unavailable")),
              )
            }
          >
            {pm("Copy example")}
          </button>
        </details>
      )}
      {files.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => downloadReport(tool.slug + "-manifest.json", { tool: tool.slug, inputs: rows })}
          >
            {pm("Save batch report")}
          </button>
          {failed.length > 0 && tool.input === "files" && (
            <button type="button" className="btn btn-sm" onClick={() => void retry(failed)}>
              {pm("Retry failed ({n})", { n: failed.length })}
            </button>
          )}
        </div>
      )}
      {msg && <p role="status">{msg}</p>}
    </div>
  );
}

function InvoiceTrace({ o }: { o: Vals }) {
  const pm = usePanels();
  const [check, set] = useState<(options: Vals) => string>();
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open && !check) void import("@/lib/kit/business").then((m) => set(() => m.invoiceTrace));
      }}
    >
      <summary className="cursor-pointer">{pm("Check line rounding and total")}</summary>
      <pre className="max-h-56 overflow-auto whitespace-pre-wrap">{check?.(o)}</pre>
    </details>
  );
}

function Schema({ a, b, from, to }: { a: string; b: string; from: string; to: string }) {
  const pm = usePanels();
  const [shown, more] = useState(50);
  const [data, set] = useState<ReturnType<typeof import("@/lib/kit/lib/row-review").rowReview>>();
  return (
    <div className="grid gap-2">
      <button
        type="button"
        className="btn btn-sm"
        onClick={async () => {
          try {
            set((await import("@/lib/kit/lib/row-review")).rowReview(a, b, from, to));
          } catch {
            set({
              summary:
                pm("Use JSON objects, JSON Lines or a rectangular CSV/TSV with unique headers, up to 2 million characters combined."),
              jumps: [],
            });
          }
        }}
      >
        {pm("Compare fields and rows")}
      </button>
      {data && (
        <div className="max-h-56 overflow-auto break-words" data-row-report>
          <p>{data.summary}</p>
          {data.jumps.length > 0 && (
            <p>{pm("Differences shown: {n}. Select one to see its source record.", { n: Math.min(data.jumps.length, shown) })}</p>
          )}
          {data.jumps.slice(0, shown).map((x, i) => (
            <button
              key={i}
              className="block underline text-start"
              type="button"
              onClick={(e) => selectInput(e.currentTarget, x.start, x.end)}
            >
              {x.label}
            </button>
          ))}
          {data.jumps.length > shown && (
            <button type="button" className="btn btn-sm" onClick={() => more((n) => n + 50)}>
              {pm("More differences")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function formula(slug: string, o: Vals) {
  const { a, b, c, p, r, y } = o;
  switch (slug) {
    case "percentage-calculator":
      return `${pm("Percentage of value")} = ${a} ÷ 100 × ${b}`;
    case "percentage-change":
      return `${pm("Change (%)")} = (${b} − ${a}) ÷ |${a}| × 100`;
    case "proportion-calculator":
      return `x = ${b} × ${c} ÷ ${a}`;
    case "ratio-calculator":
      return `${pm("Scaled B")} = ${b} × ${c} ÷ ${a}`;
    case "cagr-calculator":
      return `${pm("Annual growth (%)")} = ((${b} ÷ ${a}) ^ (1 ÷ ${y}) − 1) × 100`;
    case "emi-calculator":
    case "loan-calculator": {
      const months = slug === "loan-calculator" ? Math.round(Number(y) * 12) : Number(o.m);
      return Number(r) === 0
        ? `${pm("Monthly payment")} = ${p} ÷ ${months}`
        : `${pm("Monthly rate i")} = ${r} ÷ 1200\n${pm("Monthly payment")} = ${p} × i ÷ (1 − (1 + i) ^ (−${months}))`;
    }
    case "discount-calculator":
      return `${pm("Final price")} = ${p} × (1 − ${o.d}/100) × (1 − ${o.d2}/100) × (1 + ${o.tax}/100)`;
    case "tip-calculator":
      return `${pm("Share per person")} = ${o.bill} × (1 + ${o.tip}/100) ÷ ${o.people}${o.round ? ` (${pm("rounded up")})` : ""}`;
    case "vat-calculator":
      return o.mode === "incl" ? `${pm("Net")} = ${p} ÷ (1 + ${r}/100)` : `${pm("Gross")} = ${p} × (1 + ${r}/100)`;
    default:
      return "";
  }
}
