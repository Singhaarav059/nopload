// Repair PDF distinguishes a missing index from missing page data.
import { dict } from "../kit.mjs";
import { must } from "./lib.mjs";

const spec = {
  slug: "repair-pdf",
  files: ["report.pdf"],
  variants: {
    defaults: {
      check: (r) => must(r.type === "pdf" && r.pages === 3 && /Quarterly/.test(r.text), `${r.type} ${r.pages}p`),
    },
    "rebuild a missing index": {
      files: ["missing-xref.pdf"],
      check: (r) => must(r.type === "pdf" && r.pages === 3 && /Quarterly/.test(r.text), r.kind === "error" ? `error: ${r.text}` : `${r.type} ${r.pages}p`),
    },
    "explain when page data is missing": {
      files: ["truncated.pdf"],
      check: (r, h) => must(r.kind === "error" && r.text.includes(dict(h.lang)["err.unrecoverable"]), `${r.kind}: ${r.text}`),
    },
  },
};
export default spec;
