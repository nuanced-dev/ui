export interface Passage {
  from: number;
  to: number;
  quote: string;
}

/** Offsets are UTF-16 code units in the editor's LF-normalized document. */
export type VerifyEdit = (
  threadId: string,
  range: Readonly<{ from: number; to: number }>,
  content: string,
  replacement: string,
) => boolean;

export interface FileEditorHost {
  fileId?: string;
  verifyEdit?: VerifyEdit;
  finishReview?(threadId: string): void;
  content: string;
  styleNonce?: string;
  diagrams?: boolean;
  change(content: string): void;
  error(message: string): void;
}

export interface FileEditor {
  selection(): Passage | undefined;
  suggest(passage: Passage, replacement: string): string;
  history(action: "undo" | "redo"): boolean;
  destroy(): void;
}
