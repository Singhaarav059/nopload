import type { Doc } from "./doc";
import { changed, paint } from "./render";

type Edit = { document: Doc; label: string };

export class PictureDocument {
  private past: Edit[] = [];
  private future: Edit[] = [];

  constructor(private document: Doc) {}

  get doc() { return this.document; }
  get depth() { return this.past.length; }
  get labels() {
    return {
      undo: this.past.at(-1)?.label ?? "",
      redo: this.future.at(-1)?.label ?? "",
    };
  }

  commit(document: Doc, label: string) {
    if (document === this.document) return false;
    this.past.push({ document: this.document, label });
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.document = document;
    return true;
  }

  undo() {
    const edit = this.past.pop();
    if (!edit) return null;
    this.future.push({ document: this.document, label: edit.label });
    this.document = edit.document;
    return this.document;
  }

  redo() {
    const edit = this.future.pop();
    if (!edit) return null;
    this.past.push({ document: this.document, label: edit.label });
    this.document = edit.document;
    return this.document;
  }

  amend(document: Doc) {
    this.document = document;
  }

  draw(canvas: HTMLCanvasElement, document: Doc, previous: Doc | null) {
    const resized = canvas.width !== document.w || canvas.height !== document.h;
    if (resized) {
      canvas.width = document.w;
      canvas.height = document.h;
    }
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not open the picture canvas");
    if (resized || !previous) {
      paint(context, canvas, document, null);
      return;
    }
    const region = changed(previous, document);
    if (region) paint(context, canvas, document, region);
  }
}
