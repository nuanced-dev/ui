import type { ThreadHost } from "../../host.js";
import { validateExternalPreviewUrl } from "../../shared/urlValidation.js";

export async function openPreviewExternalLink(host: ThreadHost, raw: string): Promise<{ ok: boolean; reason?: string }> {
  const validation = validateExternalPreviewUrl(raw);
  if (!validation.ok) return validation;
  try { return await host.openPreviewExternal({ url: validation.normalizedUrl }); }
  catch { return { ok: false, reason: "open_failed" }; }
}
