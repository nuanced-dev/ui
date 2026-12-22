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

/** The same LF-normalized candidate that verifyEdit would receive. */
export interface EditCandidate {
  readonly threadId: string;
  readonly editId: string;
  readonly range: Readonly<{ from: number; to: number }>;
  readonly content: string;
  readonly replacement: string;
}

/** A pure availability check. Return a user-facing explanation to disable Accept. */
export type EditDisabledReason = (candidate: EditCandidate) => string | undefined;

export type EditorDraftTarget =
  | Readonly<{ kind: "comment"; fileId: string; passage: Readonly<Passage>; contentHash?: string }>
  | Readonly<{ kind: "reply"; fileId: string; threadId: string; editId?: string }>;

/** Host-scoped storage for unposted comments and replies. Empty text clears a draft. */
export interface EditorDraftStore {
  read(target: EditorDraftTarget): string | undefined;
  write(target: EditorDraftTarget, text: string): void;
}

export interface FileEditorHost {
  fileId?: string;
  getEditDisabledReason?: EditDisabledReason;
  verifyEdit?: VerifyEdit;
  drafts?: EditorDraftStore;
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
