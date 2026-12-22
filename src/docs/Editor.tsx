import { getNonce } from "get-nonce";
import { diagrams as diagramExtension } from "./editorDiagrams.js";
import { CommandButton } from "../detent/ui/CommandButton.js";
import { EditorState, type TransactionSpec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import type { EditDisabledReason, EditorDraftStore, EditorDraftTarget, Passage, VerifyEdit } from "../shared/fileEditor.js";
import { findDocumentMatches, type DocumentSearchOptions, type DocumentSearchRange } from "../shared/documentSearch.js";
import type { CommentThread, MappedCommentAnchor, Person, ReattachTarget } from "../shared/types.js";
import { PASSAGE_CHANGED, recoverAnchor } from "../shared/commentAnchors.js";
import { errorMessage } from "./api.js";
import { useLinkFollowing } from "./documentMentions.js";
import type { EditorHistory } from "./editorHistory.js";
import { historyConflict } from "./externalHistory.js";
import { Icon } from "./icons.js";
import { fileText, imageDropZone, images, lineEndings, markdownEditorState, mediaControls, type VideoSupport, replaceDocument, setDocumentFormat, setLinkSupport, setWritingGuidance, videoSupport, type ExpandedImage, type ImageSupport, type MediaControls } from "./markdownEditor.js";
import { ImageViewer } from "./ImageViewer.js";
import { useClosingThreads } from "./closingThreads.js";
import { COMMENT_PLACEHOLDER, memoryDrafts, ReplyBox, ThreadNotes, type ThreadReveal } from "./Suggestions.js";
import { isAddCommentShortcut, measureSelectionButton, SelectionCommentButton, useDismissOnOutsidePointer } from "./selectionComment.js";
import { commentDraftPassage, highlightCommentDraft } from "./commentDraftHighlight.js";
import { acceptEdit, anchorOf, movedAnchors, setActiveThread, setThreads, threads as threadExtension, threadState, type PendingEdit } from "./suggestionsEditor.js";

export interface EditorThreads {
  getEditDisabledReason?: EditDisabledReason;
  verifyEdit?: VerifyEdit;
  drafts?: EditorDraftStore;
  list: CommentThread[];
  contentHash?: string;
  reveal?: ThreadReveal;
  onReply?: (id: string, text: string, mentions: Person[]) => Promise<boolean>;
  onOpen?: (id: string) => void;
  onEdit: (id: string, editId: string, status: "accepted" | "rejected", quote?: string) => void;
  onFeedback?: (id: string, messageId: string, unhelpful: boolean) => void;
  onComplete: (id: string) => void;
  onCreate?: (range: { from: number; to: number; content: string }, text: string, mentions: Person[]) => Promise<string | undefined>;
  teammates?: boolean;
  onRetry?: (id: string) => Promise<boolean>;
  onReanchor: (documentId: string, anchors: Array<{ threadId: string; quote: string }>) => void;
  onReattach?: (id: string, target: ReattachTarget) => Promise<boolean>;
  readOnly?: boolean;
}

export interface EditorPassage extends DocumentSearchOptions, DocumentSearchRange {
  at: number;
  query: string;
}

const REANCHOR_MS = 800;
// Keep the original in-memory lifetime for named documents, including remounts.
const documentDrafts = memoryDrafts();

type CommentDraft = Passage & { id: number; top: number; target: EditorDraftTarget };

export function selectedPassage(editor: EditorView): Passage | undefined {
  const { from, to, empty } = editor.state.selection.main;
  if (empty) return;
  const quote = editor.state.doc.sliceString(from, to).trimEnd();
  return quote ? { from, to: from + quote.length, quote } : undefined;
}

function keepReadingPosition(editor: EditorView, spec: TransactionSpec): void {
  const scroller = editor.dom.closest<HTMLElement>(".document-scroll");
  const transaction = editor.state.update(spec);
  if (!scroller) return editor.dispatch(transaction);
  const top = Math.max(scroller.getBoundingClientRect().top, editor.contentDOM.getBoundingClientRect().top) + 1;
  const at = editor.lineBlockAtHeight(top - editor.documentTop).from;
  const before = editor.coordsAtPos(at)?.top;
  editor.dispatch(transaction);
  if (before === undefined || at === 0) return;
  const mapped = transaction.changes.mapPos(at, 1);
  editor.requestMeasure({
    read: () => editor.coordsAtPos(mapped)?.top,
    write: (after) => {
      if (after !== undefined && Math.abs(after - before) > 1) scroller.scrollTop += after - before;
    },
  });
}

const MARGIN_ROOM = 250;

function placeCaretFromBlankPage(editor: EditorView, page: HTMLElement): () => void {
  const blank = new Set<EventTarget>([page]);
  for (let element = editor.dom.parentElement; element && element !== page; element = element.parentElement) blank.add(element);
  const place = (event: MouseEvent) => {
    if (event.button !== 0 || !event.target || !blank.has(event.target)) return;
    const bounds = page.getBoundingClientRect();
    if (event.clientX - bounds.left >= page.clientWidth || event.clientY - bounds.top >= page.clientHeight) return;
    event.preventDefault();
    const content = editor.contentDOM.getBoundingClientRect();
    const x = Math.min(Math.max(event.clientX, content.left + 1), content.right - 1);
    const y = Math.min(Math.max(event.clientY, content.top + 1), content.bottom - 1);
    const at = editor.posAtCoords({ x, y }, false);
    editor.focus();
    editor.dispatch({ selection: { anchor: event.shiftKey ? editor.state.selection.main.anchor : at, head: at }, userEvent: "select.pointer" });
  };
  page.addEventListener("mousedown", place);
  return () => page.removeEventListener("mousedown", place);
}

export function Editor({
  styleNonce = getNonce(),
  diagrams = false,
  content,
  onChange,
  viewRef,
  onSelectionChange,
  documentId,
  onError,
  autoFocus = false,
  covered = false,
  initialSelectedThread,
  onFocused,
  guided = false,
  suggestions,
  history,
  imageSupport,
  videos,
  revealPassage,
  onPassageRevealed,
  readOnly = false,
  format,
}: {
  styleNonce?: string;
  diagrams?: boolean;
  content: string;
  onChange: (next: string, anchors?: MappedCommentAnchor[]) => void;
  viewRef?: Ref<EditorView>;
  onSelectionChange?: (passage: Passage | undefined) => void;
  documentId?: string;
  onError?: (message: string) => void;
  autoFocus?: boolean;
  covered?: boolean;
  initialSelectedThread?: string;
  onFocused?: () => void;
  guided?: boolean;
  suggestions?: EditorThreads;
  history?: EditorHistory;
  imageSupport?: ImageSupport;
  videos?: VideoSupport;
  revealPassage?: EditorPassage;
  onPassageRevealed?: (at: number) => void;
  readOnly?: boolean;
  format?: "mdx";
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const emitted = useRef(content);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const selectionChange = useRef(onSelectionChange);
  selectionChange.current = onSelectionChange;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const imageDocument = useRef(documentId).current;
  const guidedRef = useRef(guided);
  guidedRef.current = guided;
  const formatRef = useRef(format);
  formatRef.current = format;
  const suggestionsRef = useRef(suggestions);
  suggestionsRef.current = suggestions;
  const [expandedImage, setExpandedImage] = useState<ExpandedImage>();
  const media = useMemo<MediaControls>(() => ({
    expand: setExpandedImage,
  }), []);
  const [tops, setTops] = useState<Map<string, number>>(new Map());
  const [detached, setDetached] = useState<Set<string>>(new Set());
  const [edits, setEdits] = useState<PendingEdit[]>([]);
  const [localDrafts] = useState(() => imageDocument ? documentDrafts : memoryDrafts());
  const drafts = suggestions?.drafts ?? localDrafts;
  const [hovered, setHovered] = useState<string>();
  const [selected, setSelected] = useState<string | undefined>(initialSelectedThread);
  const active = hovered ?? selected;
  const [room, setRoom] = useState(Infinity);
  const [undoNotice, setUndoNotice] = useState<string>();
  const [selection, setSelection] = useState<{ from: number; to: number; top: number; button?: number; commented?: boolean }>();
  const [commentDraft, showCommentDraft] = useState<CommentDraft>();
  const latestCommentDraft = useRef<CommentDraft>(undefined);
  const setCommentDraft = (next: CommentDraft | undefined) => {
    const highlightChanged = next?.id !== latestCommentDraft.current?.id;
    latestCommentDraft.current = next;
    if (highlightChanged) view.current?.dispatch({ effects: highlightCommentDraft.of(next ? { from: next.from, to: next.to, quote: next.quote } : null) });
    showCommentDraft(next);
  };
  const commentDraftId = useRef(0);
  const commentRefused = useRef(false);
  const [choosing, setChoosing] = useState<string>();
  const choosingRef = useRef(choosing);
  choosingRef.current = choosing;
  const [chosenText, setChosenText] = useState("");
  const commentDraftText = useRef("");
  const composer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (covered && commentDraft && !commentDraftText.current) setCommentDraft(undefined);
  }, [covered, commentDraft]);
  const accept = (id: string, editId: string) => {
    const editor = view.current;
    const current = suggestionsRef.current;
    if (!current || current.readOnly || !editor) return;
    try {
      const accepted = acceptEdit(editor, id, editId, current.verifyEdit);
      if (accepted) current.onEdit(id, editId, "accepted", accepted.quote);
    } catch (caught) {
      onErrorRef.current?.(errorMessage(caught));
    }
  };
  const reject = (id: string, editId: string) => {
    const current = suggestionsRef.current;
    if (!current || current.readOnly) return;
    const thread = current.list.find(item => item.id === id && item.status === "open");
    if (thread?.messages.some(message => message.edit?.id === editId && message.edit.status === "pending")) {
      current.onEdit(id, editId, "rejected");
    }
  };
  const reanchor = useRef<ReturnType<typeof setTimeout>>(undefined);
  const acceptRef = useRef(accept);
  acceptRef.current = accept;
  const rejectRef = useRef(reject);
  rejectRef.current = reject;
  const flushAnchors = useCallback((editor: EditorView) => {
    if (reanchor.current === undefined) return;
    clearTimeout(reanchor.current);
    reanchor.current = undefined;
    const moved = movedAnchors(editor);
    if (moved.length && imageDocument) suggestionsRef.current?.onReanchor(imageDocument, moved);
  }, [imageDocument]);

  const trackSelection = (editor: EditorView, reselected = false) => {
    const { from, to, empty, head } = editor.state.selection.main;
    if (empty || !suggestionsRef.current?.onCreate) return setSelection(undefined);
    setSelection((current) => ({ from, to, top: editor.lineBlockAt(from).top, button: current?.button, commented: current?.commented && !reselected }));
    const frame = host.current;
    if (frame) measureSelectionButton(editor, frame, head, head === to, (button) => {
      setSelection((current) => current && current.from === from && current.to === to ? { ...current, button } : current);
    });
  };
  const canCreate = Boolean(suggestions?.onCreate);
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    trackSelection(editor);
    const drafted = canCreate ? latestCommentDraft.current : undefined;
    editor.dispatch({ effects: highlightCommentDraft.of(drafted ? { from: drafted.from, to: drafted.to, quote: drafted.quote } : null) });
  }, [canCreate]);

  useLayoutEffect(() => {
    const report = EditorView.updateListener.of((update) => {
      if (update.docChanged || update.selectionSet) selectionChange.current?.(selectedPassage(update.view));
      if ((update.docChanged || update.selectionSet) && suggestionsRef.current?.onCreate) trackSelection(update.view, update.selectionSet);
      if (choosingRef.current && (update.docChanged || update.selectionSet)) setChosenText(update.state.sliceDoc(update.state.selection.main.from, update.state.selection.main.to));
      if (update.docChanged) setUndoNotice(undefined);
      const drafted = latestCommentDraft.current;
      const passage = update.state.field(commentDraftPassage);
      if (update.docChanged && drafted && passage && (passage.from !== drafted.from || passage.to !== drafted.to)) {
        setCommentDraft({ ...drafted, from: passage.from, to: passage.to, top: update.view.lineBlockAt(passage.from).top });
      }
      if (!update.docChanged || update.transactions.every((tr) => tr.isUserEvent("external"))) return;
      const text = fileText(update.state);
      if (text === emitted.current) return;
      emitted.current = text;
      onChangeRef.current(text, update.state.field(threadState).anchors.map(({ thread, from, to, gone, lost }) => ({ threadId: thread.id, from, to, gone, ...(gone && lost ? { lost } : {}) })));
    });
    const support = imageSupport;
    const same = (current: Set<string>, next: Set<string>) => (current.size === next.size && [...next].every((id) => current.has(id)) ? current : next);
    const anchors = EditorView.updateListener.of((update) => {
      if (update.docChanged && !update.transactions.every((tr) => tr.isUserEvent("external"))) {
        clearTimeout(reanchor.current);
        reanchor.current = setTimeout(() => {
          const moved = view.current && movedAnchors(view.current);
          reanchor.current = undefined;
          if (moved?.length && imageDocument) suggestionsRef.current?.onReanchor(imageDocument, moved);
        }, REANCHOR_MS);
      }
      if (update.startState.field(threadState) === update.state.field(threadState)) return;
      const state = update.state.field(threadState);
      setDetached((current) => same(current, new Set(state.anchors.filter((anchor) => anchor.gone).map((anchor) => anchor.thread.id))));
      const previous = update.startState.field(threadState).edits;
      if (state.edits !== previous && (state.edits.length || previous.length)) setEdits(state.edits);
    });
    const pick = EditorView.domEventHandlers({
      mousedown: (event) => {
        if ((event.target as HTMLElement).closest(".sg-edit-controls")) return false;
        const thread = (event.target as HTMLElement).closest<HTMLElement>("[data-thread]")?.dataset.thread;
        if (!choosingRef.current) setSelected(thread);
        return false;
      },
    });
    const snapshot = imageDocument ? history?.takeDocumentHistory(imageDocument) : undefined;
    const editor = new EditorView({
      parent: host.current!,
      state: markdownEditorState(snapshot?.content ?? emitted.current, [report, anchors, pick, commentDraftPassage,
        styleNonce ? EditorView.cspNonce.of(styleNonce) : [],
        diagrams ? diagramExtension : [],
        threadExtension(setTops, { accept: (id, editId) => acceptRef.current(id, editId), reject: (id, editId) => rejectRef.current(id, editId) }),
        support ? images(support) : [],
        videos ? videoSupport.of(videos) : [],
        mediaControls.of(media),
        readOnly ? EditorState.readOnly.of(true) : [],
      ], { guided: guidedRef.current, snapshot, format: formatRef.current ?? "markdown" }),
      dispatchTransactions(transactions, target) {
        const blocked = transactions.map(historyConflict).find(Boolean);
        if (blocked) {
          setUndoNotice(`This edit overlaps newer file changes and can’t be ${blocked === "undo" ? "undone" : "redone"} safely.`);
          return;
        }
        target.update(transactions);
      },
    });
    view.current = editor;
    if (snapshot && snapshot.content !== emitted.current) {
      editor.dispatch(replaceDocument(editor.state, emitted.current));
    }
    const page = host.current!.closest<HTMLElement>(".document-scroll");
    const offDrop = support && page && !readOnly ? imageDropZone(editor, page) : () => undefined;
    const offBlankClick = page ? placeCaretFromBlankPage(editor, page) : () => undefined;
    return () => {
      offDrop();
      offBlankClick();
      flushAnchors(editor);
      editor.dispatch({ annotations: isolateHistory.of("full") });
      if (imageDocument) history?.rememberDocumentHistory(imageDocument, fileText(editor.state), editor.state, editor.state.facet(lineEndings));
      editor.destroy();
      view.current = undefined;
    };
  }, [imageDocument, readOnly, media, flushAnchors, styleNonce, diagrams, history, imageSupport, videos]);

  useImperativeHandle(viewRef, () => view.current!, [imageDocument, readOnly, media, styleNonce, diagrams, history, imageSupport, videos]);

  useEffect(() => {
    view.current?.dispatch({ effects: setDocumentFormat(format ?? "markdown") });
  }, [format]);

  const following = useLinkFollowing();
  useEffect(() => {
    view.current?.dispatch({ effects: setLinkSupport(following && {
      origin: following.origin,
      follow: (url, surface) => void following.follow(url, surface).catch((caught) => onErrorRef.current?.(errorMessage(caught))),
      mentionables: () => {
        const mentionable = following.mentionables();
        return { ...mentionable, documents: mentionable.documents.filter((document) => document.id !== imageDocument) };
      },
    }) });
  }, [following, imageDocument]);

  useLayoutEffect(() => {
    const editor = view.current;
    if (!editor || content === emitted.current) return;
    emitted.current = content;
    keepReadingPosition(editor, replaceDocument(editor.state, content));
  }, [content]);

  useEffect(() => {
    view.current?.dispatch({ effects: setWritingGuidance(guided) });
  }, [guided]);

  const variant = room < MARGIN_ROOM ? "quiet" : "margin";
  useLayoutEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const list = suggestions?.list ?? [];
    if (editor.state.field(threadState).anchors.some((anchor) => !list.some((thread) => thread.id === anchor.thread.id))) flushAnchors(editor);
    editor.dispatch({ effects: setThreads.of({
      threads: list, variant, contentHash: suggestions?.contentHash,
      getEditDisabledReason: suggestions?.getEditDisabledReason, readOnly: suggestions?.readOnly,
    }) });
  }, [suggestions?.list, suggestions?.contentHash, suggestions?.getEditDisabledReason, suggestions?.readOnly, variant,
    flushAnchors, readOnly, styleNonce, diagrams, history, imageSupport, videos]);
  useEffect(() => {
    view.current?.dispatch({ effects: setActiveThread.of(active) });
  }, [active]);
  useEffect(() => {
    const scroller = host.current?.closest(".document-scroll");
    const editor = host.current?.parentElement;
    if (!scroller || !editor) return;
    const measure = () => setRoom(scroller.getBoundingClientRect().right - editor.getBoundingClientRect().right);
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(editor);
    measure();
    return () => observer.disconnect();
  }, []);
  const threadReveal = suggestions?.reveal;
  useEffect(() => {
    const editor = view.current;
    const reveal = threadReveal;
    if (!editor || !reveal) return;
    const anchor = anchorOf(editor, reveal.id);
    if (!anchor || anchor.gone) return;
    const scroller = editor.dom.closest<HTMLElement>(".document-scroll");
    const coords = reveal.smooth ? editor.coordsAtPos(anchor.from) : null;
    if (reveal.smooth && scroller && coords) {
      const box = scroller.getBoundingClientRect();
      const target = scroller.scrollTop + (coords.top - box.top) - box.height * 0.32;
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      scroller.scrollTo({ top: Math.max(0, target), behavior: reduced ? "auto" : "smooth" });
      return;
    }
    editor.dispatch({ effects: EditorView.scrollIntoView(anchor.from, { y: "center" }) });
  }, [threadReveal]);

  const continueWriting = () => {
    const editor = view.current;
    if (!editor) return;
    const end = editor.state.doc.length;
    editor.focus();
    editor.dispatch({ selection: { anchor: end }, scrollIntoView: true });
  };

  const focused = useEffectEvent(() => {
    onFocused?.();
  });
  useEffect(() => {
    if (!autoFocus) return;
    continueWriting();
    focused();
  }, [autoFocus]);

  const editorOffsetOf = useEffectEvent((editor: EditorView, offset: number) => {
    const rawFrom = Math.max(0, Math.min(content.length, offset));
    return rawFrom - (editor.state.facet(lineEndings) === "crlf" ? content.slice(0, rawFrom).match(/\r\n/g)?.length ?? 0 : 0);
  });
  const passageRevealed = useEffectEvent((at: number) => onPassageRevealed?.(at));
  useEffect(() => {
    const editor = view.current;
    if (!editor || !revealPassage) return;
    const from = editorOffsetOf(editor, revealPassage.from);
    let closest: DocumentSearchRange | undefined;
    for (const match of findDocumentMatches(editor.state.doc.toString(), revealPassage.query, revealPassage)) {
      if (!closest || Math.abs(match.from - from) < Math.abs(closest.from - from)) closest = match;
      if (match.from >= from) break;
    }
    if (!closest) {
      passageRevealed(revealPassage.at);
      return;
    }
    const position = closest.from;
    editor.dispatch({ selection: { anchor: closest.from, head: closest.to }, userEvent: "select.search" });
    editor.focus();
    const frame = requestAnimationFrame(() => {
      editor.dispatch({ effects: EditorView.scrollIntoView(position, { y: "center" }) });
      passageRevealed(revealPassage.at);
    });
    return () => cancelAnimationFrame(frame);
  }, [revealPassage]);

  useEffect(() => {
    if (choosing && !detached.has(choosing)) setChoosing(undefined);
  }, [choosing, detached]);
  const reattachTo = async (id: string, target: ReattachTarget) => (await suggestionsRef.current?.onReattach?.(id, target)) ?? false;
  const reattach = suggestions?.onReattach ? {
    choosing,
    selection: choosing ? chosenText : undefined,
    start: (id: string) => {
      setChoosing(id);
      setSelected(id);
      const editor = view.current;
      setChosenText(editor ? editor.state.sliceDoc(editor.state.selection.main.from, editor.state.selection.main.to) : "");
      const proposal = suggestions.list.find((thread) => thread.id === id)?.proposedPassage;
      const found = editor && proposal?.status === "pending" ? recoverAnchor(editor.state.doc.toString(), { quote: proposal.quote }) : undefined;
      if (editor && found) editor.dispatch({ selection: { anchor: found.from, head: found.to }, effects: EditorView.scrollIntoView(found.from, { y: "center" }) });
    },
    cancel: () => setChoosing(undefined),
    confirm: async () => {
      const editor = view.current;
      if (!editor || !choosing) return false;
      const { from, to } = editor.state.selection.main;
      const moved = await reattachTo(choosing, { kind: "selection", content: editor.state.doc.toString(), from, to });
      if (moved) setChoosing(undefined);
      return moved;
    },
    answerProposal: (id: string, accept: boolean) => reattachTo(id, { kind: accept ? "proposal" : "decline" }),
  } : undefined;
  const closingThreads = useClosingThreads(imageDocument, suggestions?.list);
  const openThreads = suggestions?.list.filter((thread) => thread.status === "open" || closingThreads.has(thread.id)) ?? [];
  const creating = suggestions?.onCreate ? commentDraft : undefined;
  const startComment = () => {
    const editor = view.current;
    if (!editor || covered || creating || !suggestions?.onCreate) return false;
    // A shortcut can arrive before the measured selection button catches up.
    const { from, to, empty } = editor.state.selection.main;
    if (empty || (selection?.commented && selection.from === from && selection.to === to)) return false;
    const top = editor.lineBlockAt(from).top;
    commentDraftId.current += 1;
    const passage = { from, to, quote: editor.state.doc.sliceString(from, to) };
    const target: EditorDraftTarget = { kind: "comment", fileId: imageDocument ?? "", passage, contentHash: suggestions.contentHash };
    setCommentDraft({ id: commentDraftId.current, ...passage, top, target });
    return true;
  };
  const cancelComment = (refocus: boolean, keepDraft = false) => {
    if (!keepDraft && creating) {
      try {
        drafts.write(creating.target, "");
      } catch {
        onErrorRef.current?.("Couldn’t discard this draft.");
        return;
      }
      commentRefused.current = false;
    }
    commentDraftText.current = "";
    setCommentDraft(undefined);
    if (refocus) view.current?.focus();
  };
  useDismissOnOutsidePointer(composer, Boolean(creating) && !covered, () => cancelComment(false, Boolean(suggestions?.drafts) || commentRefused.current));
  return (
    <div className={`editor ${openThreads.length || creating ? `has-suggestions sg-${variant}` : ""}`} onKeyDown={(event) => {
      if (!event.defaultPrevented && !event.nativeEvent.isComposing && view.current?.hasFocus &&
        isAddCommentShortcut(event) && startComment()) event.preventDefault();
    }}>
      <div ref={host} />
      {!covered && !choosing && suggestions?.onCreate && selection?.button !== undefined && !selection.commented && !creating && (
        <SelectionCommentButton top={selection.button} onComment={startComment} />
      )}
      {creating && (
        <div className={`sg-layer is-${variant} is-creating`} hidden={covered}>
          <div ref={composer} className={`sg-note sg-thread is-selected ${variant === "quiet" ? "is-popover" : ""}`} style={{ top: creating.top }} role="dialog" aria-label="New comment"
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.nativeEvent.isComposing || event.defaultPrevented) return;
              event.preventDefault();
              cancelComment(true, Boolean(suggestions?.drafts));
            }}>
            <ReplyBox key={creating.id} onDraftChange={text => { commentDraftText.current = text; }} drafts={drafts} target={creating.target}
              label="Comment on this passage" placeholder={COMMENT_PLACEHOLDER} autoFocus onReply={async (text, mentions) => {
              const content = view.current?.state.doc.toString();
              const drafted = latestCommentDraft.current;
              if (content === undefined || !drafted || content.slice(drafted.from, drafted.to) !== drafted.quote) {
                commentRefused.current = true;
                onErrorRef.current?.(PASSAGE_CHANGED);
                return false;
              }
              const id = await suggestionsRef.current?.onCreate?.({ from: drafted.from, to: drafted.to, content }, text, mentions);
              if (latestCommentDraft.current?.id !== creating.id) return Boolean(id);
              commentRefused.current = !id;
              if (!id) return false;
              setSelected(id);
              setSelection((current) => current && { ...current, commented: true });
              setCommentDraft(undefined);
              return true;
            }} />
            <CommandButton variant="icon" className="sg-cancel" aria-label="Cancel comment" title={suggestions?.drafts ? "Discard comment" : "Cancel (Esc)"} onClick={() => cancelComment(true)}>
              <Icon name="close" />
            </CommandButton>
          </div>
        </div>
      )}
      {expandedImage && <ImageViewer image={expandedImage} onClose={() => setExpandedImage(undefined)} />}
      {undoNotice && <p className="editor-notice" role="status">{undoNotice}</p>}
      {suggestions && openThreads.length > 0 && (
        <ThreadNotes
          list={openThreads}
          closing={closingThreads}
          tops={tops}
          detached={detached}
          edits={edits}
          drafts={drafts}
          variant={variant}
          active={active}
          setHovered={setHovered}
          selected={selected}
          setSelected={setSelected}
          documentId={imageDocument ?? ""}
          reveal={suggestions?.reveal}
          handlers={{
            onReply: suggestions?.onReply && ((id, text, mentions) => suggestionsRef.current?.onReply?.(id, text, mentions) ?? Promise.resolve(false)),
            onOpen: (id) => suggestionsRef.current?.onOpen?.(id),
            onAccept: accept,
            onReject: reject,
            onFeedback: suggestions?.onFeedback && ((id, targetMessageId, unhelpful) => suggestionsRef.current?.onFeedback?.(id, targetMessageId, unhelpful)),
            onComplete: (id) => suggestionsRef.current?.onComplete(id),
            onRetry: suggestions?.onRetry && ((id) => suggestionsRef.current?.onRetry?.(id) ?? Promise.resolve(false)),
            reattach,
            readOnly: suggestions?.readOnly,
          }}
        />
      )}
      <div
        className="document-tail"
        aria-hidden
        onMouseDown={(event) => {
          event.preventDefault();
          continueWriting();
        }}
      />
    </div>
  );
}
