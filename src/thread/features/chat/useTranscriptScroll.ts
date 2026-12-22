import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { HomeViewOptions, TranscriptPosition } from "./homeView.js";

const SCROLL_TO_BOTTOM_VISIBILITY_THRESHOLD = 80;
const SCROLLABLE_EPSILON = 1;
const ANCHOR_ID_ATTRIBUTE = "data-anchor-id";
const ANCHOR_MEMBERS_ATTRIBUTE = "data-anchor-members";

type ReadingPosition = {
  anchorId: string;
  offset: number;
};

function captureReadingPosition(log: HTMLElement, trackVisibleRow = false): ReadingPosition | undefined {
  const column = log.firstElementChild;
  if (!column) return undefined;
  const { top: viewportTop, bottom: viewportBottom } = log.getBoundingClientRect();
  const probe = trackVisibleRow ? viewportTop + Math.min(60, log.clientHeight / 2) : viewportTop;
  const children = column.children;
  let low = 0;
  let high = children.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (children[middle].getBoundingClientRect().bottom > probe) high = middle;
    else low = middle + 1;
  }
  let straddling: ReadingPosition | undefined;
  for (let index = low; index < children.length; index++) {
    const anchorId = children[index].getAttribute(ANCHOR_ID_ATTRIBUTE);
    if (!anchorId) continue;
    const top = children[index].getBoundingClientRect().top;
    if ((trackVisibleRow || top >= viewportTop) && top < viewportBottom) return { anchorId, offset: top - viewportTop };
    if (top >= viewportBottom) break;
    straddling ??= { anchorId, offset: top - viewportTop };
  }
  return straddling;
}

function measure(log: HTMLElement, conversationKey: string): TranscriptPosition {
  const { scrollTop, scrollHeight, clientHeight, clientWidth } = log;
  const atEnd = scrollHeight - clientHeight - scrollTop <= SCROLLABLE_EPSILON;
  return {
    conversationKey, scrollTop, scrollHeight, clientWidth, clientHeight, atEnd,
    anchor: atEnd || scrollTop <= 0 ? undefined : captureReadingPosition(log, true),
  };
}

function findAnchor(log: HTMLElement, position: ReadingPosition): Element | null | undefined {
  const anchors = Array.from(log.firstElementChild?.children ?? []).filter((child) => child.hasAttribute(ANCHOR_ID_ATTRIBUTE));
  if (anchors.length === 0) return undefined;
  return anchors.find((child) => child.getAttribute(ANCHOR_ID_ATTRIBUTE) === position.anchorId)
    ?? anchors.find((child) => child.getAttribute(ANCHOR_MEMBERS_ATTRIBUTE)?.split(" ").includes(position.anchorId))
    ?? null;
}

