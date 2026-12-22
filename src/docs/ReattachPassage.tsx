import { CommandButton } from "../detent/ui/CommandButton.js";
import { useState } from "react";
import type { CommentThread } from "../shared/types.js";

export interface ReattachControls {
  choosing?: string;
  selection?: string;
  start: (threadId: string) => void;
  cancel: () => void;
  confirm: () => Promise<boolean>;
  answerProposal: (threadId: string, accept: boolean) => Promise<boolean>;
}

const preview = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 140 ? `${line.slice(0, 140)}…` : line;
};

export function ReattachPassage({ thread, controls }: { thread: CommentThread; controls: ReattachControls }) {
  const [busy, setBusy] = useState(false);
  const run = (task: () => Promise<boolean>) => {
    setBusy(true);
    void task().finally(() => setBusy(false));
  };
  const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();
  if (controls.choosing === thread.id) {
    const selection = controls.selection?.trim() ? controls.selection : undefined;
    return (
      <div className="sg-reattach" role="group" aria-label="Reattach comment" onMouseDown={stop}>
        <p>{selection ? <>Move this comment to “<span>{preview(selection)}</span>”?</> : "Select the passage this comment is about."}</p>
        <div className="sg-reattach-actions">
          <CommandButton variant="suggestion" className="is-primary" disabled={!selection || busy} onClick={() => run(controls.confirm)}>Reattach</CommandButton>
          <CommandButton variant="suggestion" disabled={busy} onClick={controls.cancel}>Cancel</CommandButton>
        </div>
      </div>
    );
  }
  const proposal = thread.proposedPassage?.status === "pending" ? thread.proposedPassage : undefined;
  return (
    <div className="sg-reattach" role="group" aria-label="Reattach comment" onMouseDown={stop}>
      {proposal && <p>Reader suggests “<span>{preview(proposal.quote)}</span>”</p>}
      <div className="sg-reattach-actions">
        {proposal && <CommandButton variant="suggestion" className="is-primary" disabled={busy} onClick={() => run(() => controls.answerProposal(thread.id, true))}>Reattach here</CommandButton>}
        {proposal && <CommandButton variant="suggestion" disabled={busy} onClick={() => run(() => controls.answerProposal(thread.id, false))}>Decline</CommandButton>}
        <CommandButton variant="suggestion" disabled={busy} onClick={() => controls.start(thread.id)}>{proposal ? "Choose another…" : "Reattach…"}</CommandButton>
      </div>
    </div>
  );
}
