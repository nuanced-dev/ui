import { useComposerOptions, type UiPreferences } from "../../host.js";
import { useThreadHost } from "../../host.js";
import { CommandButton } from "../../../detent/ui/CommandButton.js";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { AppSnapshot } from "../../shared/models.js";
import { livePaneTargetKeys, MAX_PREVIEW_FILES_PER_TARGET, paneTargetKey, parsePaneLink, resolveThreadLinkTarget, threadLinkTitle, type FilePreviewContent, type ThreadTitles, type PaneResult,
  type PaneTarget, type PreviewFile, type ResolvedPaneLink, type ResolvePaneLinkInput } from "../../shared/linkTargets.js";
import { isMacOSPlatform } from "../../app/platform.js";
import { openPreviewExternalLink } from "./openExternalLink.js";

export interface FilePreviewCardState {
  id: string;
  anchorId?: string;
  requested: string;
  key?: string;
  sourceFileId?: string;
  file?: PreviewFile;
  text?: string;
  mediaUrl?: string;
  loading: boolean;
  error?: string;
  requestId: number;
  mode: "preview" | "source";
  auto?: boolean;
  pending?: boolean;
}
export interface FilePreviewViewState {
  positionedKey?: string;
  revealedRequestId?: number;
  scrollTop: number;
  height?: number;
  evicted?: boolean;
}
export type LinkSource = Pick<ResolvePaneLinkInput, "source" | "sourceFileId"> & { document?: HTMLElement; anchorId?: string; auto?: { cardId: string } };

export interface FilePreviewSource {
  resolve(input: ResolvePaneLinkInput): Promise<PaneResult<ResolvedPaneLink>>;
  reload(input: { fileId: string }): Promise<PaneResult<FilePreviewContent>>;
  release(input: { fileId: string }): Promise<PaneResult<void>>;
  reveal?(input: { fileId: string }): Promise<PaneResult<void>>;
  openInBrowser?(input: { fileId: string }): Promise<PaneResult<void>>;
  location?: string;
}
const unavailable = async () => ({ ok: false as const, code: "open_failed" as const, message: "File previews are unavailable." });
const noPreviews: FilePreviewSource = { resolve: unavailable, reload: unavailable, release: unavailable };
const localSource = () => noPreviews;

const DISMISSED_STORAGE_KEY = "nuanced.filePreview.dismissed.v1";
const MAX_DISMISSED = 500;
const dismissalKey = (targetKey: string, key: string) => `${targetKey}\n${key}`;
function readDismissed(preferences?: UiPreferences): Set<string> {
  try {
    const stored: unknown = JSON.parse(preferences?.getItem(DISMISSED_STORAGE_KEY) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((item): item is string => typeof item === "string") : []);
  } catch { return new Set(); }
}

const failedOpen = "This file could not be opened. Try again.";

export interface FindState { cardId: string; token: number }

const PREVIEW_CARD = ".file-preview-card[data-card-id]";
const enclosingCard = (target: EventTarget | null) => target instanceof Element ? target.closest<HTMLElement>(PREVIEW_CARD) : null;

function findableCard(enclosing: HTMLElement | null, scope: string, ids: Set<string>): string | undefined {
  const cards = Array.from(document.querySelectorAll<HTMLElement>(PREVIEW_CARD))
    .filter((card) => card.dataset.findScope === scope && ids.has(card.dataset.cardId!) && card.getClientRects().length > 0
      && card.querySelector(".file-preview-markdown, .file-preview-source"));
  if (enclosing && enclosing.dataset.findScope !== scope) return undefined;
  if (enclosing && cards.includes(enclosing)) return enclosing.dataset.cardId;
  let best: HTMLElement | undefined;
  let bestVisible = 0;
  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    const visible = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);
    if (visible > bestVisible) {
      bestVisible = visible;
      best = card;
    }
  }
  return best?.dataset.cardId;
}

