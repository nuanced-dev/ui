import { useEffect, useRef, type ReactElement } from "react";

export type ComposerSkillPickerOption = {
  key: string;
  label: string;
  description?: string;
  mention: string;
};

type ComposerSkillPickerProps = {
  listId: string;
  label: string;
  options: readonly ComposerSkillPickerOption[];
  highlightedIndex: number;
  onHighlight: (index: number) => void;
  onSelect: (index: number) => void;
};

export function composerSkillPickerOptionId(listId: string, index: number): string {
  return `${listId}-option-${index}`;
}

export function ComposerSkillPicker({ listId, label, options, highlightedIndex, onHighlight, onSelect }: ComposerSkillPickerProps): ReactElement {
  const listRef = useRef<HTMLDivElement>(null);
  const highlightedKey = options[highlightedIndex]?.key;

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLButtonElement>("[data-highlighted='true']")
      ?.scrollIntoView?.({ block: "nearest" });
  }, [highlightedIndex, highlightedKey, options.length]);

  return (
    <div className="pointer-events-auto absolute bottom-[calc(100%-10px)] left-3 right-3 z-20 rounded-lg border border-border bg-paper p-1 shadow-md">
      <div
        id={listId}
        ref={listRef}
        className="flex max-h-[min(360px,45vh)] flex-col gap-1 overflow-y-auto"
        role="listbox"
        aria-label={label}
      >
        {options.map((option, index) => {
          const isHighlighted = index === highlightedIndex;
          return (
            <button
              id={composerSkillPickerOptionId(listId, index)}
              key={option.key}
              type="button"
              data-highlighted={isHighlighted ? "true" : undefined}
              role="option"
              aria-selected={isHighlighted}
              className={[
                "command-palette-option",
                "flex w-full items-start justify-between gap-3 rounded-md border px-3 py-2 text-left transition-colors outline-none",
                "border-border bg-card text-text hover:border-accent/40 hover:bg-paper",
                isHighlighted ? "shadow-sm" : ""
              ].filter(Boolean).join(" ")}
              style={
                isHighlighted
                  ? {
                      backgroundColor: "var(--sidebar-selection)",
                      borderColor: "transparent"
                    }
                  : undefined
              }
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => onHighlight(index)}
              onClick={() => onSelect(index)}
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-sm font-semibold [overflow-wrap:anywhere]">{option.label}</span>
                {option.description ? <span className="text-xs text-text-secondary [overflow-wrap:anywhere]">{option.description}</span> : null}
              </span>
              <span className="max-w-[45%] shrink-0 text-right font-mono text-[11px] text-text-muted [overflow-wrap:anywhere]">
                ${option.mention}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
