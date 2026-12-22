import type { KeyboardEvent } from "react";

export function keyboardResize(event: KeyboardEvent<HTMLElement>, options: {
  value: number;
  min: number;
  max: number;
  increaseKey: "ArrowRight" | "ArrowLeft" | "ArrowUp";
}): number | undefined {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const decreaseKey = options.increaseKey === "ArrowUp" ? "ArrowDown"
    : options.increaseKey === "ArrowRight" ? "ArrowLeft" : "ArrowRight";
  const step = event.shiftKey ? 40 : 10;
  let value: number;
  switch (event.key) {
    case "Home": value = options.min; break;
    case "End": value = options.max; break;
    case options.increaseKey: value = options.value + step; break;
    case decreaseKey: value = options.value - step; break;
    default: return;
  }
  event.preventDefault();
  event.stopPropagation();
  return Math.round(Math.max(options.min, Math.min(options.max, value)));
}
