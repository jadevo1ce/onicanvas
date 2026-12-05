import { createContext, useContext } from 'react';
import { useStore as useZustandStore, type StoreApi } from 'zustand';
import { useStore as useCanvasStore } from '../store';

/** The read-only state used by canvas nodes and edges, independent of editor commands. */
export type CanvasPresentationState = Pick<ReturnType<typeof useCanvasStore.getState>,
  | 'nodes' | 'edges' | 'library' | 'balance' | 'poolPorts'
  | 'solveDirty' | 'solveStatus' | 'solveIncomplete' | 'solveTrace'
  | 'conflict' | 'undetermined' | 'tool' | 'priorityLevel' | 'activateEdge'
>;

type PresentationStore = Pick<StoreApi<CanvasPresentationState>, 'getState' | 'getInitialState' | 'subscribe'>;

/** Documentation previews supply their own state; the editor uses its existing store. */
export const CanvasPresentationContext = createContext<PresentationStore | null>(null);

export function useCanvasPresentationStore<T>(selector: (state: CanvasPresentationState) => T): T {
  const previewStore = useContext(CanvasPresentationContext);
  return useZustandStore(previewStore ?? useCanvasStore, selector);
}
