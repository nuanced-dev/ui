import { CommandButton } from "../detent/ui/CommandButton.js";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { HomeThreadListItem, HomeThreadState, HomeThreadView } from "../shared/homeThread.js";
import type { PriorityChange } from "../shared/priorities.js";
import { errorMessage, type HomeHost } from "./api.js";
import type { LocalThread } from "./useLocalThread.js";

type Props = Pick<LocalThread, "act" | "select"> & { state: HomeThreadState; host: HomeHost };
type Change = PriorityChange["changes"][number];
type Target = Pick<HomeThreadListItem, "workspaceId" | "threadId">;
const keyFor = ({ workspaceId, threadId }: Target) => JSON.stringify([workspaceId, threadId]);
const sameTarget = (a?: Target, b?: Target) => Boolean(a && b && a.threadId === b.threadId && a.workspaceId === b.workspaceId);
const blocked = (thread: HomeThreadListItem) => thread.status === "approval_needed" || thread.status === "input_needed";
const running = (thread: HomeThreadListItem) => thread.status === "running" || thread.backgroundTasks > 0;

function Review({ host, thread, act, feedback, setFeedback }: { host: HomeHost; thread: HomeThreadListItem; act: Props["act"]; feedback: string; setFeedback: (value: string) => void }) {
  const [view, setView] = useState<HomeThreadView>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const { workspaceId, threadId, status, lastModified } = thread;
  const target = { workspaceId, threadId };
  useEffect(() => {
    let current = true;
    void host.read({ target: { workspaceId, threadId } }).then(result => {
      if (current) setView(sameTarget(result.thread?.target, { workspaceId, threadId }) ? result.thread : undefined);
    }, caught => { if (current) setError(errorMessage(caught)); });
    return () => { current = false; };
  }, [host, workspaceId, threadId, status, lastModified]);
  const prompt = view?.ui.pendingPrompt;
  const output = view?.ui.chatMessages.slice().reverse().find(message => message.role === "assistant" && message.kind === "text");
  const send = async (action: Parameters<Props["act"]>[0]) => {
    setBusy(true);
    setError("");
    try {
      await act(action);
      if (action.action === "send") setFeedback("");
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };
  return <div className="priority-review">
    {error && <div role="alert">{error}</div>}
    {prompt?.kind === "approval" ? <>
      <p>{prompt.request.summary}</p>
      <p>{prompt.request.detail}</p>
      {prompt.request.kind === "command_execution" && prompt.request.command !== prompt.request.summary && <p>{prompt.request.command}</p>}
      {prompt.request.actions.map(option => <CommandButton variant="embedded" key={option.id} disabled={busy} onClick={() => void send({
        action: "approval", target, requestId: prompt.request.id, response: option.response,
      })}>{option.label}</CommandButton>)}
    </> : prompt?.kind === "user_input" ? <form key={prompt.request.id} onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const answers = Object.fromEntries(prompt.request.questions.map(question => [question.id, { answers: [String(data.get(question.id) ?? "")] }]));
      void send({ action: "input", target, requestId: prompt.request.id, answers });
    }}>
      {prompt.request.questions.map(question => <div key={question.id}><p>{question.question}</p>
        {question.options?.map(option => <CommandButton variant="embedded" type="button" key={option.label} title={option.description} onClick={event => {
          const field = event.currentTarget.form?.elements.namedItem(question.id);
          if (field instanceof HTMLInputElement) field.value = option.value ?? option.label;
        }}>{option.label}</CommandButton>)}
        <input aria-label={question.question} name={question.id} type={question.isSecret ? "password" : "text"} required={!question.isOptional && !question.allowEmptyAnswer} />
      </div>)}
      <CommandButton variant="embedded" type="submit" disabled={busy}>Reply</CommandButton>
    </form> : view && <>
      <p>{output?.content || view.ui.codexBanner || "No response yet"}</p>
      <form onSubmit={event => {
        event.preventDefault();
        if (feedback.trim()) void send({ action: "send", target, message: feedback });
      }}>
        <textarea aria-label="Give feedback" placeholder="Give feedback" value={feedback} disabled={busy} onChange={event => setFeedback(event.target.value)} />
        <CommandButton variant="embedded" type="submit" disabled={busy || !feedback.trim() || running(thread)}>Send feedback</CommandButton>
      </form>
    </>}
  </div>;
}

