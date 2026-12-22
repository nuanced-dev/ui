import { useCallback, useReducer, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { CodexImageInput } from "../../../models/codexImages.js";
import type { ComposerFileAttachment } from "./composerFiles.js";

export interface ComposerDraft {
  text: string;
  images: CodexImageInput[];
  files: ComposerFileAttachment[];
}

export interface ComposerDraftStore {
  read(key: string): ComposerDraft | undefined;
  write(key: string, draft: ComposerDraft): void;
}

export const EMPTY_COMPOSER_DRAFT: ComposerDraft = { text: "", images: [], files: [] };

export function isEmptyComposerDraft(draft: ComposerDraft): boolean {
  return !draft.text && draft.images.length === 0 && draft.files.length === 0;
}

function localComposerDraftStore(): ComposerDraftStore {
  const held = new Map<string, ComposerDraft>();
  return {
    read: key => held.get(key),
    write: (key, draft) => {
      if (isEmptyComposerDraft(draft)) held.delete(key);
      else held.set(key, draft);
    }
  };
}

const resolve = <T,>(action: SetStateAction<T>, current: T): T =>
  typeof action === "function" ? (action as (previous: T) => T)(current) : action;

export interface ComposerDraftState {
  key: string;
  draft: ComposerDraft;
  update: (key: string, change: (draft: ComposerDraft) => ComposerDraft) => void;
  setText: (value: string) => void;
  setImages: Dispatch<SetStateAction<CodexImageInput[]>>;
  setFiles: Dispatch<SetStateAction<ComposerFileAttachment[]>>;
}

export function useComposerDraft(key: string, shared?: ComposerDraftStore): ComposerDraftState {
  const [local] = useState(localComposerDraftStore);
  const store = shared ?? local;
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  const keyRef = useRef(key);
  keyRef.current = key;
  const storeRef = useRef(store);
  storeRef.current = store;

  const update = useCallback((target: string, change: (draft: ComposerDraft) => ComposerDraft): void => {
    const current = storeRef.current.read(target) ?? EMPTY_COMPOSER_DRAFT;
    const next = change(current);
    if (next === current) return;
    storeRef.current.write(target, next);
    if (target === keyRef.current) rerender();
  }, []);
  const setText = useCallback((value: string): void => {
    update(keyRef.current, (draft) => (draft.text === value ? draft : { ...draft, text: value }));
  }, [update]);
  const setImages = useCallback((action: SetStateAction<CodexImageInput[]>): void => {
    update(keyRef.current, (draft) => ({ ...draft, images: resolve(action, draft.images) }));
  }, [update]);
  const setFiles = useCallback((action: SetStateAction<ComposerFileAttachment[]>): void => {
    update(keyRef.current, (draft) => ({ ...draft, files: resolve(action, draft.files) }));
  }, [update]);

  return { key, draft: store.read(key) ?? EMPTY_COMPOSER_DRAFT, update, setText, setImages, setFiles };
}
