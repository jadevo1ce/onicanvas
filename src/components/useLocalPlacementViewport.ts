import { useCallback } from 'react';
import { useReactFlow } from '@xyflow/react';
import { useStore } from '../store';
import { localPlacementNodeIds, lockedZoomFitViewOptions } from './localPlacementViewport';

type RunPlacementAction = <T>(action: () => T) => T;
let latestPlacementRequest = 0;

/**
 * Runs a synchronous graph placement and, once the new cards are measured,
 * pans to only the anchor + newly-added root cards without changing zoom.
 */
export function useLocalPlacementViewport(anchorNodeId: string): RunPlacementAction {
  const { fitView, getZoom } = useReactFlow();

  return useCallback(((action: () => unknown) => {
    const beforeRootNodeIds = new Set(useStore.getState().nodes.map((node) => node.id));
    const requestId = ++latestPlacementRequest;
    const result = action();
    const focusNodeIds = localPlacementNodeIds(
      anchorNodeId,
      beforeRootNodeIds,
      useStore.getState().nodes,
    );
    if (focusNodeIds.length === 0) return result;

    setTimeout(() => {
      if (requestId !== latestPlacementRequest) return;
      const visibleRootNodeIds = new Set(
        useStore.getState().nodes.filter((node) => !node.hidden).map((node) => node.id),
      );
      if (!visibleRootNodeIds.has(anchorNodeId)) return;
      const existingAddedNodeIds = focusNodeIds.slice(1).filter((id) => visibleRootNodeIds.has(id));
      const existingFocusNodeIds = [anchorNodeId, ...existingAddedNodeIds];
      const options = lockedZoomFitViewOptions(existingFocusNodeIds, getZoom());
      if (options) void fitView(options);
    }, 60);

    return result;
  }) as RunPlacementAction, [anchorNodeId, fitView, getZoom]);
}
