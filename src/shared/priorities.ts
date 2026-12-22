export interface PriorityChange {
  revision: string;
  changes: (
    | { action: "add"; title: string }
    | { action: "edit"; id: string; title: string }
    | { action: "complete"; id: string; done: boolean }
    | { action: "move"; id: string; position: number }
    | { action: "link"; id: string; workspaceId: string; threadId: string }
  )[];
}

export interface Priority {
  id: string;
  title: string;
  done: boolean;
  target?: { workspaceId: string; threadId: string };
}
export interface Priorities {
  revision: string;
  items: Priority[];
}
