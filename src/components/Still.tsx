import { stillSrc } from "@/lib/palette";

// A tool's mark, as a picture: decoration beside its name, so it is a
// background, not an image (no alt text to read, and the page's own pictures
// stay the only images in it).
export function Still({ id, big = false, className = "" }: { id: string; big?: boolean; className?: string }) {
  return <span aria-hidden className={`still ${className}`} style={{ backgroundImage: `url(${stillSrc(id, big)})` }} />;
}
