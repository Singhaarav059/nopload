"use client";

import { useSyncExternalStore } from "react";
import { useI18n } from "../I18n";

const noop = () => () => {};

// "Sunday December 7": today, in the page's language and the visitor's time
// zone. The line keeps its height before the script runs (tactile.css), so the
// first frame is the final layout.
export function DeskDate() {
  const { locale } = useI18n();
  const parts = useSyncExternalStore(noop, () => today(locale), () => null);
  if (!parts) return <span aria-hidden>&nbsp;</span>;
  return <><b>{parts[0]}</b> {parts[1]}</>;
}

let memo: { key: string; v: [string, string] } | null = null;
function today(locale: string): [string, string] {
  const d = new Date();
  const key = `${locale}:${d.toDateString()}`;
  if (memo?.key === key) return memo.v;
  let v: [string, string];
  try {
    v = [new Intl.DateTimeFormat(locale, { weekday: "long" }).format(d), new Intl.DateTimeFormat(locale, { month: "long", day: "numeric" }).format(d)];
  } catch {
    v = [d.toDateString().slice(0, 3), d.toDateString().slice(4, 10)];
  }
  memo = { key, v };
  return v;
}
