import type { CodexSkillSummary } from "../../../models/codexSkills.js";

type SkillCatalogStatus = "idle" | "loading" | "loaded" | "error";

export type SkillCatalogState = {
  status: SkillCatalogStatus;
  skills: CodexSkillSummary[];
  error?: string;
};

type SkillCatalogCacheEntry = SkillCatalogState & {
  promise?: Promise<CodexSkillSummary[]>;
};

export const SKILL_CATALOG_REFRESH_INTERVAL_MS = 60 * 60 * 1000;
const MAX_SKILL_CATALOG_CACHE_ENTRIES = 5;

export function createSkillCatalog(listSkills: (input: { cwd: string; forceReload: boolean }) => Promise<CodexSkillSummary[]>) {
  const skillCatalogCache = new Map<string, SkillCatalogCacheEntry>();
  const skillCatalogRequestGenerations = new Map<string, number>();

  function setSkillCatalogCacheEntry(cwd: string, entry: SkillCatalogCacheEntry): void {
    if (skillCatalogCache.has(cwd)) {
      skillCatalogCache.delete(cwd);
    }
    skillCatalogCache.set(cwd, entry);
    while (skillCatalogCache.size > MAX_SKILL_CATALOG_CACHE_ENTRIES) {
      const oldestCwd = skillCatalogCache.keys().next().value;
      if (!oldestCwd) {
        break;
      }
      skillCatalogCache.delete(oldestCwd);
      skillCatalogRequestGenerations.delete(oldestCwd);
    }
  }

  function peekSkillCatalogState(cwd?: string): SkillCatalogState {
    if (!cwd) {
      return {
        status: "idle",
        skills: []
      };
    }

    const cached = skillCatalogCache.get(cwd);
    if (!cached) {
      return {
        status: "idle",
        skills: []
      };
    }

    return {
      status: cached.status,
      skills: cached.skills,
      error: cached.error
    };
  }

  function readSkillCatalogState(cwd?: string): SkillCatalogState {
    const cached = peekSkillCatalogState(cwd);
    if (cwd) {
      const cacheEntry = skillCatalogCache.get(cwd);
      if (cacheEntry) {
        setSkillCatalogCacheEntry(cwd, cacheEntry);
      }
    }
    return cached;
  }

  async function loadSkillCatalog(cwd: string, cacheKey: string, forceReload = false): Promise<CodexSkillSummary[]> {
    const existing = skillCatalogCache.get(cacheKey);
    if (!forceReload) {
      if (existing?.status === "loaded") {
        return existing.skills;
      }
      if (existing?.status === "loading" && existing.promise) {
        return existing.promise;
      }
    }

    const requestGeneration = (skillCatalogRequestGenerations.get(cacheKey) ?? 0) + 1;
    skillCatalogRequestGenerations.set(cacheKey, requestGeneration);

    const nextPromise = listSkills({ cwd, forceReload })
      .then((skills) => {
        if (skillCatalogRequestGenerations.get(cacheKey) === requestGeneration) {
          setSkillCatalogCacheEntry(cacheKey, {
            status: "loaded",
            skills
          });
        }
        return skills;
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : "Failed to load skills for this workspace.";
        if (skillCatalogRequestGenerations.get(cacheKey) === requestGeneration) {
          setSkillCatalogCacheEntry(cacheKey, {
            status: "error",
            skills: [],
            error: message
          });
        }
        throw new Error(message);
      });

    setSkillCatalogCacheEntry(cacheKey, {
      status: "loading",
      skills: existing?.skills ?? [],
      promise: nextPromise
    });

    return nextPromise;
  }

  async function loadSkillCatalogOrEmpty(cwd: string, cacheKey: string, forceReload: boolean): Promise<CodexSkillSummary[]> {
    try {
      return await loadSkillCatalog(cwd, cacheKey, forceReload);
    } catch {
      return [];
    }
  }
  return { loadSkillCatalogOrEmpty, peekSkillCatalogState, readSkillCatalogState };
}
