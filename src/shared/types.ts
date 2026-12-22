export interface EditProposal {
  id: string;
  find: string;
  replace: string;
  status: "pending" | "accepted" | "rejected" | "superseded" | "removed" | "unplaced";
  resolvedAt?: string;
}

export interface Person { id: string; name: string }

export interface CommentFeedback {
  unhelpful: boolean;
  at: string;
}

export interface CommentMessage {
  id?: string;
  from: "agent" | "user";
  author?: "Home";
  by?: Person;
  agent?: string;
  mentions?: Person[];
  text: string;
  at: string;
  edit?: EditProposal;
  feedback?: CommentFeedback;
}

export interface CommentAnchor {
  gone?: boolean;
  from: number;
  to: number;
  text: string;
  before: string;
  after: string;
  contentHash: string;
  unique?: boolean;
}

export type LostPassage = Pick<CommentAnchor, "text" | "before" | "after" | "unique">;

export interface MappedCommentAnchor {
  threadId: string;
  from: number;
  to: number;
  gone: boolean;
  lost?: LostPassage;
}

export interface ProposedPassage {
  quote: string;
  at: string;
  status: "pending" | "declined";
}

export type ReattachTarget = { kind: "selection"; content: string; from: number; to: number } | { kind: "proposal" } | { kind: "decline" };

export type CommentOutcome = "changed" | "decided" | "proposed" | "unresolved";

export interface CommentThreadSummary {
  outcome: CommentOutcome;
  text: string;
  basis: string;
  model: string;
  at: string;
}

export interface CommentThread {
  summary?: CommentThreadSummary;
  summaryFailed?: { basis: string; attempts: number; retryAt?: string };
  id: string;
  syncKey?: string;
  quote: string;
  anchor?: CommentAnchor;
  source: "reading" | "conversation" | "user";
  owner?: "home";
  originalQuote?: string;
  status: "open" | "completed";
  completedAt?: string;
  detached?: boolean;
  proposedPassage?: ProposedPassage;
  waitingSince?: string;
  replyFailed?: string;
  messages: CommentMessage[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface InsertedImage {
  src: string;
  alt: string;
}
export type DocumentSyncState = "pending" | "synced" | "offline";
