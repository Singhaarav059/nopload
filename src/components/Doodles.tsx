// Pen doodles that decorate the pages: an underline under a heading, an arrow
// pointing at what to do, a star, a ring round a word, a little burst. Inline
// SVG in currentColor (or the family's colour), a few hundred bytes each; each
// draws itself in once when it scrolls into view (sketch.css), and simply
// shows with reduced motion. Always decoration: aria-hidden.

type P = { className?: string; style?: React.CSSProperties };
const svg = (viewBox: string, className = "", style?: React.CSSProperties) => ({
  viewBox, className: `doo ${className}`, style, "aria-hidden": true, fill: "none", stroke: "currentColor",
  strokeWidth: 2.2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, preserveAspectRatio: "none",
});

/** a loose pen stroke under a word or heading */
export function Underline({ className = "", style }: P) {
  return (
    <svg {...svg("0 0 200 14", `doo-under ${className}`, style)}>
      <path pathLength={1} d="M3 9.5C34 4.6 63 3.9 97 5.2c27 1 57 2.8 99-1.2M58 11.2c22-1.6 49-2.2 79-1" />
    </svg>
  );
}

/** a curly arrow, pointing right and down a little */
export function Arrow({ className = "", style }: P) {
  return (
    <svg {...svg("0 0 64 40", `doo-arrow ${className}`, style)} preserveAspectRatio="xMidYMid meet">
      <path pathLength={1} d="M3 9c8-6 19-6 22 2 3 7-6 11-8 5-3-7 10-10 18-6 9 4 16 12 20 22m0 0-1.5-9.5M55 32l-9-2.5" />
    </svg>
  );
}

/** a four-point star, hand drawn */
export function Star({ className = "", style }: P) {
  return (
    <svg {...svg("0 0 24 24", `doo-star ${className}`, style)} preserveAspectRatio="xMidYMid meet">
      <path pathLength={1} d="M12 2.5c.8 5.2 2.6 7.6 9 9.4-6.3 1.8-8.2 4.3-9 9.6-.9-5.3-2.8-7.8-9-9.6 6.3-1.8 8.1-4.2 9-9.4z" />
    </svg>
  );
}

/** a ring drawn round a word, not quite closed */
export function Ring({ className = "", style }: P) {
  return (
    <svg {...svg("0 0 120 50", `doo-ring ${className}`, style)}>
      <path pathLength={1} d="M70 4.5C42 2 8 9 4.5 24c-3 13 22 21.5 55 21 33-.5 58-8 56.5-22.5C114.5 9 88 3.5 56 5.5" />
    </svg>
  );
}

/** three short strokes, like something just happened */
export function Burst({ className = "", style }: P) {
  return (
    <svg {...svg("0 0 30 30", `doo-burst ${className}`, style)} preserveAspectRatio="xMidYMid meet">
      <path pathLength={1} d="M4 12.5 11 15M9.5 4.5l5.5 7M20 3l-1.5 8.5" />
    </svg>
  );
}

/** a small looped squiggle, for margins */
export function Loop({ className = "", style }: P) {
  return (
    <svg {...svg("0 0 80 24", `doo-loop ${className}`, style)} preserveAspectRatio="xMidYMid meet">
      <path pathLength={1} d="M3 17c9 0 13-12 21-12 6 0 6 9 0 9s-5-10 4-11c10-1 11 13 21 13 6 0 6-9 0-9s-5 10 4 11c8 1 13-6 23-9" />
    </svg>
  );
}

/** a padlock doodle for the privacy notes */
export function Padlock({ className = "", style }: P) {
  return (
    <svg {...svg("0 0 40 44", `doo-lock ${className}`, style)} preserveAspectRatio="xMidYMid meet">
      <path pathLength={1} d="M7.5 20.5c8.4-.9 17-.8 25.4.2.8 6.5.8 13.4-.3 19.6-8.3.8-16.8.9-25-.2-.9-6.6-.9-13.2-.1-19.6zM12.5 20c-.6-6.2.2-14 7.6-14.6 7.6-.6 8.6 7 8 14.3M20 28.5v4.5" />
    </svg>
  );
}
