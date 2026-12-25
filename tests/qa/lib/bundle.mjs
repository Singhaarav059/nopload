// Bundles tests/qa/lib/inpage.ts with the whole kit for the browser, using
// esbuild: from node_modules if present, else QA_ESBUILD (a path to esbuild's
// main.js), else `npx esbuild@0.25.12` fetched once.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { root, RESULTS } from "./common.mjs";

// Any in-page test entry (tests/qa/lib/*.ts) for the browser.
export async function bundleEntry(rel, name) { return build(join(root, rel), join(RESULTS, `${name}.js`), "iife", "browser"); }

export async function bundleKit() { return build(join(root, "tests/qa/lib/inpage.ts"), join(RESULTS, "qa-kit.js"), "iife", "browser"); }

// The kit's declarations for Node (names, inputs, options; run() isn't called).
export async function kitForNode() {
  const out = join(RESULTS, "kit-node.mjs");
  await build(join(root, "src/lib/kit/index.ts"), out, "esm", "node");
  return (await import(out + "?" + Date.now())).KIT;
}

// Any module of the app for Node, its "@/" imports resolved.
export async function moduleForNode(rel, name) {
  const out = join(RESULTS, `${name}-node.mjs`);
  await build(join(root, rel), out, "esm", "node");
  return import(out + "?" + Date.now());
}

const NODE_BUILTINS = ["fs", "path", "crypto", "url", "module", "worker_threads"];

// As next.config.ts inlines them for the static build.
const STATIC_DEFINES = { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_STATIC": '"1"', "process.env.NEXT_PUBLIC_AI_CLOUD": '""', "process.env.NEXT_PUBLIC_REPO_URL": '""' };

async function build(entry, out, format, platform) {
  const opts = {
    entryPoints: [entry], bundle: true, format, platform,
    outfile: out, alias: { "@": join(root, "src") }, target: "es2022", logLevel: "error",
    define: STATIC_DEFINES, loader: { ".wasm": "file" }, minify: false,
    // Emscripten builds (qpdf-wasm) mention Node built-ins behind a Node-only
    // branch; in the page they are never required, as in the site's bundle.
    // unzipper 0.12.5 has a lazy AWS SDK require inside its unused S3-v3
    // reader. Keep only that optional runtime import external in the Node
    // harness; ordinary ExcelJS workbook/ZIP code is still fully bundled.
    external: platform === "browser" ? NODE_BUILTINS : ["@aws-sdk/client-s3"],
    // Next gives the site a `process`; Emscripten builds (qpdf) look for one.
    // Emscripten and wasm-bindgen glue resolve their files against import.meta.url, which an
    // IIFE doesn't have: give it the page's address (the files are passed in compiled anyway).
    ...(platform === "browser" ? { banner: { js: 'var process = globalThis.process || { env: { NODE_ENV: "production" }, versions: {}, argv: [] }; globalThis.__qaMeta = { url: location.href };' }, define: { ...STATIC_DEFINES, "import.meta": "globalThis.__qaMeta" } } : {}),
  };
  let esbuild;
  for (const p of [process.env.QA_ESBUILD, "esbuild"]) {
    if (!p) continue;
    try { esbuild = await import(p); break; } catch { /* next */ }
  }
  if (esbuild) await (esbuild.build ?? esbuild.default.build)(opts);
  else {
    execFileSync("npx", ["--yes", "esbuild@0.25.12", opts.entryPoints[0], "--bundle", `--format=${format}`, `--platform=${platform}`, `--outfile=${out}`,
      `--alias:@=${join(root, "src")}`, "--target=es2022", ...Object.entries(opts.define).map(([k, v]) => `--define:${k}=${v}`), "--loader:.wasm=file", "--log-level=error", ...opts.external.map((m) => `--external:${m}`), ...(opts.banner ? [`--banner:js=${opts.banner.js}`] : [])], { stdio: "inherit" });
  }
  if (!existsSync(out)) throw new Error("bundle failed");
  return readFileSync(out, "utf8");
}
