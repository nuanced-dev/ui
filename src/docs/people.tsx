import { createContext, type CSSProperties, type ReactNode, useContext, useEffect, useState } from "react";
import type { Person } from "../shared/types.js";

export interface SharingPerson extends Person {
  avatarUrl?: string;
}

export interface People {
  me?: SharingPerson;
  presence: { people: Record<string, SharingPerson> };
}

const PeopleContext = createContext<People>({ presence: { people: {} } });
const failedSources = new Set<string>();

function avatarSource(url?: string) {
  if (!url) return;
  if (url.startsWith("blob:") || /^data:image\/(png|jpeg|webp);base64,/i.test(url)) return url;
}

export function initialOf(name: string): string {
  return (Array.from(name.trim().replace(/^@/, ""))[0] ?? "?").toUpperCase();
}

function hueOf(seed: string): number {
  let hash = 0;
  for (const character of seed) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return hash % 360;
}

export function Avatar({ person, size, label, className }: { person: Pick<SharingPerson, "id" | "name" | "avatarUrl">; size: number; label?: string; className?: string }) {
  const source = avatarSource(person.avatarUrl);
  const [broken, setBroken] = useState(() => !source || failedSources.has(source));
  useEffect(() => setBroken(!source || failedSources.has(source)), [source]);
  const style = { "--avatar-size": `${size}px`, "--avatar-hue": hueOf(person.id || person.name) } as CSSProperties;
  return (
    <span
      className={`avatar${broken ? " avatar-initial" : ""}${className ? ` ${className}` : ""}`}
      style={style}
      {...(label ? { role: "img", "aria-label": label, title: label } : { "aria-hidden": true })}
    >
      {source && !broken
        ? <img src={source} alt="" width={size} height={size} draggable={false} referrerPolicy="no-referrer" onError={() => { failedSources.add(source); setBroken(true); }} />
        : initialOf(person.name)}
    </span>
  );
}

export function PeopleProvider({ value, children }: { value: People; children: ReactNode }) {
  return <PeopleContext.Provider value={value}>{children}</PeopleContext.Provider>;
}

export function usePeople(): People {
  return useContext(PeopleContext);
}
