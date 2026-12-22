import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { ComposerSettingKey } from "./composerSettingsLayout.js";

type SettingsMenuKey = ComposerSettingKey | "overflow";
type TriggerKey = SettingsMenuKey | "attach";

export function useComposerSettingsLayout({
  keys, attachments, labelsKey,
  composerRootRef,
  textareaRef
}: {
  keys: readonly ComposerSettingKey[];
  attachments: boolean;
  labelsKey: string;
  composerRootRef: RefObject<HTMLDivElement | null>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const [visibleSettingCount, setVisibleSettingCount] = useState<number>(keys.length);
  const visibleSettingCountRef = useRef(visibleSettingCount);
  const [activeMenu, setActiveMenu] = useState<SettingsMenuKey | null>(null);
  const activeMenuRef = useRef(activeMenu);
  const footerModelsRef = useRef<HTMLDivElement>(null);
  const settingsMeasureRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Partial<Record<TriggerKey, HTMLButtonElement | null>>>({});
  const menuContentRefs = useRef<Partial<Record<SettingsMenuKey, HTMLDivElement | null>>>({});
  const layoutDismissedMenus = useRef(new Set<SettingsMenuKey>());
  const pendingFocus = useRef<{ previousCount: number; source: Element | null } | null>(null);

  const onMenuOpenChange = useCallback((key: SettingsMenuKey, open: boolean): void => {
    if (open || activeMenuRef.current === key) {
      activeMenuRef.current = open ? key : null;
      setActiveMenu(activeMenuRef.current);
    }
  }, []);

  const updateSettingsLayout = useCallback((): void => {
    const footer = footerModelsRef.current;
    const measure = settingsMeasureRef.current;
    if (!footer || !measure) {
      return;
    }
    const availableWidth = footer.getBoundingClientRect().width;
    const measureWidth = (key: TriggerKey): number =>
      measure.querySelector<HTMLElement>(`[data-composer-measure="${key}"]`)?.getBoundingClientRect().width ?? 0;
    const attachWidth = attachments ? measureWidth("attach") : 0;
    const overflowWidth = measureWidth("overflow");
    const settingWidths = keys.map(measureWidth);
    if ([availableWidth, overflowWidth, ...settingWidths].some((width) => !Number.isFinite(width) || width <= 0)) {
      return;
    }
    const gap = Number.parseFloat(window.getComputedStyle(footer).columnGap) || 0;
    const nextCount = getVisibleComposerSettingCount({ availableWidth, attachWidth, overflowWidth, settingWidths, gap });
    const previousCount = visibleSettingCountRef.current;
    if (nextCount === previousCount) {
      return;
    }

    const menu = activeMenuRef.current;
    const menuDisappears = menu !== null &&
      (menu === "overflow" || keys.indexOf(menu) >= nextCount);
    const focusedElement = document.activeElement;
    const removedTriggerFocused = keys.slice(nextCount, previousCount)
      .some((key) => triggerRefs.current[key] === focusedElement);
    const overflowTriggerRemoved = nextCount === keys.length &&
      triggerRefs.current.overflow === focusedElement;
    const affectedMenuFocused = menuDisappears && menu !== null &&
      (menuContentRefs.current[menu]?.contains(focusedElement) || triggerRefs.current[menu] === focusedElement);

    if (removedTriggerFocused || overflowTriggerRemoved || affectedMenuFocused) {
      pendingFocus.current = { previousCount, source: focusedElement };
    }
    if (menuDisappears && menu !== null) {
      layoutDismissedMenus.current.add(menu);
      activeMenuRef.current = null;
      setActiveMenu(null);
    }
    visibleSettingCountRef.current = nextCount;
    setVisibleSettingCount(nextCount);
  }, [keys, attachments]);

  useLayoutEffect(() => {
    updateSettingsLayout();
  }, [labelsKey, updateSettingsLayout]);

  useEffect(() => {
    const footer = footerModelsRef.current;
    const measure = settingsMeasureRef.current;
    window.addEventListener("resize", updateSettingsLayout);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(updateSettingsLayout);
    if (footer) observer?.observe(footer);
    measure?.querySelectorAll("[data-composer-measure]").forEach((node) => observer?.observe(node));
    return () => {
      window.removeEventListener("resize", updateSettingsLayout);
      observer?.disconnect();
    };
  }, [updateSettingsLayout]);

  useLayoutEffect(() => {
    const request = pendingFocus.current;
    if (!request) return;
    pendingFocus.current = null;
    const focusedElement = document.activeElement;
    if (focusedElement !== request.source && focusedElement !== document.body && focusedElement?.isConnected) return;
    const newlyVisible = keys.slice(request.previousCount, visibleSettingCount);
    const preferredKeys: TriggerKey[] = visibleSettingCount < keys.length ? ["overflow"] : [...newlyVisible];
    const candidates = [...preferredKeys, ...keys.slice(0, visibleSettingCount), "attach" as const]
      .map((key) => triggerRefs.current[key]);
    const target = [...candidates, textareaRef.current].find((element) => element?.isConnected && !element.disabled);
    (target ?? composerRootRef.current?.querySelector<HTMLElement>(".composer-shell"))?.focus({ preventScroll: true });
  }, [keys, visibleSettingCount, composerRootRef, textareaRef]);

  const onMenuCloseAutoFocus = useCallback((key: SettingsMenuKey, event: Event): void => {
    if (layoutDismissedMenus.current.delete(key)) {
      event.preventDefault();
    }
  }, []);

  return {
    visibleSettingCount,
    activeMenu,
    footerModelsRef,
    settingsMeasureRef,
    triggerRefs,
    menuContentRefs,
    onMenuOpenChange,
    onMenuCloseAutoFocus
  };
}

const COMPOSER_SETTINGS_FIT_TOLERANCE = 0.5;

function getVisibleComposerSettingCount({
  availableWidth,
  attachWidth,
  overflowWidth,
  settingWidths,
  gap
}: {
  availableWidth: number;
  attachWidth: number;
  overflowWidth: number;
  settingWidths: readonly number[];
  gap: number;
}): number {
  for (let count = settingWidths.length; count >= 0; count -= 1) {
    const hasOverflow = count < settingWidths.length;
    const requiredWidth = attachWidth +
      settingWidths.slice(0, count).reduce((total, width) => total + width, 0) +
      (hasOverflow ? overflowWidth : 0) + gap * Math.max(0, count + Number(hasOverflow) - Number(!attachWidth));
    if (requiredWidth <= availableWidth + COMPOSER_SETTINGS_FIT_TOLERANCE) {
      return count;
    }
  }
  return 0;
}
