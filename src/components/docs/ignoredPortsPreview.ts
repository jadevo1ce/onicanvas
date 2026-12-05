import { processPortCoefficientLabel } from '../../calculation/integration/edgeDisplayPolicy';
import { library } from '../../data/library';
import { processById } from '../../data/processes';
import { processPortKey } from '../../processPortState';
import type { AppNode } from '../../store';
import type { IgnoredProcessPort, ProcessNodeData } from '../../types';
import type { CanvasPresentationState } from '../canvasPresentationStore';

export type ExamplePort = IgnoredProcessPort & { rate: number };

// Reserve the complete diagram so toggling a port does not move the remaining nodes.
export const IGNORED_PORTS_PREVIEW_BOUNDS = { x: 0, y: -20, width: 790, height: 530 };
export const IGNORED_PORTS_COMPACT_BOUNDS = { x: -8, y: -18, width: 378, height: 810 };

export function ignoredPortsPreview(
  process: ProcessNodeData,
  ports: readonly ExamplePort[],
  ignored: ReadonlySet<string>,
  compact = false,
): CanvasPresentationState {
  const processId = 'ignored-ports-example:process';
  const count = process.count ?? 0;
  const ignoredPorts = ports.filter((port) => ignored.has(processPortKey(port)));
  const nodes: AppNode[] = [{
    id: processId, type: 'process', position: compact ? { x: 48, y: 130 } : { x: 240, y: 180 },
    data: { ...process, ignoredPorts },
  }];
  const edges: CanvasPresentationState['edges'] = [];
  let inputIndex = 0;
  let outputIndex = 0;
  for (const port of ports) {
    const input = port.direction === 'input';
    const row = input ? inputIndex++ : outputIndex++;
    if (ignored.has(processPortKey(port))) continue;
    const id = `ignored-ports-example:${processPortKey(port)}`;
    nodes.push({
      id, type: 'material',
      position: compact
        ? input ? { x: 148, y: row * 92 } : { x: row % 2 === 0 ? 10 : 280, y: 360 + row * 92 }
        : input ? { x: 24, y: 242 + row * 106 } : { x: 680, y: row * 106 },
      data: { kind: 'material', materialId: port.materialId, temperature: { mode: 'ignore' } },
    });
    edges.push({
      id: `${id}:edge`, type: 'rate',
      source: input ? id : processId,
      target: input ? processId : id,
      markerEnd: 'oni-arrow',
      data: {
        dir: port.direction,
        label: processPortCoefficientLabel(port.materialId, port.rate, processById.get(process.processId)),
      },
    });
  }
  return {
    nodes, edges, library,
    balance: [], poolPorts: [], conflict: null, undetermined: [],
    solveDirty: false, solveStatus: 'idle', solveIncomplete: null,
    solveTrace: {
      status: 'determined', edges: {},
      processes: {
        [processId]: {
          actualScale: count, determined: true, recipes: [],
          ignoredFlows: ignoredPorts.map((port) => ({ ...port, net: port.rate * count * (port.direction === 'input' ? -1 : 1) })),
        },
      },
    },
    // Preview labels have no editor actions and cannot modify the user's canvas.
    tool: 'box', priorityLevel: 5, activateEdge: () => {},
  };
}
