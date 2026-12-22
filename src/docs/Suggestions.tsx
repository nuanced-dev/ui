import { CommandButton } from "../detent/ui/CommandButton.js";
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import type { EditorDraftStore, EditorDraftTarget } from "../shared/fileEditor.js";
import type { CommentMessage, CommentThread, EditProposal, Person } from "../shared/types.js";
import { latestAgentMessageIndex } from "../shared/commentAgents.js";
import type { ClosingState, ClosingThreads } from "./closingThreads.js";
import { useMentionPicker } from "./mentionPeople.js";
import { Icon } from "./icons.js";
import { MessageText } from "./Markdown.js";
import { suggestionPreview, previewClass } from "./suggestionPreview.js";
import { diffEdit, type PendingEdit } from "./suggestionsEditor.js";
import { commentAuthorLabel } from "../shared/commentAuthors.js";
import { usePeople } from "./people.js";
import { MessageAuthorAvatar } from "./commentAuthorAvatar.js";
import { Timestamp } from "./Timestamp.js";
import { ReattachPassage, type ReattachControls } from "./ReattachPassage.js";

const NOTE_GAP = 10;
const DOT_STACK = 9;

export function memoryDrafts(): EditorDraftStore {
  const held = new Map<string, string>();
  return {
    read: target => held.get(JSON.stringify(target)),
    write(target, text) {
      const key = JSON.stringify(target);
      if (text) held.set(key, text);
      else held.delete(key);
    },
  };
}

export const REPLY_PLACEHOLDER = "Reply…";
export const COMMENT_PLACEHOLDER = "Comment…";

function readDraft(drafts: EditorDraftStore, target: EditorDraftTarget) {
  try {
    return { text: drafts.read(target) ?? "" };
  } catch {
    return { text: "", error: "Couldn’t read this draft." };
  }
}

export function ReplyBox({ thread, drafts, target, onReply, label, placeholder = REPLY_PLACEHOLDER, autoFocus, onDraftChange }: {
  thread?: CommentThread;
  drafts: EditorDraftStore;
  target: EditorDraftTarget;
  onReply: (text: string, mentions: Person[]) => Promise<boolean>;
  label?: string;
  placeholder?: string;
  autoFocus?: boolean;
  onDraftChange?: (text: string) => void;
}) {
  const [initial] = useState(() => readDraft(drafts, target));
  const [text, setText] = useState(initial.text);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(initial.error);
  const input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => onDraftChange?.(text), [text, onDraftChange]);
  const change = (next: string) => {
    setText(next);
    try {
      drafts.write(target, next);
      setError(undefined);
    } catch {
      setError("Couldn’t save this draft.");
    }
  };
  const picker = useMentionPicker({ text, setText: change, input });
  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      const sent = await onReply(text.trim(), picker.mentions(text.trim()));
      if (sent) {
        // A later mount can already have a new draft while this post is in flight.
        const latest = readDraft(drafts, target);
        if (latest.text === text) change("");
        else {
          setText("");
          setError(latest.error);
        }
        picker.reset();
      }
    } catch {
      setError("Couldn’t post. Your draft is still here.");
    } finally {
      setSending(false);
    }
  };
  return (
    <>
      <form
        className={`sg-reply ${text ? "has-draft" : ""}`}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <textarea
          ref={input}
          {...picker.inputProps}
          className="sg-reply-input"
          rows={1}
          aria-label={label ?? `Reply in thread: ${thread?.messages[0]?.text ?? ""}`}
          placeholder={placeholder}
          autoFocus={autoFocus}
          enterKeyHint="send"
          value={text}
          disabled={sending}
          onChange={(event) => { change(event.target.value); picker.track(); }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || picker.onKeyDown(event)) return;
            if (event.key === "Escape") event.currentTarget.blur();
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <CommandButton variant="embedded" type="submit" className="sg-send tactile-button" aria-label={thread ? "Send reply" : "Send comment"} title="Send" disabled={sending || !text.trim()}>
          <Icon name="send" />
        </CommandButton>
        {picker.list}
      </form>
      {error && <p className="sg-reply-failed" role="alert">{error}</p>}
    </>
  );
}

const CONTEXT_WORDS = 4;

