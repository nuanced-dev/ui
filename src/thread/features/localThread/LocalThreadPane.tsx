import { useThreadHost } from "../../host.js";
import { CommandButton } from "../../../detent/ui/CommandButton.js";
import { useCallback, useMemo, useState, type ReactElement } from "react";
import type { AppSnapshot, ApprovalRequest, ApprovalResponse } from "../../shared/models.js";
import type { PaneTarget } from "../../shared/linkTargets.js";
import { resolveSelectedThreadId } from "../../shared/snapshotUtils.js";

import { ChatPane } from "../chat/ChatPane.js";
import type { ComposerDraftStore } from "../chat/composerDraft.js";
import type { HomeViewOptions } from "../chat/homeView.js";
import { LinkProvider, useLinks } from "../filePreview/LinkProvider.js";
import { ErrorBoundary } from "../../ErrorBoundary.js";
import { errorMessage } from "../../../docs/api.js";

export interface LocalThreadPaneProps {
  snapshot: AppSnapshot;
  onSnapshot: (snapshot: AppSnapshot) => void;
  onCancelWork?: (target: PaneTarget) => void;
  onOpenThread?: (target: PaneTarget) => void | Promise<void>;
  appName?: string;
  drafts?: ComposerDraftStore;
  view?: HomeViewOptions;
}

export function LocalThreadPane({ snapshot, onSnapshot, onOpenThread, onCancelWork, appName, drafts, view }: LocalThreadPaneProps): ReactElement {
  const host = useThreadHost();
  const [failure, setFailure] = useState<string>();

  const workspaceId = snapshot.selectedWorkspaceId;
  const threadId = resolveSelectedThreadId(snapshot);
  const target = useMemo(
    () => (workspaceId && threadId ? { workspaceId, threadId } : undefined),
    [workspaceId, threadId]
  );
  const links = useLinks({ target, snapshot, openThread: onOpenThread, sourceFor: host.previews });

  const respondToApproval = useCallback((request: ApprovalRequest, response: ApprovalResponse): void => {
    void host.respondToApproval({
      requestId: request.id,
      workspaceId,
      specId: threadId,
      response
    }).then(onSnapshot).catch((error) => {
      setFailure(errorMessage(error));
    });
  }, [host, onSnapshot, threadId, workspaceId]);

  return (
    <LinkProvider value={links}>
      <div className="screen thread-window-screen screen-macos" data-testid="local-thread">
        {failure ? (
          <div className="app-recoverable-error-banner" role="status" data-testid="local-thread-error">
            <span className="app-recoverable-error-scope">thread</span>
            <span className="app-recoverable-error-message">{failure}</span>
            <CommandButton variant="dismiss" onClick={() => setFailure(undefined)}>
              Dismiss
            </CommandButton>
          </div>
        ) : null}
        <main className="layout thread-window-layout">
          <ErrorBoundary label="Chat" compact>
            <ChatPane
              snapshot={snapshot}
              isMacOS
              updateSnapshot={onSnapshot}
              onApprovalRespond={respondToApproval}
              appName={appName}
              drafts={drafts}
              view={view}
              onCancelWork={onCancelWork}
              openWork={onOpenThread}
            />
          </ErrorBoundary>
        </main>
      </div>
    </LinkProvider>
  );
}
