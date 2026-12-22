import { CommandButton } from "../../../../detent/ui/CommandButton.js";
import type { Dispatch, ReactElement, SetStateAction } from "react";
import type { CodexImageInput } from "../../../../models/codexImages.js";
import { Button } from "../../../components/ui/button.js";
import { XIcon } from "../../../components/ui/icons.js";
import type { ComposerFileAttachment } from "../composerFiles.js";
import { ChatFileChip } from "./ChatFileChip.js";

type ComposerAttachmentStripProps = {
  imageAttachments: CodexImageInput[];
  onImageAttachmentsChange: Dispatch<SetStateAction<CodexImageInput[]>>;
  fileAttachments: ComposerFileAttachment[];
  onFileAttachmentsChange: Dispatch<SetStateAction<ComposerFileAttachment[]>>;
  onOpenImage: (image: CodexImageInput) => void;
};

export function ComposerAttachmentStrip({
  imageAttachments,
  onImageAttachmentsChange,
  fileAttachments,
  onFileAttachmentsChange,
  onOpenImage
}: ComposerAttachmentStripProps): ReactElement {
  return (
    <div className="composer-attachment-strip">
      {imageAttachments.map((image, index) => (
        <div key={`${image.name}-${index}`} className="composer-attachment">
          <CommandButton variant="embedded"
            className="composer-attachment-preview"
            onClick={() => onOpenImage(image)}
            aria-label={`Open ${image.name}`}
          >
            <img
              src={image.dataUrl}
              alt={`Attached image: ${image.name}`}
              className="h-20 w-full bg-[color:var(--surface-elevated)] object-cover"
            />
          </CommandButton>
          <Button
            type="button"
            variant="icon-circle"
            size="icon"
            treatment="overlay"
            onClick={() => onImageAttachmentsChange((previous) => previous.filter((_, imageIndex) => imageIndex !== index))}
            aria-label={`Remove ${image.name}`}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      ))}
      {fileAttachments.map((file) => (
        <ChatFileChip
          key={file.id}
          file={file}
          onRemove={() => onFileAttachmentsChange((previous) => previous.filter((candidate) => candidate.id !== file.id))}
        />
      ))}
    </div>
  );
}
