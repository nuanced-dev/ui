import { CommandButton } from "../detent/ui/CommandButton.js";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { Icon } from "./icons.js";

type MenuItem = { key?: string; label: string; hint?: string; depth?: number; folder?: boolean; checked?: boolean; disabled?: boolean; run: () => void };

export function RowMenu({
  x,
  y,
  trigger,
  label,
  align = "start",
  className,
  onClose,
  children,
}: {
  x: number;
  y: number;
  trigger?: HTMLElement;
  label: string;
  align?: "start" | "end";
  className?: string;
  onClose: (refocus: boolean) => void;
  children: (item: (entry: MenuItem) => ReactElement) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left?: number; right?: number; top: number }>(() => (align === "end" ? { right: Math.max(8, window.innerWidth - x), top: y } : { left: x, top: y }));
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
    setPlace(align === "end" ? { right: Math.max(8, Math.min(window.innerWidth - x, window.innerWidth - rect.width - 8)), top } : { left: Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)), top });
    (element.querySelector<HTMLElement>('[aria-checked="true"]:not(:disabled)') ?? element.querySelector<HTMLElement>("[role^=menuitem]:not(:disabled)"))?.focus();
  }, [x, y, align]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!box.current?.contains(target) && !trigger?.contains(target)) onClose(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [onClose, trigger]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(box.current?.querySelectorAll<HTMLElement>("[role^=menuitem]:not(:disabled)") ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => items[(index + items.length) % items.length]?.focus();
    if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(items.length - 1);
    else if (event.key === "Escape") onClose(true);
    else if (event.key === "Tab") return onClose(false);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const item = ({ key, label: text, hint, depth = 0, folder, checked, disabled, run }: MenuItem) => (
    <CommandButton variant="embedded"
      key={key ?? text}
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      disabled={disabled}
      className="docs-menu-item"
      style={{ "--depth": depth } as CSSProperties}
      onClick={() => {
        onClose(true);
        run();
      }}
    >
      <span className="docs-menu-check">{checked && <Icon name="check" />}</span>
      {folder && <Icon name="folder" />}
      <span className="docs-menu-text" title={text}>
        {text}
        {hint && <small>{hint}</small>}
      </span>
    </CommandButton>
  );
  return (
    <div ref={box} className={className ? `docs-menu ${className}` : "docs-menu"} role="menu" aria-label={label} style={place} onKeyDown={onKeyDown}>
      {children(item)}
    </div>
  );
}
