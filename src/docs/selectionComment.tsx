import { CommandButton } from "../detent/ui/CommandButton.js";
import type { EditorView } from "@codemirror/view";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Icon } from "./icons.js";

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const BUTTON_SIZE = 28;
const PINNED_INSET = 12;
export const ADD_COMMENT_SHORTCUT = mac ? "⌥⌘M" : "Ctrl+Alt+M";

export function isAddCommentShortcut(event: { altKey: boolean; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; code: string }): boolean {
  if (!event.altKey || event.shiftKey || !(mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)) return false;
  return event.code === "KeyM";
}

export function measureSelectionButton(editor: EditorView, frame: HTMLElement, head: number, towardStart: boolean, place: (top: number) => void): void {
  editor.requestMeasure({
    key: frame,
    read: () => {
      const frameTop = frame.getBoundingClientRect().top;
      const line = editor.coordsAtPos(head, towardStart ? -1 : 1);
      if (line) return (line.top + line.bottom) / 2 - frameTop;
      const block = editor.lineBlockAt(head);
      return editor.documentTop + (block.top + block.bottom) / 2 - frameTop;
    },
    write: (middle) => {
      if (middle !== undefined) place(Math.max(0, Math.round(middle - BUTTON_SIZE / 2)));
    },
  });
}

function visibleArea(frame: HTMLElement): { top: number; bottom: number } | undefined {
  const scroller = frame.closest<HTMLElement>(".document-scroll");
  if (!scroller) return undefined;
  const area = frame.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  return { top: Math.max(view.top, area.top) - area.top, bottom: Math.min(view.bottom, area.bottom) - area.top };
}

function useVisiblePlacement(button: RefObject<HTMLButtonElement | null>, top: number): number {
  const [placed, setPlaced] = useState(top);
  useLayoutEffect(() => {
    const frame = button.current?.offsetParent;
    if (!(frame instanceof HTMLElement)) return setPlaced(top);
    const scroller = frame.closest<HTMLElement>(".document-scroll");
    const place = () => {
      const visible = visibleArea(frame);
      const endVisible = !visible || (top >= visible.top && top + BUTTON_SIZE <= visible.bottom);
      setPlaced(endVisible ? top : Math.max(visible.top, visible.bottom - BUTTON_SIZE - PINNED_INSET));
    };
    place();
    if (!scroller) return;
    const resize = new ResizeObserver(place);
    resize.observe(scroller);
    resize.observe(frame);
    scroller.addEventListener("scroll", place, { passive: true });
    return () => {
      resize.disconnect();
      scroller.removeEventListener("scroll", place);
    };
  }, [button, top]);
  return placed;
}

export function SelectionCommentButton({ top, onComment }: { top: number; onComment: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const placed = useVisiblePlacement(button, top);
  return (
    <CommandButton variant="embedded"
      ref={button}
      className={`selection-comment${placed === top ? "" : " is-pinned"}`}
      style={{ top: placed }}
      aria-label="Add comment"
      aria-keyshortcuts={mac ? "Alt+Meta+M" : "Control+Alt+M"}
      title={`Add comment (${ADD_COMMENT_SHORTCUT})`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onComment}
    >
      <Icon name="commentPlus" />
    </CommandButton>
  );
}

export function useDismissOnOutsidePointer(inside: RefObject<HTMLElement | null>, open: boolean, dismiss: () => void): void {
  const latest = useRef(dismiss);
  latest.current = dismiss;
  useEffect(() => {
    if (!open) return;
    const pointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && inside.current?.contains(event.target)) return;
      latest.current();
    };
    document.addEventListener("pointerdown", pointerDown, true);
    return () => document.removeEventListener("pointerdown", pointerDown, true);
  }, [open, inside]);
}
