// Unlock PDF: the file Protect PDF made opens with its password; a wrong one is refused.
import { must } from "./lib.mjs";
import { PASSWORD } from "./protect-pdf.mjs";

const spec = {
  slug: "unlock-pdf",
  after: "protect-pdf",
  files: ["@protected"],
  variants: {
    defaults: {
      set: async (h) => {
        await h.fill("password", PASSWORD);
        // The eye shows what was typed, and hides it again.
        const field = h.page.locator('main input[id$="-password"]').first();
        const eye = field.locator("xpath=..").locator("[data-show-password]");
        await eye.click();
        must((await field.getAttribute("type")) === "text" && (await eye.getAttribute("aria-pressed")) === "true", "the eye didn't show the password");
        await eye.click();
        must((await field.getAttribute("type")) === "password", "the eye didn't hide it again");
      },
      check: (r) => must(r.type === "pdf" && r.encrypted === false && r.pages === 3 && /Quarterly/.test(r.text), `${r.kind} ${r.type} encrypted=${r.encrypted}`),
    },
    "wrong password": {
      set: (h) => h.fill("password", "wrong-pass"),
      check: (r) => must(r.kind === "error", `${r.kind}, expected an error`),
    },
  },
};
export default spec;
