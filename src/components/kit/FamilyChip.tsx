import { Image as ImageIcon, FileSearch, Table, Code2, Type, Palette, FolderArchive, Calculator, Briefcase, Share2, KeyRound, Clapperboard, type LucideIcon } from "lucide-react";
import { FAMILY_TINT, type FamilyId } from "@/lib/kit/types";

const ICON: Record<FamilyId, LucideIcon> = {
  images: ImageIcon, pdf: FileSearch, data: Table, developer: Code2, text: Type, design: Palette,
  files: FolderArchive, utilities: Calculator, business: Briefcase, social: Share2, security: KeyRound, media: Clapperboard,
};

// A family's tile, usable from client and server components alike.
export function FamilyChip({ id, size = 44 }: { id: FamilyId; size?: number }) {
  const Icon = ICON[id];
  return (
    <span aria-hidden data-cat={FAMILY_TINT[id]} className="inline-grid shrink-0 place-items-center bg-(--tint) text-(--tint-ink)" style={{ width: size, height: size, borderRadius: Math.round(size * 0.32) }}>
      <Icon size={Math.round(size * 0.48)} strokeWidth={1.75} />
    </span>
  );
}
