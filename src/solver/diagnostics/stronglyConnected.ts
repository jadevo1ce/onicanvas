/** Tarjan strongly-connected components over a directed adjacency map. */
export function stronglyConnectedComponents(adjacency: Map<string, Set<string>>): string[][] {
  const indexByNode = new Map<string, number>();
  const lowByNode = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];
  let nextIndex = 0;

  const visit = (node: string) => {
    indexByNode.set(node, nextIndex);
    lowByNode.set(node, nextIndex);
    nextIndex++;
    stack.push(node);
    onStack.add(node);

    for (const next of adjacency.get(node) ?? []) {
      if (!indexByNode.has(next)) {
        visit(next);
        lowByNode.set(node, Math.min(lowByNode.get(node)!, lowByNode.get(next)!));
      } else if (onStack.has(next)) {
        lowByNode.set(node, Math.min(lowByNode.get(node)!, indexByNode.get(next)!));
      }
    }

    if (lowByNode.get(node) !== indexByNode.get(node)) return;
    const component: string[] = [];
    while (stack.length) {
      const member = stack.pop()!;
      onStack.delete(member);
      component.push(member);
      if (member === node) break;
    }
    components.push(component);
  };

  const allNodes = new Set<string>(adjacency.keys());
  for (const edges of adjacency.values()) for (const node of edges) allNodes.add(node);
  for (const node of allNodes) if (!indexByNode.has(node)) visit(node);
  return components;
}

