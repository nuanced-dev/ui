import { useCallback, useEffect, useLayoutEffect, useRef, type ReactElement, type RefObject } from "react";
import { getCodexSkillDisplayName, getCodexSkillMentionName, type ResolvedCodexSkillToken } from "../../../../models/codexSkills.js";

const MIRRORED_TEXT_STYLES = [
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStretch",
  "fontFeatureSettings",
  "fontVariationSettings",
  "letterSpacing",
  "wordSpacing",
  "lineHeight",
  "tabSize",
  "textIndent",
  "textTransform",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft"
] as const;

type ComposerSkillPillsProps = {
  text: string;
  tokens: readonly ResolvedCodexSkillToken[];
  textareaRef: RefObject<HTMLTextAreaElement | null>;
};

export function ComposerSkillPills({ text, tokens, textareaRef }: ComposerSkillPillsProps): ReactElement {
  const layerRef = useRef<HTMLDivElement>(null);

  const syncWithTextarea = useCallback((): void => {
    const textarea = textareaRef.current;
    const layer = layerRef.current;
    if (!textarea || !layer) {
      return;
    }
    const textareaStyle = getComputedStyle(textarea);
    for (const property of MIRRORED_TEXT_STYLES) {
      layer.style[property] = textareaStyle[property];
    }
    layer.style.width = `${textarea.clientWidth}px`;
    layer.style.height = `${textarea.clientHeight}px`;
    layer.scrollTop = textarea.scrollTop;
  }, [textareaRef]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }
    textarea.addEventListener("scroll", syncWithTextarea);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(syncWithTextarea);
    observer?.observe(textarea);
    return () => {
      textarea.removeEventListener("scroll", syncWithTextarea);
      observer?.disconnect();
    };
  }, [syncWithTextarea, textareaRef]);

  useLayoutEffect(syncWithTextarea, [syncWithTextarea, text, tokens]);

  const content: Array<string | ReactElement> = [];
  let cursor = 0;
  for (const token of tokens) {
    if (token.start > cursor) {
      content.push(text.slice(cursor, token.start));
    }
    content.push(
      <span
        key={token.start}
        className="composer-skill-pill"
        data-skill-name={getCodexSkillMentionName(token.skill)}
        data-skill-label={getCodexSkillDisplayName(token.skill)}
      >
        {token.raw}
      </span>
    );
    cursor = token.end;
  }
  content.push(text.slice(cursor));

  return (
    <div ref={layerRef} className="composer-skill-pills" aria-hidden="true" data-testid="composer-skill-pills">
      {content}
      {"\u200b"}
    </div>
  );
}
