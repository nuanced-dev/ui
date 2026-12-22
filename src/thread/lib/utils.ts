import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const DETENT_FONT_SIZES = ["caption", "footnote", "callout", "body", "headline", "title"];

const twMerge = extendTailwindMerge({
  extend: { theme: { text: DETENT_FONT_SIZES } }
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
