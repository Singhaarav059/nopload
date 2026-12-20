import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { nativeReceipt } from "./native-receipt.mjs";

test("opt-in receipt uses scoped browser evidence and does not replace existing reports", () => {
  const dir = mkdtempSync(join(tmpdir(), "kit-native-receipt-"));
  try {
    const path = join(dir, "kit-probe-native.json");
    const receipt = nativeReceipt(path);
    assert.throws(() => readFileSync(path), { code: "ENOENT" });
    receipt.pass("webkit", 390, "csv-split-column", "keep original");
    receipt.pass("chromium", 1200, "stereo-to-mono", "wav:swap-channels");
    receipt.pass("firefox", 390, "csv-split-column", "unsupported context");
    receipt.write();
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), [
      { scope: "browser-ui-decoded-download", browser: "webkit", viewport: "phone", slug: "csv-split-column", test: "keep original", ok: true },
      { scope: "browser-ui-decoded-download", browser: "chromium", viewport: "desktop", slug: "stereo-to-mono", test: "wav:swap-channels", ok: true },
    ]);
    assert.throws(() => receipt.write(), { code: "EEXIST" });
    assert.doesNotThrow(() => nativeReceipt(null).write());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
