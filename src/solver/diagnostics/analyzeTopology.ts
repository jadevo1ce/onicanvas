import { isRetiredBiologicalHeatEdge } from '../../data/retiredBiologicalHeat';
import type { Edge, Node } from '@xyflow/react';
import { itemMaterialIdentityKey } from '../../data/itemPhaseModel';
import type { TestPortEdgeData } from '../../data/testNodes';
import type { AppNodeData, MaterialNodeData, ProcessNodeData } from '../../types';
import type { AppDiagnostic } from '../../diagnostics/types';
import { isDriverEdgeIgnored } from '../../driverPortState';

type AppNode = Node<AppNodeData>;

export type AmbiguousProcessPortReason =
  | 'duplicate-material-connection'
  | 'ambiguous-material-variant'
  | 'shared-material-variant-node'
  | 'mismatched-material-variant'
  | 'unmatched-material-connection'
  | 'duplicate-test-port-connection';

export interface AmbiguousProcessPortIssue {
  kind: 'ambiguous-process-port';
  reason: AmbiguousProcessPortReason;
  processNodeId: string;
  processNodeIds?: string[];
  direction: 'input' | 'output';
  materialId: string;
  identityKey: string;
  materialNodeIds: string[];
  edgeIds: string[];
  testPortId?: string;
  logicalIdentityKeys?: string[];
}

/**
 * These edges are visual/configuration placeholders rather than active material
 * flow. Keep this predicate shared with the store bridge so topology validation
 * and linear projection cannot drift apart.
 */
export function isIgnoredLinearFlowEdge(edge: Edge): boolean {
  const data = edge.data as {
    boundary?: boolean;
    pending?: boolean;
    fold?: boolean;
    thermalPending?: boolean;
  } | undefined;
  return isRetiredBiologicalHeatEdge(edge) || edge.type === 'association' || !!(data?.boundary || data?.pending || data?.fold || data?.thermalPending) || isDriverEdgeIgnored(edge);
}

/**
 * 普通过程的同向、同物质身份端口只能对应一个库存；同一个隐藏测试端口也只能
 * 对应一条边。重复连接时不能按数组遍历顺序选择其中一条。
 *
 * 隐藏测试驱动的不同 `testPort.id` 是独立端口，因此可以合法地重复物质身份。
 */
export function findAmbiguousProcessPorts(
  nodes: readonly AppNode[],
  edges: readonly Edge[],
): AmbiguousProcessPortIssue[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const groups = new Map<string, {
    reason: AmbiguousProcessPortReason;
    processNodeId: string;
    direction: 'input' | 'output';
    materialIds: Set<string>;
    identityKey: string;
    materialNodeIds: Set<string>;
    edgeIds: string[];
    testPortId?: string;
  }>();

  for (const edge of edges) {
    if (isIgnoredLinearFlowEdge(edge)) continue;
    const source = nodeById.get(edge.source);
    const target = nodeById.get(edge.target);
    let processNode: AppNode | undefined;
    let materialNode: AppNode | undefined;
    let direction: 'input' | 'output' | undefined;
    if (source?.data.kind === 'material' && target?.data.kind === 'process') {
      materialNode = source;
      processNode = target;
      direction = 'input';
    } else if (source?.data.kind === 'process' && target?.data.kind === 'material') {
      processNode = source;
      materialNode = target;
      direction = 'output';
    }
    if (!processNode || !materialNode || !direction) continue;
    const processData = processNode.data as ProcessNodeData;
    const materialData = materialNode.data as MaterialNodeData;
    const materialId = materialData.materialId;
    if (!materialId) continue;
    const testPortId = processData.testDriver
      ? (edge.data as Partial<TestPortEdgeData> | undefined)?.testPort?.id
      : undefined;
    if (processData.testDriver) {
      const configuredPort = processData.testDriver.ports.find((port) => (
        port.id === testPortId && port.direction === direction
      ));
      if (!configuredPort) continue;
    }
    const reason: AmbiguousProcessPortReason = processData.testDriver
      ? 'duplicate-test-port-connection'
      : 'duplicate-material-connection';
    const identityKey = testPortId
      ? `test-port:${testPortId}`
      : itemMaterialIdentityKey(materialId, materialData.itemMaterial);
    const groupKey = `${processNode.id}\u0000${direction}\u0000${identityKey}`;
    const group = groups.get(groupKey) ?? {
      reason,
      processNodeId: processNode.id,
      direction,
      materialIds: new Set<string>(),
      identityKey,
      materialNodeIds: new Set<string>(),
      edgeIds: [],
      ...(testPortId ? { testPortId } : {}),
    };
    group.materialIds.add(materialId);
    group.materialNodeIds.add(materialNode.id);
    group.edgeIds.push(edge.id);
    groups.set(groupKey, group);
  }

  return [...groups.values()]
    .filter((group) => group.edgeIds.length > 1)
    .map((group): AmbiguousProcessPortIssue => ({
      kind: 'ambiguous-process-port',
      reason: group.reason,
      processNodeId: group.processNodeId,
      direction: group.direction,
      materialId: [...group.materialIds].sort()[0],
      identityKey: group.identityKey,
      materialNodeIds: [...group.materialNodeIds].sort(),
      edgeIds: [...group.edgeIds].sort(),
      ...(group.testPortId ? { testPortId: group.testPortId } : {}),
    }))
    .sort((left, right) => (
      `${left.processNodeId}\u0000${left.direction}\u0000${left.identityKey}`
        .localeCompare(`${right.processNodeId}\u0000${right.direction}\u0000${right.identityKey}`)
    ));
}

export function ambiguousProcessPortDiagnostics(
  issues: readonly AmbiguousProcessPortIssue[],
): AppDiagnostic[] {
  return issues.map((issue) => ({
    id: `topology.ambiguous-process-port:${issue.processNodeId}:${issue.direction}:${issue.identityKey}`,
    code: 'topology.ambiguous-process-port',
    source: 'topology',
    severity: 'error',
    blocking: true,
    subjects: [
      ...(issue.processNodeIds ?? [issue.processNodeId]).map((nodeId) => ({
        nodeId,
        role: 'cause' as const,
      })),
      ...issue.materialNodeIds.map((nodeId) => ({ nodeId, role: 'affected' as const })),
    ],
    evidence: [{
      kind: 'ambiguous-process-port',
      reason: issue.reason,
      processNodeId: issue.processNodeId,
      ...(issue.processNodeIds ? { processNodeIds: issue.processNodeIds } : {}),
      direction: issue.direction,
      materialId: issue.materialId,
      identityKey: issue.identityKey,
      materialNodeIds: issue.materialNodeIds,
      edgeIds: issue.edgeIds,
      ...(issue.testPortId ? { testPortId: issue.testPortId } : {}),
      ...(issue.logicalIdentityKeys ? { logicalIdentityKeys: issue.logicalIdentityKeys } : {}),
    }],
    remedies: [],
  }));
}
