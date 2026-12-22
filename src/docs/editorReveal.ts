import { type EditorSelection, StateEffect, StateField } from "@codemirror/state";
import { searchPanelOpen } from "@codemirror/search";

interface Reveal {
  focused: boolean;
  pointer: boolean;
  composing: boolean;
  points: readonly number[];
}

export const setFocused = StateEffect.define<boolean>();
export const setPointer = StateEffect.define<boolean>();
export const setComposing = StateEffect.define<boolean>();

function selectionPoints(selection: EditorSelection): number[] {
  return selection.ranges.flatMap((range) => (range.empty ? [range.head] : [range.anchor, range.head]));
}

export const reveal = StateField.define<Reveal>({
  create: () => ({ focused: false, pointer: false, composing: false, points: [] }),
  update(value, tr) {
    let { focused, pointer, composing } = value;
    for (const effect of tr.effects) {
      if (effect.is(setFocused)) focused = effect.value;
      if (effect.is(setPointer)) pointer = effect.value;
      if (effect.is(setComposing)) composing = effect.value;
    }
    if (tr.isUserEvent("select.pointer")) pointer = true;
    else if (pointer && (tr.docChanged || tr.selection)) pointer = false;
    if (tr.isUserEvent("input.type.compose")) composing = true;
    else if (composing && ["input", "delete", "undo", "redo"].some((event) => tr.isUserEvent(event))) composing = false;
    if (!focused && !searchPanelOpen(tr.state)) return { focused, pointer, composing, points: [] };
    const points =
      pointer || composing ? (tr.docChanged ? value.points.map((point) => tr.changes.mapPos(point)) : value.points) : selectionPoints(tr.state.selection);
    if (focused === value.focused && pointer === value.pointer && composing === value.composing && points.length === value.points.length && points.every((point, index) => point === value.points[index])) {
      return value;
    }
    return { focused, pointer, composing, points };
  },
});
