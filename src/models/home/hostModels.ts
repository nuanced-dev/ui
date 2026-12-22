import type { AgentBackgroundTask, ApprovalRequest, UserInputRequest } from "../models.js";

export function backgroundTaskTypeLabel(type: string): string {
  switch (type) {
    case "local_bash":
      return "Shell";
    case "local_agent":
    case "in_process_teammate":
      return "Agent";
    case "remote_agent":
      return "Cloud agent";
    case "local_workflow":
      return "Workflow";
    case "monitor_mcp":
    case "monitor_ws":
      return "Monitor";
    case "mcp_task":
      return "MCP task";
    default:
      return type;
  }
}

export function backgroundTaskAge(task: AgentBackgroundTask, nowMs: number): string {
  const seconds = Math.max(0, Math.round((nowMs - Date.parse(task.startedAt)) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86_400)}d`;
}

export type PendingPrompt =
  | { kind: "approval"; request: ApprovalRequest }
  | { kind: "user_input"; request: UserInputRequest };
