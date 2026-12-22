import type { ReactElement } from "react";
import { formatByteSize } from "../../../../models/remoteHost/chatFiles.js";
import { Button } from "../../../components/ui/button.js";
import { FileTextIcon, XIcon } from "../../../components/ui/icons.js";

type ChatFileChipProps = {
  file: { name: string; mediaType: string; size: number };
  onRemove?: () => void;
};

export function ChatFileChip({ file, onRemove }: ChatFileChipProps): ReactElement {
  const meta = `${fileTypeLabel(file)} · ${formatByteSize(file.size)}`;
  return (
    <div className="chat-file-chip" title={file.name}>
      <span className="chat-file-chip-icon">
        <FileTextIcon />
      </span>
      <span className="chat-file-chip-text">
        <span className="chat-file-chip-name">{file.name}</span>
        <span className="chat-file-chip-meta">{meta}</span>
      </span>
      {onRemove ? (
        <Button
          type="button"
          variant="icon-circle"
          size="icon"
          className="chat-file-chip-remove"
          onClick={onRemove}
          aria-label={`Remove ${file.name}`}
        >
          <XIcon className="size-3.5" />
        </Button>
      ) : null}
    </div>
  );
}

function fileTypeLabel(file: { name: string; mediaType: string }): string {
  if (file.mediaType === "application/pdf") {
    return "PDF";
  }
  const dot = file.name.lastIndexOf(".");
  const extension = dot > 0 ? file.name.slice(dot + 1) : "";
  return extension && extension.length <= 8 ? extension.toUpperCase() : "Text";
}
