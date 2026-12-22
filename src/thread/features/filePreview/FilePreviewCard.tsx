import { getNonce } from "get-nonce";
import { CommandButton } from "../../../detent/ui/CommandButton.js";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { LanguageDescription, type LanguageSupport } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { FileReference } from "../../shared/linkTargets.js";
import { HTML_PREVIEW_SANDBOX } from "../../shared/htmlPreview.js";
import { Button } from "../../components/ui/button.js";
import { FileTextIcon, XIcon } from "../../components/ui/icons.js";
import { isMacOSPlatform } from "../../app/platform.js";
import { cn } from "../../lib/utils.js";
import { MarkdownLink } from "../markdown/markdownLinkRendering.js";
import { markdownUrlTransform, remarkHeadingIds } from "../markdown/markdownHeadings.js";
import { LinkAnchorContext, scrollToHeading, useFilePreviews, type FilePreviewCardState } from "./LinkProvider.js";
import { FilePreviewFind } from "./FilePreviewFind.js";
import { findMatchHighlighter } from "./findInPreview.js";
import { InlineVideo } from "./InlineVideo.js";
import { ImageLightbox } from "../chat/components/ImageLightbox.js";
import { MediaCaption, type MediaAction } from "../chat/media/MediaCaption.js";
import { isMediaPath } from "./artifactLinks.js";

const baseExtensions = [EditorState.readOnly.of(true), EditorView.editable.of(false), EditorView.lineWrapping, findMatchHighlighter];
const plugins = [remarkGfm, remarkHeadingIds];
const components = { a: MarkdownLink, img: () => <span>[Image preview available in chat]</span> };

function referenceLabel(reference: FileReference | undefined, video: boolean): string | undefined {
  if (reference?.time !== undefined) return video ? mediaTimeLabel(reference.time) : undefined;
  if (!reference?.line) return undefined;
  return reference.endLine && reference.endLine !== reference.line ? `L${reference.line}–${reference.endLine}` : `L${reference.line}`;
}

