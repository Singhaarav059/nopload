import { mkdirSync, writeFileSync } from "node:fs";
import { receipt } from "./kit-probe-cases.mjs";

const [slug, browser] = process.argv.slice(2);
const row = receipt(slug, browser);
const dir = new URL("./.results/", import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL(`kit-probe-${slug}-${browser}.json`, dir), JSON.stringify(Array.isArray(row) ? row : [row]), {flag: "wx"});
