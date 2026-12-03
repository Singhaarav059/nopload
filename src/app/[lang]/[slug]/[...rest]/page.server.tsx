import { notFound } from "next/navigation";

// Server build only: a path deeper than /[lang]/[slug] matches no route, and
// would get Next's bare English 404. Matching it here shows the 404 page of
// the path's language instead, inside its layout. (The static build has
// out/404.html for such paths.)
export default function Deeper() {
  notFound();
}
