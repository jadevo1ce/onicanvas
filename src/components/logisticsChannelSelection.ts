import type { ItemMaterialBinding } from '../types';
import type { AppNode } from '../store';
import { itemMaterialIdentityKey } from '../data/itemPhaseModel';
import { transportChannelOf, transportRoleOf } from '../transportGraph';

export type LogisticsDirectionUsage = { deposit: number; withdraw: number };

export type LogisticsChannelUsage = LogisticsDirectionUsage & {
  byMaterial: Map<string, LogisticsDirectionUsage>;
};

export function logisticsChannelUsageOf(nodes: readonly AppNode[]): Map<string, LogisticsChannelUsage> {
  const usage = new Map<string, LogisticsChannelUsage>();
  const seen = new Set<string>();
  const visit = (items: readonly AppNode[]) => {
    // 外层节点是配置真源，先于子图快照计数；同一运输点的多个显示副本只计一次。
    for (const node of items) {
      if (node.data.kind !== 'material' || seen.has(node.id)) continue;
      seen.add(node.id);
      const channel = transportChannelOf(node.data);
      if (channel == null) continue;
      const counts = usage.get(channel) ?? { deposit: 0, withdraw: 0, byMaterial: new Map() };
      const role = transportRoleOf(node.data);
      if (role) {
        counts[role] += 1;
        const materialKey = itemMaterialIdentityKey(node.data.materialId, node.data.itemMaterial);
        const materialCounts = counts.byMaterial.get(materialKey) ?? { deposit: 0, withdraw: 0 };
        materialCounts[role] += 1;
        counts.byMaterial.set(materialKey, materialCounts);
      }
      usage.set(channel, counts);
    }
    for (const node of items) {
      if (node.data.kind === 'group') visit(node.data.subgraph.nodes as AppNode[]);
    }
  };
  visit(nodes);
  return usage;
}

export function defaultLogisticsChannelForRole(
  materialId: string,
  itemMaterial: ItemMaterialBinding | undefined,
  role: 'deposit' | 'withdraw',
  visibleChannels: readonly string[],
  channelUsage: ReadonlyMap<string, LogisticsChannelUsage>,
): string | undefined {
  const materialKey = itemMaterialIdentityKey(materialId, itemMaterial);
  const oppositeRole = role === 'deposit' ? 'withdraw' : 'deposit';
  const matchingChannels = visibleChannels.filter((channel) => (
    (channelUsage.get(channel)?.byMaterial.get(materialKey)?.[oppositeRole] ?? 0) > 0
  ));
  const candidates = matchingChannels.length > 0 ? matchingChannels : visibleChannels;
  return candidates.reduce<string | undefined>((leastUsed, candidate) => {
    if (leastUsed == null) return candidate;
    return (channelUsage.get(candidate)?.[role] ?? 0) < (channelUsage.get(leastUsed)?.[role] ?? 0)
      ? candidate : leastUsed;
  }, undefined);
}
