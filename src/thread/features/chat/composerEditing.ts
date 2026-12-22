export function editComposerRange(textarea: HTMLTextAreaElement | null, start: number, end: number, replacement: string): boolean {
  const document = textarea?.ownerDocument;
  if (!textarea || document?.activeElement !== textarea || typeof document.execCommand !== "function") return false;
  textarea.setSelectionRange(start, end);
  return document.execCommand(replacement ? "insertText" : "delete", false, replacement);
}
