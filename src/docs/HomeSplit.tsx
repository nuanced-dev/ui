import { CommandButton } from "../detent/ui/CommandButton.js";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons.js";

export function HomeDivider({ close, stackBelow = 790, initialShare = 44, onShareChange }: {
  close: () => void;
  stackBelow?: number | ((height: number) => number);
  initialShare?: number;
  onShareChange?: (percent: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [share, setShare] = useState(initialShare);
  const stacked = size.width < (typeof stackBelow === "function" ? stackBelow(size.height) : stackBelow);
  const extent = Math.max(1, stacked ? size.height : size.width);
  const min = Math.min(45, 100 * (stacked ? 280 : 340) / extent);
  const max = Math.max(48, 100 - 100 * (stacked ? 270 : 400) / extent);
  const value = Math.max(min, Math.min(max, share));
  const resize = (next: number) => {
    const bounded = Math.max(min, Math.min(max, next));
    onShareChange?.(bounded);
    setShare(bounded);
  };
  useLayoutEffect(() => {
    const parent = ref.current!.parentElement!;
    const measure = () => setSize({ width: parent.clientWidth, height: parent.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const parent = ref.current!.parentElement!;
    parent.classList.toggle("home-stacked", stacked);
    parent.style.setProperty("--home-share", value + "%");
    return () => {
      parent.classList.remove("home-stacked");
      parent.style.removeProperty("--home-share");
    };
  }, [stacked, value]);
  useLayoutEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || document.querySelector('dialog[open], [aria-modal=true], [role=menu], [role=dialog]:not([hidden]), .modal-backdrop')) return;
      close();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [close]);
  return <div ref={ref} className="home-divider" role="separator" aria-label="Resize Home" tabIndex={0}
    aria-orientation={stacked ? "horizontal" : "vertical"} aria-valuemin={Math.round(min)} aria-valuemax={Math.round(max)} aria-valuenow={Math.round(value)}
    onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
    onPointerMove={event => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const rect = event.currentTarget.parentElement!.getBoundingClientRect();
      resize(100 * (stacked ? event.clientY - rect.top : event.clientX - rect.left) / extent);
    }}
    onDoubleClick={() => resize(44)}
    onKeyDown={event => {
      const step = event.shiftKey ? 10 : 3;
      if (event.key === (stacked ? "ArrowUp" : "ArrowLeft")) resize(value - step);
      else if (event.key === (stacked ? "ArrowDown" : "ArrowRight")) resize(value + step);
      else if (event.key === "Home") resize(min);
      else if (event.key === "End") resize(max);
      else return;
      event.preventDefault();
    }}
  />;
}

export function BesideToolbar({ expanded = false, children, title, expand, close }: { expanded?: boolean; children?: ReactNode; title: string; expand: () => void; close: () => void }) {
  const label = expanded ? "Restore side pane" : "Open full document";
  return <header className="toolbar beside-toolbar">
    <div className="breadcrumbs"><Icon name="doc" /><span title={title}>{title}</span></div>
    <div className="toolbar-actions">
      {children}
      <CommandButton variant="icon" aria-label={label} title={label} onClick={expand}><Icon name={expanded ? "collapse" : "expand"} /></CommandButton>
      <CommandButton variant="icon" aria-label="Close document" title="Close document (Esc)" onClick={close}><Icon name="close" /></CommandButton>
    </div>
  </header>;
}
