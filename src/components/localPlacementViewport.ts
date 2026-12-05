import type { FitViewOptions } from '@xyflow/react';

export type ViewportRootNode = Readonly<{
  id: string;
  hidden?: boolean;
}>;

/**
 * A placement action may add several nearby root nodes, but it must never pull
 * unrelated, pre-existing components into the viewport calculation.
 */
export function localPlacementNodeIds(
  anchorNodeId: string,
  beforeRootNodeIds: ReadonlySet<string>,
  afterRootNodes: readonly ViewportRootNode[],
): string[] {
  const visibleAfter = afterRootNodes.filter((node) => !node.hidden);
  if (!visibleAfter.some((node) => node.id === anchorNodeId)) return [];

  const addedNodeIds = visibleAfter
    .filter((node) => !beforeRootNodeIds.has(node.id))
    .map((node) => node.id);
  if (addedNodeIds.length === 0) return [];

  return [anchorNodeId, ...addedNodeIds.filter((id) => id !== anchorNodeId)];
}

export function lockedZoomFitViewOptions(
  nodeIds: readonly string[],
  currentZoom: number,
): FitViewOptions | null {
  if (nodeIds.length < 2) return null;
  const zoom = Number.isFinite(currentZoom) && currentZoom > 0 ? currentZoom : 1;
  return {
    nodes: nodeIds.map((id) => ({ id })),
    padding: 0.22,
    duration: 400,
    minZoom: zoom,
    maxZoom: zoom,
  };
}
