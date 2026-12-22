import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

const SCROLL_TO_BOTTOM_VISIBILITY_THRESHOLD = 80;
const SCROLLABLE_EPSILON = 1;
const ANCHOR_ID_ATTRIBUTE = "data-anchor-id";
const ANCHOR_MEMBERS_ATTRIBUTE = "data-anchor-members";

type ReadingPosition = {
  anchorId: string;
  offset: number;
};

function captureReadingPosition(log: HTMLElement): ReadingPosition | undefined {
  const column = log.firstElementChild;
  if (!column) return undefined;
  const { top: viewportTop, bottom: viewportBottom } = log.getBoundingClientRect();
  const children = column.children;
  let low = 0;
  let high = children.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (children[middle].getBoundingClientRect().bottom > viewportTop) high = middle;
    else low = middle + 1;
  }
  let straddling: ReadingPosition | undefined;
  for (let index = low; index < children.length; index++) {
    const anchorId = children[index].getAttribute(ANCHOR_ID_ATTRIBUTE);
    if (!anchorId) continue;
    const top = children[index].getBoundingClientRect().top;
    if (top >= viewportTop && top < viewportBottom) return { anchorId, offset: top - viewportTop };
    if (top >= viewportBottom) break;
    straddling ??= { anchorId, offset: top - viewportTop };
  }
  return straddling;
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
  isLogMounted: boolean
) {
  const [readingPositions] = useState(() => new Map<string, ReadingPosition>());
  const isNearBottomRef = useRef(true);
  const programmaticScrollTopRef = useRef<number | undefined>(undefined);
  const pendingRestoreRef = useRef<ReadingPosition | undefined>(undefined);
  const conversationKeyRef = useRef(conversationKey);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const syncScrollToBottomVisibility = useCallback(() => {
    const el = chatLogRef.current;
    if (!el) return;
    const overflow = el.scrollHeight - el.clientHeight;
    const isScrollable = overflow > SCROLLABLE_EPSILON;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = !isScrollable || distanceFromBottom < SCROLL_TO_BOTTOM_VISIBILITY_THRESHOLD;
    isNearBottomRef.current = nearBottom;
    setShowScrollToBottom(isScrollable && !nearBottom);
  }, [chatLogRef]);

  const setScrollTop = useCallback((el: HTMLDivElement, top: number) => {
    const prev = el.scrollTop;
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
    if (!applyPendingRestore(el) && isNearBottomRef.current) {
      autoScrollToBottom(el);
    }
    syncScrollToBottomVisibility();
    if (pendingRestoreRef.current) {
      isNearBottomRef.current = false;
    }
  }, [applyPendingRestore, autoScrollToBottom, syncScrollToBottomVisibility]);

  const rememberReadingPosition = useCallback((el: HTMLDivElement) => {
    const key = conversationKeyRef.current;
    const position = isNearBottomRef.current ? undefined : captureReadingPosition(el);
    if (position) {
      readingPositions.set(key, position);
    } else {
      readingPositions.delete(key);
    }
  }, [readingPositions]);

  const handleChatScroll = useCallback(() => {
    const el = chatLogRef.current;
    if (!el) return;
    if (programmaticScrollTopRef.current !== undefined && el.scrollTop === programmaticScrollTopRef.current) {
      programmaticScrollTopRef.current = undefined;
      return;
    }
    programmaticScrollTopRef.current = undefined;
    if (pendingRestoreRef.current) return;
    syncScrollToBottomVisibility();
    rememberReadingPosition(el);
  }, [chatLogRef, rememberReadingPosition, syncScrollToBottomVisibility]);

  const releasePendingRestore = useCallback(() => {
    if (!pendingRestoreRef.current) return;
    pendingRestoreRef.current = undefined;
    syncScrollToBottomVisibility();
  }, [syncScrollToBottomVisibility]);

  const scrollToBottom = useCallback(() => {
    releasePendingRestore();
    const el = chatLogRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [chatLogRef, releasePendingRestore]);

  const followLatest = useCallback(() => {
    pendingRestoreRef.current = undefined;
    readingPositions.delete(conversationKeyRef.current);
    isNearBottomRef.current = true;
    setShowScrollToBottom(false);
    const el = chatLogRef.current;
    if (el) autoScrollToBottom(el);
  }, [autoScrollToBottom, chatLogRef, readingPositions]);

  const followIfNearBottom = useCallback(() => {
    const el = chatLogRef.current;
    if (el) followContent(el);
  }, [chatLogRef, followContent]);

  const revealEarlierMessages = useCallback((reveal: () => void) => {
    const el = chatLogRef.current;
    const position = el && !pendingRestoreRef.current && !isNearBottomRef.current ? captureReadingPosition(el) : undefined;
    reveal();
    if (!el) return;
    if (position) scrollToReadingPosition(el, position);
    followContent(el);
  }, [chatLogRef, followContent, scrollToReadingPosition]);

  useLayoutEffect(() => {
    conversationKeyRef.current = conversationKey;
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
      if (!pendingRestoreRef.current) rememberReadingPosition(el);
    });
    if (column) resizeObserver?.observe(column);
    const userScrollIntents = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    for (const type of userScrollIntents) el.addEventListener(type, releasePendingRestore, { passive: true });
    return () => {
      observer.disconnect();
      resizeObserver?.disconnect();
      for (const type of userScrollIntents) el.removeEventListener(type, releasePendingRestore);
      if (frame !== undefined) window.cancelAnimationFrame(frame);
    };
  }, [chatLogRef, followContent, isLogMounted, releasePendingRestore, rememberReadingPosition]);

  return {
    hasReadingPosition: readingPositions.has(conversationKey),
    showScrollToBottom, handleChatScroll, scrollToBottom, followLatest, followIfNearBottom, revealEarlierMessages
  };
}
