import { Facet } from "@codemirror/state";
import { type EditorView, WidgetType } from "@codemirror/view";
import { formatBytes, isVideoName, type VideoPlaybackStatus, type VideoStatus } from "../shared/videos.js";
import { ImageWidget, isLocalImage, mediaFileName, plainAlt } from "./editorImages.js";
import { removeButton } from "./editorMediaControls.js";

export interface VideoSupport {
  status(src: string): Promise<VideoStatus & { playback?: VideoPlaybackStatus }>;
  playback(src: string, retry?: boolean): Promise<VideoPlaybackStatus>;
  retry(): Promise<void>;
  reveal(src: string): Promise<void>;
  copyPath(src: string): Promise<string>;
  subscribe(listener: () => void): () => void;
  failed(message: string): void;
}

export const videoSupport = Facet.define<VideoSupport, VideoSupport | undefined>({ combine: (values) => values[0] });

const cleanups = new WeakMap<HTMLElement, () => void>();
const PLAYBACK_COPY = "Playing a converted copy. The original file is unchanged.";

function percent(status: VideoStatus): string {
  if (!status.size) return "";
  return ` · ${Math.min(100, Math.floor(((status.transferred ?? 0) / status.size) * 100))}% of ${formatBytes(status.size)}`;
}

export function describeVideo(status: VideoStatus): string {
  switch (status.phase) {
    case "local":
      return "Original on this Mac";
    case "uploading":
      return `Uploading the original${percent(status)}`;
    case "upload-retrying":
      return `Upload paused: ${status.message ?? "connection lost"} Nuanced will retry.`;
    case "upload-failed":
      return `Not synced: ${status.message ?? "the upload failed."}`;
    case "synced":
      return "Synced · original on this Mac";
    case "waiting":
      return status.message ?? "Waiting for this video to sync.";
    case "downloading":
      return `Downloading the original${percent(status)}`;
    case "download-retrying":
      return `Download paused: ${status.message ?? "connection lost"} Nuanced will retry.`;
    case "downloaded":
      return "Synced · original downloaded to this Mac";
    case "unavailable":
      return status.message ?? "This video isn't available on this Mac.";
  }
}

function button(label: string, action: () => Promise<unknown>, support: VideoSupport): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "md-video-action";
  element.textContent = label;
  element.addEventListener("mousedown", (event) => event.preventDefault());
  element.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    action().catch((error: unknown) => support.failed(error instanceof Error ? error.message : String(error)));
  });
  return element;
}

export class VideoWidget extends WidgetType {
  constructor(readonly destination: string, readonly alt: string, readonly editing: boolean, readonly removable = false) {
    super();
  }

  eq(other: VideoWidget) {
    return other instanceof VideoWidget && other.destination === this.destination && other.alt === this.alt && other.editing === this.editing && other.removable === this.removable;
  }

