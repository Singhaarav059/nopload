// Fetches what a tool runs on once its page has settled, so the service
// worker (public/sw.js) keeps it and the tool works offline after a single
// visit. `code` loads the tool's modules through the same imports a real run
// uses: the bundler splits a module into different chunks depending on who
// imports it, so importing the engines from here would fetch the wrong ones.
// This adds the pdf.js worker and the WebAssembly the engines fetch, and the
// page itself when it was reached by a link. Only while a service worker controls the page, and not on
// Data Saver or 2G.
import { pdfjs } from "./pdf/common";
import { prepareQpdf } from "./pdf/qpdf";
import { toolById, type ToolId } from "./tools";
import { VENDOR } from "./vendor";
import { WARM_FRAME } from "./warmframe";

const ENGINES: Partial<Record<ToolId, string[]>> = {
  compress: ["mozjpeg_enc.wasm", "mozjpeg_dec.wasm", "qpdf.wasm"],
  repair: ["qpdf.wasm"],
  protect: ["qpdf.wasm"],
  // PDFium decrypts a damaged file qpdf gives up on.
  unlock: ["qpdf.wasm", "pdfium.wasm"],
  redact: ["pdfium.wasm"],
  // The HEIC decoder for browsers without one (src/lib/pdf/images.ts).
  jpgToPdf: ["heif/worker.js", "heif/libheif.js", "heif/libheif.wasm"],
};

// Whether to warm up at all: in production, under a service worker, and not
// on Data Saver or 2G. Waits for the worker to control the page.
async function ready() {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return false;
  const connection = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (connection?.saveData || /2g/.test(connection?.effectiveType ?? "")) return false;
  // On a first visit the worker is still installing; it claims the page when it activates.
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
  }
  return true;
}

// The same for a kit tool (components/kit/KitWorkspace.tsx): its family's code
// and what that loads on demand, and the page when it was reached by a link.
export async function warmKit(slug: string, code: () => Promise<unknown>) {
  if (!(await ready())) return;
  const visited = !!(await caches.match(location.pathname).catch(() => null));
  await code().catch(() => {});
  if (window.parent !== window) window.parent.postMessage(WARMED, location.origin);
  else if (!visited) await inFrame(location.pathname);
  document.documentElement.dataset.warmed = slug;
}

export async function warm(id: ToolId, code: () => Promise<unknown>) {
  if (!(await ready())) return;
  // A page reached by a link inside the app was never loaded as a page: the
  // browser fetched only its data, and the code that page loads on its own
  // (offline, after a reload) comes in different chunks from the ones this
  // visit used. Loading it once, hidden, keeps exactly what a reload needs.
  const visited = !!(await caches.match(location.pathname).catch(() => null));
  const pdf = toolById(id).accept.includes("pdf");
  await code().catch(() => {});
  // Every PDF tool opens its files through qpdf (pdf/open.ts): its glue code
  // here, its WebAssembly below. Without them a file opens as it is.
  if (pdf) await Promise.all([pdfjs(), prepareQpdf()]).catch(() => {});
  // One at a time, so the page itself is never kept waiting.
  for (const file of new Set([...(pdf ? ["pdf.worker.min.mjs", "qpdf.wasm"] : []), ...(ENGINES[id] ?? [])])) {
    await fetch(`${VENDOR}${file}`).then((r) => r.arrayBuffer()).catch(() => {});
  }
  if (window.parent !== window) window.parent.postMessage(WARMED, location.origin);
  else if (!visited) await inFrame(location.pathname);
  // Done: everything this tool needs offline is kept (tests wait for this).
  document.documentElement.dataset.warmed = id;
}

const WARMED = "nopload:warmed";

// Loads a page in a hidden frame and waits for its own warm() to finish.
function inFrame(path: string) {
  return new Promise<void>((resolve) => {
    const frame = document.createElement("iframe");
    frame.src = path;
    frame.name = WARM_FRAME;
    frame.hidden = true;
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      frame.remove();
      resolve();
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source === frame.contentWindow && e.data === WARMED) done();
    };
    // A frame that never reports back (an error, a slow link) isn't kept.
    const timer = setTimeout(done, 120_000);
    window.addEventListener("message", onMessage);
    document.body.append(frame);
  });
}
