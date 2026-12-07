// Each family's folder (docs/design/tactile/b.html): the front, the back and the
// label's ink. Labels pass AA on their front (navy on the light ones, white on
// the dark ones). No green-dominant folder.
export const FOLDER_COLOUR: Record<string, [front: string, back: string, ink: string]> = {
  pdf: ["#F7941D", "#E07F10", "#1F2B4D"],
  images: ["#3E6FD0", "#2F5DBB", "#FFFFFF"],
  media: ["#D2503C", "#B9402E", "#FFFFFF"],
  text: ["#F4C64E", "#DDAE36", "#1F2B4D"],
  data: ["#1F7AA3", "#18688C", "#FFFFFF"],
  developer: ["#1F2B4D", "#141D36", "#FFFFFF"],
  design: ["#C2467F", "#A9386C", "#FFFFFF"],
  files: ["#D2AC74", "#BA945C", "#1F2B4D"],
  utilities: ["#9CC3EE", "#80AADB", "#1F2B4D"],
  business: ["#66728A", "#535E75", "#FFFFFF"],
  social: ["#F5A08E", "#E28775", "#1F2B4D"],
  security: ["#46557A", "#364466", "#FFFFFF"],
};

// The order on the desk.
export const FOLDER_ORDER = ["pdf", "images", "media", "text", "data", "developer", "design", "files", "utilities", "business", "social", "security"];

// The sticky note a family's pile carries on its desk page (a.html): a pale wash of its folder.
export const NOTE_COLOUR: Record<string, string> = {
  pdf: "#FFD49A", images: "#CFE0F7", media: "#F9C8C0", text: "#FBE9A6", data: "#D8E6F6", developer: "#E3E6EE",
  design: "#FAD0E0", files: "#F1E1C4", utilities: "#DCEBFA", business: "#FFE0B8", social: "#F9D3CC", security: "#E0E4EC",
};
