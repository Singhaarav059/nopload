import { notFound } from "next/navigation";

// Server build: where src/proxy.server.ts sends addresses with no page. Built
// ahead as this language's not-found page, so it answers 404 at once; an
// unknown address rendered on request would stream a 200 first.
export default function NotFoundPage(): never {
  notFound();
}
