import type { Node } from '@xyflow/react';
import type { AppNodeData, MaterialNodeData, MaterialTransport } from './types';
import { DEFAULT_LOGISTICS_PRIORITY, normalizeLogisticsChannel } from './logisticsChannels';
import { itemMaterialIdentityKey } from './data/itemPhaseModel';

/** New independent transport takes precedence over the legacy external port. */
export function transportChannelOf(data: MaterialNodeData): string | undefined {
  if (typeof data.transport?.channel === 'string') return normalizeLogisticsChannel(data.transport.channel);
  return data.externalPort?.mode === 'pool' ? normalizeLogisticsChannel(data.externalPort.pool) : undefined;
}

export function transportRoleOf(data: MaterialNodeData): MaterialTransport['role'] {
  const role = data.transport ? data.transport.role : data.externalPort?.mode === 'pool' ? data.externalPort.role : undefined;
  return role === 'deposit' || role === 'withdraw' ? role : undefined;
}

export function transportPriorityOf(data: MaterialNodeData): number {
  const priority = data.transport ? data.transport.priority : data.externalPort?.mode === 'pool' ? data.externalPort.priority : undefined;
  return priority != null && Number.isInteger(priority) && priority >= 1 && priority <= 9
    ? priority : DEFAULT_LOGISTICS_PRIORITY;
}

/** Only configured endpoints participate in a transport ledger. */
export function transportPoolKeyOf(data: MaterialNodeData): string | undefined {
  const channel = transportChannelOf(data);
  if (channel == null || transportRoleOf(data) == null) return undefined;
  // Tuple encoding cannot alias free-form channel/material names containing
  // separators, and unlike URI encoding it accepts every stored JS string.
  return `pool:${JSON.stringify([channel, itemMaterialIdentityKey(data.materialId, data.itemMaterial)])}`;
}

/** Migration preserves transport direction/priority and never creates a boundary. */
export function normalizeTransportData(data: MaterialNodeData): MaterialNodeData {
  const channel = transportChannelOf(data);
  if (channel == null) return data;
  const role = transportRoleOf(data);
  const rawPriority = data.transport ? data.transport.priority : data.externalPort?.mode === 'pool' ? data.externalPort.priority : undefined;
  const priority = rawPriority != null && Number.isInteger(rawPriority) && rawPriority >= 1 && rawPriority <= 9
    ? rawPriority : undefined;
  if (data.externalPort?.mode !== 'pool' && data.transport?.channel === channel
    && data.transport.role === role && data.transport.priority === priority) return data;
  const { externalPort, ...rest } = data;
  return {
    ...rest,
    ...(externalPort && externalPort.mode !== 'pool' ? { externalPort } : {}),
    transport: { channel, ...(role ? { role } : {}), ...(priority != null ? { priority } : {}) },
  };
}

/** Shared-node snapshots lack direction; callers must ask for it, never guess. */
export function pendingTransportNodeIds(nodes: readonly Node<AppNodeData>[]): string[] {
  const pending = new Set<string>();
  const visit = (items: readonly Node<AppNodeData>[]) => {
    for (const node of items) {
      if (node.data.kind === 'group') visit(node.data.subgraph.nodes);
      else if (node.data.kind === 'material' && transportChannelOf(node.data) != null && transportRoleOf(node.data) == null) {
        pending.add(node.id);
      }
    }
  };
  visit(nodes);
  return [...pending];
}
