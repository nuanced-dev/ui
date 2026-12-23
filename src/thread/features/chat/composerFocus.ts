import { useEffect, useRef, type RefObject } from "react";

const FOCUS_HOLDERS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
const TYPING_ROLES = new Set(["textbox", "searchbox", "combobox", "spinbutton"]);

function isOpenHolder(holder: Element | null): boolean {
  return holder !== null && holder.getAttribute("data-state") !== "closed";
}

type FocusMoment = "opened" | "usable" | "returned" | "returned-to-keyboard-focus";

export function useComposerDefaultFocus(
  composerRef: RefObject<HTMLTextAreaElement | null>,
  conversationKey: string | undefined,
  canType: boolean
): void {
  const openedKeyRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!conversationKey) {
      openedKeyRef.current = undefined;
      return;
    }
    const opened = openedKeyRef.current !== conversationKey;
    openedKeyRef.current = conversationKey;
    if (canType) {
      focusComposerByDefault(composerRef.current, opened ? "opened" : "usable");
    }
  }, [composerRef, conversationKey, canType]);

  useEffect(() => {
    if (!conversationKey || !canType) return;
    let away = false;
    let reachedByKeyboard = document.activeElement?.matches(":focus-visible") ?? false;
    const onFocusIn = (event: FocusEvent): void => {
      if (away) return;
      reachedByKeyboard = event.target instanceof Element && event.target.matches(":focus-visible");
    };
    const onBlur = (): void => {
      away = !document.hasFocus();
    };
    const onFocus = (): void => {
      if (!away) return;
      focusComposerByDefault(composerRef.current, reachedByKeyboard ? "returned-to-keyboard-focus" : "returned");
      window.setTimeout(() => {
        away = false;
      });
    };
    document.addEventListener("focusin", onFocusIn, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("focusin", onFocusIn, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, [composerRef, conversationKey, canType]);
}

function focusComposerByDefault(composer: HTMLTextAreaElement | null, moment: FocusMoment): void {
  if (!composer || composer.disabled) return;
  const active = document.activeElement;
  if (active === composer) return;
  if (active instanceof HTMLElement && active !== document.body) {
    const activePane = active.closest(".pane-chat");
    if (activePane && !activePane.contains(composer)) return;
    if (moment === "opened" && active.closest(".active-work")) return;
    if (moment === "usable" || moment === "returned-to-keyboard-focus") return;
    if (isTypingTarget(active) || active.tagName === "IFRAME") return;
    if (isOpenHolder(active.closest(FOCUS_HOLDERS))) return;
  }
  const selection = document.getSelection();
  if (selection && !selection.isCollapsed) return;
  composer.focus({ preventScroll: true });
}

function isTypingTarget(element: HTMLElement): boolean {
  const tagName = element.tagName.toLowerCase();
  return (
    tagName === "input" ||
    tagName === "textarea" ||
    tagName === "select" ||
    element.isContentEditable ||
    TYPING_ROLES.has(element.getAttribute("role") ?? "")
  );
}
