import { createContext, type ReactNode } from "react";
import type { MessageGroup } from "../../../../models/chatPresentation.js";
import type { ChatMessage } from "../../../shared/models.js";
import { visualizationMarkerIds, type ChatVisualization } from "../../../../models/thread/visualizations.js";

export type WovenFile = { node: ReactNode; placement: "replace" | "after" };

export type WovenMedia = {
  visualizations: ReadonlyMap<string, ReactNode>;
  tail: ReactNode;
  files: ReadonlyMap<string, WovenFile>;
};

export const noWovenMedia: WovenMedia = { visualizations: new Map(), tail: null, files: new Map() };
export const WovenMediaContext = createContext<WovenMedia>(noWovenMedia);

function visualizationOf(group: MessageGroup<ChatMessage>): ChatVisualization | undefined {
  if (group.kind !== "single" || group.message.role !== "assistant" || group.message.kind !== "text") return undefined;
  return group.message.visualization;
}

function answerContent(group: MessageGroup<ChatMessage>, finalIds: ReadonlySet<string>): string | undefined {
  if (group.kind !== "single" || visualizationOf(group)) return undefined;
  const { message } = group;
  return message.role === "assistant" && message.kind === "text" && finalIds.has(message.id) ? message.content : undefined;
}

export type VisualizationPlacement = {
  atMarker: Map<number, ChatVisualization[]>;
  atTail: Map<number, ChatVisualization[]>;
  moved: Set<number>;
};

export function placeVisualizations(groups: MessageGroup<ChatMessage>[], finalIds: ReadonlySet<string>): VisualizationPlacement {
  const placement: VisualizationPlacement = { atMarker: new Map(), atTail: new Map(), moved: new Set() };
  const add = (map: Map<number, ChatVisualization[]>, index: number, visualization: ChatVisualization) => {
    map.set(index, [...(map.get(index) ?? []), visualization]);
  };
  groups.forEach((group, index) => {
    const visualization = visualizationOf(group);
    if (!visualization) return;
    for (let next = index + 1; next < groups.length; next += 1) {
      const candidate = groups[next];
      if (candidate.turn !== group.turn) return;
      const content = answerContent(candidate, finalIds);
      if (content === undefined) continue;
      if (visualizationMarkerIds(content).includes(visualization.id)) add(placement.atMarker, next, visualization);
      else if (visualization.inline) add(placement.atTail, next, visualization);
      else return;
      placement.moved.add(index);
      return;
    }
  });
  return placement;
}
