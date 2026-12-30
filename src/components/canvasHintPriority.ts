export type CanvasHintMode =
  | 'notice'
  | 'placement'
  | 'blocking-error'
  | 'review-results'
  | 'empty-canvas'
  | 'connection-onboarding'
  | 'palette'
  | 'material-merge'
  | 'shortcuts';

type HintGraphEdge = Readonly<{
  source: string;
  target: string;
}>;

type HintGraphNode = Readonly<{
  id: string;
  data: Readonly<{
    kind: string;
    subgraph?: Readonly<{
      nodes?: readonly HintGraphNode[];
      edges?: readonly HintGraphEdge[];
    }>;
  }>;
}>;

/**
 * 新手提示只在还没有形成“驱动 → 物质 → 驱动”计算链时出现。
 * 折叠系统也递归检查内部子图，避免打开已有完整系统时重新显示入门提示。
 */
export function hasConnectedDriverPair(
  nodes: readonly HintGraphNode[],
  edges: readonly HintGraphEdge[],
): boolean {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const nodeIds = new Set(nodes.map((node) => node.id));
  const neighbours = new Map<string, string[]>();
  for (const node of nodes) neighbours.set(node.id, []);
  for (const edge of edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
    neighbours.get(edge.source)?.push(edge.target);
    neighbours.get(edge.target)?.push(edge.source);
  }

  const visited = new Set<string>();
  for (const node of nodes) {
    if (visited.has(node.id)) continue;
    const stack = [node.id];
    let drivers = 0;
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (visited.has(id)) continue;
      visited.add(id);
      if (nodeById.get(id)?.data.kind === 'process') drivers += 1;
      if (drivers >= 2) return true;
      for (const neighbour of neighbours.get(id) ?? []) {
        if (!visited.has(neighbour)) stack.push(neighbour);
      }
    }
  }

  return nodes.some((node) => {
    const subgraph = node.data.kind === 'group' ? node.data.subgraph : undefined;
    return !!subgraph && hasConnectedDriverPair(subgraph.nodes ?? [], subgraph.edges ?? []);
  });
}

export function canvasHintMode({
  hasNotice,
  hasPlacement,
  hasBlockingError,
  hasReview,
  showEmptyCanvas,
  showConnectionOnboarding,
  paletteOpen,
  hasPanelSelection,
  materialSelected,
}: {
  hasNotice: boolean;
  hasPlacement: boolean;
  hasBlockingError: boolean;
  hasReview?: boolean;
  showEmptyCanvas: boolean;
  showConnectionOnboarding: boolean;
  paletteOpen: boolean;
  hasPanelSelection: boolean;
  materialSelected: boolean;
}): CanvasHintMode {
  if (hasNotice) return 'notice';
  if (hasPlacement) return 'placement';
  if (hasBlockingError) return 'blocking-error';
  if (showEmptyCanvas) return 'empty-canvas';
  if (hasReview) return 'review-results';
  if (showConnectionOnboarding) return 'connection-onboarding';
  if (paletteOpen && !hasPanelSelection) return 'palette';
  if (materialSelected) return 'material-merge';
  return 'shortcuts';
}