export function EditPreview({ edit }: { edit: EditProposal }) {
  const before = suggestionPreview(edit.find);
  const after = suggestionPreview(edit.replace);
  let oldPosition = 0;
  let newPosition = 0;
  const parts = diffEdit(edit.find, edit.replace).map((part, index, all) => {
    const render = part.kind === "delete" ? before : after;
    const position = part.kind === "delete" ? oldPosition : newPosition;
    let preview = render(position, position + part.text.length);
    if (part.kind === "equal") {
      const words = part.text.split(/(\s+)/);
      const keep = CONTEXT_WORDS * 2;
      const head = position + words.slice(0, keep).join("").length;
      const tail = position + part.text.length - words.slice(-keep).join("").length;
      if (index === 0 && words.length > keep) preview = [{ text: "…" }, ...render(tail, position + part.text.length)];
      else if (index === all.length - 1 && words.length > keep) preview = [...render(position, head), { text: "…" }];
      else if (words.length > keep * 2) preview = [...render(position, head), { text: " … " }, ...render(tail, position + part.text.length)];
    }
    if (part.kind !== "insert") oldPosition += part.text.length;
    if (part.kind !== "delete") newPosition += part.text.length;
    return { ...part, preview };
  });
  return (
    <span className="sg-edit-preview">
      {parts.map((part, index) => {
        const Tag = part.kind === "insert" ? "ins" : part.kind === "delete" ? "del" : "span";
        return <Tag key={index}>{part.preview.map((fragment, index) => <span key={index} className={previewClass(fragment)}>{fragment.text}</span>)}</Tag>;
      })}
    </span>
  );
}

export function EditLine({ edit, pending, readOnly, onAccept, onReject }: {
  edit: EditProposal;
  pending?: PendingEdit;
  readOnly?: boolean;
  onAccept: (editId: string) => void;
  onReject: (editId: string) => void;
}) {
  const statusId = useId();
  const current = pending?.edit.id === edit.id ? pending : undefined;
  const applies = Boolean(current?.range && !current.disabledReason);
  const applied = current?.applied;
  const label = {
    pending: current?.disabledReason ?? (applies ? "Suggested edit" : applied ? "Already in the document" : "The passage changed. Reject this edit and select the passage again."),
    accepted: "Accepted",
    rejected: "Rejected",
    superseded: "Replaced by a newer edit",
    removed: "Not applied · comment completed",
    unplaced: "Not shown · it changes text away from this comment",
  }[edit.status];
  return (
    <div className={`sg-edit is-${edit.status}${edit.status === "pending" && !applies ? (applied ? " is-applied" : " is-stale") : ""}`}>
      <p className="sg-edit-status" id={statusId} role="status">
        {edit.status === "accepted" && <Icon name="check" />}
        {label}
      </p>
      <EditPreview edit={edit} />
      {edit.status === "pending" && !readOnly && (
        <div className="sg-edit-actions">
          <CommandButton variant="suggestion" disabled={!applies} aria-describedby={!applies ? statusId : undefined}
            className="is-primary tactile-button tactile-success" onClick={() => onAccept(edit.id)}>Accept</CommandButton>
          <CommandButton variant="suggestion" aria-describedby={!applies ? statusId : undefined}
            className="tactile-button tactile-raised" onClick={() => onReject(edit.id)}>Reject</CommandButton>
        </div>
      )}
    </div>
  );
}

export interface ThreadReveal { id: string; at: number; messageAt?: string; smooth?: boolean }

