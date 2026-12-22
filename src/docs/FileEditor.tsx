import type { ComponentProps, Ref } from "react";
import { Editor } from "./Editor.js";

export function FileEditor({ fileId, scrollRef, ...props }: Omit<ComponentProps<typeof Editor>, "documentId"> & {
  fileId: string;
  scrollRef?: Ref<HTMLDivElement>;
}) {
  return <div ref={scrollRef} className="document-scroll"><div className="document">
    <Editor key={fileId} documentId={fileId} {...props} />
  </div></div>;
}
