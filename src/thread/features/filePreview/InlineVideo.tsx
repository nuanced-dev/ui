import { useEffect, useRef, type ComponentPropsWithoutRef } from "react";

type Props = Omit<ComponentPropsWithoutRef<"video">, "muted" | "autoPlay" | "src" | "children"> & { src: string };

export function InlineVideo({ src, onPlay, onVolumeChange, ...props }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const started = useRef(false);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    started.current = false;
    element.muted = true;
    element.src = src;
    return () => {
      element.pause();
      element.removeAttribute("src");
      element.load();
    };
  }, [src]);
  return <video {...props} ref={video} muted onPlay={event => {
    if (!started.current) {
      started.current = true;
      event.currentTarget.muted = false;
    }
    onPlay?.(event);
  }} onVolumeChange={event => {
    if (!event.currentTarget.muted) started.current = true;
    onVolumeChange?.(event);
  }} />;
}
