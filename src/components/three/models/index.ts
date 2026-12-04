// Every tool's object, by tool id: its mark (src/components/three/marks).
import type { Kit, Model } from "../kit";
import { MARKS } from "../marks";

export type Builder = (k: Kit) => Model;

export const MODELS: Record<string, { build: Builder }> = Object.fromEntries(Object.entries(MARKS).map(([id, build]) => [id, { build }]));
