export type ExternalPreviewUrlValidationResult =
  | { ok: true; normalizedUrl: string }
  | { ok: false; reason: "invalid_url" | "blocked_scheme" };

export function validateExternalPreviewUrl(raw: string): ExternalPreviewUrlValidationResult {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { ok: false, reason: "blocked_scheme" };
    }
    if (parsed.username || parsed.password) return { ok: false, reason: "invalid_url" };
    return { ok: true, normalizedUrl: parsed.toString() };
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
}