export function ThreadBody({ thread, detached, selected, closing, pending, drafts, fileId, target, readOnly, onReply, onAccept, onReject, onFeedback, onComplete, onRetry, reattach }: {
  thread: CommentThread;
  detached: boolean;
  reattach?: ReattachControls;
  selected: boolean;
  closing?: ClosingState;
  pending?: PendingEdit;
  drafts: EditorDraftStore;
  fileId: string;
  target?: ThreadReveal;
  readOnly?: boolean;
  onReply?: (text: string, mentions: Person[]) => Promise<boolean>;
  onAccept: (editId: string) => void;
  onReject: (editId: string) => void;
  onFeedback?: (messageId: string, unhelpful: boolean) => void;
  onComplete: () => void;
  onRetry?: () => Promise<boolean>;
}) {
  const { me } = usePeople();
  const draft: EditorDraftTarget = { kind: "reply", fileId, threadId: thread.id, editId: pending?.edit.id };
  const [retrying, setRetrying] = useState(false);
  const targetMessage = useRef<HTMLLIElement>(null);
  const [marked, setMarked] = useState<string>();
  useEffect(() => {
    if (!target?.messageAt || !selected) return;
    setMarked(target.messageAt);
    const timer = window.setTimeout(() => setMarked(undefined), 2400);
    return () => window.clearTimeout(timer);
  }, [target, selected]);
  useEffect(() => {
    if (marked) targetMessage.current?.scrollIntoView({ block: "nearest" });
  }, [marked]);
  const last = thread.messages.length - 1;
  const shown = thread.messages.map((message, index) => ({ message, index })).filter(({ message, index }) => selected || Boolean(closing) || index === 0 || index === last || message.edit?.status === "pending");
  const hidden = thread.messages.length - shown.length;
  const rateable = latestAgentMessageIndex(thread.messages);
  const message = ({ message, index }: { message: CommentMessage; index: number }) => {
    const id = message.id ?? message.at;
    const author = commentAuthorLabel(message, me?.id);
    const unhelpful = Boolean(message.feedback?.unhelpful);
    const canFeedback = Boolean(!readOnly && !closing && onFeedback) && index === rateable;
    const feedbackLabel = unhelpful ? `Remove unhelpful mark on ${author}’s comment` : `Mark ${author}’s comment unhelpful`;
    return (
      <li key={`${id}-${index}`} data-message-id={id} ref={message.at === marked ? targetMessage : undefined} className={`sg-message is-${message.from}${unhelpful ? " is-unhelpful" : ""}${message.at === marked ? " is-target" : ""}`}>
        <div className="sg-message-head">
          <span className="sg-author comment-author"><MessageAuthorAvatar message={message} /><span className="comment-author-name">{author}</span><Timestamp at={message.at} className="comment-time" /></span>
          {canFeedback ? (
            <CommandButton variant="embedded"
              className={`sg-action sg-feedback${unhelpful ? " is-active" : ""}`}
              aria-pressed={unhelpful}
              aria-label={feedbackLabel}
              title={unhelpful ? "Marked unhelpful. Click to undo." : "Mark this comment unhelpful"}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                onFeedback!(id, !unhelpful);
              }}
            >
              <Icon name="thumbsDown" />
              {unhelpful && <span>Unhelpful</span>}
            </CommandButton>
          ) : unhelpful ? (
            <span className="sg-feedback-badge">
              <Icon name="thumbsDown" />
              <span>Unhelpful</span>
            </span>
          ) : null}
        </div>
        <MessageText message={message} />
        {message.edit && <EditLine edit={message.edit} pending={pending} readOnly={readOnly || Boolean(closing)} onAccept={onAccept} onReject={onReject} />}
      </li>
    );
  };
  return (
    <>
      <div className="sg-thread-head">
        {closing ? (
          <p className="sg-closed-badge" role="status"><Icon name="check" /> Closed</p>
        ) : detached ? (
          <p className="sg-detached" title={thread.quote}>Passage unavailable · <span>“{thread.quote}”</span></p>
        ) : thread.owner === "home" && thread.messages[0]?.author === "Home" ? (
          <p className="sg-source">From Home</p>
        ) : null}
        {!readOnly && !closing && <CommandButton variant="suggestion" className="sg-complete" aria-label={`Complete comment: ${thread.messages[0]?.text ?? ""}`} title="Complete" onClick={(event) => { event.stopPropagation(); onComplete(); }}>
          <Icon name="check" />
        </CommandButton>}
      </div>
      {detached && reattach && !readOnly && !closing && <ReattachPassage thread={thread} controls={reattach} />}
      <ol className="sg-messages">
        {shown.slice(0, 1).map(message)}
        {hidden > 0 && <li className="sg-more">{hidden} more {hidden === 1 ? "reply" : "replies"}</li>}
        {shown.slice(1).map(message)}
      </ol>
      {!closing && (thread.waitingSince && thread.replyFailed && onRetry ? (
        <div className="sg-reply-failed" role="status">
          <p>Nuanced couldn’t reply: {thread.replyFailed}</p>
          <CommandButton variant="suggestion" disabled={retrying} onClick={(event) => {
            event.stopPropagation();
            setRetrying(true);
            void onRetry().finally(() => setRetrying(false));
          }}>Try again</CommandButton>
        </div>
      ) : thread.waitingSince ? (
        <p className="sg-typing"><i className="follow-dot is-reading" /> Nuanced is reading…</p>
      ) : null)}
      {!closing && onReply && (selected ? <ReplyBox key={JSON.stringify(draft)} thread={thread} drafts={drafts} target={draft} onReply={onReply} /> : <p className="sg-reply-hint">{REPLY_PLACEHOLDER}</p>)}
    </>
  );
}

