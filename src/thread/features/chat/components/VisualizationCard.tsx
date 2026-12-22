import type { ChatVisualization } from "../../../../models/thread/visualizations.js";
import { useComposerOptions } from "../../../host.js";

export function VisualizationCard({ visualization, embedded = false }: { visualization: ChatVisualization; embedded?: boolean }) {
  const { renderVisualization } = useComposerOptions();
  return <>{renderVisualization?.(visualization, embedded) ?? visualization.title}</>;
}
