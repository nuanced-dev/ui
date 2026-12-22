import { useEffect, useState, type CSSProperties, type ReactElement } from "react";
import nuancedLogo from "../../../../assets/mark-gradient-flat.svg";
import { THREAD_WORKTREE_CREATION_STATUS_LABEL } from "../../../shared/models.js";

const TIMING = {
  cardDock:      8,
  logoSweep:     40,
  headlineSweep: 68,
  settleComplete: 176
} as const;

const CREATION_TIMING = {
  progressStart: 120
} as const;

const FINAL_STAGE = 4;
const CREATION_INITIAL_STAGE = 2;
const CREATION_FINAL_STAGE = 3;

const CARD = {
  fromY:     24,
  fromScale: 0.976
} as const;

const LOGO = {
  fromX:      -54,
  fromY:      8,
  fromRotate: -5,
  fromScale:  0.86
} as const;

const HEADLINE = {
  text:       "What are you building?",
  fromX:      -66,
  fromY:      8,
  fromRotate: -2,
  fromScale:  0.992
} as const;

const THREAD_CREATION_STATUS = THREAD_WORKTREE_CREATION_STATUS_LABEL;

const CREATION_PROGRESS = {
  dots: ["Worktree", "Branch", "Title"]
} as const;

type ChatIntroHeroVariant = "intro" | "creating-thread";

type ChatIntroHeroProps = {
  variant?: ChatIntroHeroVariant;
};

function getPrefersReducedMotion(): boolean {
  return typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const HERO_STYLE = {
  "--chat-intro-card-from-y": `${CARD.fromY}px`,
  "--chat-intro-card-from-scale": String(CARD.fromScale),
  "--chat-intro-logo-from-x": `${LOGO.fromX}px`,
  "--chat-intro-logo-from-y": `${LOGO.fromY}px`,
  "--chat-intro-logo-from-rotate": `${LOGO.fromRotate}deg`,
  "--chat-intro-logo-from-scale": String(LOGO.fromScale),
  "--chat-intro-headline-from-x": `${HEADLINE.fromX}px`,
  "--chat-intro-headline-from-y": `${HEADLINE.fromY}px`,
  "--chat-intro-headline-from-rotate": `${HEADLINE.fromRotate}deg`,
  "--chat-intro-headline-from-scale": String(HEADLINE.fromScale),
} as CSSProperties;

function finalStageForVariant(variant: ChatIntroHeroVariant): number {
  return variant === "creating-thread" ? CREATION_FINAL_STAGE : FINAL_STAGE;
}

function initialStageForVariant(variant: ChatIntroHeroVariant): number {
  return variant === "creating-thread" ? CREATION_INITIAL_STAGE : 0;
}

export function ChatIntroHero({
  variant = "intro",
}: ChatIntroHeroProps): ReactElement {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(getPrefersReducedMotion);
  const [stage, setStage] = useState(() => (
    getPrefersReducedMotion() ? finalStageForVariant(variant) : initialStageForVariant(variant)
  ));

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return;
    }
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotionPreferenceChange = (event: MediaQueryListEvent): void => {
      setPrefersReducedMotion(event.matches);
    };

    setPrefersReducedMotion(motionQuery.matches);

    if (typeof motionQuery.addEventListener === "function") {
      motionQuery.addEventListener("change", onMotionPreferenceChange);
      return () => {
        motionQuery.removeEventListener("change", onMotionPreferenceChange);
      };
    }

    motionQuery.addListener(onMotionPreferenceChange);
    return () => {
      motionQuery.removeListener(onMotionPreferenceChange);
    };
  }, []);

  useEffect(() => {
    if (prefersReducedMotion) {
      setStage(finalStageForVariant(variant));
      return;
    }

    const timers: number[] = [];
    const scheduleStage = (nextStage: number, delayMs: number): void => {
      timers.push(window.setTimeout(() => setStage(nextStage), delayMs));
    };

    if (variant === "creating-thread") {
      setStage(CREATION_INITIAL_STAGE);
      scheduleStage(CREATION_FINAL_STAGE, CREATION_TIMING.progressStart);
    } else {
      setStage(0);
      scheduleStage(1, TIMING.cardDock);
      scheduleStage(2, TIMING.logoSweep);
      scheduleStage(3, TIMING.headlineSweep);
      scheduleStage(FINAL_STAGE, TIMING.settleComplete);
    }

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [prefersReducedMotion, variant]);

  return (
    <div
      className="chat-empty-state-content chat-intro-hero"
      data-stage={stage}
      data-variant={variant}
      data-reduced-motion={prefersReducedMotion ? "true" : "false"}
      data-testid="chat-intro-hero"
      style={HERO_STYLE}
    >
      <div className="chat-intro-hero-card">
        <div className="chat-intro-hero-logo-shell">
          <img
            src={nuancedLogo}
            alt="Nuanced logo"
            width={108}
            height={108}
            className="chat-intro-hero-logo"
            data-testid="chat-empty-state-logo"
          />
        </div>
        {variant === "creating-thread" ? (
          <div className="chat-intro-creation" aria-live="polite">
            <div className="chat-intro-creation-status" data-testid="chat-intro-creation-status">
              {THREAD_CREATION_STATUS}
            </div>
            <div className="chat-intro-creation-progress" aria-hidden="true">
              {CREATION_PROGRESS.dots.map((label) => (
                <span key={label} className="chat-intro-creation-dot" />
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="chat-intro-hero-headline-shell">
              <h1 className="chat-intro-hero-headline" data-testid="chat-intro-headline">
                {HEADLINE.text}
              </h1>
            </div>

          </>
        )}
      </div>
    </div>
  );
}
