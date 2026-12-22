import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localThreadSnapshot } from "../thread/features/localThread/localThreadSnapshot.js";
import type { AppSnapshot as LocalThreadSnapshot } from "../thread/shared/models.js";
import type { PaneTarget as Target } from "../models/remoteHost/paneLinks.js";
import type { HomeThreadAction, HomeThreadActResult, HomeThreadState } from "../shared/homeThread.js";
import { errorMessage, type HomeHost } from "./api.js";
import type { HomeSelection } from "./homeSelection.js";
import { localThreadApi } from "./localThreadApi.js";

export interface LocalThreadComposing {
  workspaceId: string;
  execution?: "remote";
}

export interface LocalThread {
  api: ReturnType<typeof localThreadApi>;
  state?: HomeThreadState;
  snapshot?: LocalThreadSnapshot;
  selected?: Target;
  composing?: LocalThreadComposing;
  failure?: string;
  select: (target: Target) => void;
  compose: (workspaceId: string, execution?: "remote") => void;
  act: (action: HomeThreadAction) => Promise<HomeThreadActResult>;
}

const same = (left: Target | undefined, right: Target | undefined) =>
  left?.workspaceId === right?.workspaceId && left?.threadId === right?.threadId;

const snapshots = new WeakMap<HomeThreadState, LocalThreadSnapshot>();

function snapshotOf(state: HomeThreadState): LocalThreadSnapshot {
  const built = snapshots.get(state) ?? localThreadSnapshot(state.composing ? { ...state, thread: undefined } : state);
  snapshots.set(state, built);
  return built;
}

export function useLocalThread(host: HomeHost, selection?: HomeSelection): LocalThread {
  const [state, setState] = useState<HomeThreadState>();
  const [selected, setSelected] = useState<Target | undefined>(() => selection?.current());
  const [composing, setComposing] = useState<LocalThreadComposing>();
  const [failure, setFailure] = useState<string>();
  const stateRef = useRef(state);
  const selectedRef = useRef(selected);
  const composingRef = useRef(composing);
  const loadedFor = useRef<Target | undefined>(undefined);
  const loading = useRef<Promise<HomeThreadState | undefined>>(undefined);
  const again = useRef(false);

  const load = useCallback((): Promise<HomeThreadState | undefined> => {
    if (loading.current) {
      again.current = true;
      return loading.current;
    }
    // Coalesce notifications, but never publish a result for a superseded selection.
    const run: Promise<HomeThreadState | undefined> = Promise.resolve().then(async () => {
      try {
        do {
          if (loading.current !== run) return undefined;
          again.current = false;
          const target = composingRef.current ? undefined : selectedRef.current;
          const workspaceId = composingRef.current?.workspaceId;
          const current = () => loading.current === run &&
            same(target, composingRef.current ? undefined : selectedRef.current) &&
            workspaceId === composingRef.current?.workspaceId;
          try {
            const next = await host.read({ ...(target ? { target } : {}), ...(workspaceId ? { composing: workspaceId } : {}) });
            if (!current()) continue;
            if (target && next.thread && !same(target, next.thread.target)) throw new Error("The host returned a different thread.");
            stateRef.current = next;
            loadedFor.current = target;
            setState(next);
            setFailure(undefined);
          } catch (caught) {
            if (!current()) continue;
            if (!same(loadedFor.current, target)) {
              stateRef.current = undefined;
              setState(undefined);
            }
            setFailure(errorMessage(caught));
          }
        } while (again.current);
        return stateRef.current;
      } finally {
        if (loading.current === run) loading.current = undefined;
      }
    });
    loading.current = run;
    return run;
  }, [host]);

  const show = useCallback((target: Target | undefined, draft: LocalThreadComposing | undefined) => {
    selectedRef.current = target;
    composingRef.current = draft;
    setSelected(target);
    setComposing(draft);
  }, []);

  const applySelection = useCallback((target: Target) => {
    show({ workspaceId: target.workspaceId, threadId: target.threadId }, undefined);
    void load();
  }, [load, show]);

  const select = selection?.select ?? applySelection;

  const compose = useCallback((workspaceId: string, execution?: "remote") => {
    show(selectedRef.current, { workspaceId, ...(execution ? { execution } : {}) });
    void load();
  }, [load, show]);

  const act = useCallback(async (action: HomeThreadAction): Promise<HomeThreadActResult> => {
    const from = composingRef.current;
    const result = await host.act(action);
    if (action.action === "start" && result.target && from && composingRef.current === from) {
      select(result.target);
      await loading.current;
    } else {
      await load();
    }
    return result;
  }, [load, select, host]);

  useEffect(() => {
    void load();
    const unsubscribe = host.subscribe(() => { void load(); });
    return () => {
      loading.current = undefined;
      unsubscribe();
    };
  }, [load, host]);

  useEffect(() => {
    if (!selection) return;
    const selected = selection.current();
    if (selected && !same(selected, selectedRef.current)) applySelection(selected);
    return selection.subscribe(applySelection);
  }, [selection, applySelection]);

  useEffect(() => {
    if (!state?.home || composing) return;
    if (!selected) return select(state.home);
    if (state.thread || same(selected, state.home) || !same(selected, loadedFor.current)) return;
    const listed = state.projects.some((project) => project.id === selected.workspaceId && project.threads.some((thread) => thread.threadId === selected.threadId));
    if (!listed) select(state.home);
  }, [state, composing, selected, select]);

  const api = useMemo(() => localThreadApi({
    shown: () => (composingRef.current ? undefined : stateRef.current?.thread?.target),
    composing: () => composingRef.current,
    run: async (action) => {
      await act(action);
      if (!stateRef.current) throw new Error("Home is unavailable.");
      return snapshotOf(stateRef.current);
    },
    compose: async (workspaceId) => {
      show(selectedRef.current, { workspaceId });
      const next = await load();
      if (!next) throw new Error("Home is unavailable.");
      return snapshotOf(next);
    },
  }, host), [act, load, show, host]);

  const snapshot = useMemo(() => (state ? snapshotOf(state) : undefined), [state]);
  return { api, ...(state ? { state } : {}), ...(snapshot ? { snapshot } : {}), ...(selected ? { selected } : {}), ...(composing ? { composing } : {}), ...(failure ? { failure } : {}), select, compose, act };
}
