// The page's side of the PDF editor's worker job: one worker per open document, requests by id.
import type { Req } from "./job";
import type { FontMetrics, Op, PageModel } from "./types";
import type { OpenInfo } from "./session";
import type { Placement } from "./reflow";

export type Opened = OpenInfo & { decrypted: boolean; bytes: Uint8Array | null };
export type Saved = { changed: number[]; notes: string[]; bytes: Uint8Array };

export class EditClient {
  private worker: Worker | null = null;
  private seq = 0;
  private waiting = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
  private sid = Math.random().toString(36).slice(2);
  private ensure() {
    if (this.worker) return;
    try {
      this.worker = new Worker(new URL("../../worker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = ({ data }) => {
        const w = this.waiting.get(data.id);
        if (!w) return;
        this.waiting.delete(data.id);
        if (data.error) w.no(new Error(data.error)); else w.ok(data.result);
      };
      this.worker.onerror = (e) => { for (const w of this.waiting.values()) w.no(new Error(e.message || "worker failed")); this.waiting.clear(); };
    } catch {
      this.worker = null;
    }
  }

  async call<T>(req: Req): Promise<T> {
    this.ensure();
    const id = ++this.seq;
    if (!this.worker) throw new Error("no worker");
    return new Promise<T>((ok, no) => {
      this.waiting.set(id, { ok: ok as (v: unknown) => void, no });
      const transfer = req.cmd === "open" ? [req.bytes.buffer as ArrayBuffer] : [];
      this.worker!.postMessage({ job: "pdfedit", id, sid: this.sid, req }, transfer);
    });
  }

  open(bytes: Uint8Array) { return this.call<Opened>({ cmd: "open", bytes }); }
  model(page: number) { return this.call<{ model: PageModel; metrics: FontMetrics[] }>({ cmd: "model", page }); }
  standin(font: string, chars: string[]) { return this.call<Record<string, number>>({ cmd: "standin", font, chars }); }
  place(font: string, keys: string[], rtl: boolean) { return this.call<Placement | null>({ cmd: "place", font, keys, rtl }); }
  apply(op: Op) { return this.call<Saved>({ cmd: "apply", op }); }
  undo() { return this.call<Saved>({ cmd: "undo" }); }
  redo() { return this.call<Saved>({ cmd: "redo" }); }
  replay(ops: Op[]) { return this.call<{ bytes: Uint8Array }>({ cmd: "replay", ops }); }
  save() { return this.call<Uint8Array>({ cmd: "save" }); }
  imageFile(page: number, id: string) { return this.call<{ bytes: Uint8Array; w: number; h: number; jpeg: boolean } | null>({ cmd: "imageFile", page, id }); }
  preview(op: Op) { return this.call<Uint8Array>({ cmd: "preview", op }); }
  close() {
    this.worker?.terminate();
    this.worker = null;
    for (const request of this.waiting.values()) request.no(new Error("PDF editor closed"));
    this.waiting.clear();
  }
}