export function useTranscriptScroll(
  chatLogRef: RefObject<HTMLDivElement | null>,
  conversationKey: string,
  isLogMounted: boolean,
  options?: HomeViewOptions,
) {
  const preserve = Boolean(options?.preserveTranscriptPosition);
  const observeViewport = preserve || Boolean(options?.onTranscriptScroll);
  const onScroll = useRef(options?.onTranscriptScroll);
  const last = useRef<TranscriptPosition>(undefined);
  useLayoutEffect(() => { onScroll.current = options?.onTranscriptScroll; }, [options?.onTranscriptScroll]);
  const [readingPositions] = useState(() => new Map<string, ReadingPosition>());
  const isNearBottomRef = useRef(true);
  const jumping = useRef(false);
  const programmaticScrollTopRef = useRef<number | undefined>(undefined);
  const pendingRestoreRef = useRef<ReadingPosition | undefined>(undefined);
  const conversationKeyRef = useRef(conversationKey);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const readTranscript = useCallback(() => {
    const el = chatLogRef.current;
    if (el) return measure(el, conversationKeyRef.current);
  }, [chatLogRef]);

  const syncScrollToBottomVisibility = useCallback(() => {
    const el = chatLogRef.current;
    if (!el) return;
    const overflow = el.scrollHeight - el.clientHeight;
    const isScrollable = overflow > SCROLLABLE_EPSILON;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = !isScrollable || distanceFromBottom < SCROLL_TO_BOTTOM_VISIBILITY_THRESHOLD;
    isNearBottomRef.current = preserve ? distanceFromBottom <= SCROLLABLE_EPSILON : nearBottom;
    setShowScrollToBottom(isScrollable && !nearBottom);
    if (preserve || onScroll.current) {
      const next = measure(el, conversationKeyRef.current);
      if (next.atEnd) jumping.current = false;
      const prev = last.current;
      last.current = next;
      if (prev?.conversationKey !== next.conversationKey || prev.scrollTop !== next.scrollTop ||
          prev.scrollHeight !== next.scrollHeight || prev.clientHeight !== next.clientHeight ||
          prev.clientWidth !== next.clientWidth || prev.anchor?.anchorId !== next.anchor?.anchorId ||
          prev.anchor?.offset !== next.anchor?.offset) onScroll.current?.(next);
    }
  }, [chatLogRef, preserve]);

  const setScrollTop = useCallback((el: HTMLDivElement, top: number) => {
    const prev = el.scrollTop;
    if (Math.abs(prev - top) < 0.5) return;
    el.scrollTop = top;
    if (el.scrollTop !== prev) {
      programmaticScrollTopRef.current = el.scrollTop;
    }
  }, []);

  const autoScrollToBottom = useCallback((el: HTMLDivElement) => {
    setScrollTop(el, el.scrollHeight);
  }, [setScrollTop]);

  const scrollToReadingPosition = useCallback((el: HTMLDivElement, position: ReadingPosition): Element | null | undefined => {
    const anchor = findAnchor(el, position);
    if (anchor) {
      const offset = anchor.getBoundingClientRect().top - el.getBoundingClientRect().top;
      setScrollTop(el, el.scrollTop + offset - position.offset);
    }
    return anchor;
  }, [setScrollTop]);

  const applyPendingRestore = useCallback((el: HTMLDivElement): boolean => {
    const position = pendingRestoreRef.current;
    if (!position) return false;
    if (scrollToReadingPosition(el, position) === null) {
      pendingRestoreRef.current = undefined;
      readingPositions.delete(conversationKeyRef.current);
      isNearBottomRef.current = true;
      return false;
    }
    isNearBottomRef.current = false;
    return true;
  }, [readingPositions, scrollToReadingPosition]);

  const followContent = useCallback((el: HTMLDivElement) => {
    if (preserve && (!el.clientWidth || !el.clientHeight)) return;
    // A row finishing layout must not cancel a smooth keyboard jump mid-flight.
    if (!jumping.current && !applyPendingRestore(el)) {
      if (isNearBottomRef.current) autoScrollToBottom(el);
      else if (preserve) {
        const position = readingPositions.get(conversationKeyRef.current);
        if (position) scrollToReadingPosition(el, position);
      }
    }
    syncScrollToBottomVisibility();
    if (pendingRestoreRef.current) {
      isNearBottomRef.current = false;
    }
  }, [applyPendingRestore, autoScrollToBottom, preserve, readingPositions, scrollToReadingPosition, syncScrollToBottomVisibility]);

  const rememberReadingPosition = useCallback((el: HTMLDivElement) => {
    const key = conversationKeyRef.current;
    const position = isNearBottomRef.current ? undefined : captureReadingPosition(el, preserve);
    if (position) {
      readingPositions.set(key, position);
    } else {
      readingPositions.delete(key);
    }
  }, [preserve, readingPositions]);

  const handleChatScroll = useCallback(() => {
    const el = chatLogRef.current;
    if (!el) return;
    if (programmaticScrollTopRef.current !== undefined && el.scrollTop === programmaticScrollTopRef.current) {
      programmaticScrollTopRef.current = undefined;
      return;
    }
    programmaticScrollTopRef.current = undefined;
    if (pendingRestoreRef.current) return;
    // Browser anchoring can fire scroll before ResizeObserver reports the new viewport.
    const previous = last.current;
    if (preserve && previous && (previous.clientWidth !== el.clientWidth || previous.clientHeight !== el.clientHeight)) return;
    syncScrollToBottomVisibility();
    rememberReadingPosition(el);
  }, [chatLogRef, preserve, rememberReadingPosition, syncScrollToBottomVisibility]);

  const releasePendingRestore = useCallback(() => {
    jumping.current = false;
    if (!pendingRestoreRef.current) return;
    pendingRestoreRef.current = undefined;
    syncScrollToBottomVisibility();
  }, [syncScrollToBottomVisibility]);

  const followLatest = useCallback(() => {
    jumping.current = false;
    pendingRestoreRef.current = undefined;
    readingPositions.delete(conversationKeyRef.current);
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
    const el = chatLogRef.current;
    if (el) {
      autoScrollToBottom(el);
      syncScrollToBottomVisibility();
    }
  }, [autoScrollToBottom, chatLogRef, readingPositions, syncScrollToBottomVisibility]);

  const scrollToBottom = useCallback(() => {
    releasePendingRestore();
    const el = chatLogRef.current;
    if (!el) return;
    if (preserve) {
      if (!("onscrollend" in el) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return followLatest();
      jumping.current = true;
    }
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [chatLogRef, followLatest, preserve, releasePendingRestore]);

  const restoreTranscript = useCallback((position: TranscriptPosition) => {
    const el = chatLogRef.current;
    if (!el || position.conversationKey !== conversationKeyRef.current) return;
    if (position.atEnd) return followLatest();
    jumping.current = false;
    pendingRestoreRef.current = undefined;
    if (!position.anchor || !scrollToReadingPosition(el, position.anchor)) setScrollTop(el, position.scrollTop);
    syncScrollToBottomVisibility();
    rememberReadingPosition(el);
  }, [chatLogRef, followLatest, rememberReadingPosition, scrollToReadingPosition, setScrollTop, syncScrollToBottomVisibility]);

  const followIfNearBottom = useCallback(() => {
    const el = chatLogRef.current;
    if (el) followContent(el);
  }, [chatLogRef, followContent]);

  const revealEarlierMessages = useCallback((reveal: () => void) => {
    const el = chatLogRef.current;
    const position = el && !pendingRestoreRef.current && !isNearBottomRef.current ? captureReadingPosition(el, preserve) : undefined;
    reveal();
    if (!el) return;
    if (position) scrollToReadingPosition(el, position);
    followContent(el);
  }, [chatLogRef, followContent, preserve, scrollToReadingPosition]);

  useLayoutEffect(() => {
    conversationKeyRef.current = conversationKey;
    jumping.current = false;
    pendingRestoreRef.current = readingPositions.get(conversationKey);
    isNearBottomRef.current = !pendingRestoreRef.current;
    const el = chatLogRef.current;
    if (!el) return;
    programmaticScrollTopRef.current = undefined;
    followContent(el);
  }, [chatLogRef, conversationKey, followContent, isLogMounted, readingPositions]);

  useEffect(() => {
    const el = chatLogRef.current;
    if (!el) return;
    let frame: number | undefined;
    const observer = new MutationObserver(() => {
      if (frame !== undefined) return;
      frame = window.requestAnimationFrame(() => {
        frame = undefined;
        followContent(el);
      });
    });
    observer.observe(el, { childList: true, subtree: true, characterData: true });
    const column = el.firstElementChild;
    const resizeObserver = typeof ResizeObserver === "undefined" || !column ? undefined : new ResizeObserver(() => {
      followContent(el);
      if (!pendingRestoreRef.current && !preserve) rememberReadingPosition(el);
    });
    if (column) resizeObserver?.observe(column);
    if (observeViewport) resizeObserver?.observe(el);
    const finishJump = () => { if (jumping.current) followLatest(); };
    if (preserve) el.addEventListener("scrollend", finishJump);
    const userScrollIntents = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const type of userScrollIntents) el.addEventListener(type, releasePendingRestore, { passive: true });
    return () => {
      observer.disconnect();
      resizeObserver?.disconnect();
      el.removeEventListener("scrollend", finishJump);
      for (const type of userScrollIntents) el.removeEventListener(type, releasePendingRestore);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
    };
  }, [chatLogRef, followContent, followLatest, isLogMounted, observeViewport, preserve, releasePendingRestore, rememberReadingPosition]);

  return {
    hasReadingPosition: readingPositions.has(conversationKey),
    readTranscript, restoreTranscript,
    showScrollToBottom, handleChatScroll, scrollToBottom, followLatest, followIfNearBottom, revealEarlierMessages
  };
}
