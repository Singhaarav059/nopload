// The site's colour (Hue, 12-08): single-hue tonal ramps, after the owner's
// approved palette sheet (docs/design/palette). Each ramp is one hue in six
// steps from deep (1) to pale (6). A gradient only ever moves along one ramp.
// The same values are declared in src/app/hue.css as [data-ramp] rules, which
// is what the pages use; this table feeds the places that need a plain colour
// (a family's dot, a pictogram's action stroke).
import type { FamilyId } from "./kit/types";

export type Ramp = readonly [string, string, string, string, string, string];

export const RAMPS = {
  emerald: ["#071D16", "#0E3B2E", "#174D38", "#2E7D58", "#5EBE97", "#D6F7E8"],
  coral: ["#351016", "#A52E36", "#E25454", "#FF806A", "#FFB29D", "#FFE5DE"],
  arctic: ["#0B2A3D", "#104E6F", "#1E7EA0", "#4DB6D6", "#A9E4F7", "#E6F8FF"],
  sapphire: ["#091747", "#0D2C8E", "#1746A2", "#3B82F6", "#7DB2FF", "#E6F0FF"],
  gold: ["#2E1A05", "#5C3311", "#A66B2E", "#D1A450", "#F2D7A4", "#FFF5E1"],
  rose: ["#381A27", "#6E2D40", "#98546D", "#C27C92", "#E7A9BA", "#F7E4E9"],
  lime: ["#0B1405", "#1F3D0D", "#4A7C0E", "#8FD728", "#C7F45B", "#EAFED6"],
  teal: ["#062C30", "#0B6B6E", "#0FA3A8", "#2ED4C7", "#82ECE4", "#D9FAF6"],
  copper: ["#3B1F0E", "#6A2E14", "#A14E22", "#D2693C", "#E8A067", "#FCE9D8"],
  amethyst: ["#24103D", "#4B1E7A", "#7038A5", "#A56DE2", "#D6B6F5", "#F3E8FF"],
  // two more in the same manner, for twelve families
  berry: ["#2A0D24", "#5A1A4C", "#8A2A73", "#C04F9E", "#E6A3D2", "#FBE7F5"],
  steel: ["#0E1520", "#1E2B3C", "#3A4C63", "#6F84A0", "#B4C3D6", "#EBF0F6"],
} as const satisfies Record<string, Ramp>;

export type RampId = keyof typeof RAMPS;

// One ramp per family. PDF sits next to the tangerine action (copper); green
// stays off the core families (emerald for business, lime for utilities only).
export const FAMILY_RAMP: Record<FamilyId, RampId> = {
  pdf: "copper",
  images: "coral",
  media: "amethyst",
  text: "gold",
  data: "sapphire",
  developer: "steel",
  design: "rose",
  files: "teal",
  utilities: "lime",
  business: "emerald",
  social: "berry",
  security: "arctic",
};

export const rampOf = (fam: string): RampId => FAMILY_RAMP[fam as FamilyId] ?? "sapphire";
