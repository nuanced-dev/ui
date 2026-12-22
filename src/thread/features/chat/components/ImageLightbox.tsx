import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import type { CodexImageInput } from "../../../../models/codexImages.js";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from "../../../components/ui/dialog.js";

export type LightboxImage = Pick<CodexImageInput, "name" | "dataUrl"> & { alt?: string };

type ImageLightboxProps = {
  image: LightboxImage | undefined;
  onClose: () => void;
};

export function ImageLightbox({ image, onClose }: ImageLightboxProps): ReactElement {
  const [retainedImage, setRetainedImage] = useState<LightboxImage | undefined>(image);
  const previewImage = image ?? retainedImage;
  const imageName = previewImage?.name.trim() || "Attached image";
  const isOpen = Boolean(image);
  const openerRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (isOpen) {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
  }, [isOpen]);

  useEffect(() => {
    if (image) {
      setRetainedImage(image);
    }
  }, [image]);

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent
        presentation="media"
        className="image-lightbox-content flex w-auto max-w-[calc(100vw-48px)] max-h-[calc(100vh-48px)] flex-col items-center gap-0 overflow-visible max-[640px]:max-w-[calc(100vw-24px)] max-[640px]:max-h-[calc(100vh-24px)]"
        data-testid="image-lightbox-modal"
        onCloseAutoFocus={(event) => {
          const opener = openerRef.current;
          openerRef.current = null;
          if (opener?.isConnected) {
            event.preventDefault();
            opener.focus();
          }
        }}
      >
        <div className="image-lightbox-stack">
          <DialogHeader className="image-lightbox-header">
            <DialogTitle className="image-lightbox-title text-sm">{imageName}</DialogTitle>
            <DialogDescription className="sr-only">
              Full-size preview of {imageName}
            </DialogDescription>
          </DialogHeader>
          <div className="image-lightbox-frame">
            {previewImage ? (
              <img
                src={previewImage.dataUrl}
                alt={previewImage.alt ?? `Attached image: ${imageName}`}
                className="image-lightbox-image"
                data-testid="image-lightbox-image"
              />
            ) : null}
            <DialogClose
              type="button"
              className="image-lightbox-dismiss"
              aria-label="Close image preview"
            >
              Close
            </DialogClose>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
