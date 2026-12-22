import { StateEffect, StateField, type EditorState } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";

export type DraftPassage = { from: number; to: number; quote: string };

export const highlightCommentDraft = StateEffect.define<DraftPassage | null>();

const draftMark = Decoration.mark({ class: "sg-draft" });

export const commentDraftPassage = StateField.define<DraftPassage | null>({
  create: () => null,
  update(passage, transaction) {
    for (const effect of transaction.effects) if (effect.is(highlightCommentDraft)) return effect.value;
    if (!passage || !transaction.docChanged) return passage;
    const from = transaction.changes.mapPos(passage.from, 1);
    const to = Math.max(from, transaction.changes.mapPos(passage.to, -1));
    return from === passage.from && to === passage.to ? passage : { ...passage, from, to };
  },
  provide: (field) => EditorView.decorations.compute([field, "doc"], (state) => {
    const passage = state.field(field);
    return passage && draftPassageIntact(state, passage) ? Decoration.set(draftMark.range(passage.from, passage.to)) : Decoration.none;
  }),
});

function draftPassageIntact(state: EditorState, passage: DraftPassage): boolean {
  return passage.to > passage.from && state.sliceDoc(passage.from, passage.to) === passage.quote;
}
