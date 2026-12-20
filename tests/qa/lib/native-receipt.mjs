import { writeFileSync } from "node:fs";

// Opt-in local receipts record completed decoded-download assertions only.
// Pass the output to a same-revision ledger only if the tested product SHA matches it.
export function nativeReceipt(path = process.env.KIT_NATIVE_RECEIPT) {
  const rows = [];
  return {
    pass(browser, width, slug, test) {
      if (!path || !["chromium", "webkit"].includes(browser)) return;
      rows.push({ scope: "browser-ui-decoded-download", browser,
        viewport: width < 500 ? "phone" : "desktop", slug, test, ok: true });
    },
    write() {
      if (path) writeFileSync(path, JSON.stringify(rows, null, 2) + "\n", { flag: "wx" });
    },
  };
}
