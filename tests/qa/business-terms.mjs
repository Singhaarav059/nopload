import { bundleKit } from "./lib/bundle.mjs";
import { base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";

const server = await ensureServer(), code = await bundleKit(), report = recorder("business-terms");
for (const engine of engines()) {
  const browser = await launch(engine);
  try {
    const page = await browser.newPage();
    await page.route("**/__qa/business", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: "<!doctype html><title>Business calculator tests</title>" }));
    await page.goto(base + "/__qa/business");
    await page.addScriptTag({ content: code });
    const run = (slug, o) => page.evaluate(([slug, o]) => window.QA.blobs(slug, { o }), [slug, o]);
    const commission = (o) => run("commission-calculator", { sale: 250000, c: "$", base: 500, ...o });
    const terms = (o) => run("invoice-discount-late-fee", { amt: 1000, disc: 2, late: 1.5, months: 2, ...o });
    const stat = (r, name, value) => must(String(Object.fromEntries(r.stats ?? [])[name]) === value, JSON.stringify(r));
    await report.test(engine, "flat commission keeps the current formula and adds base pay", async () => {
      const r = await commission({ method: "flat", rate: 5 });
      stat(r, "Commission", "$12,500");
      stat(r, "Total pay", "$13,000");
    });
    await report.test(engine, "marginal and highest tier produce distinct totals and a breakdown", async () => {
      const marginal = await commission({ method: "marginal" });
      stat(marginal, "Commission", "$12,000");
      stat(marginal, "Total pay", "$12,500");
      must(marginal.table?.rows.map((r) => r[3]).join("|") === "$3,000|$5,000|$4,000", JSON.stringify(marginal.table));
      const highest = await commission({ method: "highest" });
      stat(highest, "Commission", "$20,000");
      must(highest.table?.rows.length === 1 && highest.table.rows[0][2] === "8%", JSON.stringify(highest.table));
      stat(await commission({ method: "highest", sale: 200000 }), "Commission", "$16,000");
    });
    await report.test(engine, "rejects duplicate thresholds, missing initial tier and invalid rates", async () => {
      for (const tiers of ["0 | 5\n0 | 7", "10000 | 2", "0 | 101", "0 | ten", ""]) {
        must((await commission({ method: "marginal", tiers })).error, `Accepted "${tiers}"`);
      }
    });
    await report.test(engine, "discount terms use actual dates, adjustable annualization and simple late fees", async () => {
      const standard = await terms({ discountDay: 10, dueDay: 30 });
      stat(standard, "Paid early", "980");
      stat(standard, "Paid on the due date", "1,000");
      stat(standard, "Paid late", "1,030");
      stat(standard, "Annualized discount value", "37.24%");
      const other = await terms({ discountDay: 15, dueDay: 60, year: 360 });
      stat(other, "Days between deadlines", "45");
      stat(other, "Annualized discount value", "16.33%");
    });
    await report.test(engine, "same-day terms never divide by zero and reversed dates are rejected", async () => {
      const same = await terms({ discountDay: 30, dueDay: 30 });
      stat(same, "Annualized discount value", "Not applicable: both deadlines are the same day.");
      must((await terms({ discountDay: 45, dueDay: 30 })).error, "Accepted a discount after the due date");
    });
    const power = (b, e) => run("exponent-calculator", { b, e });
    await report.test(engine, "odd roots, zero exponents and undefined powers are distinct", async () => {
      const negative = await power(-8, 3);
      stat(negative, "Result", "-512");
      must(negative.stats.some(([k, v]) => k.includes("root") && v === "-2"), JSON.stringify(negative));
      stat(await power(-8, 0.5), "Result", "Not a real number");
      stat(await power(0, -1), "Result", "Undefined (÷ 0)");
      stat(await power(2, 0), "Result", "1");
    });
    await report.test(engine, "exact digits remain available and extreme approximations retain sign and scale", async () => {
      const exact = await power(-2, 201);
      must(exact.text === (-(2n ** 201n)).toString() && exact.stats[0][1].includes("61 digits"), JSON.stringify(exact));
      const tiny = await power(-2, -2001);
      must(/^≈ −[^×]+× 10\^-/u.test(tiny.stats[0][1]), JSON.stringify(tiny));
      const huge = await power(-2, 1000000001);
      must(/^≈ −[^×]+× 10\^[0-9]/u.test(huge.stats[0][1]) && !huge.text, JSON.stringify(huge));
    });
  } finally { await browser.close(); }
}
server?.kill();
process.exitCode = report.finish() ? 1 : 0;
