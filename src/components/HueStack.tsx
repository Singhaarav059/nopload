// The palette sheet's stack (docs/design/palette): five glossy pills from the
// ramp's step 2 to 6, each casting a soft shadow on the one above it, with the
// ramp's glow under them. Decoration only; src/app/hue.css draws it.
export function HueStack() {
  return <span aria-hidden className="hue-stack"><i /><i /><i /><i /><i /></span>;
}
