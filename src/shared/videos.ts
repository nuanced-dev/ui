export const VIDEO_EXTENSIONS = [".mp4", ".m4v", ".mov", ".qt", ".3gp", ".3g2", ".webm", ".mkv", ".avi", ".ogv", ".ts", ".m2ts", ".mts", ".mpg", ".mpeg", ".flv", ".wmv", ".asf"];

export const VIDEO_FORMATS = "MP4, MOV, M4V, WebM, MKV, AVI, MPEG, MPEG-TS, 3GP, Ogg, FLV and WMV";

export function isVideoName(name: string): boolean {
  const match = /\.[^./\\]+$/.exec(name.replace(/[?#].*$/, ""));
  return Boolean(match && VIDEO_EXTENSIONS.includes(match[0].toLowerCase()));
}

export type VideoPhase =
  | "local"
  | "uploading"
  | "upload-retrying"
  | "upload-failed"
  | "synced"
  | "waiting"
  | "downloading"
  | "download-retrying"
  | "downloaded"
  | "unavailable";

export interface VideoStatus {
  phase: VideoPhase;
  name: string;
  size?: number;
  transferred?: number;
  message?: string;
  path?: string;
  url?: string;
  retryable?: boolean;
}

export type PlaybackPhase = "preparing" | "ready" | "unsupported";

export interface VideoPlaybackStatus {
  phase: PlaybackPhase;
  url?: string;
  message?: string;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000 * 1000) return `${Math.max(1, Math.round(bytes / 1000))} KB`;
  if (bytes < 1000 * 1000 * 1000) return `${(bytes / (1000 * 1000)).toFixed(bytes < 10 * 1000 * 1000 ? 1 : 0)} MB`;
  return `${(bytes / (1000 * 1000 * 1000)).toFixed(2)} GB`;
}
