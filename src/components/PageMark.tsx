import type { LucideIcon } from "lucide-react";

// A page's mark beside its title: its line icon (1.5 px on the 24 grid) on a
// small lit paper tile (tactile.css .pm). Decoration: aria-hidden.
export function PageMark({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="pm" aria-hidden>
      <Icon size={22} strokeWidth={1.5} />
    </span>
  );
}
