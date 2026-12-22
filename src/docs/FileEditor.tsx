import type { ComponentProps } from "react";
import { Editor } from "./Editor.js";

export function FileEditor({ fileId, ...props }: Omit<ComponentProps<typeof Editor>, "documentId"> & { fileId: string }) {
  return <div className="document-scroll"><div className="document">
    <Editor key={fileId} documentId={fileId} {...props} />
  </div></div>;
}
