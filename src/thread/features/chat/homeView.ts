import { useImperativeHandle, useLayoutEffect, useRef, type Ref, type RefObject } from "react";

export type ComposerFocus = "input" | "group" | "control" | "outside";

export interface TranscriptPosition {
  readonly conversationKey: string;
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  readonly clientWidth: number;
  readonly atEnd: boolean;
  readonly anchor?: { readonly anchorId: string; readonly offset: number };
}

/** In-memory coordinates. The host's draft and transcript content stay out of the bookmark. */
export interface HomePosition {
  readonly conversationKey: string;
  readonly transcript?: TranscriptPosition;
  readonly selection: {
    readonly start: number;
    readonly end: number;
    readonly direction: "forward" | "backward" | "none";
    readonly scrollTop: number;
  };
}

export interface HomeView {
  readonly conversationKey: string;
  focusComposer(): boolean;
  capturePosition(): HomePosition | undefined;
  restorePosition(position: HomePosition): boolean;
  scrollToBottom(): void;
}

export interface HomeViewOptions {
  ref?: Ref<HomeView>;
  /** Keep the composer focused across send, input lock and Stop unless the user leaves. */
  preserveComposerFocus?: boolean;
  /** Follow the end or preserve the visible message through transcript reflow. */
  preserveTranscriptPosition?: boolean;
  onComposerFocusChange?(focus: ComposerFocus, conversationKey: string): void;
  onTranscriptScroll?(position: TranscriptPosition): void;
}

export function focusComposer(input: HTMLTextAreaElement | null, group: HTMLDivElement | null): boolean {
  if (!input?.isConnected) return false;
  const target = input.disabled ? group : input;
  if (!target?.isConnected) return false;
  target.focus({ preventScroll: true });
  return input.ownerDocument.activeElement === target;
}

export function useHomeView(
  ref: Ref<HomeView> | undefined,
  conversationKey: string,
  draft: string,
  input: RefObject<HTMLTextAreaElement | null>,
  group: RefObject<HTMLDivElement | null>,
  readTranscript: () => TranscriptPosition | undefined,
  restoreTranscript: (position: TranscriptPosition) => void,
  followLatest: () => void,
) {
  // Only restore selections captured for this exact draft, even after a same-length edit.
  const selections = useRef(new WeakSet<HomePosition>());
  useLayoutEffect(() => {
    selections.current = new WeakSet();
  }, [conversationKey, draft]);
  const active = useRef<string>(undefined);
  useLayoutEffect(() => {
    active.current = conversationKey;
    return () => { active.current = undefined; };
  }, [conversationKey]);
  useImperativeHandle(ref, () => {
    const focus = () => active.current === conversationKey && focusComposer(input.current, group.current);
    return {
      conversationKey,
      focusComposer: focus,
      capturePosition() {
        const field = input.current;
        if (active.current !== conversationKey || !field) return;
        const position: HomePosition = {
          conversationKey, transcript: readTranscript(),
          selection: {
            start: field.selectionStart, end: field.selectionEnd,
            direction: field.selectionDirection, scrollTop: field.scrollTop,
          },
        };
        selections.current.add(position);
        return position;
      },
      restorePosition(position) {
        if (position.conversationKey !== conversationKey || !focus()) return false;
        const field = input.current;
        if (field && selections.current.has(position)) {
          const { start, end, direction, scrollTop } = position.selection;
          field.setSelectionRange(start, end, direction);
          field.scrollTop = scrollTop;
        }
        if (position.transcript) restoreTranscript(position.transcript);
        return true;
      },
      scrollToBottom() {
        if (active.current === conversationKey) followLatest();
      },
    };
  }, [conversationKey, input, group, readTranscript, restoreTranscript, followLatest]);
}
