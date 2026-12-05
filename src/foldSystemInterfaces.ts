import type { FoldSubgraph } from './types';

export type FoldSystemInterfaceCapability = Readonly<{
  input: boolean;
  output: boolean;
}>;

/**
 * 读取某个边界物质在系统内部真正具备的方向。折叠视觉边不参与判断；若边界
 * 穿过嵌套系统，则沿共享 boundary id 递归读取最深层真实边。
 */
export function foldSystemInterfaceCapability(
  subgraph: FoldSubgraph,
  materialNodeId: string,
): FoldSystemInterfaceCapability {
  let input = false;
  let output = false;
  for (const edge of subgraph.edges) {
    if ((edge.data as { fold?: boolean } | undefined)?.fold) continue;
    if (edge.source === materialNodeId) input = true;
    if (edge.target === materialNodeId) output = true;
  }
  for (const node of subgraph.nodes) {
    if (node.data.kind !== 'group') continue;
    const nested = node.data.subgraph;
    if (!nested.boundaryNodeIds.includes(materialNodeId)) continue;
    const capability = foldSystemInterfaceCapability(nested, materialNodeId);
    input ||= capability.input;
    output ||= capability.output;
  }
  return { input, output };
}

export function supportsFoldSystemInterfaceDirection(
  subgraph: FoldSubgraph,
  materialNodeId: string,
  direction: 'input' | 'output',
): boolean {
  return foldSystemInterfaceCapability(subgraph, materialNodeId)[direction];
}
