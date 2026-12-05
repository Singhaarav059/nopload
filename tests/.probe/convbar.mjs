import { launch, open } from "../e2e/kit.mjs";
const b = await launch("chromium"); const p = await b.newPage();
await open(p, "/en/data-converter");
console.log(await p.locator("[data-kit-convert]").evaluate((e) => e.outerHTML.slice(0, 2500)));
await b.close();
