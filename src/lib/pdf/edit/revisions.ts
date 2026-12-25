import type { Op } from "./types";

export type EditResult = { changed: number[]; notes: string[] };
type Revision<State> = { state: State; operation: Op; result: EditResult };

export class PdfRevisions<State> {
  private entries: readonly Revision<State>[] = [];
  private cursor = 0;

  constructor(private readonly original: State) {}

  get current() { return this.entries[this.cursor - 1]?.state ?? this.original; }
  get count() { return this.cursor; }
  get operations() { return this.entries.slice(0, this.cursor).map((entry) => entry.operation); }

  append(state: State, operation: Op, result: EditResult) {
    this.entries = [...this.entries.slice(0, this.cursor), { state, operation, result }];
    this.cursor++;
  }

  undo() {
    if (!this.cursor) return null;
    return this.entries[--this.cursor];
  }

  redo() {
    if (this.cursor === this.entries.length) return null;
    return this.entries[this.cursor++];
  }

  reset() {
    this.entries = [];
    this.cursor = 0;
  }

  checkpoint() {
    const { entries, cursor } = this;
    return () => {
      this.entries = entries;
      this.cursor = cursor;
    };
  }
}
