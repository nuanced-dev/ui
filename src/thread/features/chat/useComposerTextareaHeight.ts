import { useComposerOptions, type UiPreferences } from "../../host.js";
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

const COMPOSER_TEXTAREA_HEIGHT_STORAGE_KEY = "nuanced.composer.textareaHeight";
export const COMPOSER_TEXTAREA_MIN_HEIGHT = 90;

export function composerTextareaMaxHeight(viewportHeight: number): number {
  return Math.max(COMPOSER_TEXTAREA_MIN_HEIGHT, Math.round(viewportHeight * 0.6));
}

function clampComposerTextareaHeight(height: number, viewportHeight: number): number {
  return Math.min(
    composerTextareaMaxHeight(viewportHeight),
    Math.max(COMPOSER_TEXTAREA_MIN_HEIGHT, Math.round(height))
  );
}

function readStoredComposerTextareaHeight(preferences?: UiPreferences): number | null {
  try {
    const raw = preferences?.getItem(COMPOSER_TEXTAREA_HEIGHT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? clampComposerTextareaHeight(parsed, window.innerHeight) : null;
  } catch {
    return null;
  }
}

export function useComposerTextareaHeight(composerTextareaRef: RefObject<HTMLTextAreaElement | null>) {
  const { preferences } = useComposerOptions();
  const [composerTextareaHeight, setComposerTextareaHeight] = useState<number | null>(
    () => readStoredComposerTextareaHeight(preferences)
  );
  const [isComposerResizing, setIsComposerResizing] = useState(false);
  const composerResizeSessionRef = useRef<{ startY: number; startHeight: number; maxHeight: number } | null>(null);

  const onComposerResizeStart = useCallback((event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) {
      return;
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}
    const viewportHeight = window.innerHeight;
    const startHeight =
      composerTextareaRef.current?.getBoundingClientRect().height ??
      composerTextareaHeight ??
      COMPOSER_TEXTAREA_MIN_HEIGHT;
    composerResizeSessionRef.current = {
      startY: event.clientY,
      startHeight: clampComposerTextareaHeight(startHeight, viewportHeight),
      maxHeight: composerTextareaMaxHeight(viewportHeight)
    };
    setIsComposerResizing(true);
    event.preventDefault();
  }, [composerTextareaHeight, composerTextareaRef]);

  const resetComposerTextareaHeight = useCallback((): void => {
    setComposerTextareaHeight(null);
    try {
      preferences?.removeItem(COMPOSER_TEXTAREA_HEIGHT_STORAGE_KEY);
    } catch {}
  }, [preferences]);

  useEffect(() => {
    if (!isComposerResizing) {
      return;
    }

    const onPointerMove = (event: PointerEvent): void => {
      const session = composerResizeSessionRef.current;
      if (!session) {
        return;
      }
      const delta = session.startY - event.clientY;
      setComposerTextareaHeight(
        Math.min(session.maxHeight, Math.max(COMPOSER_TEXTAREA_MIN_HEIGHT, Math.round(session.startHeight + delta)))
      );
      event.preventDefault();
    };

    const onPointerUp = (): void => {
      composerResizeSessionRef.current = null;
      setIsComposerResizing(false);
    };

    document.addEventListener("pointermove", onPointerMove);
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("pointercancel", onPointerUp);
    document.body.classList.add("composer-height-resizing");

    return () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("pointercancel", onPointerUp);
      document.body.classList.remove("composer-height-resizing");
    };
  }, [isComposerResizing]);

  useEffect(() => {
    const reclampToViewport = (): void => {
      setComposerTextareaHeight((current) =>
        current === null ? current : clampComposerTextareaHeight(current, window.innerHeight)
      );
    };

    window.addEventListener("resize", reclampToViewport);
    return () => {
      window.removeEventListener("resize", reclampToViewport);
    };
  }, []);

  useEffect(() => {
    if (composerTextareaHeight === null) {
      return;
    }
    try {
      preferences?.setItem(COMPOSER_TEXTAREA_HEIGHT_STORAGE_KEY, String(composerTextareaHeight));
    } catch {}
  }, [composerTextareaHeight, preferences]);

  return {
    composerTextareaHeight,
    setComposerTextareaHeight,
    isComposerResizing,
    onComposerResizeStart,
    resetComposerTextareaHeight
  };
}
