import { useComposerOptions } from "../../../host.js";
import { useCallback, type ReactElement, type ReactNode, type RefObject } from "react";
import {
  CODEX_SERVICE_TIER_OPTIONS,
  type CodexApprovalMode,
  type CodexServiceTier
} from "../../../shared/models.js";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from "../../../components/ui/dropdown-menu.js";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, MoreHorizontalIcon, PlusIcon } from "../../../components/ui/icons.js";
import { formatModelDisplayName, formatReasoningEffortLabel } from "../composerUtils.js";
import { COMPOSER_SETTING_ORDER, type ComposerSettingKey } from "../composerSettingsLayout.js";
import { useComposerSettingsLayout } from "../useComposerSettingsLayout.js";

export const APPROVAL_MODE_MENU_OPTIONS: ReadonlyArray<{
  mode: CodexApprovalMode;
  label: string;
  description: string;
}> = [
  {
    mode: "ask",
    label: "Ask",
    description: "Prompt you before Codex executes any action requiring approval."
  },
  {
    mode: "auto",
    label: "Auto",
    description: "Let Codex auto-review approval requests first."
  },
  {
    mode: "full-auto",
    label: "Full Auto",
    description: "Run without approval prompts using full access."
  }
];

type ComposerSetting = {
  key: ComposerSettingKey;
  label: string;
  disabled: boolean;
  triggerId: string;
  rowLabel: string;
  menuHeading: string;
  menuClassName?: string;
  submenuClassName?: string;
  renderItems: () => ReactElement | ReactElement[];
};

