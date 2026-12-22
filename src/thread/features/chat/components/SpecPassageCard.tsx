import type { ReactElement } from "react";
import type { SpecPassageAttachment } from "../../../shared/models.js";

export function SpecPassageCard({ passage }: { passage: SpecPassageAttachment }): ReactElement {
  const sectionHeading = passage.headingPath.at(-1);
  return (
    <div className="spec-passage-card is-compact is-message">
      <div className="spec-passage-card-content">
        {sectionHeading ? (
          <div className="spec-passage-card-section-heading">{sectionHeading}</div>
        ) : null}
        <blockquote className="spec-passage-card-quote">{passage.quote}</blockquote>
      </div>
    </div>
  );
}
