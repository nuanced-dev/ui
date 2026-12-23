import type { CodexImageInput } from "../codexImages.js";
import type { ResolvedSkillMention } from "../codexSkills.js";
import type { ActivityChatMessage, AssistantMessagePhase, ISODateString } from "../models.js";
import type { ChatFileAttachment } from "../remoteHost/chatFiles.js";
import type { ChatVisualization } from "./visualizations.js";

export type ChatRole = "user" | "assistant";

export interface ChatMessageBase {
  id: string;
  role: ChatRole;
  content: string;
  timestamp: ISODateString;
  requestId?: string;
  error?: string;
  unprompted?: boolean;
}

export interface SpecPassageAttachment {
  id: string;
  specId: string;
  specTitle: string;
  headingPath: string[];
  quote: string;
  startLine: number;
  endLine: number;
}

export interface TextChatMessage extends ChatMessageBase {
  participant?: string;
  /** Human messages default to the current user. Assistant messages use their own presentation. */
  isSelf?: boolean;
  visualization?: ChatVisualization;
  kind: "text";
  isStreaming?: boolean;
  agentMessageItemId?: string;
  assistantMessagePhase?: AssistantMessagePhase;
  images?: CodexImageInput[];
  files?: ChatFileAttachment[];
  linearTickets?: Array<{ id: string; identifier: string; title: string; url: string }>;
  skills?: ResolvedSkillMention[];
  specTourComments?: SpecTourCommentAttachment[];
  specPassages?: SpecPassageAttachment[];
  sentByHome?: boolean;
  sentByThread?: boolean;
}

export interface UserInputResponseChatMessage extends ChatMessageBase {
  kind: "user_input_response";
}

export type ChatMessage = TextChatMessage | ActivityChatMessage | UserInputResponseChatMessage;

export interface SpecTourCommentAttachment {
  id: string;
  tourId: string;
  stopId: string;
  stopTitle: string;
  headingPath: string[];
  body: string;
  targetQuote?: string;
  targetStartLine?: number;
  targetEndLine?: number;
}
