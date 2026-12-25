"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useI18n } from "./I18n";
import { setHandoff } from "./kit/handoff";
import { guessDelimiter, parseCsv, toCsv } from "@/lib/kit/lib/csv";

function validate(raw: string, trim: boolean, dedupe: boolean) {
  const d = guessDelimiter(raw);
  let inside = false,
    field = true;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (inside) {
      if (c === '"') {
        if (raw[i + 1] === '"') {
          i++;
          continue;
        }
        inside = false;
        if (i + 1 < raw.length && ![d, "\n", "\r"].includes(raw[i + 1]))
          return { error: "Unexpected text after closing quote at character " + (i + 2) };
      }
    } else if (c === '"') {
      if (!field) return { error: "Unexpected quote at character " + (i + 1) };
      inside = true;
      field = false;
    } else field = c === d || c === "\r" || c === "\n";
  }
  if (inside) return { error: "Unclosed quoted field." };
  const rows = parseCsv(raw, d);
  if (!rows.length) return { error: "Enter at least a header row." };
  const list = trim ? rows.map((r) => r.map((x) => x.trim())) : rows;
  const [head, ...body] = list;
  if (head.some((x) => !x.trim()) || new Set(head).size !== head.length)
    return { error: "Use a distinct, nonempty name for each column." };
  const bad = body.findIndex((row) => row.length !== head.length);
  if (bad !== -1)
    return { error: "Record " + (bad + 2) + " has " + body[bad].length + " fields. Expected " + head.length + "." };
  const seen = new Set<string>();
  const unique = dedupe
    ? body.filter((row) => {
        const key = JSON.stringify(row);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
    : body;
  return {
    csv: toCsv([head, ...unique]),
    summary:
      body.length +
      " data rows → " +
      unique.length +
      " rows · " +
      head.length +
      " columns · " +
      (body.length - unique.length) +
      " duplicates removed",
  };
}
export function WorkflowRoutes() {
  const { href } = useI18n();
  const [source, write] = useState("");
  const [trim, toggleTrim] = useState(false);
  const [dedupe, toggleDedupe] = useState(false);
  const [result, set] = useState<ReturnType<typeof validate>>();
  const ticket = useRef(0);
  return (
    <details className="card p-4 mt-4 min-w-0">
      <summary className="cursor-pointer font-medium">Guided workflows</summary>
      <div className="grid gap-3 mt-3 sm:grid-cols-2 text-sm">
        <div className="grid gap-2 min-w-0">
          <strong>Clean CSV → Validate → Spreadsheet</strong>
          <label>
            Open CSV or TSV
            <input
              type="file"
              accept=".csv,.tsv"
              className="block max-w-full"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const id = ++ticket.current;
                set(undefined);
                if (f.size > 5000000) {
                  set({ error: "Choose a file under 5 MB for manual review." });
                  return;
                }
                try {
                  const raw = await f.text();
                  if (id === ticket.current) write(raw.replace(/^\ufeff/, ""));
                } catch {
                  if (id === ticket.current) set({ error: "Could not read file." });
                }
              }}
            />
          </label>
          <textarea
            aria-label="Source rows"
            className="field min-h-28 font-mono"
            value={source}
            onChange={(e) => {
              ticket.current++;
              write(e.target.value);
              set(undefined);
            }}
          />
          <label>
            <input
              type="checkbox"
              checked={trim}
              onChange={(e) => {
                toggleTrim(e.target.checked);
                set(undefined);
              }}
            />{" "}
            Trim surrounding spaces
          </label>
          <label>
            <input
              type="checkbox"
              checked={dedupe}
              onChange={(e) => {
                toggleDedupe(e.target.checked);
                set(undefined);
              }}
            />{" "}
            Remove duplicate rows
          </label>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              set(
                source.length > 5000000
                  ? { error: "Paste fewer than 5 million characters." }
                  : validate(source, trim, dedupe),
              )
            }
          >
            Validate rows
          </button>
          {result && <p role="status">{result.error ?? result.summary}</p>}
          {result?.csv && (
            <>
              <pre className="whitespace-pre-wrap break-all max-h-40 overflow-auto">{result.csv.slice(0, 2000)}</pre>
              <Link
                className="btn btn-primary"
                href={href("/spreadsheet-editor")}
                onClick={() => setHandoff([new File([result.csv!], "cleaned.csv", { type: "text/csv" })])}
              >
                Open validated spreadsheet
              </Link>
            </>
          )}
        </div>
        <div>
          <strong>Scan → Correct → Redact → PDF</strong>
          <p className="my-3">
            Open a scanned PDF with proofreading enabled. Confirm each correction, then choose Continue to redaction.
            Check the covered areas before saving.
          </p>
          <Link className="btn btn-sm" href={href("/ocr-pdf")}>
            Start with OCR
          </Link>
        </div>
      </div>
    </details>
  );
}
