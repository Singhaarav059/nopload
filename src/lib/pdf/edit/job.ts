// The PDF editor's job in the site's one worker (src/lib/worker.ts): it keeps the open documents
// (one EditSession each) and answers the page's requests by id.
import { EditSession } from "./session";
import type { Op } from "./types";

const sessions = new Map<string, EditSession>();

export type Req =
  | { cmd: "open"; bytes: Uint8Array }
  | { cmd: "model"; page: number }
  | { cmd: "standin"; font: string; chars: string[] }
  | { cmd: "place"; font: string; keys: string[]; rtl: boolean }
  | { cmd: "apply"; op: Op }
  | { cmd: "undo" } | { cmd: "redo" }
  | { cmd: "replay"; ops: Op[] }
  | { cmd: "save" }
  | { cmd: "imageFile"; page: number; id: string }
  | { cmd: "preview"; op: Op }
  | { cmd: "close" };

async function run(sid: string, req: Req): Promise<unknown> {
  if (req.cmd === "open") {
    let bytes = req.bytes;
    let decrypted = false;
    const { hasEncrypt } = await import("../password");
    if (hasEncrypt(bytes)) {
      const { runQpdf } = await import("../qpdf");
      bytes = (await runQpdf(bytes, (i, o) => ["--decrypt", "--decode-level=none", i, o])).output;
      decrypted = true;
    }
    const s = new EditSession();
    const info = await s.open(bytes);
    sessions.set(sid, s);
    return { ...info, decrypted, bytes: decrypted ? bytes : null };
  }
  const s = sessions.get(sid);
  if (!s) throw new Error("closed");
  switch (req.cmd) {
    case "model": {
      const m = await s.model(req.page);
      return { model: m.model, metrics: await s.metrics(req.page) };
    }
    case "standin": return s.standin(req.font, req.chars);
    case "place": return (await s.fontFor(req.font))?.place(req.keys, req.rtl) ?? null;
    case "apply": {
      const { result, bytes } = await s.transaction(() => s.apply(req.op));
      return { ...result, bytes };
    }
    case "undo": {
      const { result: changed, bytes } = await s.transaction(() => s.undo());
      return { changed, bytes };
    }
    case "redo": {
      const { result, bytes } = await s.transaction(() => s.redo());
      return { changed: result?.changed ?? [], notes: result?.notes ?? [], bytes };
    }
    case "replay": {
      const { bytes } = await s.transaction(() => s.setTo(req.ops));
      return { bytes };
    }
    case "save": return s.save();
    case "imageFile": return s.imageFile(req.page, req.id);
    case "preview": return s.preview(req.op);
    case "close": sessions.delete(sid); return null;
  }
}

// One request at a time per document, in the order sent: a save asked for while an edit is
// still being made waits for it.
const queues = new Map<string, Promise<unknown>>();

export function handle(data: { id: number; sid: string; req: Req }) {
  const prev = queues.get(data.sid) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(() => run(data.sid, data.req));
  queues.set(data.sid, next);
  next.then(
    (result) => {
      const transfer = result instanceof Uint8Array ? [result.buffer as ArrayBuffer] : [];
      (self as unknown as Worker).postMessage({ id: data.id, result }, transfer.filter((b) => b.byteLength));
    },
    (e) => self.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) }),
  );
}
