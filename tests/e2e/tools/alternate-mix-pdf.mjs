// Alternate & mix: report (3 pages) and form (1 page) → R1 F1 R2 R3.
import { must } from "./lib.mjs";

const spec = {
  slug: "alternate-mix-pdf",
  files: ["report.pdf", "form.pdf"],
  variants: {
    defaults: {
      check: (r) => must(r.type === "pdf" && r.pages === 4 && /Application form/.test(r.pageText[1]), `${r.type} ${r.pages}p: ${r.pageText?.[1]?.slice(0, 40)}`),
    },
    "different block sizes and reversing both named files": {
      files: ["organize-A.pdf", "organize-B.pdf", "organize-C.pdf"],
      set: async (h) => {
        await h.fill("mixStep", "2");
        await h.fill("mixStep2", "3");
        await h.toggle("mixReverseFirst");
        await h.toggle("mixReverse");
      },
      check: (r) => {
        const got = r.pageText?.map((t) => t.trim()).join(" ");
        must(r.type === "pdf" && got === "A4 A3 B3 B2 B1 C1 A2 A1 C2 C3 C4", `unexpected exported order: ${got}`);
        return "11 pages in exact order; file three kept its own single-page step";
      },
    },
  },
};
export default spec;