export function ComposerSettingsMenus({
  composerRootRef,
  textareaRef,
  renderAttach,
  idPrefix,
  models,
  modelId,
  unknownModelLabel = "Select a model",
  reasoningOptions,
  reasoning,
  serviceTiers,
  serviceTier,
  approvalMode,
  disabled,
  onModelChange,
  onReasoningChange,
  onServiceTierChange,
  onApprovalModeChange,
  title
}: {
  composerRootRef: RefObject<HTMLDivElement | null>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  renderAttach: (ref: (node: HTMLButtonElement | null) => void) => ReactNode;
  idPrefix: string;
  models: ReadonlyArray<{ id: string; displayName: string }>;
  modelId?: string;
  unknownModelLabel?: string;
  reasoningOptions: readonly string[];
  reasoning?: string;
  serviceTiers: readonly CodexServiceTier[];
  serviceTier?: CodexServiceTier;
  approvalMode?: CodexApprovalMode;
  disabled: Record<ComposerSettingKey, boolean>;
  onModelChange: (modelId: string) => void;
  onReasoningChange: (reasoningEffort: string) => void;
  onServiceTierChange: (serviceTier: CodexServiceTier) => void;
  onApprovalModeChange?: (approvalMode: CodexApprovalMode) => void;
  title?: string;
}): ReactElement {
  const selectedModelLabel = models.find((model) => model.id === modelId)?.displayName;
  const modelControlLabel = selectedModelLabel ? formatModelDisplayName(selectedModelLabel) : unknownModelLabel;
  const reasoningControlLabel = reasoning ? formatReasoningEffortLabel(reasoning) : "Default";
  const serviceTierOptions = CODEX_SERVICE_TIER_OPTIONS.filter(([tier]) => serviceTiers.includes(tier));
  const speedLabel = CODEX_SERVICE_TIER_OPTIONS.find(([tier]) => tier === serviceTier)?.[1] ?? "Standard";
  const effectiveApprovalMode = approvalMode ?? "auto";
  const approvalModeLabel =
    APPROVAL_MODE_MENU_OPTIONS.find((option) => option.mode === effectiveApprovalMode)?.label ?? "Auto";

  const renderModelItems = useCallback((): ReactElement[] =>
    models.map((model) => (
      <DropdownMenuItem key={model.id} onSelect={() => onModelChange(model.id)}>
        <span className="flex-1 truncate">{formatModelDisplayName(model.displayName)}</span>
        {model.id === modelId && (
          <CheckIcon className="ml-2 shrink-0" />
        )}
      </DropdownMenuItem>
    )), [models, modelId, onModelChange]);
  const renderReasoningItems = useCallback((): ReactElement | ReactElement[] =>
    reasoningOptions.length === 0 ? (
      <DropdownMenuItem disabled>Default</DropdownMenuItem>
    ) : (
      reasoningOptions.map((effort) => (
        <DropdownMenuItem key={effort} onSelect={() => onReasoningChange(effort)}>
          <span className="flex-1">{formatReasoningEffortLabel(effort)}</span>
          {effort === reasoning && (
            <CheckIcon className="ml-2 shrink-0" />
          )}
        </DropdownMenuItem>
      ))
    ), [reasoning, reasoningOptions, onReasoningChange]);
  const renderServiceTierItems = useCallback((): ReactElement[] =>
    serviceTierOptions.map(([tier, label]) => (
      <DropdownMenuItem key={tier} onSelect={() => onServiceTierChange(tier)}>
        <span className="flex-1">{label}</span>
        {(serviceTier ?? "flex") === tier && (
          <CheckIcon className="ml-2 shrink-0" />
        )}
      </DropdownMenuItem>
    )), [onServiceTierChange, serviceTier, serviceTierOptions]);
  const renderApprovalModeItems = useCallback((): ReactElement[] =>
    APPROVAL_MODE_MENU_OPTIONS.map((option) => (
      <DropdownMenuItem
        key={option.mode}
        className="items-start gap-3 py-2.5"
        onSelect={() => onApprovalModeChange?.(option.mode)}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium text-[color:var(--text-primary)]">{option.label}</span>
          <span className="whitespace-normal text-[11px] leading-[1.35] text-[color:var(--text-secondary)]">
            {option.description}
          </span>
        </span>
        {effectiveApprovalMode === option.mode && (
          <CheckIcon className="mt-0.5 shrink-0" />
        )}
      </DropdownMenuItem>
    )), [effectiveApprovalMode, onApprovalModeChange]);

  const settingsByKey: Record<ComposerSettingKey, Omit<ComposerSetting, "key">> = {
    model: {
      label: modelControlLabel,
      disabled: disabled.model,
      triggerId: `${idPrefix}-model-select`,
      rowLabel: "Model",
      menuHeading: "Select model",
      submenuClassName: "composer-compact-settings-submenu",
      renderItems: renderModelItems
    },
    reasoning: {
      label: reasoningControlLabel,
      disabled: disabled.reasoning,
      triggerId: `${idPrefix}-reasoning-select`,
      rowLabel: "Reasoning",
      menuHeading: "Reasoning effort",
      renderItems: renderReasoningItems
    },
    speed: {
      label: speedLabel,
      disabled: disabled.speed,
      triggerId: `${idPrefix}-fast-mode-select`,
      rowLabel: "Speed",
      menuHeading: "Change Speed",
      renderItems: renderServiceTierItems
    },
    approval: {
      label: approvalModeLabel,
      disabled: disabled.approval,
      triggerId: `${idPrefix}-approval-mode-select`,
      rowLabel: "Approval",
      menuHeading: "Approval",
      menuClassName: "w-72",
      submenuClassName: "w-72",
      renderItems: renderApprovalModeItems
    }
  };
  const options = useComposerOptions();
  const keys = options.settings ?? COMPOSER_SETTING_ORDER;
  const attachments = options.attachments !== false;
  const settings = keys.map((key) => ({ key, ...settingsByKey[key] }));
  const {
    visibleSettingCount,
    activeMenu,
    footerModelsRef,
    settingsMeasureRef,
    triggerRefs,
    menuContentRefs,
    onMenuOpenChange,
    onMenuCloseAutoFocus
  } = useComposerSettingsLayout({
    keys, attachments,
    labelsKey: JSON.stringify(settings.map((setting) => setting.label)),
    composerRootRef,
    textareaRef
  });
  const hiddenSettings = settings.slice(visibleSettingCount);
  const compactSettingsDisabled = hiddenSettings.every((setting) => setting.disabled);
  const renderSettingsHeading = (setting: ComposerSetting): ReactElement => (
    <DropdownMenuLabel className="flex items-center justify-between gap-3 font-normal normal-case tracking-normal">
      <span>{setting.menuHeading}</span>
    </DropdownMenuLabel>
  );

  return (
    <div
      ref={footerModelsRef}
      className="composer-footer-models flex items-center min-w-0"
      title={title}
    >
      {attachments && renderAttach((node) => { triggerRefs.current.attach = node; })}
      <div ref={settingsMeasureRef} aria-hidden="true" className="composer-settings-measure">
        <span className="composer-dropdown-trigger composer-attach-trigger" data-composer-measure="attach">
          <PlusIcon className="size-3.5" />
        </span>
        {settings.map((setting) => (
          <span key={setting.key} className="composer-dropdown-trigger" data-composer-measure={setting.key}>
            <span className="truncate">{setting.label}</span>
            <ChevronDownIcon className="composer-dropdown-caret size-3.5" />
          </span>
        ))}
        <span className="composer-dropdown-trigger composer-attach-trigger" data-composer-measure="overflow">
          <MoreHorizontalIcon className="size-3.5" />
        </span>
      </div>
      {settings.slice(0, visibleSettingCount).map((setting) => (
        <DropdownMenu
          key={setting.key}
          open={activeMenu === setting.key}
          onOpenChange={(open) => onMenuOpenChange(setting.key, open)}
        >
          <DropdownMenuTrigger
            ref={(node) => { triggerRefs.current[setting.key] = node; }}
            className="composer-dropdown-trigger"
            disabled={setting.disabled}
            id={setting.triggerId}
          >
            <span className="truncate">{setting.label}</span>
            <ChevronDownIcon className="composer-dropdown-caret size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            aria-labelledby={setting.triggerId}
            ref={(node) => { menuContentRefs.current[setting.key] = node; }}
            side="top"
            align="start"
            className={setting.menuClassName}
            onCloseAutoFocus={(event) => onMenuCloseAutoFocus(setting.key, event)}
          >
            {renderSettingsHeading(setting)}
            {setting.renderItems()}
          </DropdownMenuContent>
        </DropdownMenu>
      ))}
      {hiddenSettings.length > 0 ? (
        <DropdownMenu
          open={activeMenu === "overflow"}
          onOpenChange={(open) => onMenuOpenChange("overflow", open)}
        >
          <DropdownMenuTrigger
            ref={(node) => { triggerRefs.current.overflow = node; }}
            aria-label="Composer settings"
            className="composer-dropdown-trigger composer-attach-trigger composer-compact-settings-trigger"
            disabled={compactSettingsDisabled}
            id={`${idPrefix}-compact-settings-select`}
          >
            <span className="sr-only">Composer settings</span>
            <MoreHorizontalIcon className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            aria-labelledby={`${idPrefix}-compact-settings-select`}
            ref={(node) => { menuContentRefs.current.overflow = node; }}
            side="top"
            align="start"
            className="composer-compact-settings-menu"
            onCloseAutoFocus={(event) => onMenuCloseAutoFocus("overflow", event)}
          >
            <DropdownMenuLabel className="font-normal normal-case tracking-normal">Settings</DropdownMenuLabel>
            {hiddenSettings.map((setting) => (
              <DropdownMenuSub key={setting.key}>
                <DropdownMenuSubTrigger
                  className="composer-compact-settings-row"
                  data-testid={`${idPrefix}-compact-settings-${setting.key}-row`}
                  disabled={setting.disabled}
                >
                  <span className="composer-compact-settings-row-copy">
                    <span className="composer-compact-settings-row-label">{setting.rowLabel}</span>
                    <span className="composer-compact-settings-row-value">{setting.label}</span>
                  </span>
                  <ChevronRightIcon className="composer-compact-settings-row-caret size-3.5" />
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className={setting.submenuClassName}>
                  {renderSettingsHeading(setting)}
                  {setting.renderItems()}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
