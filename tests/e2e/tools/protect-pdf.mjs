// Protect PDF: the file comes back encrypted, also with printing turned off.
// Unlock PDF opens the default one again.
import { must } from "./lib.mjs";

export const PASSWORD = "test1234";
const spec = {
  slug: "protect-pdf",
  files: ["report.pdf"],
  prepare: async (h) => { await h.fill("password", PASSWORD); await h.fill("confirmPassword", PASSWORD); },
  variants: {
    defaults: { keep: "protected", check: (r) => must(r.type === "pdf" && r.encrypted === true, "not encrypted") },
    // Suggest fills both fields and shows the password, with a Copy button that copies it;
    // the confirm field's eye shows it there too.
    suggested: {
      set: async (h) => {
        // Chromium lets a test read the clipboard back; WebKit has no such permission, so there
        // the Copy button's own "done" is what's checked.
        // (Asking WebKit for it fails, and the failed ask breaks the context's next page.)
        const canRead = h.page.context().browser()?.browserType().name() === "chromium";
        if (canRead) await h.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
        await h.icon("sparkles").click();
        const field = h.page.locator('main input[id$="-password"]').first();
        const again = h.page.locator('main input[id$="-confirmPassword"]').first();
        const pw = await field.inputValue();
        must(pw.length >= 12 && pw !== PASSWORD, `suggested "${pw}"`);
        must((await again.inputValue()) === pw, "the confirm field wasn't filled");
        must((await field.getAttribute("type")) === "text", "the suggested password isn't shown");
        must((await again.getAttribute("type")) === "password", "the confirm field should start hidden");
        await again.locator("xpath=..").locator("[data-show-password]").click();
        must((await again.getAttribute("type")) === "text", "the confirm field's eye didn't show it");
        await h.page.locator("main [data-copy-password]").click();
        await h.page.locator('main [data-copy-password="done"]').waitFor({ timeout: 5000 });
        if (canRead) {
          const copied = await h.page.evaluate(() => navigator.clipboard.readText());
          must(copied === pw, `copied "${copied}", expected the suggestion`);
        }
      },
      check: (r) => must(r.type === "pdf" && r.encrypted === true, "not encrypted"),
    },
    "no printing": { set: (h) => h.toggle("allowPrint"), check: (r) => must(r.type === "pdf" && r.encrypted === true, "not encrypted") },
  },
};
export default spec;
