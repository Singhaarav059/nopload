export type EditorKind = "text" | "image" | "path" | "shape" | "mask" | "annotation";

export type EditorRect = { x: number; y: number; width: number; height: number };
export type EditorTransform = { rotation: number; scaleX: number; scaleY: number };

export type EditorObject = {
  id: string;
  kind: EditorKind;
  bounds: EditorRect;
  transform: EditorTransform;
  z: number;
  locked?: boolean;
  source?: "native" | "ocr" | "overlay";
  confidence?: number;
};

export type EditorPage = {
  id: string;
  width: number;
  height: number;
  rotation: number;
  objects: EditorObject[];
};

export type EditorDocument = {
  id: string;
  name: string;
  kind: "image" | "pdf";
  pages: EditorPage[];
  revision: number;
};

export type EditorCommand = {
  id: string;
  label: string;
  timestamp: number;
  apply: (document: EditorDocument) => EditorDocument;
  revert: (document: EditorDocument) => EditorDocument;
};

export const identityTransform = (): EditorTransform => ({ rotation: 0, scaleX: 1, scaleY: 1 });

export function nextRevision(document: EditorDocument): EditorDocument {
  return { ...document, revision: document.revision + 1 };
}
