import { useOptionalThreadHost } from "../../host.js";
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { CodexSkillSummary, ResolvedCodexSkillToken, ResolvedSkillMention } from "../../../models/codexSkills.js";
import {
  filterCodexSkills,
  findActiveCodexSkillToken,
  findCodexSkillTokens,
  findResolvedCodexSkillTokens,
  getCodexSkillDisplayName,
  getCodexSkillMentionName,
  resolveExactSkillMentions
} from "../../../models/codexSkills.js";
import {
  createSkillCatalog,
  SKILL_CATALOG_REFRESH_INTERVAL_MS,
  type SkillCatalogState
} from "./composerSkillCatalog.js";
import { composerSkillPickerOptionId } from "./components/ComposerSkillPicker.js";

export function useComposerSkills({
  skillCatalogCwd,
  skillCatalogScope,
  skillPickerListId,
  isLoggedIn,
  hardInputDisabled,
  isResolvingSkills,
  chatDraft,
  selection,
  setSkillSubmitNotice
}: {
  skillCatalogCwd?: string;
  skillCatalogScope?: string;
  skillPickerListId: string;
  isLoggedIn: boolean;
  hardInputDisabled: boolean;
  isResolvingSkills: boolean;
  chatDraft: string;
  selection: { start: number; end: number };
  setSkillSubmitNotice: Dispatch<SetStateAction<string | undefined>>;
}) {
  const host = useOptionalThreadHost();
  const { loadSkillCatalogOrEmpty, peekSkillCatalogState, readSkillCatalogState } = useMemo(
    () => createSkillCatalog(host?.listCodexSkills ?? (async () => [])), [host]
  );
  const skillCatalogKey = skillCatalogCwd && skillCatalogScope
    ? `${skillCatalogCwd}\n${skillCatalogScope}`
    : skillCatalogCwd;
  const [skillCatalog, setSkillCatalog] = useState<SkillCatalogState>(() =>
    peekSkillCatalogState(skillCatalogKey)
  );
  const skillCatalogTargetRef = useRef({ cwd: skillCatalogCwd, key: skillCatalogKey });
  skillCatalogTargetRef.current = { cwd: skillCatalogCwd, key: skillCatalogKey };
  const [highlightedSkillIndex, setHighlightedSkillIndex] = useState(0);
  const [dismissedPickerTokenKey, setDismissedPickerTokenKey] = useState<string>();
  const [dismissedSkillErrorKey, setDismissedSkillErrorKey] = useState<string>();
  const previousIsLoggedInRef = useRef(isLoggedIn);

  const applySkillCatalogSnapshot = useCallback((cacheKey?: string): void => {
    setSkillCatalog(readSkillCatalogState(cacheKey));
  }, [readSkillCatalogState]);

  const refreshSkillCatalog = useCallback(
    async (forceReload = false): Promise<CodexSkillSummary[]> => {
      if (!skillCatalogCwd || !skillCatalogKey) {
        applySkillCatalogSnapshot(skillCatalogKey);
        return [];
      }

      applySkillCatalogSnapshot(skillCatalogKey);
      let key = skillCatalogKey;
      let skills = await loadSkillCatalogOrEmpty(skillCatalogCwd, key, forceReload);
      while (skillCatalogTargetRef.current.key !== key) {
        const current = skillCatalogTargetRef.current;
        if (!current.cwd || !current.key) {
          return [];
        }
        key = current.key;
        skills = await loadSkillCatalogOrEmpty(current.cwd, key, false);
      }
      applySkillCatalogSnapshot(key);
      return skills;
    },
    [applySkillCatalogSnapshot, skillCatalogCwd, skillCatalogKey, loadSkillCatalogOrEmpty]
  );

  useEffect(() => {
    const didLogin = isLoggedIn && !previousIsLoggedInRef.current;
    applySkillCatalogSnapshot(skillCatalogKey);
    setHighlightedSkillIndex(0);
    setDismissedPickerTokenKey(undefined);
    setDismissedSkillErrorKey(undefined);
    setSkillSubmitNotice(undefined);

    if (!skillCatalogCwd || !isLoggedIn) {
      previousIsLoggedInRef.current = isLoggedIn;
      return;
    }

    void refreshSkillCatalog(didLogin);
    previousIsLoggedInRef.current = isLoggedIn;
  }, [applySkillCatalogSnapshot, skillCatalogCwd, skillCatalogKey, isLoggedIn, refreshSkillCatalog, setSkillSubmitNotice]);

  useEffect(() => {
    if (!skillCatalogCwd || !isLoggedIn) {
      return;
    }

    const intervalId = window.setInterval(() => {
      void refreshSkillCatalog(true);
    }, SKILL_CATALOG_REFRESH_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [skillCatalogCwd, isLoggedIn, refreshSkillCatalog]);

  const activeSkillToken = useMemo(
    () =>
      !hardInputDisabled && !isResolvingSkills && skillCatalogCwd
        ? findActiveCodexSkillToken(chatDraft, selection.start, selection.end)
        : undefined,
    [chatDraft, skillCatalogCwd, hardInputDisabled, isResolvingSkills, selection.end, selection.start]
  );

  useEffect(() => {
    if (!activeSkillToken || !skillCatalogCwd || !isLoggedIn) {
      return;
    }
    if (skillCatalog.status === "idle") {
      void refreshSkillCatalog(false);
    }
  }, [activeSkillToken, skillCatalogCwd, isLoggedIn, refreshSkillCatalog, skillCatalog.status]);

  const pickerTokenKey = activeSkillToken
    ? `${skillCatalogKey ?? ""}:${activeSkillToken.start}:${activeSkillToken.end}:${activeSkillToken.raw}`
    : undefined;
  const filteredSkills =
    activeSkillToken && skillCatalog.status === "loaded"
      ? filterCodexSkills(skillCatalog.skills, activeSkillToken.query)
      : [];
  const filteredSkillOptions = filteredSkills.map((skill) => ({
    key: `${skill.path}:${getCodexSkillMentionName(skill)}`,
    label: getCodexSkillDisplayName(skill),
    description: skill.interface?.shortDescription ?? skill.description,
    mention: getCodexSkillMentionName(skill)
  }));
  const pickerVisible = Boolean(
    pickerTokenKey &&
      filteredSkills.length > 0 &&
      dismissedPickerTokenKey !== pickerTokenKey
  );
  const skillPillTokens = useMemo(
    () => (skillCatalog.status === "loaded" ? findResolvedCodexSkillTokens(chatDraft, skillCatalog.skills) : []),
    [chatDraft, skillCatalog.skills, skillCatalog.status]
  );
  const skillPillsDescription = describeSkillPills(skillPillTokens);
  const highlightedSkill = pickerVisible ? filteredSkills[Math.min(highlightedSkillIndex, filteredSkills.length - 1)] : undefined;
  const highlightedSkillOptionId = highlightedSkill ? composerSkillPickerOptionId(skillPickerListId, highlightedSkillIndex) : undefined;
  const skillCatalogErrorKey =
    skillCatalog.status === "error" && skillCatalog.error && skillCatalogKey
      ? `${skillCatalogKey}:${skillCatalog.error}`
      : undefined;
  const showSkillCatalogError = Boolean(
    skillCatalogErrorKey &&
      skillCatalog.error &&
      dismissedSkillErrorKey !== skillCatalogErrorKey
  );

  useEffect(() => {
    setHighlightedSkillIndex(0);
  }, [pickerTokenKey]);

  useEffect(() => {
    if (!pickerVisible) {
      return;
    }
    setHighlightedSkillIndex((current) => Math.min(current, filteredSkills.length - 1));
  }, [filteredSkills.length, pickerVisible]);

  const resolveSkillsForSubmit = async (draft: string): Promise<ResolvedSkillMention[] | undefined> => {
    if (!skillCatalogCwd || !isLoggedIn || findCodexSkillTokens(draft).length === 0) {
      return undefined;
    }

    if (skillCatalog.status === "loaded") {
      const resolved = resolveExactSkillMentions(draft, skillCatalog.skills);
      return resolved.length > 0 ? resolved : undefined;
    }

    if (skillCatalog.status === "error") {
      return undefined;
    }

    const skills = await refreshSkillCatalog(false);
    if (readSkillCatalogState(skillCatalogTargetRef.current.key).status === "error") {
      setSkillSubmitNotice("Sent without skill attachments because skills could not be loaded for this workspace.");
      return undefined;
    }
    const resolved = resolveExactSkillMentions(draft, skills);
    return resolved.length > 0 ? resolved : undefined;
  };

  const closeSkillPicker = (): void => {
    if (pickerTokenKey) {
      setDismissedPickerTokenKey(pickerTokenKey);
    }
  };

  return {
    skillCatalog,
    refreshSkillCatalog,
    activeSkillToken,
    pickerTokenKey,
    filteredSkills,
    filteredSkillOptions,
    pickerVisible,
    skillPillTokens,
    skillPillsDescription,
    highlightedSkill,
    highlightedSkillOptionId,
    highlightedSkillIndex,
    setHighlightedSkillIndex,
    dismissedPickerTokenKey,
    setDismissedPickerTokenKey,
    skillCatalogErrorKey,
    showSkillCatalogError,
    setDismissedSkillErrorKey,
    resolveSkillsForSubmit,
    closeSkillPicker
  };
}

function describeSkillPills(tokens: readonly ResolvedCodexSkillToken[]): string | undefined {
  const names = [...new Set(tokens.map((token) => getCodexSkillDisplayName(token.skill)))];
  if (names.length === 0) {
    return undefined;
  }
  return `${names.length === 1 ? "Skill" : "Skills"} attached: ${names.join(", ")}`;
}
