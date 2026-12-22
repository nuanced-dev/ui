import type { ReactElement } from "react";
import { Button } from "../../../components/ui/button.js";
import { AlertCircleIcon, XIcon } from "../../../components/ui/icons.js";

type ComposerNoticesProps = {
  composerError?: string;
  skillCatalogError?: string;
  onDismissSkillCatalogError: () => void;
  skillSubmitNotice?: string;
  onDismissSkillSubmitNotice: () => void;
  imageAttachmentError?: string;
  onDismissImageAttachmentError: () => void;
  fileModelError?: string;
  isDraggingImage: boolean;
};

export function ComposerNotices({
  composerError,
  skillCatalogError,
  onDismissSkillCatalogError,
  skillSubmitNotice,
  onDismissSkillSubmitNotice,
  imageAttachmentError,
  onDismissImageAttachmentError,
  fileModelError,
  isDraggingImage
}: ComposerNoticesProps): ReactElement {
  return (
    <>
      {composerError ? (
        <div className="composer-notice composer-notice-error">
          <AlertCircleIcon />
          <span className="min-w-0 flex-1 leading-[1.4]">{composerError}</span>
        </div>
      ) : null}
      {skillCatalogError ? (
        <div role="alert" className="composer-notice composer-notice-error">
          <AlertCircleIcon />
          <span className="min-w-0 flex-1 leading-[1.4]">{skillCatalogError}</span>
          <Button
            type="button"
            variant="icon"
            size="small-icon"
            treatment="error"
            onClick={onDismissSkillCatalogError}
            aria-label="Dismiss skill error"
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      ) : null}
      {skillSubmitNotice ? (
        <div role="alert" className="composer-notice">
          <AlertCircleIcon />
          <span className="min-w-0 flex-1 leading-[1.4]">{skillSubmitNotice}</span>
          <Button
            type="button"
            variant="icon"
            size="small-icon"
            treatment="muted"
            onClick={onDismissSkillSubmitNotice}
            aria-label="Dismiss skill submit notice"
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      ) : null}
      {imageAttachmentError ? (
        <div role="alert" className="composer-notice composer-notice-error">
          <AlertCircleIcon />
          <span className="min-w-0 flex-1 leading-[1.4]">{imageAttachmentError}</span>
          <Button
            type="button"
            variant="icon"
            size="small-icon"
            treatment="error"
            onClick={onDismissImageAttachmentError}
            aria-label="Dismiss attachment error"
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      ) : null}
      {fileModelError ? (
        <div role="alert" className="composer-notice composer-notice-error">
          <AlertCircleIcon />
          <span className="min-w-0 flex-1 leading-[1.4]">{fileModelError}</span>
        </div>
      ) : null}
      {isDraggingImage ? <div className="composer-notice composer-notice-drag">Drop files to attach</div> : null}
    </>
  );
}
