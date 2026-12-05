import type { Edge, Node } from '@xyflow/react';
import type { AppNodeData } from '../../types';

const driverEdge = (id: string, source: string, target: string): Edge => ({
  id, source, target, type: 'rate', data: { driver: { ratio: 1 }, continuous: true },
});

// Breakpoints now apply only to intermediate stocks. Give each input-only
// fallback candidate a real upstream branch whose closed, lossy cycle can
// supply exactly zero: u = v/2 and v = u - feed imply u = v = feed = 0.
// This retains the original fallback problem without treating an open source
// endpoint as a breakpoint, or introducing a new demand/supply anchor.
export function addEmptyUpstreamBranches(nodes: Node<AppNodeData>[], edges: Edge[]): void {
  for (const node of [...nodes]) {
    if (node.data.kind !== 'material' || node.data.externalPort?.mode !== 'balance'
      || node.data.externalPort.dir === 'in' || edges.some(edge => edge.target === node.id)
      || !edges.some(edge => edge.source === node.id)) continue;
    const u = `${node.id}-empty-u`, v = `${node.id}-empty-v`;
    nodes.push(...[u, v].map(id => ({ id, type: 'material', position: { x: 0, y: 0 },
      data: { kind: 'material' as const, materialId: 'Water' } })));
    edges.push(driverEdge(`${u}-to-v`, u, v), {
      ...driverEdge(`${v}-to-u`, v, u), data: { driver: { ratio: 0.5 }, continuous: true },
    }, driverEdge(`${v}-to-stock`, v, node.id));
  }
}
