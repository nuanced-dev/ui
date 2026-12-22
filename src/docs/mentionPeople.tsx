import { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { DOCS, isDocs, matchingPeople, mentionedIn, mentionQuery, mentionToken, type MentionCandidate } from "../shared/mentions.js";
import type { Person } from "../shared/types.js";
import { Icon } from "./icons.js";
import { Avatar } from "./people.js";

const MAX_SHOWN = 6;

const MentionPeopleContext = createContext<MentionCandidate[]>([]);

export function MentionPeopleProvider({ people, children }: { people: MentionCandidate[]; children: ReactNode }) {
  return <MentionPeopleContext.Provider value={people}>{children}</MentionPeopleContext.Provider>;
}

export function useMentionPicker({ text, setText, input }: { text: string; setText: (next: string) => void; input: RefObject<HTMLTextAreaElement | null> }) {
  const teammates = useContext(MentionPeopleContext);
  const people = useMemo(() => teammates.filter((person) => !isDocs(person)), [teammates]);
  const listId = useId();
  const [caret, setCaret] = useState<number>();
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<number>();
  const [picked, setPicked] = useState<Person[]>([]);
  const placeCaret = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const at = placeCaret.current;
    const element = input.current;
    if (at === undefined || !element || element.value.length < at) return;
    placeCaret.current = undefined;
    element.focus();
    element.setSelectionRange(at, at);
  }, [text, input]);
  const query = caret !== undefined ? mentionQuery(text, caret) : undefined;
  const queryText = query?.query;
  const matches = useMemo(() => queryText !== undefined ? [...matchingPeople([DOCS], queryText), ...matchingPeople(people, queryText)].slice(0, MAX_SHOWN) : [], [people, queryText]);
  const open = Boolean(query && matches.length && dismissed !== query.from);
  const shown = Math.min(active, Math.max(0, matches.length - 1));

  const track = () => {
    const element = input.current;
    if (element) setCaret(element.selectionStart === element.selectionEnd ? element.selectionStart : undefined);
  };
  const choose = (person: MentionCandidate) => {
    if (!query || caret === undefined) return;
    const token = `${mentionToken(person)} `;
    const at = query.from + token.length;
    setText(`${text.slice(0, query.from)}${token}${text.slice(caret).replace(/^ /, "")}`);
    setActive(0);
    setCaret(at);
    placeCaret.current = at;
    setPicked((current) => current.some((known) => known.id === person.id) ? current : [...current, { id: person.id, name: person.name }]);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || event.nativeEvent.isComposing) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((shown + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
      return true;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      choose(matches[shown]!);
      return true;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setDismissed(query!.from);
      return true;
    }
    return false;
  };
  const mentions = (value: string): Person[] => {
    const tokens = new Set(picked.map((person) => mentionToken(person)));
    return mentionedIn(value, [...picked, ...[DOCS, ...people].filter((person) => !tokens.has(mentionToken(person)))]);
  };
  const reset = () => setPicked([]);
  const inputProps = {
    role: "combobox" as const,
    "aria-autocomplete": "list" as const,
    "aria-expanded": open,
    "aria-controls": open ? listId : undefined,
    "aria-activedescendant": open ? `${listId}-${shown}` : undefined,
    onSelect: track,
    onClick: track,
    onKeyUp: track,
  };
  const list = open ? (
    <ul className="mention-list is-people" id={listId} role="listbox" aria-label="Mention Nuanced or a teammate">
      {matches.map((person, index) => (
        <li
          key={person.id}
          id={`${listId}-${index}`}
          role="option"
          aria-selected={index === shown}
          className={`mention-option${person.agent ? " is-agent" : ""}${index === shown ? " is-active" : ""}`}
          onMouseDown={(event) => { event.preventDefault(); choose(person); }}
          onMouseEnter={() => setActive(index)}
        >
          {person.agent ? <span className="mention-agent-mark" aria-hidden="true"><Icon name="spark" /></span> : <Avatar person={person} size={16} />}
          <span className="mention-name">{person.name}</span>
          {!person.agent && person.githubLogin && person.githubLogin !== person.name && <span className="mention-login">@{person.githubLogin}</span>}
        </li>
      ))}
    </ul>
  ) : null;
  return { inputProps, list, onKeyDown, mentions, reset, track };
}
