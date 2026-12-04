// The AllKit logo (2026-12-04), drawn once here for the site (components/Logo.tsx),
// the social cards (app/og) and the icons (public/icon.svg, icon-maskable.svg:
// same paths, copied, since they're plain files).
//
// The mark is one paperclip wire bent into an "a": its outer leg is the stem,
// its inner leg the second stroke. A paperclip holds every kind of file
// together, which is the kit. Like the tool icons it is a pen line in ink with
// the orange printed a little out of register behind it.
//
// The wordmark is written in the same wire: the "a" is the mark itself, the
// two l's stand at slightly different heights, and "it" is one stroke (down
// the i, round at the foot, up into the t) with the i's dot in orange.

export const BRAND_ORANGE = "#ff6a13";
export const BRAND_INK = "#16130f";

// The mark, on a 48 grid; MARK_BOX frames it, print offset included.
export const MARK_D = "M33.6 35.4V19.4C33.7 12.6 28.4 9.6 22.4 10C15.4 10.4 11.4 15.6 11.8 22.8C12.2 30.2 16.2 34.6 21.6 34.4C25.2 34.2 27.4 31.8 27.6 28.6V19.6";
export const MARK_BOX = "8.4 6.6 31 31";
export const MARK_INK = 2.9;
export const MARK_PRINT = 4.4;
export const MARK_OFFSET = 1.5;

// The word: ink strokes, the "a" (the mark at 0.81) and the i's dot.
export const WORD_A = "M25.06 36.2V23.24C25.14 17.73 20.85 15.3 15.99 15.63C10.32 15.95 7.08 20.16 7.4 25.99C7.72 31.99 10.96 35.55 15.34 35.39C18.25 35.23 20.04 33.28 20.2 30.69V23.4";
export const WORD_REST = [
  "M29.4 36.2L29.2 7.4", // l
  "M36 36.2L36.2 5.6", // l, a little taller
  "M43.6 5.8V36.2M53.4 16.4L44.2 26.9M47.7 23.1L54.6 36", // k
  "M59.8 17.6V32.4C59.8 35.6 62.8 36.8 64.8 34.4C65.8 33.2 66.2 31.4 66.2 29.2V8.8M63.2 17.4H71", // "it" in one stroke, then the bar
];
export const WORD_DOT = { cx: 59.9, cy: 9.8, r: 3 };
export const WORD_BOX = "4.6 2.6 70 37";
export const WORD_RATIO = 70 / 37;
export const WORD_INK = 3.4;
export const WORD_PRINT = 5;
export const WORD_OFFSET = 1.4;