export interface ThreadHandlers {
  onReply?: (id: string, text: string, mentions: Person[]) => Promise<boolean>;
  onOpen?: (id: string) => void;
  onAccept: (id: string, editId: string) => void;
  onReject: (id: string, editId: string) => void;
  onFeedback?: (id: string, messageId: string, unhelpful: boolean) => void;
  onComplete: (id: string) => void;
  onRetry?: (id: string) => Promise<boolean>;
  reattach?: ReattachControls;
  readOnly?: boolean;
}

export function ThreadNotes({ list, closing, tops, detached, edits, drafts, variant, active, setHovered, selected, setSelected, documentId, reveal, handlers }: {
  list: CommentThread[];
  closing?: ClosingThreads;
  tops: Map<string, number>;
  detached: Set<string>;
  edits: PendingEdit[];
  drafts: EditorDraftStore;
  variant: "margin" | "quiet";
  active?: string;
  setHovered: (id: string | undefined) => void;
  selected?: string;
  setSelected: (id: string | undefined) => void;
  documentId: string;
  reveal?: ThreadReveal;
  handlers: ThreadHandlers;
}) {
  const placed = list.filter((thread) => tops.has(thread.id) && !detached.has(thread.id)).sort((left, right) => tops.get(left.id)! - tops.get(right.id)!);
  const loose = list.filter((thread) => detached.has(thread.id));
  const pending = new Map(edits.map(edit => [edit.threadId, edit]));
  const cards = useRef(new Map<string, HTMLElement>());
  const [offsets, setOffsets] = useState<Map<string, number>>(new Map());
  useLayoutEffect(() => {
    if (variant !== "margin") return;
    const next = new Map<string, number>();
    let floor = -Infinity;
    for (const thread of [...placed, ...loose]) {
      const top = Math.max(tops.get(thread.id) ?? floor, floor === -Infinity ? 0 : floor);
      next.set(thread.id, top);
      floor = top + (cards.current.get(thread.id)?.offsetHeight ?? 60) + NOTE_GAP;
    }
    if (JSON.stringify([...next]) !== JSON.stringify([...offsets])) setOffsets(next);
  }, [variant, placed, loose, tops, offsets]);
  const [, relayout] = useState(0);
  const ids = [...placed, ...loose].map((thread) => thread.id).join(" ");
  useEffect(() => {
    if (variant !== "margin") return;
    const observer = new ResizeObserver(() => relayout((count) => count + 1));
    for (const element of cards.current.values()) observer.observe(element);
    return () => observer.disconnect();
  }, [variant, ids]);
  useEffect(() => {
    if (selected && !list.some((thread) => thread.id === selected)) setSelected(undefined);
  }, [list, selected, setSelected]);
  const reportOpened = useEffectEvent((id: string) => handlers.onOpen?.(id));
  useEffect(() => {
    if (selected) reportOpened(selected);
  }, [selected]);
  useEffect(() => {
    if (!reveal) return;
    setSelected(reveal.id);
    if (!reveal.smooth) requestAnimationFrame(() => cards.current.get(reveal.id)?.scrollIntoView({ block: "nearest" }));
  }, [reveal, setSelected]);
  const detachedPopover = useRef<HTMLDivElement>(null);
  const openedDetached = variant === "quiet" && selected && detached.has(selected) ? selected : undefined;
  useEffect(() => {
    if (openedDetached) detachedPopover.current?.scrollIntoView({ block: "nearest" });
  }, [openedDetached, reveal?.at]);
  const body = (thread: CommentThread, isSelected: boolean) => (
    <ThreadBody
      thread={thread}
      detached={detached.has(thread.id)}
      selected={isSelected}
      closing={closing?.get(thread.id)}
      pending={pending.get(thread.id)}
      drafts={drafts}
      fileId={documentId}
      target={reveal?.id === thread.id ? reveal : undefined}
      readOnly={handlers.readOnly}
      onReply={handlers.onReply && ((text, mentions) => handlers.onReply!(thread.id, text, mentions))}
      onAccept={(editId) => handlers.onAccept(thread.id, editId)}
      onReject={(editId) => handlers.onReject(thread.id, editId)}
      onFeedback={handlers.onFeedback && ((targetMessageId, unhelpful) => handlers.onFeedback!(thread.id, targetMessageId, unhelpful))}
      onComplete={() => handlers.onComplete(thread.id)}
      onRetry={handlers.onRetry && (() => handlers.onRetry!(thread.id))}
      reattach={handlers.reattach}
    />
  );

  if (variant === "quiet") {
    const stacked = new Map<string, number>();
    const rows = [...placed, ...loose];
    const top = (thread: CommentThread) => detached.has(thread.id) ? 0 : tops.get(thread.id) ?? 0;
    rows.forEach((thread, index) => {
      const line = rows.filter((other) => top(other) === top(thread));
      const position = rows.slice(0, index).filter((other) => top(other) === top(thread)).length;
      stacked.set(thread.id, line.length > 1 ? (position - (line.length - 1) / 2) * DOT_STACK : 0);
    });
    return (
      <div className="sg-layer is-quiet">
        {rows.map((thread) => (
          <div key={thread.id} className={`sg-dot-row${detached.has(thread.id) ? " is-detached" : ""}`} data-thread={thread.id}
            style={{ top: top(thread) + (stacked.get(thread.id) ?? 0) }}
            onKeyDown={event => {
              if (selected !== thread.id || event.key !== "Escape" || event.nativeEvent.isComposing || event.defaultPrevented) return;
              event.preventDefault();
              setSelected(undefined);
              cards.current.get(thread.id)?.focus({ preventScroll: true });
            }}>
            <CommandButton variant="embedded"
              ref={button => {
                if (button) cards.current.set(thread.id, button);
                else cards.current.delete(thread.id);
              }}
              className={`sg-dot ${pending.get(thread.id)?.range ? "has-edit" : ""} ${selected === thread.id ? "is-open" : ""}`}
              aria-label={`${detached.has(thread.id) ? "Detached comment" : "Comment"}: ${thread.messages[0]?.text ?? ""}`}
              aria-expanded={selected === thread.id}
              onMouseEnter={() => setHovered(thread.id)}
              onMouseLeave={() => setHovered(undefined)}
              onClick={() => setSelected(selected === thread.id ? undefined : thread.id)}
            />
            {selected === thread.id && (
              <div ref={detached.has(thread.id) ? detachedPopover : undefined} className={`sg-note sg-thread is-popover ${closing?.has(thread.id) ? `is-closing-resolved${closing.get(thread.id) === "fading" ? " is-fading" : ""}` : ""}`} role="dialog" aria-label={thread.messages[0]?.text}>
                {body(thread, true)}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="sg-layer is-margin">
      {[...placed, ...loose].map((thread) => {
        const closingState = closing?.get(thread.id);
        return (
          <div
            key={thread.id}
            data-thread={thread.id}
            ref={(element) => {
              if (element) cards.current.set(thread.id, element);
              else cards.current.delete(thread.id);
            }}
            className={`sg-note sg-thread ${active === thread.id ? "is-active" : ""} ${selected === thread.id ? "is-selected" : ""} ${detached.has(thread.id) ? "is-detached" : ""} ${closingState ? `is-closing-resolved${closingState === "fading" ? " is-fading" : ""}` : ""}`}
            style={{ top: offsets.get(thread.id) ?? tops.get(thread.id) ?? 0 }}
            onMouseEnter={() => setHovered(thread.id)}
            onMouseLeave={() => setHovered(undefined)}
            onMouseDown={() => !closingState && selected !== thread.id && setSelected(thread.id)}
            onFocus={() => !closingState && selected !== thread.id && setSelected(thread.id)}
          >
            {body(thread, selected === thread.id)}
          </div>
        );
      })}
    </div>
  );
}