export function useLinks(options: {
  target?: PaneTarget;
  validTargets?: Set<string>;
  snapshot?: AppSnapshot;
  openThread?: (target: PaneTarget) => void | Promise<void>;
  sourceFor?: (target: PaneTarget) => FilePreviewSource;
}) {
  const host = useThreadHost();
  const workspaces = options.snapshot?.workspaces;
  const globalHomeThread = options.snapshot?.globalHomeThread;
  const validTargets = useMemo(() => options.validTargets ?? (workspaces ? livePaneTargetKeys({ workspaces, globalHomeThread }) : undefined),
    [options.validTargets, workspaces, globalHomeThread]);
  const current = useRef({ ...options, validTargets, sourceFor: options.sourceFor ?? localSource });
  current.current = { ...options, validTargets, sourceFor: options.sourceFor ?? localSource };
  const key = options.target ? paneTargetKey(options.target) : "";
  const [cardsByTarget, setCardsByTarget] = useState<Record<string, FilePreviewCardState[]>>({});
  const cardsRef = useRef(cardsByTarget);
  cardsRef.current = cardsByTarget;
  const [error, setError] = useState<string>();
  const nextId = useRef(0);
  const latestAnchor = useRef<string | undefined>(undefined);
  const views = useRef(new Map<string, FilePreviewViewState>());
  const onScreen = useRef(new Set<string>());
  const { preferences } = useComposerOptions();
  const [dismissed, setDismissed] = useState(() => readDismissed(preferences));
  const dismissedRef = useRef(dismissed);
  const covered = useRef(new Set<string>());

  const setDismissal = useCallback((targetKey: string, fileKey: string | undefined, value: boolean) => {
    if (!fileKey) return;
    const item = dismissalKey(targetKey, fileKey);
    if (dismissedRef.current.has(item) === value) return;
    const next = new Set(dismissedRef.current);
    next.delete(item);
    if (value) next.add(item);
    dismissedRef.current = next;
    setDismissed(next);
    try { preferences?.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(Array.from(next).slice(-MAX_DISMISSED))); }
    catch {}
  }, [preferences]);

  const heldFiles = useRef(new Map<string, PreviewFile>());
  useEffect(() => {
    const cards = Object.values(cardsByTarget).flat();
    const held = new Map(cards.flatMap((card) => card.file ? [[card.file.fileId, card.file] as const] : []));
    for (const [fileId, file] of heldFiles.current) {
      if (!held.has(fileId)) void current.current.sourceFor(file).release({ fileId }).catch(() => undefined);
    }
    heldFiles.current = held;
    const ids = new Set(cards.map((card) => card.id));
    for (const id of views.current.keys()) if (!ids.has(id) && !id.startsWith("auto:")) views.current.delete(id);
  }, [cardsByTarget]);

  useEffect(() => {
    if (!validTargets) return;
    setCardsByTarget((all) => Object.keys(all).some((item) => !validTargets.has(item))
      ? Object.fromEntries(Object.entries(all).filter(([item]) => validTargets.has(item))) : all);
  }, [validTargets]);

  const settle = useCallback((targetKey: string, cardId: string, requestId: number, change: Partial<FilePreviewCardState>) => {
    setCardsByTarget((all) => {
      const cards = all[targetKey];
      if (cards?.find((card) => card.id === cardId)?.requestId !== requestId) return all;
      const path = change.file?.path;
      const sameFile = (card: FilePreviewCardState) => card.id !== cardId && path !== undefined && card.file?.path === path;
      const cover = (card: FilePreviewCardState) => { if (card.key) covered.current.add(dismissalKey(targetKey, card.key)); };
      if (cards.some((card) => sameFile(card) && card.requestId > requestId)) {
        cover(cards.find((card) => card.id === cardId)!);
        return { ...all, [targetKey]: cards.filter((card) => card.id !== cardId) };
      }
      cards.filter(sameFile).forEach(cover);
      return { ...all, [targetKey]: cards
        .filter((card) => !sameFile(card))
        .map((card) => card.id === cardId ? { ...card, ...change, loading: false } : card) };
    });
  }, []);

  const openLink = useCallback(async (href: string, source: LinkSource = { source: "chat" }): Promise<void> => {
    const auto = source.auto;
    const report = (message: string) => { if (!auto) setError(message); };
    if (!auto) setError(undefined);
    const parsed = parsePaneLink(href);
    if (!parsed.ok) { report(parsed.message); return; }
    if (parsed.value.kind === "anchor") {
      if (!source.document || !scrollToHeading(source.document, parsed.value.heading)) report("This heading could not be found in the document.");
      return;
    }
    const { target, validTargets, sourceFor } = current.current;
    if (parsed.value.kind === "thread") {
      const { openThread, snapshot } = current.current;
      if (source.source !== "chat" || !openThread || auto) {
        report("Thread links open only from a conversation.");
        return;
      }
      const resolved = resolveThreadLinkTarget(snapshot, parsed.value.target);
      if (!resolved.ok) { setError(resolved.message); return; }
      if (target && paneTargetKey(target) === paneTargetKey(resolved.value)) return;
      try { await openThread(resolved.value); } catch { setError("This thread could not be opened. Try again."); }
      return;
    }
    if (parsed.value.kind === "web") {
      if (auto) return;
      const result = await openPreviewExternalLink(host, parsed.value.url);
      if (!result.ok) setError("Your default browser could not be opened.");
      return;
    }
    if (!options.sourceFor) { if (!auto) report("File previews are unavailable."); return; }
    if (!target) { report("Select a thread before opening a file link."); return; }
    const targetKey = paneTargetKey(target);
    if (validTargets && !validTargets.has(targetKey)) { report("This thread is no longer available. Select it again, then reopen the link."); return; }
    const fileKey = parsed.value.path;
    const existing = cardsRef.current[targetKey] ?? [];
    if (auto && existing.some((card) => card.id === auto.cardId || card.key === fileKey)) return;
    if (!auto) setDismissal(targetKey, fileKey, false);
    const requestId = ++nextId.current;
    const reopened = auto ? undefined : existing.find((card) => card.requested === href && card.sourceFileId === source.sourceFileId);
    const cardId = auto?.cardId ?? reopened?.id ?? `file-preview-${requestId}`;
    setCardsByTarget((all) => {
      const cards = all[targetKey] ?? [];
      const previous = cards.find((card) => card.id === cardId);
      const anchorId = source.anchorId ?? latestAnchor.current;
      const card: FilePreviewCardState = { mode: "source", ...previous, id: cardId, requested: href, key: fileKey, sourceFileId: source.sourceFileId,
        anchorId, loading: true, error: undefined, requestId, auto: Boolean(auto), pending: false };
      const next = previous && previous.anchorId === anchorId ? cards.map((item) => item.id === cardId ? card : item)
        : [...cards.filter((item) => item.id !== cardId), card];
      while (next.length > MAX_PREVIEW_FILES_PER_TARGET) {
        const others = next.filter((item) => item.id !== cardId);
        const offscreen = others.filter((item) => !onScreen.current.has(item.id));
        if (!offscreen.length && next.length <= MAX_PREVIEW_FILES_PER_TARGET * 2) break;
        const oldest = (offscreen.length ? offscreen : others).reduce((least, item) => item.requestId < least.requestId ? item : least);
        if (onScreen.current.has(oldest.id)) views.current.set(oldest.id, { scrollTop: 0, ...views.current.get(oldest.id), evicted: true });
        next.splice(next.indexOf(oldest), 1);
      }
      return { ...all, [targetKey]: next };
    });
    try {
      const result = await sourceFor(target).resolve({ ...target, href, source: source.source, sourceFileId: source.sourceFileId });
      const loaded = result.ok ? result.value.kind === "file" ? result.value.file : undefined : result.file;
      const cards = cardsRef.current[targetKey] ?? [];
      const superseded = !cards.some((card) => card.id === cardId && card.requestId === requestId) ||
        cards.some((card) => card.id !== cardId && card.file?.path === loaded?.path && card.requestId > requestId);
      if (loaded && superseded && !cards.some((card) => card.file?.fileId === loaded.fileId)) {
        void sourceFor(target).release({ fileId: loaded.fileId }).catch(() => undefined);
      }
      if (!result.ok) {
        settle(targetKey, cardId, requestId, { file: result.file, text: undefined, mediaUrl: undefined, error: result.message });
      } else if (result.value.kind === "file") {
        const { file, text, mediaUrl } = result.value;
        settle(targetKey, cardId, requestId, { file, text, mediaUrl, error: undefined,
          mode: file.format === "markdown" && !file.reference?.line ? "preview" : "source" });
      }
    } catch { settle(targetKey, cardId, requestId, { text: undefined, mediaUrl: undefined, error: failedOpen }); }
  }, [settle, setDismissal]);

  const reloadCard = useCallback(async (cardId: string) => {
    const card = cardsRef.current[key]?.find((item) => item.id === cardId);
    if (!card?.file) return;
    const { requestId } = card;
    setCardsByTarget((all) => ({ ...all, [key]: all[key]?.map((item) => item.id === cardId ? { ...item, loading: true, error: undefined } : item) ?? [] }));
    try {
      const result = await current.current.sourceFor(card.file).reload({ fileId: card.file.fileId });
      if (result.ok) settle(key, cardId, requestId, { file: result.value.file, text: result.value.text, mediaUrl: result.value.mediaUrl });
      else settle(key, cardId, requestId, { error: result.message, text: undefined, mediaUrl: undefined });
    } catch { settle(key, cardId, requestId, { text: undefined, mediaUrl: undefined, error: failedOpen }); }
  }, [key, settle]);

  const closeCard = useCallback((card: FilePreviewCardState) => {
    setDismissal(key, card.key, true);
    setCardsByTarget((all) => all[key] ? { ...all, [key]: all[key].filter((item) => item.id !== card.id) } : all);
  }, [key, setDismissal]);

  const openAuto = useCallback((card: FilePreviewCardState) => {
    void openLink(card.requested, { source: "chat", anchorId: card.anchorId, auto: { cardId: card.id } });
  }, [openLink]);

  const findScope = useId();
  const [find, setFind] = useState<FindState>();
  const openFind = useCallback((cardId: string) => setFind((previous) => ({ cardId, token: (previous?.token ?? 0) + 1 })), []);
  const closeFind = useCallback(() => setFind(undefined), []);
  const keyRef = useRef(key);
  keyRef.current = key;
  useEffect(() => setFind(undefined), [key]);
  const pointerCard = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const track = (event: PointerEvent) => { pointerCard.current = enclosingCard(event.target); };
    window.addEventListener("pointerdown", track, true);
    return () => window.removeEventListener("pointerdown", track, true);
  }, []);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.key.toLowerCase() !== "f" || event.altKey || event.shiftKey) return;
      const primary = isMacOSPlatform() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (!primary) return;
      const ids = new Set((cardsRef.current[keyRef.current] ?? []).map((card) => card.id));
      const remembered = pointerCard.current?.isConnected && pointerCard.current.getClientRects().length > 0 ? pointerCard.current : null;
      const cardId = findableCard(enclosingCard(event.target) ?? remembered, findScope, ids);
      if (!cardId) return;
      event.preventDefault();
      openFind(cardId);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [findScope, openFind]);

  const setOnScreen = useCallback((cardId: string, visible: boolean, left = !visible) => {
    if (visible) onScreen.current.add(cardId);
    else onScreen.current.delete(cardId);
    const view = views.current.get(cardId);
    if (left && view?.evicted) views.current.set(cardId, { ...view, evicted: false });
  }, []);

  const titles = useMemo(() => JSON.stringify((workspaces ?? []).map((workspace) => ({ id: workspace.id,
    threads: (workspace.threads ?? []).map((thread) => ({ id: thread.id, title: thread.title })) }))), [workspaces]);
  const threadTitle = useMemo(() => {
    const known: ThreadTitles = { workspaces: JSON.parse(titles) };
    return (link: PaneTarget) => threadLinkTitle(known, link);
  }, [titles]);

  const target = options.target;
  const links = useMemo(() => ({ target, key, openLink, error, setError, latestAnchor, threadTitle }),
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [key, openLink, error, threadTitle]);
  const cards = cardsByTarget[key];
  const suppressed = useMemo(() => {
    const prefix = `${key}\n`;
    return new Set([...dismissed, ...covered.current].filter((item) => item.startsWith(prefix)).map((item) => item.slice(prefix.length)));
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key, dismissed, cards]);
  const source = target ? current.current.sourceFor(target) : noPreviews;
  const previews = useMemo(() => ({ cards: cards ?? [], suppressed, source, reloadCard, closeCard, openAuto, setOnScreen, setError, views: views.current, findScope, find, openFind, closeFind }),
    [cards, suppressed, source, reloadCard, closeCard, openAuto, setOnScreen, findScope, find, openFind, closeFind]);
  return { links, previews };
}

type Links = ReturnType<typeof useLinks>;
const LinkContext = createContext<Links["links"] | undefined>(undefined);
const FilePreviewContext = createContext<Links["previews"] | undefined>(undefined);
export const useLinkContext = () => useContext(LinkContext);
export const useFilePreviews = () => useContext(FilePreviewContext);
export const LinkAnchorContext = createContext<string | undefined>(undefined);

export function LinkProvider({ value, children }: { value: Links; children: ReactNode }) {
  const { links } = value;
  return <LinkContext.Provider value={links}><FilePreviewContext.Provider value={value.previews}>
    {children}
    {links.error ? <div className="pane-link-notice" role="alert">
      <span>{links.error}</span><CommandButton variant="embedded" onClick={() => links.setError(undefined)} aria-label="Dismiss link error">Dismiss</CommandButton>
    </div> : null}
  </FilePreviewContext.Provider></LinkContext.Provider>;
}

export function scrollToHeading(container: HTMLElement, heading: string): boolean {
  const target = Array.from(container.querySelectorAll<HTMLElement>("[id]")).find((element) => element.id === heading);
  if (!target) return false;
  container.scrollTop += target.getBoundingClientRect().top - container.getBoundingClientRect().top;
  return true;
}
