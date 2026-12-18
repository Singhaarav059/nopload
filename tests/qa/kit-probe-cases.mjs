// Invoked by CI only after the named browser probe exits successfully.
export const probeCases = Object.freeze({
  "countdown-timer": {scope: "browser-ui-behavior", test: "Countdown pause, resume, expiry, reset and repeat"},
  "image-color-picker": {scope: "browser-ui-decoded-download", test: "Single pixel, edge average, alpha and exact touch CSS download"}
});
export function receipt(slug, browser) {
  if (!Object.hasOwn(probeCases, slug) || !["chromium", "webkit"].includes(browser)) throw Error("Unknown probe or browser");
  return {slug, browser, viewport: "phone", ok: true, ...probeCases[slug]};
}