function mediaTimeLabel(time: number): string {
  const whole = Math.floor(time);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const seconds = String(whole % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

function highlightReference(view: EditorView, lineNumber: number, reference: FileReference): number {
  const { doc } = view.state;
  const line = doc.line(Math.min(doc.lines, lineNumber));
  const from = Math.min(line.to, line.from + (reference.column ?? 1) - 1);
  const to = reference.endLine ? doc.line(Math.min(doc.lines, reference.endLine)).to : line.to;
  view.dispatch({ selection: { anchor: from, head: to } });
  return from;
}

export function FilePreviewCard({ card }: { card: FilePreviewCardState }) {
  const previews = useFilePreviews();
  const { file } = card;
  const filename = file?.name;
  const language = useMemo(() => filename
    ? LanguageDescription.matchFilename(languages, filename) ?? LanguageDescription.matchFilename(languages, filename.toLowerCase())
    : null, [filename]);
  const [loadedLanguage, setLoadedLanguage] = useState<{ description: LanguageDescription; support: LanguageSupport }>();
  const [isDarkMode, setIsDarkMode] = useState(() => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setIsDarkMode(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!language) return;
    let cancelled = false;
    void language.load().then((support) => {
      if (!cancelled) setLoadedLanguage({ description: language, support });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [language]);
  const nonce = getNonce();
  const extensions = useMemo(() => [
    ...baseExtensions,
    ...(nonce ? [EditorView.cspNonce.of(nonce)] : []),
    ...(loadedLanguage?.description === language ? [loadedLanguage.support] : []),
  ], [language, loadedLanguage, nonce]);
  const element = useRef<HTMLElement>(null);
  const [editor, setEditor] = useState<EditorView>();
  const preview = useRef<HTMLDivElement>(null);
  const latest = useRef({ card, previews });
  latest.current = { card, previews };
  const reloadedAfterFailure = useRef<number | undefined>(undefined);
  const reloadAfterFailure = () => {
    if (reloadedAfterFailure.current === card.requestId) return;
    reloadedAfterFailure.current = card.requestId;
    void previews?.reloadCard(card.id);
  };
  const saveScroll = (scrollTop: number) => {
    const views = latest.current.previews?.views;
    const view = views?.get(card.id);
    if (view) views?.set(card.id, { ...view, scrollTop });
  };

  useEffect(() => {
    const { card, previews } = latest.current;
    if (card.file && !card.loading) void previews?.reloadCard(card.id);
  }, []);
  useEffect(() => {
    const views = latest.current.previews?.views;
    const view = views?.get(card.id) ?? { scrollTop: 0 };
    if (view.revealedRequestId === card.requestId) return;
    views?.set(card.id, { ...view, revealedRequestId: card.requestId });
    if (!card.auto && !card.pending) element.current?.scrollIntoView?.({ block: "nearest" });
  }, [card.id, card.requestId, card.auto, card.pending]);
  useEffect(() => {
    const node = element.current;
    if (!node) return;
    const load = () => {
      const { card, previews } = latest.current;
      if (card.pending && !previews?.views.get(card.id)?.evicted) previews?.openAuto(card);
    };
    if (typeof IntersectionObserver === "undefined") { load(); return; }
    const observer = new IntersectionObserver(([entry]) => {
      latest.current.previews?.setOnScreen(card.id, entry.isIntersecting);
      if (entry.isIntersecting) load();
    }, { root: scrollParent(node), rootMargin: "100% 0px" });
    observer.observe(node);
    return () => { observer.disconnect(); latest.current.previews?.setOnScreen(card.id, false, false); };
  }, [card.id]);
  useEffect(() => {
    const node = element.current;
    if (!node || card.pending || card.loading || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const views = latest.current.previews?.views;
      if (node.offsetHeight) views?.set(card.id, { scrollTop: 0, ...views.get(card.id), height: node.offsetHeight });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [card.id, card.pending, card.loading]);
  useEffect(() => {
    if (card.text === undefined) return;
    const frame = requestAnimationFrame(() => {
      const { card, previews } = latest.current;
      if (card.text === undefined) return;
      const editorView = card.mode !== "preview" && editor?.dom.isConnected ? editor : undefined;
      if (card.mode !== "preview" && !card.error && !editorView) return;
      const views = previews?.views;
      const file = card.file;
      const positionKey = `${file?.fileId}:${card.requestId}:${card.mode}`;
      const view = views?.get(card.id) ?? { scrollTop: 0 };
      const isNew = view.positionedKey !== positionKey;
      if (isNew) views?.set(card.id, { ...view, positionedKey: positionKey, scrollTop: 0 });
      if (card.mode === "preview" && preview.current) {
        if (isNew && file?.reference?.heading) {
          if (!scrollToHeading(preview.current, file.reference.heading)) previews?.setError("This heading could not be found in the file.");
        } else preview.current.scrollTop = isNew ? 0 : view.scrollTop;
      } else if (editorView) {
        const reference = file?.reference;
        const from = reference?.line ? highlightReference(editorView, reference.line, reference) : undefined;
        if (isNew && from !== undefined) {
          const scroller = editorView.scrollDOM;
          scroller.scrollTop = Math.max(0, editorView.lineBlockAt(from).top - scroller.clientHeight / 2);
        } else editorView.scrollDOM.scrollTop = isNew ? 0 : view.scrollTop;
      }
      if (isNew && !card.auto) element.current?.scrollIntoView?.({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [card.id, card.requestId, card.mode, card.text, file?.fileId, editor]);

  const name = file?.name ?? card.key?.split(/[\\/]/).filter(Boolean).at(-1) ?? card.requested;
  const reference = referenceLabel(file?.reference, file?.format === "video");
  const revealLabel = isMacOSPlatform() ? "Show in Finder" : "Show in folder";
  const source = previews?.source;
  const view = previews?.views.get(card.id);
  const placeholder = card.pending || (card.auto && card.loading && card.text === undefined && !card.mediaUrl);
  const find = previews?.find?.cardId === card.id && card.text !== undefined && !card.error ? previews.find : undefined;
  const isMedia = file ? file.format === "image" || file.format === "video" : isMediaPath(card.key ?? card.requested);
  const anchorAttributes = {
    "data-testid": "file-preview-card",
    "data-anchor-id": card.id,
    "data-card-id": card.id,
    "data-find-scope": previews?.findScope,
    "data-link-source": "file",
    "data-source-file-id": file?.fileId,
    "aria-busy": card.pending || card.loading || undefined,
  };
  const reveal = source?.reveal ? () => {
    void source.reveal!({ fileId: file!.fileId }).then((result) => {
      if (!result.ok) previews?.setError(result.message);
    }).catch(() => previews?.setError("The file could not be shown in its folder."));
  } : undefined;
  const openInBrowser = source?.openInBrowser && file?.format === "html" ? () => {
    void source.openInBrowser!({ fileId: file.fileId }).then((result) => {
      if (!result.ok) previews?.setError(result.message);
    }).catch(() => previews?.setError("Your default browser could not open this page."));
  } : undefined;
  const media = card.mediaUrl && !card.error ? file?.format === "html"
    ? <HtmlPreview key={`${card.mediaUrl}:${file.modifiedAt}:${card.requestId}`} src={card.mediaUrl} name={file.name} />
    : file?.format === "image"
    ? <ImagePreview key={`${card.mediaUrl}:${file.modifiedAt}:${card.requestId}`} src={card.mediaUrl} name={file.name}
      remote={Boolean(source?.location)} onFailure={reloadAfterFailure} />
    : <VideoPreview key={`${card.mediaUrl}:${file?.modifiedAt}:${card.requestId}`} src={card.mediaUrl} name={file?.name ?? ""}
      start={file?.reference?.time} onFailure={reloadAfterFailure} /> : null;
  const isVideo = file ? file.format === "video" : /\.(mp4|m4v|mov|webm|ogv)$/i.test(card.key ?? "");

  if (isMedia) {
    const actions: MediaAction[] = [
      ...(reveal ? [{ label: revealLabel, onSelect: reveal, disabled: !file }] : []),
      { label: "Hide", accessibleLabel: `Hide ${name}`, onSelect: () => previews?.closeCard(card) },
    ];
    return <figure ref={element} className="media-figure media-figure-file" data-media-kind={isVideo ? "video" : "image"}
      aria-label={name} {...anchorAttributes}>
      <LinkAnchorContext.Provider value={card.anchorId}>
        <div className="media-figure-body">
          {placeholder || (card.loading && !card.mediaUrl && !card.error) ? <div className="media-figure-placeholder" style={view?.height ? { height: Math.max(0, view.height - 30) } : undefined}>
            {card.loading ? <span role="status" className="sr-only">Loading {name}</span> : null}
            {card.pending && view?.evicted ? <CommandButton variant="caption" onClick={() => {
              previews?.views.set(card.id, { ...view, evicted: false });
              previews?.openAuto(card);
            }}>Show preview</CommandButton> : null}
          </div> : null}
          {card.error ? <div className="media-figure-error" role="alert">{card.error}</div> : null}
          {media}
        </div>
        <MediaCaption title={name} detail={[reference, source?.location].filter(Boolean).join(" · ") || undefined} actions={actions} />
      </LinkAnchorContext.Provider>
    </figure>;
  }

  return <section ref={element} className="file-preview-card" aria-label={`File preview: ${name}`} {...anchorAttributes}>
    <LinkAnchorContext.Provider value={card.anchorId}>
      <header className="file-preview-card-header">
        <FileTextIcon className="file-preview-card-icon" aria-hidden="true" />
        <span className="file-preview-card-title" title={file?.path}>
          <strong>{name}</strong>
          {reference ? <span className="file-preview-card-reference">{reference}</span> : null}
          {source?.location ? <span className="file-preview-card-location">{source.location}</span> : null}
        </span>
        {openInBrowser ? <CommandButton variant="preview" onClick={openInBrowser}>Open in browser</CommandButton> : null}
        {reveal ? <CommandButton variant="preview" disabled={!file} onClick={reveal}>{revealLabel}</CommandButton> : null}
        <Button type="button" variant="icon" size="icon" className="file-preview-card-close" aria-label={`Close ${name}`} title="Close"
          onClick={() => previews?.closeCard(card)}>
          <XIcon className="size-3.5" />
        </Button>
      </header>
      {find ? <FilePreviewFind mode={card.mode} text={card.text ?? ""} preview={preview} editor={editor}
        focusToken={find.token} onClose={() => previews?.closeFind()} /> : null}
      {placeholder ? <div className={cn("file-preview-placeholder", !view?.height && isVideo && "file-preview-placeholder-video")}
        style={view?.height ? { height: Math.max(0, view.height - 41) } : undefined}>
        {card.loading ? <span role="status">Loading file…</span> : null}
        {card.pending && view?.evicted ? <CommandButton variant="preview" onClick={() => {
          previews?.views.set(card.id, { ...view, evicted: false });
          previews?.openAuto(card);
        }}>Show preview</CommandButton> : null}
      </div> : null}
      {card.loading && !placeholder && card.text === undefined && !card.mediaUrl ? <div className="file-preview-loading" role="status">Loading file…</div> : null}
      {card.error ? <div className="pane-preview-error" role="alert">{card.error}</div> : null}
      {media}
      {card.text !== undefined && !card.error ? card.mode === "preview" ?
        <div ref={preview} className="file-preview-markdown assistant-markdown" data-link-document onScroll={(event) => saveScroll(event.currentTarget.scrollTop)}>
          <ReactMarkdown remarkPlugins={plugins} components={components} urlTransform={markdownUrlTransform}>{card.text}</ReactMarkdown>
        </div> : <div className="file-preview-source" onScrollCapture={(event) => {
          if ((event.target as HTMLElement).classList.contains("cm-scroller")) saveScroll((event.target as HTMLElement).scrollTop);
        }}>
          <CodeMirror className="file-preview-editor" value={card.text} editable={false} readOnly extensions={extensions} theme={isDarkMode ? "dark" : "light"}
            basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: false, highlightActiveLineGutter: false, searchKeymap: false }}
            onCreateEditor={setEditor} />
        </div> : null}
    </LinkAnchorContext.Provider>
  </section>;
}

function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}

function HtmlPreview({ src, name }: { src: string; name: string }) {
  return <div className="file-preview-html">
    <iframe src={src} sandbox={HTML_PREVIEW_SANDBOX} referrerPolicy="no-referrer" title={`Page preview: ${name}`} />
  </div>;
}

const imageFailures = {
  local: "This image couldn't be displayed. It may be damaged or in a format this app can't show. You can show it in its folder.",
  remote: "This image couldn't be shown. It may not have arrived from the other computer, or it may be in a format this app can't show. Open the link again to retry.",
};

function ImagePreview({ src, name, remote, onFailure }: { src: string; name: string; remote: boolean; onFailure: () => void }) {
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const lightboxImage = useMemo(() => open ? { name, dataUrl: src, alt: name } : undefined, [open, name, src]);
  if (failed) return <div className="pane-preview-error" role="alert">{imageFailures[remote ? "remote" : "local"]}</div>;
  return <div className="file-preview-image">
    <CommandButton variant="embedded" className="file-preview-image-open" onClick={() => setOpen(true)} aria-label={`Open ${name}`}>
      <img src={src} alt={name} onError={() => {
        setFailed(true);
        onFailure();
      }} />
    </CommandButton>
    <ImageLightbox image={lightboxImage} onClose={() => setOpen(false)} />
  </div>;
}

const videoFailures: Record<number, string> = {
  2: "The video stopped loading. Try opening it again.",
  3: "This video couldn't be decoded. It may be damaged or use a codec this app can't play. You can show it in its folder.",
  4: "This video's format or codec isn't supported here. You can show it in its folder."
};

function VideoPreview({ src, name, start, onFailure }: { src: string; name: string; start?: number; onFailure: () => void }) {
  const [failure, setFailure] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [ratio, setRatio] = useState<number>();
  if (failure) return <div className="pane-preview-error" role="alert">{failure}</div>;
  return <div className="file-preview-video" style={ratio ? { "--media-ratio": ratio } as CSSProperties : undefined}>
    <InlineVideo src={src} controls preload="metadata" playsInline aria-label={`Video: ${name}`}
      onLoadedMetadata={(event) => {
        const element = event.currentTarget;
        if (start) element.currentTime = Number.isFinite(element.duration) ? Math.min(start, element.duration) : start;
        if (element.videoWidth && element.videoHeight) setRatio(element.videoWidth / element.videoHeight);
        setNotice(element.videoWidth || element.videoHeight ? undefined : "This file has no playable video track. Its video codec may not be supported here.");
      }}
      onError={(event) => {
        const code = event.currentTarget.error?.code;
        if (!code || !videoFailures[code]) return;
        setFailure(videoFailures[code]);
        onFailure();
      }} />
    {notice ? <div className="file-preview-video-notice" role="status">{notice}</div> : null}
  </div>;
}
