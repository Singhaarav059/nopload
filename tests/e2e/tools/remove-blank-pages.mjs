// Remove blank pages: the report has none, so it comes back whole; a mixed file loses its blank one.
import { must } from "./lib.mjs";

const fixture = ["organize-blank-presets.pdf"];
const kept = (widths) => (r) => {
  const got = r.size?.map(([w]) => w);
  must(r.type === "pdf" && JSON.stringify(got) === JSON.stringify(widths), `wrong pages kept: ${got}`);
  return `kept exact source pages with widths ${got.join(", ")}`;
};

const spec = {
  slug: "remove-blank-pages",
  files: ["report.pdf"],
  variants: {
    defaults: {
      check: (r) => must(r.type === "pdf" && r.pages === 3, `${r.type} ${r.pages}p`),
    },
    "a blank page": {
      files: ["with-blank.pdf"],
      check: (r) => must(r.type === "pdf" && r.pages === 2, `${r.type} ${r.pages}p`),
    },
    "strict keeps pale and lightly marked pages": {
      files: fixture, set: (h) => h.select("blankLevel", "strict"), check: kept([500, 510, 520]),
    },
    "normal keeps a small dark mark only": {
      files: fixture, check: kept([500, 520]),
    },
    "lenient drops the small dark mark": {
      files: fixture, set: (h) => h.select("blankLevel", "lenient"), check: kept([500]),
    },
    "custom zero with edge detection includes a margin note": {
      files: fixture,
      set: async (h) => { await h.select("blankLevel", "custom"); await h.fill("blankInk", "0"); await h.toggle("blankEdges"); },
      check: kept([500, 520, 530]),
    },
  },
};
export default spec;
