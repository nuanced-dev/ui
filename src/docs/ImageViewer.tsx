import { CommandButton } from "../detent/ui/CommandButton.js";
import { useId } from "react";
import type { ExpandedImage } from "./markdownEditor.js";
import { useModal } from "./useModal.js";

export function ImageViewer({ image, onClose }: { image: ExpandedImage; onClose: () => void }) {
  const dialog = useModal<HTMLDialogElement>(onClose);
  const title = useId();
  const description = useId();
  return (
    <dialog
      ref={dialog}
      className="image-viewer"
      aria-labelledby={title}
      aria-describedby={description}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="image-viewer-stack">
        <h2 id={title} className="image-viewer-title">{image.name}</h2>
        <p id={description} className="sr-only">Full-size preview of {image.name}</p>
        <div className="image-viewer-frame">
          <img className="image-viewer-image" src={image.url} alt={image.alt} draggable={false} />
          <CommandButton variant="embedded" className="image-viewer-dismiss" aria-label="Close image preview" onClick={onClose}>Close</CommandButton>
        </div>
      </div>
    </dialog>
  );
}
