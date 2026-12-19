// PDF bookmarks: the report's headings become an outline; Remove all takes it away again.
import { readFileSync } from "node:fs";
import { must } from "./lib.mjs";

const spec = {
  slug: "pdf-bookmarks",
  files: ["report.pdf"],
  variants: {
    defaults: {
      keep: "bookmarked",
      check: (r) => must(r.type === "pdf" && r.pages === 3 && r.outline, `${r.type} ${r.pages}p outline ${r.outline}`),
    },
    "typed in": {
      set: async (h) => {
        await h.radio("bookmarkMode", 2);
        await h.page.locator('main textarea[id$="-bookmarkList"]').fill("Start 1\n  Middle 2\nEnd 3");
      },
      check: async (r) => {
        must(r.type === "pdf" && r.pages === 3 && r.outline, "the downloaded PDF needs an outline");
        const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const task = getDocument({ data: new Uint8Array(readFileSync(r.path)), verbosity: 0 });
        try {
          const pdf = await task.promise;
          const tree = async (items) => Promise.all(items.map(async (item) => [
            item.title, 1 + await pdf.getPageIndex(item.dest[0]), await tree(item.items),
          ]));
          const actual = await tree(await pdf.getOutline());
          const expected = [["Start", 1, [["Middle", 2, []]]], ["End", 3, []]];
          must(JSON.stringify(actual) === JSON.stringify(expected), `wrong bookmark hierarchy or destinations ${JSON.stringify(actual)}`);
        } finally { await task.destroy(); }
      },
    },
    "remove all": {
      files: ["@bookmarked"],
      set: (h) => h.radio("bookmarkMode", 1),
      check: (r) => must(r.type === "pdf" && r.pages === 3 && !r.outline, `${r.type} outline ${r.outline}`),
    },
  },
};
export default spec;
