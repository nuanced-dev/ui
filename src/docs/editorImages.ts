import { Facet, StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, dropCursor, WidgetType } from "@codemirror/view";
import type { InsertedImage } from "../shared/types.js";
import { setFocused } from "./editorReveal.js";
import { expandButton, isMediaControl, mediaControls, removeButton } from "./editorMediaControls.js";
import { VIDEO_FORMATS, isVideoName } from "../shared/videos.js";

export function plainAlt(alt: string): string {
  return alt.replace(/\\([\\[\]])/g, "$1").trim();
}

export function isLocalImage(destination: string | undefined): destination is string {
  return !!destination && !/^<?\s*([a-z][a-z0-9+.-]*:|[/\\])/i.test(destination.trim());
}

export function mediaFileName(destination: string): string {
  const file = destination.split(/[?#]/)[0]!.split("/").pop() ?? "";
  try {
    return decodeURIComponent(file);
  } catch {
    return file;
  }
}

export class ImageWidget extends WidgetType {
  constructor(readonly destination: string | undefined, readonly alt: string, readonly editing: boolean, readonly removable = false, readonly expandable = false) {
    super();
  }
  eq(other: ImageWidget) {
    return other.destination === this.destination && other.alt === this.alt && other.editing === this.editing && other.removable === this.removable && other.expandable === this.expandable;
  }
  toDOM(view: EditorView) {
    const span = document.createElement("span");
    span.className = this.editing ? "md-image md-image-editing" : "md-image";
    const alt = plainAlt(this.alt);
    const support = view.state.facet(imageSupport);
    const local = Boolean(support) && isLocalImage(this.destination);
    const content = local && this.removable ? span.appendChild(document.createElement("span")) : span;
    const label = (text: string, className: string, title?: string) => {
      span.classList.add(className);
      content.textContent = text;
      if (title) span.title = title;
    };
    if (!support || !isLocalImage(this.destination)) {
      if (!this.editing) label(`[${alt || "image"}]`, "md-image-label", this.destination ? "Nuanced shows images from this repository only." : undefined);
      return span;
    }
    const name = alt || mediaFileName(this.destination) || "Image";
    if (this.removable) {
      span.classList.add("md-media-removable");
      span.append(removeButton(view, span, "image", name, this.editing));
    }
    const show = (url: string) => {
      const image = document.createElement("img");
      image.alt = alt;
      image.draggable = false;
      image.addEventListener("load", () => view.requestMeasure());
      image.addEventListener("error", () => label(`[${alt || "image"}] could not be shown`, "md-image-missing"));
      image.src = url;
      content.replaceChildren(this.expandable && view.state.facet(mediaControls) ? expandButton(view, image, name) : image);
    };
    const ready = support.loaded(this.destination);
    if (ready) show(ready);
    else {
      const destination = this.destination;
      label(alt || "Image", "md-image-loading");
      const hint = setTimeout(() => {
        if (span.classList.contains("md-image-loading")) content.textContent = `${alt || "Image"}: waiting for it to sync`;
      }, SYNC_HINT_MS);
      const attempt = (failures: number) => {
        support.load(destination).then(
          (url) => {
            clearTimeout(hint);
            span.classList.remove("md-image-loading", "md-image-missing");
            span.removeAttribute("title");
            show(url);
          },
          (error: unknown) => {
            clearTimeout(hint);
            span.classList.remove("md-image-loading");
            label(`[${alt || "image"}] ${error instanceof Error ? error.message : String(error)}`, "md-image-missing", destination);
            retries.set(span, setTimeout(() => {
              if (span.isConnected) attempt(failures + 1);
            }, Math.min(RETRY_LIMIT_MS, RETRY_MS * 2 ** failures)));
          },
        );
      };
      attempt(0);
    }
    return span;
  }
  destroy(dom: HTMLElement) {
    clearTimeout(retries.get(dom));
    retries.delete(dom);
  }
  ignoreEvent(event: Event) {
    return isMediaControl(event.target);
  }
}

const SYNC_HINT_MS = 3000;
const RETRY_MS = 5000;
const RETRY_LIMIT_MS = 60_000;
const retries = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

export interface ImageSupport {
  load(destination: string): Promise<string>;
  loaded(destination: string): string | undefined;
  add(files: File[]): Promise<InsertedImage[]>;
  addVideos(files: File[]): Promise<InsertedImage[]>;
  choose(): Promise<InsertedImage[]>;
  failed(message: string): void;
}

const imageSupport = Facet.define<ImageSupport, ImageSupport | undefined>({ combine: (values) => values[0] });

const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const IMAGE_FILE = /\.(png|jpe?g|webp|gif)$/i;
const UNSUPPORTED = `Nuanced can add PNG, JPEG, WebP and GIF images and ${VIDEO_FORMATS} videos.`;

function isImageFile(file: File): boolean {
  return IMAGE_MIME_TYPES.includes(file.type) || (!file.type && IMAGE_FILE.test(file.name));
}

function isVideoFile(file: File): boolean {
  return !isImageFile(file) && (file.type.startsWith("video/") || isVideoName(file.name));
}

function isMediaFile(file: File): boolean {
  return isImageFile(file) || isVideoFile(file);
}

interface PendingImage {
  id: number;
  from: number;
  to: number;
  visible: boolean;
  label: string;
}

const addPending = StateEffect.define<PendingImage>();
const removePending = StateEffect.define<number>();

class AddingImage extends WidgetType {
  constructor(readonly label: string) {
    super();
  }
  eq(other: AddingImage) {
    return other.label === this.label;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "md-image-adding";
    span.setAttribute("role", "status");
    span.textContent = this.label;
    return span;
  }
}

const pendingImages = StateField.define<readonly PendingImage[]>({
  create: () => [],
  update(value, tr) {
    let next = tr.docChanged
      ? value.map((pending) => {
          const from = tr.changes.mapPos(pending.from, -1);
          return { ...pending, from, to: Math.max(from, tr.changes.mapPos(pending.to, -1)) };
        })
      : value;
    for (const effect of tr.effects) {
      if (effect.is(addPending)) next = [...next, effect.value];
      if (effect.is(removePending)) next = next.filter((pending) => pending.id !== effect.value);
    }
    return next;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (pending) =>
      Decoration.set(
        pending.filter((entry) => entry.visible).map((entry) => Decoration.widget({ widget: new AddingImage(entry.label), side: 1 }).range(entry.to)),
        true,
      ),
    ),
});

let pendingIds = 0;

function insertWhenReady(view: EditorView, range: { from: number; to: number }, task: Promise<InsertedImage[]>, userEvent: string, visible = true, label = "Adding image…"): void {
  const support = view.state.facet(imageSupport);
  const id = (pendingIds += 1);
  view.dispatch({ effects: addPending.of({ id, ...range, visible, label }) });
  const settle = (images: InsertedImage[]) => {
    if (!view.dom.isConnected) return;
    const pending = view.state.field(pendingImages).find((entry) => entry.id === id);
    if (!pending) return;
    if (!images.length) {
      view.dispatch({ effects: removePending.of(id) });
      return;
    }
    const { doc } = view.state;
    const atEnd = pending.from === doc.length && doc.length > 0;
    const text = doc.toString();
    const prefix = atEnd && !text.endsWith("\n\n") ? (text.endsWith("\n") ? "\n" : "\n\n") : "";
    const insert = prefix + images.map((image) => `![${image.alt}](${image.src})`).join("\n");
    const altFrom = pending.from + prefix.length + 2;
    view.dispatch({
      changes: { from: pending.from, to: pending.to, insert },
      selection: { anchor: altFrom, head: altFrom + images[0].alt.length },
      effects: removePending.of(id),
      userEvent,
      scrollIntoView: true,
    });
    view.focus();
  };
  task.then(settle, (error: unknown) => {
    if (view.dom.isConnected) view.dispatch({ effects: removePending.of(id) });
    support?.failed(error instanceof Error ? error.message : String(error));
  });
}

const caretPlaced = StateField.define<boolean>({
  create: () => false,
  update: (placed, tr) =>
    placed || tr.isUserEvent("select") || tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.effects.some((effect) => effect.is(setFocused) && effect.value),
});

function insertionRange(view: EditorView): { from: number; to: number } {
  const { main } = view.state.selection;
  if (!view.state.field(caretPlaced)) return { from: view.state.doc.length, to: view.state.doc.length };
  return { from: main.from, to: main.to };
}

function addFiles(view: EditorView, files: File[], range: { from: number; to: number }, userEvent: string): void {
  const support = view.state.facet(imageSupport);
  if (!support) return;
  const images = files.filter(isImageFile);
  const videos = files.filter(isVideoFile);
  const skipped = files.filter((file) => !isMediaFile(file));
  if (skipped.length) support.failed(`${skipped.map((file) => file.name || "This file").join(", ")} ${skipped.length === 1 ? "is not an image or video" : "are not images or videos"}. ${UNSUPPORTED}`);
  if (images.length) insertWhenReady(view, range, support.add(images), userEvent);
  if (videos.length) insertWhenReady(view, range, support.addVideos(videos), userEvent, true, videos.length === 1 ? "Adding video…" : `Adding ${videos.length} videos…`);
}

function pastedImages(data: DataTransfer): File[] {
  const files = Array.from(data.files).filter(isMediaFile);
  if (!files.length) return [];
  const text = data.getData("text/plain").trim();
  return !text || files.some((file) => file.name === text) || ((IMAGE_FILE.test(text) || isVideoName(text)) && !text.includes("\n")) ? files : [];
}

function acceptFiles(event: DragEvent, view: EditorView): void {
  if (event.dataTransfer?.types.includes("Files") && view.state.facet(imageSupport)) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }
}

const imageInput = EditorView.domEventHandlers({
  paste(event, view) {
    if (!event.clipboardData || !view.state.facet(imageSupport)) return false;
    const files = pastedImages(event.clipboardData);
    if (!files.length) return false;
    event.preventDefault();
    addFiles(view, files, view.state.selection.main, "input.paste");
    return true;
  },
  dragover(event, view) {
    acceptFiles(event, view);
    return false;
  },
  drop(event, view) {
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (!files.length || !view.state.facet(imageSupport)) return false;
    event.preventDefault();
    const position = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head;
    addFiles(view, files, { from: position, to: position }, "input.drop");
    return true;
  },
});

export function imageDropZone(view: EditorView, page: HTMLElement): () => void {
  const around = (event: DragEvent) => !event.defaultPrevented && !view.contentDOM.contains(event.target as Node);
  const over = (event: DragEvent) => {
    if (around(event)) acceptFiles(event, view);
  };
  const drop = (event: DragEvent) => {
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (!around(event) || !files.length || !view.state.facet(imageSupport)) return;
    event.preventDefault();
    const below = event.clientY >= view.contentDOM.getBoundingClientRect().bottom;
    const position = below ? view.state.doc.length : view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
    addFiles(view, files, { from: position, to: position }, "input.drop");
  };
  page.addEventListener("dragover", over);
  page.addEventListener("drop", drop);
  return () => {
    page.removeEventListener("dragover", over);
    page.removeEventListener("drop", drop);
  };
}

export function insertImage(view: EditorView): boolean {
  const support = view.state.facet(imageSupport);
  if (!support) return false;
  insertWhenReady(view, insertionRange(view), support.choose(), "input.paste", false);
  return true;
}

export function images(support: ImageSupport): Extension {
  return [imageSupport.of(support), pendingImages, caretPlaced, imageInput, dropCursor()];
}
