import { useLayoutEffect, useRef } from "react";

export function useModal<T extends HTMLDialogElement>(onClose: () => void, ready = true) {
  const dialog = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element || !ready) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const cancel = (event: Event) => {
      event.preventDefault();
      close.current();
    };
    element.addEventListener("cancel", cancel);
    element.showModal();
    return () => {
      element.removeEventListener("cancel", cancel);
      element.close();
      if (opener?.isConnected) opener.focus();
    };
  }, [ready]);
  return dialog;
}
