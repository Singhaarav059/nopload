import { stillSrc } from "@/lib/palette";

// A tool's 3D object, as a picture: decoration beside its name, so no alt text.
export function Still({ id, big = false, className }: { id: string; big?: boolean; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={stillSrc(id, big)} alt="" loading="lazy" decoding="async" draggable={false} className={className} />;
}
