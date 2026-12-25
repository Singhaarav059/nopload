"use client";

import { useEffect, useRef, useState } from "react";
import type { Output } from "@/lib/pdf/common";
import { docFor } from "@/lib/pdf/thumbs";
import { mergePlan } from "@/lib/pdf/merge-plan";
import { CompareQuality } from "./CompareQuality";

type Sample = { size: string; pixels: Uint8ClampedArray; text: string; annotations: number; id: string };
async function sample(file: Blob, index: number): Promise<Sample> {
  const doc = await docFor(file);
  const page = await doc.getPage(index + 1);
  const natural = page.getViewport({ scale: 1 });
  const view = page.getViewport({ scale: 96 / Math.max(natural.width, natural.height) });
  const c = document.createElement("canvas");
  c.width = c.height = 96;
  const ctx = c.getContext("2d")!;
  await page.render({ canvas: c, canvasContext: ctx, viewport: view }).promise;
  const pixels = ctx.getImageData(0, 0, 96, 96).data;
  const size = [natural.width, natural.height].map((n) => Math.round(n * 100) / 100).join(" × ");
  const text = (await page.getTextContent()).items
    .map((i) => ("str" in i ? i.str : ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const id = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", pixels)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
  return { size, pixels, text, annotations: (await page.getAnnotations()).length, id };
}

type Row = {
  name: string;
  page: number;
  source: string;
  size: string;
  characters: number;
  annotations: number;
  delta?: number;
  changed?: boolean;
  matches?: number;
};
const empty: File[] = [];
export function ExportCheck({
  outputs,
  originals = empty,
  mergeOptions,
  repair,
}: {
  repair?: boolean;
  mergeOptions?: Record<string, unknown>;
  outputs: Output[];
  originals?: File[];
}) {
  const [issues, flag] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [notice, say] = useState("");
  const [search, setSearch] = useState("");
  const [busy, working] = useState(false);
  const [focus, setFocus] = useState<number>();
  const cancel = useRef<AbortController | null>(null);
  useEffect(() => () => cancel.current?.abort(), [outputs, originals]);
  const inputs = originals.filter((x) => /\.pdf$/i.test(x.name));
  const direct = inputs.length === 1 && outputs.length === 1;
  async function check() {
    const run = new AbortController();
    cancel.current = run;
    const report: Row[] = [];
    const warnings: string[] = [];
    flag([]);
    let count = 0;
    setRows([]);
    working(true);
    setFocus(undefined);
    say("Opening documents…");
    const keys: string[][] = [];
    const sources = new Map<string, string[]>();
    let worst = -1,
      where = 0,
      attachments = 0,
      unread = 0;
    try {
      for (const f of inputs) {
        try {
          const d = await docFor(f);
          count += d.numPages;
          const ids: string[] = Array(d.numPages).fill("");
          keys.push(ids);
          for (let i = 0; i < d.numPages; i++) {
            run.signal.throwIfAborted();
            say("Reading source page " + (i + 1) + " of " + d.numPages);
            const s = await sample(f, i).catch(() => null);
            if (!s) {
              warnings.push(f.name + " · Page " + (i + 1) + " could not be rendered or read.");
              continue;
            }
            const k = s.size + s.id;
            ids[i] = k;
            const list = sources.get(k) ?? [];
            list.push(f.name + " · " + (i + 1));
            sources.set(k, list);
          }
        } catch {
          run.signal.throwIfAborted();
          unread++;
        }
      }
      const order =
        mergeOptions && !unread
          ? mergePlan(
              keys.map((x) => x.length),
              mergeOptions,
            )
          : undefined;
      let confirmed = 0;
      for (const file of outputs) {
        const doc = await docFor(file.blob);
        const offset = order && mergeOptions?.mergeContents ? Math.max(0, doc.numPages - order.length) : 0;
        if (order && order.length + offset !== doc.numPages)
          warnings.push("The page count differs from the merge preview.");
        if (repair) {
          try {
            warnings.push(...(await (await import("@/lib/pdf/repair-check")).missingObjects(file.blob)));
          } catch {
            warnings.push("Could not inspect object references.");
          }
        }
        try {
          attachments += Object.keys((await doc.getAttachments()) ?? {}).length;
          const layers = await doc.getOptionalContentConfig();
          const hidden = Array.from(layers).filter(([, group]) => !group.visible).length;
          const fields = Object.keys((await doc.getFieldObjects()) ?? {}).length;
          const scripts = await doc.hasJSActions();
          if (hidden || fields || scripts)
            warnings.push(
              file.name +
                " · " +
                hidden +
                " hidden layers · " +
                fields +
                " form fields · " +
                (scripts ? "script actions present" : "no script actions reported"),
            );
        } catch {
          warnings.push(file.name + " · Extra object checks incomplete.");
        }

        for (let i = 0; i < doc.numPages; i++) {
          run.signal.throwIfAborted();
          say(file.name + " · " + (i + 1) + " / " + doc.numPages);
          const s = await sample(file.blob, i).catch(() => null);
          if (!s) {
            warnings.push(
              file.name + " · Output page " + (i + 1) + " unreadable. Check the page content, resources and fonts.",
            );
            continue;
          }
          const expected = order?.[i - offset];
          if (expected && expected.file >= 0) {
            if (keys[expected.file][expected.page] === s.size + s.id) confirmed++;
            else
              warnings.push(
                "Output page " +
                  (i + 1) +
                  " differs from the expected preview of " +
                  inputs[expected.file].name +
                  " · " +
                  (expected.page + 1) +
                  ". Check rotation and order.",
              );
          }
          const same = sources.get(s.size + s.id);
          const needle = search.trim().toLowerCase();
          const row: Row = {
            name: file.name,
            page: i + 1,
            size: s.size,
            source: same ? same.slice(0, 3).join(", ") + (same.length > 3 ? " …" : "") : "No exact preview match",
            characters: s.text.length,
            annotations: s.annotations,
            matches: needle ? s.text.toLowerCase().split(needle).length - 1 : undefined,
          };
          if (direct && !unread && i < (await docFor(inputs[0])).numPages) {
            const original = await sample(inputs[0], i).catch(() => null);
            if (!original) {
              report.push(row);
              continue;
            }
            if (original.text.length > s.text.length)
              warnings.push(
                file.name +
                  " · Page " +
                  (i + 1) +
                  " has " +
                  (original.text.length - s.text.length) +
                  " fewer extractable characters at this position.",
              );
            if (original.annotations > s.annotations)
              warnings.push(file.name + " · Fewer annotations on page " + (i + 1) + ".");
            let diff = 0;
            for (let p = 0; p < s.pixels.length; p += 4)
              for (let ch = 0; ch < 3; ch++) diff += Math.abs(s.pixels[p + ch] - original.pixels[p + ch]);
            row.delta = (diff / (96 * 96 * 3 * 255)) * 100;
            row.changed =
              diff > 0 ||
              original.text !== s.text ||
              original.size !== s.size ||
              original.annotations !== s.annotations;
            if (row.delta > worst) {
              worst = row.delta;
              where = i;
            }
          }
          report.push(row);
        }
      }
      run.signal.throwIfAborted();
      setRows(report);
      flag(warnings);
      if (worst > 0) setFocus(where);
      say(
        (order
          ? confirmed +
            " of " +
            order.filter((x) => x.file >= 0).length +
            " planned source previews matched in position · "
          : "") +
          (inputs.length ? count + " source pages · " : "") +
          report.length +
          " readable output pages · " +
          attachments +
          " attachments" +
          (unread ? " · " + unread + " inputs could not be compared" : "") +
          (worst >= 0 ? " · " + report.filter((x) => x.changed).length + " matching positions changed" : "") +
          (worst > 0 ? " · Largest visual difference on page " + (where + 1) : ""),
      );
    } catch {
      say(
        run.signal.aborted ? "Check stopped." : "Could not inspect every page. The document may be locked or damaged.",
      );
    } finally {
      working(false);
    }
  }
  return (
    <details className="my-4 rounded-xl border border-line p-4 text-start text-[14px]" data-export-check>
      <summary className="cursor-pointer font-medium">Check exported pages</summary>
      <p className="my-2 text-muted">
        Reopen locally and compare page previews, text and dimensions. Similar previews can hide small changes. This
        check cannot certify redaction or signature validity.
      </p>
      <div className="flex flex-wrap gap-2">
        <input
          className="field min-w-0 flex-1"
          type="search"
          placeholder="Find remaining text (optional)"
          aria-label="Find remaining text"
          disabled={busy}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setRows([]);
            say("");
            setFocus(undefined);
          }}
        />
        <button className="btn btn-sm" type="button" onClick={() => (busy ? cancel.current?.abort() : void check())}>
          {busy ? "Stop check" : "Check now"}
        </button>
      </div>
      <p role="status" className="mt-2">
        {notice}
      </p>
      {issues.length > 0 && (
        <ul className="max-h-40 overflow-auto">
          {issues.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      )}
      {rows.length > 0 && (
        <>
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-start text-[13px]">
              <thead>
                <tr>
                  {[
                    "File and page",
                    "Matching source preview",
                    "Size (pt)",
                    "Text length",
                    "Annotations",
                    "Visual difference",
                    ...(search.trim() ? ["Matches"] : []),
                  ].map((h) => (
                    <th className="p-2 text-start" key={h}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="p-2">
                      {r.name} · {r.page}
                    </td>
                    <td>{r.source}</td>
                    <td>{r.size}</td>
                    <td>{r.characters}</td>
                    <td>{r.annotations}</td>
                    <td>
                      {r.delta === undefined ? (
                        "—"
                      ) : (
                        <button className="underline" type="button" onClick={() => setFocus(r.page - 1)}>
                          {r.delta.toFixed(3)}%{r.changed ? " •" : ""}
                        </button>
                      )}
                    </td>
                    {r.matches !== undefined && <td>{r.matches}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            className="btn btn-sm mt-2"
            onClick={() => {
              const link = document.createElement("a");
              link.href = URL.createObjectURL(
                new Blob([JSON.stringify({ summary: notice, issues, pages: rows }, null, 2)], {
                  type: "application/json",
                }),
              );
              link.download = "page-check.json";
              link.click();
              setTimeout(() => URL.revokeObjectURL(link.href), 30000);
            }}
          >
            Save page report
          </button>
          {direct && focus !== undefined && (
            <CompareQuality key={focus} before={inputs[0]} after={outputs[0].blob} initialPage={focus} />
          )}
        </>
      )}
    </details>
  );
}