export function Priorities({ host, state, act, select }: Props) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [slot, setSlot] = useState<HTMLElement>();
  const [expanded, setExpanded] = useState(false);
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState("");
  const [edit, setEdit] = useState<{ id: string; title: string; revision: string }>();
  const [review, setReview] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ id: string; revision: string } | undefined>(undefined);
  const list = state.priorities!;
  const threads = state.projects.flatMap(project => project.threads).filter(thread => !thread.isArchived);
  const active = threads.filter(thread => blocked(thread) || running(thread));
  const others = active.filter(thread => !list.items.some(item => sameTarget(item.target, thread)));
  const overflow = list.items.slice(3).filter(item => !active.some(thread => sameTarget(item.target, thread)));
  const needs = active.filter(blocked).length;
  const next = list.items.slice(0, 3).find(item => !item.done);
  const done = list.items.filter(item => item.done).length;

  useLayoutEffect(() => {
    const root = anchor.current?.parentElement;
    if (!root) return;
    const container = document.createElement("div");
    const place = () => {
      const shell = root.querySelector(".composer-shell");
      if (shell && shell.previousSibling !== container) shell.before(container);
    };
    place();
    setSlot(container);
    const observer = new MutationObserver(place);
    observer.observe(root, { childList: true, subtree: true });
    return () => { observer.disconnect(); container.remove(); };
  }, []);

  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }
  function change(changes: Change[], revision = list.revision) {
    if (!host.changePriorities) throw new Error("Editing priorities is unavailable.");
    return host.changePriorities({ revision, changes });
  }
  function add() {
    const lines = draft.split(/\r?\n/).map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()).filter(Boolean);
    if (!lines.length) return;
    void run(async () => {
      await change(lines.map(title => ({ action: "add", title })));
      setMore(true);
      setDraft("");
      setAdding(false);
    });
  }
  function move(id: string, index: number, revision = list.revision) {
    if (index < 0 || index >= list.items.length) return;
    if (index >= 3) setMore(true);
    void run(() => change([{ action: "move", id, position: index + 1 }], revision));
  }
  function panel(thread: HomeThreadListItem) {
    return <Review host={host} key={keyFor(thread)} thread={thread} act={act} feedback={drafts[keyFor(thread)] ?? ""}
      setFeedback={value => setDrafts(previous => ({ ...previous, [keyFor(thread)]: value }))} />;
  }
  function links(thread: HomeThreadListItem) {
    const open = review === keyFor(thread);
    return <>
      <CommandButton variant="embedded" className="priority-thread" title={thread.title} onClick={() => select(thread)}>{thread.title}</CommandButton>
      <CommandButton variant="embedded" aria-expanded={open} onClick={() => setReview(open ? undefined : keyFor(thread))}>
        {blocked(thread) ? "Needs you" : running(thread) ? "Running" : thread.status === "failed" ? "Failed" : "Review"}
      </CommandButton>
    </>;
  }
  return <span ref={anchor} hidden>{slot && createPortal(<div hidden={!sameTarget(state.thread?.target, state.home)} className="active-work priorities" onKeyDown={event => event.stopPropagation()}>
    <CommandButton variant="embedded" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <strong>Active work · {active.length}</strong>
      <strong aria-live="polite">Today {done}/{list.items.length}</strong>
      <span>{next?.title ?? (list.items.length ? "Top three complete" : "Add priorities")}</span>
      {needs > 0 && <small>{needs} needs you</small>}
      <b aria-hidden>{expanded ? "−" : "+"}</b>
    </CommandButton>
    <div className="active-work-list" hidden={!expanded}>
      <div className="priority-row"><strong>Today</strong><CommandButton variant="embedded" onClick={() => setAdding(!adding)}>+ Add or paste</CommandButton></div>
      {error && <div role="alert">{error}</div>}
      {adding && <div className="priority-row">
        <textarea autoFocus aria-label="New priorities" placeholder="One priority per line" value={draft} disabled={busy}
          onChange={event => setDraft(event.target.value)} onKeyDown={event => {
            if (event.key === "Escape") setAdding(false);
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); add(); }
          }} />
        <CommandButton variant="embedded" disabled={busy || !draft.trim()} onClick={add}>Add</CommandButton>
      </div>}
      {list.items.map((item, index) => {
        const thread = threads.find(candidate => sameTarget(item.target, candidate));
        const editing = edit?.id === item.id ? edit : undefined;
        const save = () => {
          if (!editing) return;
          if (editing.title.trim() === item.title) return setEdit(undefined);
          void run(async () => {
            if (editing.revision !== list.revision) {
              setEdit({ ...editing, revision: list.revision });
              throw new Error(`The saved title is “${item.title}”. Press Enter again to replace it or Escape to keep it.`);
            }
            await change([{ action: "edit", id: item.id, title: editing.title }], editing.revision);
            setEdit(current => current === editing ? undefined : current);
          });
        };
        return <Fragment key={item.id}>
          {item === overflow[0] && <CommandButton variant="embedded" aria-expanded={more} onClick={() => setMore(!more)}>Also today · {overflow.length}</CommandButton>}
          <div hidden={!more && overflow.includes(item) && !editing && (!thread || review !== keyFor(thread))}>
            <div className="priority-row" draggable={!editing} onDragStart={event => {
              drag.current = { id: item.id, revision: list.revision };
              event.dataTransfer.setData("text/plain", item.title);
            }} onDragEnd={() => { drag.current = undefined; }} onDragOver={event => {
              if (drag.current) event.preventDefault();
            }} onDrop={event => {
              if (!drag.current) return;
              event.preventDefault();
              move(drag.current.id, index, drag.current.revision);
            }}>
              <span className="priority-grip" title="Drag to reorder or use Alt + ↑ / ↓" aria-hidden>⠿</span>
              <input type="checkbox" checked={item.done} disabled={busy} aria-label={item.done ? "Reopen " + item.title : "Mark done " + item.title}
                onChange={() => void run(() => change([{ action: "complete", id: item.id, done: !item.done }]))} />
              <input type="text" aria-label={`Priority ${index + 1}`} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown" title={item.title}
                value={editing?.title ?? item.title} readOnly={busy}
                onChange={event => setEdit({ id: item.id, title: event.target.value, revision: editing?.revision ?? list.revision })}
                onBlur={save} onKeyDown={event => {
                  if (event.key === "Enter") event.currentTarget.blur();
                  if (event.key === "Escape") setEdit(undefined);
                  if (event.altKey && ["ArrowUp", "ArrowDown"].includes(event.key) && !editing) {
                    event.preventDefault();
                    move(item.id, index + (event.key === "ArrowUp" ? -1 : 1));
                  }
                }} />
              {thread ? links(thread) : <CommandButton variant="embedded" disabled={busy} onClick={() => void run(() => act({
                action: "send", target: state.home!, message: `Start work on priority “${item.title}”.`,
              }))}>Start in Home</CommandButton>}
              {index >= 3 && <CommandButton variant="embedded" disabled={busy} onClick={() => move(item.id, 2)}>Pin third</CommandButton>}
            </div>
            {thread && review === keyFor(thread) && panel(thread)}
          </div>
        </Fragment>;
      })}
      {others.length > 0 && <h3>Other active work · {others.length}</h3>}
      {others.map(thread => <div key={keyFor(thread)}>
        <div className="priority-row">{links(thread)}</div>
        {review === keyFor(thread) && panel(thread)}
      </div>)}
    </div>
  </div>, slot)}</span>;
}
