// Invoked by CI only after the named browser probe exits successfully.
export const probeCases = Object.freeze({
  "batch-file-renamer": {scope: "browser-ui-decoded-download", test: "Five ZIP cases verify names, order, CRCs and original file contents"},
  "countdown-timer": {scope: "browser-ui-behavior", test: "Countdown pause, resume, expiry, reset and repeat"},
  "image-color-picker": {scope: "browser-ui-decoded-download", test: "Single pixel, edge average, alpha and exact touch CSS download"}
});
export const cssCase = { scope: "browser-ui-decoded-download", test: "Exact Playground HTML download, styles and reload/reset" };
export function receipt(slug, browser) {
  if (!["chromium", "webkit"].includes(browser)) throw Error("Unknown browser");
  if (slug === "css-playground") return ["phone", "desktop"].map(viewport => ({slug, browser, viewport, ok: true, ...cssCase}));
  if (!Object.hasOwn(probeCases, slug)) throw Error("Unknown probe");
  return {slug, browser, viewport: "phone", ok: true, ...probeCases[slug]};
}
