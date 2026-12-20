"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useI18n } from "../I18n";
import { defaultRanges, rangesPreview, readSignatures, smartSplit, type SmartPlan } from "@/lib/pdf/split-plan";
import { pageCount } from "@/lib/pdf/thumbs";
import { defaultOptions, type Tool } from "@/lib/tools";

type Values = Record<string, unknown>;

// "Where the document changes": the parts the text points to, or null when
// nothing in it does; undefined while the pages are being read (or when the
// mode is another one). Read once per file.
export function useSmartPlan(file: File | undefined, on: boolean, keepSeparators = false): SmartPlan | null | undefined {
  const [read, setRead] = useState<{ file: File; keepSeparators: boolean; plan: SmartPlan | null } | null>(null);
  useEffect(() => {
    if (!on || !file) return;
    let live = true;
    readSignatures(file).then((sigs) => live && setRead({ file, keepSeparators, plan: smartSplit(sigs, { keepSeparators }) })).catch(() => live && setRead({ file, keepSeparators, plan: null }));
    return () => {
      live = false;
    };
  }, [on, file, keepSeparators]);
  return on && file && read?.file === file && read.keepSeparators === keepSeparators ? read.plan : undefined;
}

// Split PDF: once the file's page count is known, ranges the user hasn't
// typed are fitted to it ("1-2, 3" for three pages), and a line under the
// ranges or page count lists the files the split will make. Returns that
// line keyed by the option it goes under, for Options' `notes`.
export function useSplitHints(tool: Tool, file: File | undefined, values: Values, setValues: Dispatch<SetStateAction<Values>>, qrActive = false) {
  const { t } = useI18n();
  const split = tool.id === "split";
  const [pages, setPages] = useState<{ file: File; n: number } | null>(null);
  const smart = useSmartPlan(file, split && values.splitMode === "smart" && !qrActive, values.dropBlank === false);
  // The ranges filled in for the user: the tool's default, then ones fitted to a file.
  const fitted = useRef(split ? String(defaultOptions(tool).ranges ?? "") : "");

  useEffect(() => {
    if (!split || !file) return;
    let live = true;
    pageCount(file).then((n) => {
      if (!live) return;
      setPages({ file, n });
      const before = fitted.current;
      const next = defaultRanges(n);
      fitted.current = next;
      setValues((o) => (o.ranges === before ? { ...o, ranges: next } : o));
    }).catch(() => {});
    return () => {
      live = false;
    };
  }, [split, file, setValues]);

  if (split && values.splitMode === "smart" && file) {
    if (qrActive) return undefined;
    const text = smart === undefined ? t("split.smart.reading")
      : smart ? t("split.smart.found", { n: smart.groups.length, why: t(`split.smart.why.${smart.signal}`) }) : t("split.smart.none");
    return { splitMode: text };
  }
  if (!split || !pages || pages.file !== file) return undefined;
  const list = rangesPreview(values, pages.n);
  if (!list) return undefined;
  const shown = list.length > 8 ? [...list.slice(0, 8), "…"] : list;
  const text = !list.length ? t("split.preview.none")
    : t(list.length === 1 ? "split.preview.one" : "split.preview.other", { n: list.length, list: shown.join(", ") });
  const under: Record<string, string> = { every: "every", parts: "splitParts", counts: "splitCounts", oddeven: "splitMode" };
  return { [under[String(values.splitMode)] ?? "ranges"]: text };
}
