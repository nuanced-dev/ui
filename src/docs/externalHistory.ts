import { invertedEffects } from "@codemirror/commands";
import { StateEffect, StateField, type Extension, type Transaction } from "@codemirror/state";

interface ProtectedRange { from: number; to: number; generation: number }
export interface ExternalHistory { generation: number; ranges: ProtectedRange[] }

const historyGeneration = StateEffect.define<number>();

export const externalHistory = StateField.define<ExternalHistory>({
  create: () => ({ generation: 0, ranges: [] }),
  update(value, tr) {
    if (!tr.docChanged) return value;
    const ranges = value.ranges.map(range => ({
      from: tr.changes.mapPos(range.from, -1),
      to: tr.changes.mapPos(range.to, 1),
      generation: range.generation,
    }));
    let generation = value.generation;
    if (tr.isUserEvent("external")) {
      generation++;
      tr.changes.iterChangedRanges((_from, _to, from, to) => ranges.push({ from, to, generation }));
    }
    if (ranges.length > 128) return { generation, ranges: [ranges.reduce((all, range) => ({
      from: Math.min(all.from, range.from), to: Math.max(all.to, range.to), generation,
    }))] };
    return { generation, ranges };
  },
});

export const protectExternalHistory: Extension = [
  externalHistory,
  invertedEffects.of(tr => {
    const original = tr.effects.find(effect => effect.is(historyGeneration));
    return tr.docChanged && !tr.isUserEvent("external")
      ? [original ?? historyGeneration.of(tr.startState.field(externalHistory).generation)] : [];
  }),
];

export function historyConflict(tr: Transaction): "undo" | "redo" | undefined {
  const action = tr.isUserEvent("undo") ? "undo" : tr.isUserEvent("redo") ? "redo" : undefined;
  if (!action || !tr.docChanged) return undefined;
  const original = tr.effects.find(effect => effect.is(historyGeneration));
  if (!original) return undefined;
  const protectedRanges = tr.startState.field(externalHistory).ranges.filter(range => range.generation > original.value);
  let conflict = false;
  tr.changes.iterChangedRanges((from, to) => {
    if (protectedRanges.some(range => from === to || range.from === range.to
      ? from <= range.to && to >= range.from
      : from < range.to && to > range.from)) conflict = true;
  });
  return conflict ? action : undefined;
}
