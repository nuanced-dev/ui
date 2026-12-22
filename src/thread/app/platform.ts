export type RendererDesktopPlatform = "macos" | "other";

type NavigatorPlatform = Pick<Navigator, "platform"> & {
  userAgentData?: { platform?: string };
};

export function resolveRendererPlatform(
  navigatorValue: NavigatorPlatform | undefined = typeof navigator === "undefined" ? undefined : navigator
): RendererDesktopPlatform {
  const platform = navigatorValue?.userAgentData?.platform || navigatorValue?.platform || "";
  if (/mac/i.test(platform)) {
    return "macos";
  }
  return "other";
}

export function isMacOSPlatform(): boolean {
  return resolveRendererPlatform() === "macos";
}

export function formatPrimaryShortcut(key: string, isMacOS = isMacOSPlatform()): string {
  return isMacOS ? `⌘${key}` : `Ctrl+${key}`;
}
