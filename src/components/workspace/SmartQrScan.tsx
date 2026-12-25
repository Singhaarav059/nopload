"use client";

import { useLayoutEffect, useRef, useState } from "react";

export type SmartQrScanLabels = {
  scan: string; cancel: string; reset: string; noStarts: string; failed: string;
  progress: (scanned: number, total: number) => string;
  limit: (limit: number) => string;
};

type ScanStatus =
  | { kind: "idle" | "empty" | "failed" }
  | { kind: "scanning"; scanned: number; total: number }
  | { kind: "limit"; limit: number };

/** Mount only for one file in Smart mode. Workspace owns accepted starts;
 * pending scan data never replaces the active review. */
export function SmartQrScan({ file, labels, active, onStarts, onReset, onBusy }: {
  file: File; labels: SmartQrScanLabels; active: boolean;
  onStarts: (file: File, starts: number[]) => void; onReset: () => void; onBusy: (file: File, busy: boolean) => void;
}) {
  const scan = useRef<AbortController | null>(null);
  const [status, setStatus] = useState<ScanStatus>({ kind: "idle" });

  useLayoutEffect(() => () => {
    const previous = scan.current;
    scan.current = null;
    if (previous) { previous.abort(); onBusy(file, false); }
  }, [file, onBusy]);

  function cancel() {
    const previous = scan.current;
    scan.current = null;
    previous?.abort();
    onBusy(file, false);
    setStatus({ kind: "idle" });
  }

  async function start() {
    if (scan.current) return;
    const controller = new AbortController();
    scan.current = controller;
    onBusy(file, true);
    const current = () => scan.current === controller && !controller.signal.aborted;
    setStatus({ kind: "scanning", scanned: 0, total: 0 });
    const runner = await import("@/lib/pdf/smartqr").catch(() => null);
    if (!current()) return;
    try {
      if (!runner) throw new Error("QR scanner unavailable");
      const bytes = await file.arrayBuffer();
      if (!current()) return;
      const starts = await runner.scanSmartQrStarts(bytes, {
        signal: controller.signal,
        onProgress: (scanned, total) => {
          if (current()) setStatus({ kind: "scanning", scanned, total });
        },
      });
      if (!current()) return;
      if (starts.length) onStarts(file, starts);
      setStatus({ kind: starts.length ? "idle" : "empty" });
    } catch (error) {
      if (!current()) return;
      setStatus(runner && error instanceof runner.SmartQrPageLimit
        ? { kind: "limit", limit: error.limit }
        : { kind: "failed" });
    } finally {
      if (scan.current === controller) { scan.current = null; onBusy(file, false); }
    }
  }

  const busy = status.kind === "scanning";
  const message = status.kind === "scanning" ? labels.progress(status.scanned, status.total)
    : status.kind === "limit" ? labels.limit(status.limit)
    : status.kind === "empty" ? labels.noStarts
    : status.kind === "failed" ? labels.failed : "";
  return (
    <div className="mt-3 space-y-2" data-smart-qr-scan>
      <div className="flex flex-wrap gap-2">
        {!active && <button type="button" className="btn btn-quiet btn-sm min-h-11" disabled={busy} onClick={() => void start()}>{labels.scan}</button>}
        {busy && <button type="button" className="btn btn-quiet btn-sm min-h-11" onClick={cancel}>{labels.cancel}</button>}
        {active && !busy && <button type="button" className="btn btn-quiet btn-sm min-h-11" onClick={() => { onReset(); setStatus({ kind: "idle" }); }}>{labels.reset}</button>}
      </div>
      <p className="text-[13px] text-muted empty:hidden" role="status">{message}</p>
    </div>
  );
}
