import type { ComposerDraft, ComposerDraftStore } from "../thread/features/chat/composerDraft.js";

export function createDraftStore(storage?: Pick<Storage, "getItem" | "setItem">, keyName = "nuanced:home-drafts"): ComposerDraftStore {
  const held = new Map<string, ComposerDraft>();
  let texts: Map<string, string> | undefined;

  function savedTexts(): Map<string, string> {
    if (texts) return texts;
    try {
      const parsed: unknown = JSON.parse(storage?.getItem(keyName) ?? "{}");
      texts = parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? new Map(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
        : new Map();
    } catch {
      texts = new Map();
    }
    return texts;
  }

  return {
    read(key) {
      const draft = held.get(key);
      if (draft) return draft;
      const text = savedTexts().get(key);
      if (!text) return undefined;
      const restored = { text, images: [], files: [] };
      held.set(key, restored);
      return restored;
    },
    write(key, draft) {
      if (draft.text || draft.images.length || draft.files.length) held.set(key, draft);
      else held.delete(key);
      const saved = savedTexts();
      if (saved.get(key) === (draft.text || undefined)) return;
      if (draft.text) saved.set(key, draft.text);
      else saved.delete(key);
      try {
        storage?.setItem(keyName, JSON.stringify(Object.fromEntries(saved)));
      } catch {
        return;
      }
    },
  };
}