  toDOM(view: EditorView) {
    const root = document.createElement("span");
    root.className = this.editing ? "md-video md-video-editing" : "md-video";
    root.contentEditable = "false";
    root.addEventListener("mousedown", (event) => event.preventDefault());
    const support = view.state.facet(videoSupport);
    const alt = plainAlt(this.alt);
    if (!support) {
      root.textContent = `[${alt || "video"}]`;
      return root;
    }
    const src = this.destination;
    const frame = document.createElement("span");
    frame.className = "md-video-frame";
    const stage = this.removable ? frame.appendChild(document.createElement("span")) : frame;
    if (this.removable) {
      stage.className = "md-video-stage";
      root.classList.add("md-media-removable");
      frame.append(removeButton(view, root, "video", alt || mediaFileName(src) || "Video", this.editing));
    }
    const meta = document.createElement("span");
    meta.className = "md-video-meta";
    const name = document.createElement("span");
    name.className = "md-video-name";
    const state = document.createElement("span");
    state.className = "md-video-state";
    state.setAttribute("role", "status");
    const note = document.createElement("span");
    note.className = "md-video-playback";
    const actions = document.createElement("span");
    actions.className = "md-video-actions";
    meta.append(name, state, note, actions);
    root.append(frame, meta);

    let video: HTMLVideoElement | undefined;
    let source: string | undefined;
    let playback: VideoPlaybackStatus | undefined;
    let asked = false;
    let disposed = false;

    const askForCopy = (retry = false) => {
      if (asked && !retry) return;
      asked = true;
      support.playback(src, retry).then((next) => {
        playback = next;
        render(latest);
      }, (error: unknown) => {
        playback = { phase: "unsupported", message: error instanceof Error ? error.message : String(error) };
        render(latest);
      });
    };

    const attach = (url: string) => {
      if (source === url && video) return;
      source = url;
      video?.remove();
      const element = document.createElement("video");
      element.controls = true;
      element.preload = "metadata";
      element.playsInline = true;
      if (alt) element.setAttribute("aria-label", alt);
      element.addEventListener("loadedmetadata", () => {
        view.requestMeasure();
        if (element.videoWidth === 0 && url !== playback?.url) askForCopy();
      });
      element.addEventListener("error", () => {
        if (url !== playback?.url) askForCopy();
        else {
          playback = { phase: "unsupported", message: "Nuanced couldn't play the converted copy either. The original file is unchanged." };
          render(latest);
        }
      });
      element.src = url;
      video = element;
      stage.replaceChildren(element);
    };

    let latest: (VideoStatus & { playback?: VideoPlaybackStatus }) | undefined;
    const render = (status: typeof latest) => {
      if (disposed || !status) return;
      if (status.playback && (!playback || status.playback.phase !== "preparing" || playback.phase === "preparing")) playback = status.playback;
      name.textContent = [alt || status.name, status.size ? formatBytes(status.size) : ""].filter(Boolean).join(" · ");
      state.textContent = describeVideo(status);
      note.textContent = playback?.phase === "preparing" ? "Preparing a playable copy…"
        : playback?.phase === "ready" && playback.url ? PLAYBACK_COPY
        : playback?.phase === "unsupported" ? playback.message ?? "Nuanced can't play this format on this Mac. The original file is kept unchanged."
        : "";
      root.dataset.phase = status.phase;
      root.dataset.playback = playback?.phase ?? "native";
      const transferring = status.phase === "uploading" || status.phase === "downloading";
      root.style.setProperty("--md-video-progress", transferring && status.size ? String((status.transferred ?? 0) / status.size) : "0");
      const url = playback?.phase === "ready" && playback.url ? playback.url : status.url;
      if (url && playback?.phase !== "unsupported") attach(url);
      else if (!url) {
        video?.remove();
        video = undefined;
        source = undefined;
        const placeholder = document.createElement("span");
        placeholder.className = "md-video-placeholder";
        placeholder.textContent = transferring ? "Video will appear when the original is on this Mac" : "Video not on this Mac";
        stage.replaceChildren(placeholder);
      } else if (playback?.phase === "unsupported") {
        video?.remove();
        video = undefined;
        source = undefined;
        stage.replaceChildren();
      }
      const buttons: HTMLButtonElement[] = [];
      if (status.retryable) buttons.push(button("Retry", () => support.retry(), support));
      if (playback?.phase === "unsupported") buttons.push(button("Try again", async () => { askForCopy(true); }, support));
      if (status.path) {
        buttons.push(button("Show in Finder", () => support.reveal(src), support));
        buttons.push(button("Copy path", () => support.copyPath(src), support));
      }
      actions.replaceChildren(...buttons);
    };

    const refresh = () => {
      support.status(src).then((status) => {
        latest = status;
        render(status);
      }, (error: unknown) => {
        state.textContent = error instanceof Error ? error.message : String(error);
        root.dataset.phase = "unavailable";
      });
    };
    const unsubscribe = support.subscribe(refresh);
    cleanups.set(root, () => {
      disposed = true;
      unsubscribe();
      video?.pause();
      video?.removeAttribute("src");
      video?.load();
    });
    state.textContent = "Loading video…";
    name.textContent = alt || src.split("/").pop() || "Video";
    refresh();
    return root;
  }

  destroy(dom: HTMLElement) {
    cleanups.get(dom)?.();
    cleanups.delete(dom);
  }

  ignoreEvent() {
    return true;
  }
}

export function mediaWidget(destination: string | undefined, alt: string, editing: boolean, controls: { remove: boolean; expand: boolean } = { remove: false, expand: false }): WidgetType {
  if (isLocalImage(destination) && isVideoName(destination)) return new VideoWidget(destination, alt, editing, controls.remove);
  return new ImageWidget(destination, alt, editing, controls.remove, controls.expand);
}
