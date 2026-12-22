export const COMPOSER_SETTING_ORDER = ["model", "reasoning", "speed", "approval"] as const;

export type ComposerSettingKey = typeof COMPOSER_SETTING_ORDER[number];
