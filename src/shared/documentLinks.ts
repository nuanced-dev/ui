const SEGMENT = /^[A-Za-z0-9._~-]{1,120}$/;

export function documentPathOf(pathname: string): string | undefined {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length !== 3 || pathname.endsWith("//")) return undefined;
  let decoded: string[];
  try { decoded = segments.map((segment) => decodeURIComponent(segment)); } catch { return undefined; }
  if (!decoded.every((segment) => SEGMENT.test(segment))) return undefined;
  return `/${decoded.map((segment) => segment.toLowerCase()).join("/")}`;
}

export function documentUrlPath(value: string, origin: string | undefined): string | undefined {
  if (!origin) return undefined;
  try {
    const url = new URL(value.trim());
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return undefined;
    if (url.origin.toLowerCase() !== new URL(origin).origin.toLowerCase()) return undefined;
    return documentPathOf(url.pathname);
  } catch {
    return undefined;
  }
}

export type LinkSurface = "document" | "table" | "comment";

export function documentPathLabel(documentPath: string): string {
  return documentPath.split("/").slice(2).join("/");
}
