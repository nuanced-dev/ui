import { CommandButton } from "../../../../detent/ui/CommandButton.js";
import { Kbd } from "../../../../detent/ui/Kbd.js";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type {
  ApprovalAction,
  ApprovalAdditionalPermissions,
  ApprovalRequest,
  ApprovalResponse,
  CommandApprovalDecision,
  FileChangeApprovalDecision,
  GrantedPermissionProfile,
  NetworkApprovalContext,
  NetworkPolicyAmendment,
  PermissionFileSystemProfile,
  PermissionNetworkProfile,
  RequestPermissionProfile
} from "../../../shared/models.js";

type ApprovalPanelProps = {
  request: ApprovalRequest | undefined;
  onRespond: (response: ApprovalResponse) => void;
};

type VisibleApprovalAction = {
  action: ApprovalAction;
  label: string;
};

type ApprovalContextRow = {
  label: string;
  values: string[];
  isCode?: boolean;
};

export function ApprovalPanel({ request, onRespond }: ApprovalPanelProps): ReactElement | null {
  const visibleActions = useMemo(
    () => (request ? visibleActionsForRequest(request) : []),
    [request]
  );
  const panelRef = useRef<HTMLElement>(null);
  const actionButtonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedActionIndexRef = useRef(0);
  const [selectedActionIndex, setSelectedActionIndex] = useState(0);

  const selectActionIndex = useCallback((index: number, options: { focus?: boolean } = {}): void => {
    if (visibleActions.length === 0) {
      return;
    }

    const nextIndex = (index + visibleActions.length) % visibleActions.length;
    selectedActionIndexRef.current = nextIndex;
    setSelectedActionIndex(nextIndex);
    if (options.focus) {
      actionButtonRefs.current[nextIndex]?.focus();
    }
  }, [visibleActions.length]);

  useEffect(() => {
    actionButtonRefs.current = actionButtonRefs.current.slice(0, visibleActions.length);
    selectedActionIndexRef.current = 0;
    setSelectedActionIndex(0);
  }, [request?.id, visibleActions.length]);

  useEffect(() => {
    if (!request?.id) return;
    const active = document.activeElement;
    const panel = panelRef.current;
    const composer = panel?.closest(".pane-chat")?.querySelector(".composer-textarea");
    if (active === document.body || active === composer || (active && panel?.contains(active))) {
      actionButtonRefs.current[0]?.focus();
    }
  }, [request?.id]);

  useEffect(() => {
    if (!request || visibleActions.length === 0) {
      return;
    }

    const onWindowKeyDown = (event: KeyboardEvent): void => {
      if (
        !(event.target instanceof Node) ||
        !panelRef.current?.contains(event.target) ||
        event.defaultPrevented ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        isEditableShortcutTarget(event.target)
      ) {
        return;
      }

      if (/^[1-9]$/.test(event.key)) {
        const actionIndex = Number.parseInt(event.key, 10) - 1;
        const action = visibleActions[actionIndex];
        if (!action) {
          return;
        }

        event.preventDefault();
        selectActionIndex(actionIndex);
        onRespond(action.action.response);
        return;
      }

      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "ArrowRight" || event.key === "ArrowLeft") {
        const activeIndex = actionButtonRefs.current.findIndex((button) => button === event.target);
        const baseIndex = activeIndex >= 0 ? activeIndex : selectedActionIndexRef.current;
        const offset = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
        event.preventDefault();
        selectActionIndex(baseIndex + offset, { focus: true });
        return;
      }

      if (event.key === "Enter") {
        if (isApprovalActionButtonTarget(event.target, actionButtonRefs.current)) {
          return;
        }

        const action = visibleActions[selectedActionIndexRef.current] ?? visibleActions[0];
        event.preventDefault();
        onRespond(action.action.response);
      }
    };

    window.addEventListener("keydown", onWindowKeyDown);
    return () => {
      window.removeEventListener("keydown", onWindowKeyDown);
    };
  }, [onRespond, request, selectActionIndex, visibleActions]);

  if (!request) {
    return null;
  }

  const summary = summaryForRequest(request);
  const contextRows = contextRowsForRequest(request);
  const summaryId = `approval-summary-${request.id}`;
  const titleId = `approval-title-${request.id}`;

  return (
    <div className="approval-panel-wrap" data-testid="approval-panel">
      <section
        ref={panelRef}
        className="approval-panel-shell"
        aria-labelledby={titleId}
        aria-describedby={summaryId}
      >
        <div className="approval-panel-copy">
          <div className="approval-panel-eyebrow" id={titleId}>{titleForRequest(request)}</div>
          <div className="approval-panel-body" id={summaryId}>
            {renderApprovalSummary(summary)}
            {contextRows.length > 0 ? (
              <div className="approval-panel-context" aria-label="Approval context">
                {contextRows.map((row) => (
                  <div className="approval-panel-context-row" key={`${row.label}:${row.values.join("|")}`}>
                    <span className="approval-panel-context-label">{row.label}</span>
                    <span className="approval-panel-context-values">
                      {row.values.map((value) => row.isCode ? (
                        <code className="approval-panel-context-value is-code" key={value}>{value}</code>
                      ) : (
                        <span className="approval-panel-context-value" key={value}>{value}</span>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="approval-panel-actions" role="group" aria-label="Approval actions">
          {visibleActions.map((visibleAction, index) => {
            const shortcut = String(index + 1);
            return (
              <CommandButton variant="embedded"
                key={visibleAction.action.id}
                ref={(button) => {
                  actionButtonRefs.current[index] = button;
                }}
                className={`approval-panel-action ${visibleAction.action.tone === "deny" ? "is-deny" : "is-allow"} ${index === selectedActionIndex ? "is-selected" : ""}`}
                data-selected={index === selectedActionIndex}
                aria-keyshortcuts={shortcut}
                onFocus={() => selectActionIndex(index)}
                onClick={() => onRespond(visibleAction.action.response)}
              >
                <span className="approval-panel-action-label">{visibleAction.label}</span>
                <Kbd presentation="approval">{shortcut}</Kbd>
              </CommandButton>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function titleForRequest(request: ApprovalRequest): string {
  switch (request.kind) {
    case "command_execution":
    case "legacy_exec_command":
      return "Command approval";
    case "file_change":
    case "legacy_apply_patch":
      return "File approval";
    case "permissions":
      return "Permission approval";
  }
}

type ApprovalSummary =
  | { kind: "command"; value: string }
  | { kind: "text"; value: string }
  | { kind: "paths"; heading: string; items: string[] }
  | { kind: "list"; heading?: string; items: string[] };

function renderApprovalSummary(summary: ApprovalSummary): ReactElement {
  if (summary.kind === "command") {
    return <pre className="approval-panel-command">{summary.value}</pre>;
  }

  if (summary.kind === "paths") {
    return (
      <div className="approval-panel-summary">
        <p className="approval-panel-summary-heading">{summary.heading}</p>
        <ul className="approval-panel-paths">
          {summary.items.map((item) => (
            <li key={item}><code>{item}</code></li>
          ))}
        </ul>
      </div>
    );
  }

  if (summary.kind === "list") {
    return (
      <div className="approval-panel-summary">
        {summary.heading ? <p className="approval-panel-summary-heading">{summary.heading}</p> : null}
        <ul className="approval-panel-capabilities">
          {summary.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    );
  }

  return <p className="approval-panel-summary">{summary.value}</p>;
}

function summaryForRequest(request: ApprovalRequest): ApprovalSummary {
  switch (request.kind) {
    case "command_execution":
      return { kind: "command", value: request.command?.trim() || request.summary };
    case "legacy_exec_command":
      return { kind: "command", value: request.command.join(" ").trim() || request.summary };
    case "permissions": {
      const items = permissionProfileItems(request.requestedPermissions);
      return items.length > 0
        ? { kind: "list", heading: "Requested access", items }
        : { kind: "text", value: request.summary };
    }
    case "legacy_apply_patch":
      return fileChangeSummary(request.changedPaths, request.grantRoot);
    case "file_change":
      return fileChangeSummary(request.changedPaths ?? [], request.grantRoot);
  }
}

function fileChangeSummary(changedPaths: string[], grantRoot: string | undefined): ApprovalSummary {
  const uniquePaths = [...new Set(changedPaths.map((path) => path.trim()).filter(Boolean))];
  if (uniquePaths.length > 0) {
    return {
      kind: "paths",
      heading: uniquePaths.length === 1 ? "File to modify" : "Files to modify",
      items: uniquePaths
    };
  }

  if (grantRoot?.trim()) {
    return {
      kind: "paths",
      heading: "Path requested",
      items: [grantRoot.trim()]
    };
  }

  return { kind: "text", value: "File changes requested" };
}

function contextRowsForRequest(request: ApprovalRequest): ApprovalContextRow[] {
  const rows = reasonContextRows(readApprovalReason(request));

  if (request.kind === "command_execution") {
    rows.push(...networkApprovalContextRows(request.networkApprovalContext));
    rows.push(...networkPolicyContextRows(request));
    rows.push(...permissionProfileContextRows(request.additionalPermissions));
  } else if (request.kind === "permissions") {
    rows.push(...permissionProfileContextRows(request.requestedPermissions));
  }

  return rows;
}

function readApprovalReason(request: ApprovalRequest): string | undefined {
  return "reason" in request ? request.reason?.trim() || undefined : undefined;
}

function reasonContextRows(reason: string | undefined): ApprovalContextRow[] {
  return reason ? [{ label: "Reason", values: [reason] }] : [];
}

function networkApprovalContextRows(
  networkApprovalContext: NetworkApprovalContext | undefined
): ApprovalContextRow[] {
  const networkTarget = formatNetworkApprovalContext(networkApprovalContext);
  return networkTarget ? [{ label: "Network", values: [networkTarget], isCode: true }] : [];
}

function networkPolicyContextRows(
  request: Extract<ApprovalRequest, { kind: "command_execution" }>
): ApprovalContextRow[] {
  const networkPolicyTargets = networkPolicyTargetsForRequest(request)
    .filter((target) => target !== request.networkApprovalContext?.host);
  return networkPolicyTargets.length > 0
    ? [{ label: "Network policy", values: networkPolicyTargets, isCode: true }]
    : [];
}

function networkPolicyTargetsForRequest(
  request: Extract<ApprovalRequest, { kind: "command_execution" }>
): string[] {
  const amendments = [...(request.proposedNetworkPolicyAmendments ?? [])];
  for (const action of request.actions) {
    const decision = readDecision(action.response);
    if (decision && typeof decision === "object" && "applyNetworkPolicyAmendment" in decision) {
      amendments.push(decision.applyNetworkPolicyAmendment.network_policy_amendment);
    }
  }

  return uniqueTrimmedValues(amendments.map(formatNetworkPolicyAmendment));
}

function formatNetworkPolicyAmendment(amendment: NetworkPolicyAmendment): string {
  const action = amendment.action.trim().toLowerCase();
  const host = amendment.host.trim();
  return action ? `${action} ${host}` : host;
}

function permissionProfileContextRows(
  profile: RequestPermissionProfile | ApprovalAdditionalPermissions | undefined
): ApprovalContextRow[] {
  const rows: ApprovalContextRow[] = [];
  const networkTargets = networkProfileTargets(profile?.network);
  if (networkTargets.length > 0) {
    rows.push({ label: "Network", values: networkTargets, isCode: true });
  }

  const readRoots = fileSystemRoots(profile?.fileSystem, "read");
  if (readRoots.length > 0) {
    rows.push({ label: "Read", values: readRoots, isCode: true });
  }

  const writeRoots = fileSystemRoots(profile?.fileSystem, "write");
  if (writeRoots.length > 0) {
    rows.push({ label: "Write", values: writeRoots, isCode: true });
  }

  return rows;
}

function networkProfileTargets(profile: PermissionNetworkProfile | undefined): string[] {
  if (!profile) {
    return [];
  }

  return uniqueTrimmedValues([
    ...stringValuesForKey(profile, "host"),
    ...stringValuesForKey(profile, "hosts"),
    ...stringValuesForKey(profile, "domain"),
    ...stringValuesForKey(profile, "domains"),
    ...stringValuesForKey(profile, "origin"),
    ...stringValuesForKey(profile, "origins"),
    ...stringValuesForKey(profile, "url"),
    ...stringValuesForKey(profile, "urls")
  ]);
}

function stringValuesForKey(record: Record<string, unknown>, key: string): string[] {
  return stringValues(record[key]);
}

function stringValues(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => stringValues(entry));
  }
  return typeof value === "string" ? [value] : [];
}

function fileSystemRoots(
  fileSystem: PermissionFileSystemProfile | undefined,
  kind: "read" | "write"
): string[] {
  const primary = kind === "read" ? fileSystem?.read : fileSystem?.write;
  const fallback = kind === "read" ? fileSystem?.readRoots : fileSystem?.writeRoots;
  return uniqueTrimmedValues([...(primary ?? []), ...(fallback ?? [])]);
}

function formatNetworkApprovalContext(
  networkApprovalContext: NetworkApprovalContext | undefined
): string | undefined {
  const host = networkApprovalContext?.host.trim();
  const protocol = networkApprovalContext?.protocol.trim().toLowerCase();
  if (!host || !protocol) {
    return undefined;
  }
  return `${protocol}://${host}`;
}

function uniqueTrimmedValues(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function visibleActionsForRequest(request: ApprovalRequest): VisibleApprovalAction[] {
  if (isCommandApprovalRequest(request)) {
    const commandActions = visibleCommandActions(request.actions);
    return commandActions.length > 0 ? commandActions : fallbackActions(request.actions);
  }

  const nonCancelActions = request.actions.filter((action) => action.tone !== "cancel");
  const visibleActions = nonCancelActions.map((action) => ({
    action,
    label: relabelNonCommandAction(request, action)
  }));
  return visibleActions.length > 0 ? visibleActions : fallbackActions(request.actions);
}

function visibleCommandActions(actions: ApprovalAction[]): VisibleApprovalAction[] {
  const approve = findFirstByDecision(actions, isCommandApproveDecision);
  const alwaysApprove = findFirstByDecision(actions, isPersistentAllowDecision);
  const decline = findFirstByDecision(actions, isDeclineDecision);

  return [
    approve ? { action: approve, label: "Approve" } : undefined,
    alwaysApprove ? { action: alwaysApprove, label: "Always approve" } : undefined,
    decline ? { action: decline, label: "Decline" } : undefined
  ].filter((action): action is VisibleApprovalAction => Boolean(action));
}

function findFirstByDecision(
  actions: ApprovalAction[],
  predicate: (decision: unknown, action: ApprovalAction) => boolean
): ApprovalAction | undefined {
  return actions.find((action) => action.tone !== "cancel" && predicate(readDecision(action.response), action));
}

function relabelNonCommandAction(request: ApprovalRequest, action: ApprovalAction): string {
  const decision = readDecision(action.response);
  if (request.kind === "file_change") {
    if (decision === "acceptForSession") {
      return "Approve for session";
    }
    if (decision === "decline" || action.tone === "deny") {
      return "Decline";
    }
    if (action.tone === "allow") {
      return "Approve";
    }
  }

  if (request.kind === "permissions") {
    if (isEmptyPermissionGrant(action.response)) {
      return "Decline";
    }
    if ("scope" in action.response && action.response.scope === "session") {
      return "Grant for session";
    }
    if (action.tone === "allow") {
      return "Grant";
    }
  }

  if (decision === "denied" || decision === "decline" || action.tone === "deny") {
    return "Decline";
  }
  if (decision === "acceptForSession") {
    return "Approve for session";
  }
  if (action.tone === "allow") {
    return "Approve";
  }
  return action.label;
}

function fallbackActions(actions: ApprovalAction[]): VisibleApprovalAction[] {
  return actions
    .filter((action) => action.tone !== "cancel")
    .map((action) => ({
      action,
      label: action.label
    }));
}

function readDecision(response: ApprovalResponse): CommandApprovalDecision | FileChangeApprovalDecision | "approved" | "denied" | undefined {
  return "decision" in response ? response.decision : undefined;
}

function isCommandApproveDecision(decision: unknown): boolean {
  return decision === "accept" || decision === "acceptForSession" || decision === "approved";
}

function isPersistentAllowDecision(decision: unknown): boolean {
  if (!decision || typeof decision !== "object") {
    return false;
  }

  if ("acceptWithExecpolicyAmendment" in decision) {
    return true;
  }

  if (!("applyNetworkPolicyAmendment" in decision)) {
    return false;
  }

  const amendment = decision.applyNetworkPolicyAmendment as {
    network_policy_amendment?: { action?: unknown };
  };
  return typeof amendment.network_policy_amendment?.action === "string" &&
    amendment.network_policy_amendment.action.toLowerCase() === "allow";
}

function isDeclineDecision(decision: unknown): boolean {
  return decision === "decline" || decision === "denied";
}

function isEmptyPermissionGrant(response: ApprovalResponse): boolean {
  if (!("permissions" in response)) {
    return false;
  }
  return isEmptyGrantedPermissionProfile(response.permissions);
}

function isEmptyGrantedPermissionProfile(profile: GrantedPermissionProfile): boolean {
  return !profile.network && !profile.fileSystem;
}

function isCommandApprovalRequest(
  request: ApprovalRequest
): request is Extract<ApprovalRequest, { kind: "command_execution" | "legacy_exec_command" }> {
  return request.kind === "command_execution" || request.kind === "legacy_exec_command";
}

function permissionProfileItems(profile: RequestPermissionProfile): string[] {
  const items: string[] = [];
  if (profile.network) {
    items.push("Network access");
  }

  const fileSystem = profile.fileSystem;
  if (!fileSystem) {
    return items;
  }

  if (hasFileSystemRoots(fileSystem, "read")) {
    items.push("File read access");
  }
  if (hasFileSystemRoots(fileSystem, "write")) {
    items.push("File write access");
  }
  return items;
}

function hasFileSystemRoots(fileSystem: PermissionFileSystemProfile, kind: "read" | "write"): boolean {
  return fileSystemRoots(fileSystem, kind).length > 0;
}

function isEditableShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  const tagName = target.tagName.toLowerCase();
  return tagName === "input" || tagName === "textarea" || tagName === "select" || target.isContentEditable;
}

function isApprovalActionButtonTarget(
  target: EventTarget | null,
  buttons: (HTMLButtonElement | null)[]
): boolean {
  return buttons.some((button) => button === target);
}
