import { useId, useLayoutEffect, useState, type RefObject } from "react";

// Existing single-host labels target chat-composer-input. Reserve it for the
// first unconfigured composer, even when separate React roots mount together.
const legacyOwners = new WeakSet<Document>();

export function useComposerIdPrefix(input: RefObject<HTMLTextAreaElement | null>, prefix?: string): string {
  const unique = useId();
  const [legacy, setLegacy] = useState(false);
  useLayoutEffect(() => {
    const field = input.current;
    if (!field || prefix) return;
    const doc = field.ownerDocument;
    const existing = doc.getElementById("chat-composer-input");
    const available = !legacyOwners.has(doc) && (!existing || existing === field);
    setLegacy(available);
    if (!available) return;
    legacyOwners.add(doc);
    return () => { legacyOwners.delete(doc); };
  }, [input, prefix]);
  return prefix || (legacy ? "chat" : `chat-${unique}`);
}
