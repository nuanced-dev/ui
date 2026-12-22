import { useSyncExternalStore } from "react";

const MINUTE = 60_000;
const listeners = new Set<() => void>();
let clock = Date.now();
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!timer) {
    clock = Date.now();
    timer = setInterval(() => {
      clock = Date.now();
      for (const notify of listeners) notify();
    }, MINUTE);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size || !timer) return;
    clearInterval(timer);
    timer = undefined;
  };
}

function useMinuteClock(): number {
  return useSyncExternalStore(subscribe, () => clock);
}

export function timeAgo(at: number, current: number): string {
  const minutes = Math.floor((current - at) / MINUTE);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const then = new Date(at);
  return then.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(then.getFullYear() === new Date(current).getFullYear() ? {} : { year: "numeric" }) });
}

export function Timestamp({ at, prefix, className }: { at: string | undefined; prefix?: string; className?: string }) {
  const current = Math.max(useMinuteClock(), Date.now());
  const time = at ? Date.parse(at) : Number.NaN;
  if (!Number.isFinite(time)) return null;
  const exact = new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return (
    <time className={className} dateTime={new Date(time).toISOString()} title={prefix ? `${prefix} ${exact}` : exact}>
      {prefix ? `${prefix} ` : ""}{timeAgo(time, current)}
    </time>
  );
}
