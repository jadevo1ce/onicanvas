import { materialSettlement } from '../utils/materialSurplusPolicy';
import type { AppNode, BalanceEntry, PoolBalanceEntry, SolverTrace } from '../store';
import type { ItemMaterialBinding, MaterialNodeData } from '../types';
import { itemMaterialIdentityKey } from '../data/itemPhaseModel';
import { materialNodeDisplayName } from '../data/itemMaterialDisplay';

export interface CanvasMaterialFlowSummaryEntry {
  materialId: string;
  itemMaterial?: ItemMaterialBinding;
  displayName?: string;
  net: number;
}

/** Report ignored ports from certified recipe scales, never from displayed capacity. */
export function ignoredProcessFlowSummary(nodes: readonly AppNode[], trace?: SolverTrace): CanvasMaterialFlowSummaryEntry[] {
  const entries: CanvasMaterialFlowSummaryEntry[] = [];
  const seen = new Set<string>();
  const visit = (items: readonly AppNode[]) => {
    for (const node of items) {
      if (node.data.kind === 'group') visit(node.data.subgraph.nodes as AppNode[]);
      if (node.data.kind !== 'process' || seen.has(node.id)) continue;
      seen.add(node.id);
      for (const flow of trace?.processes[node.id]?.ignoredFlows ?? []) {
        entries.push({ materialId: flow.materialId, itemMaterial: flow.itemMaterial, net: flow.net });
      }
    }
  };
  visit(nodes);
  return entries;
}

/**
 * 把全画布已确定的物质账本汇总为顶部输入/输出。
 *
 * pin.value 是用户目标，不是求解结果。只有求解器为该节点发布了 BalanceEntry，
 * 才能用 pin + net 得到实际达成值；缺少条目表示冲突、待求或被发布门禁扣留，
 * 不能把缺失的净差猜成 0 后显示裸固定值。
 */
export function canvasMaterialFlowSummary(
  nodes: readonly AppNode[],
  balance: readonly BalanceEntry[],
  poolBalance: readonly PoolBalanceEntry[] = [],
  solveTrace?: SolverTrace,
): CanvasMaterialFlowSummaryEntry[] {
  const netMap = new Map<string, CanvasMaterialFlowSummaryEntry>();
  const add = (
    materialId: string,
    itemMaterial: ItemMaterialBinding | undefined,
    signed: number,
    displayName?: string,
  ) => {
    const key = itemMaterialIdentityKey(materialId, itemMaterial);
    const current = netMap.get(key);
    netMap.set(key, {
      materialId,
      itemMaterial,
      displayName: current?.displayName ?? displayName,
      net: (current?.net ?? 0) + signed,
    });
  };

  const materialNodeById = new Map<string, MaterialNodeData>();
  const visit = (items: readonly AppNode[]) => {
    for (const node of items) {
      if (node.data.kind === 'material' && !materialNodeById.has(node.id)) materialNodeById.set(node.id, node.data);
      if (node.data.kind === 'group') visit(node.data.subgraph.nodes as AppNode[]);
    }
  };
  visit(nodes);
  const counted = new Set<string>();
  // System views may reference one owned node; distinct transport endpoints stay separate.
  for (const entry of balance) {
    if (counted.has(entry.nodeId)) continue;
    counted.add(entry.nodeId);
    const materialData = materialNodeById.get(entry.nodeId);
    const port = materialData?.externalPort;
    const hasLedger = Number.isFinite(entry.externalInput) && Number.isFinite(entry.externalOutput);
    if (materialData && (materialData.surplusPolicy || materialSettlement(materialData) === 'all') && !hasLedger) continue;
    add(
      entry.materialId,
      materialData?.itemMaterial,
      hasLedger ? entry.externalOutput! - entry.externalInput!
        : entry.net + (port?.mode === 'pin' ? port.value : 0),
      materialData ? materialNodeDisplayName(materialData) : undefined,
    );
  }

  // 运输吞吐已计入各本地节点，不能再次把池净额当成外部收支。
  // 无送入端的池只计其单独认证的自动输入；总量确定不要求每条取出路线都确定。
  const countedPools = new Set<string>();
  for (const entry of poolBalance) {
    const input = entry.autoInput;
    if (!input?.determined || !Number.isFinite(input.value) || input.value <= 0) continue;
    const key = JSON.stringify([entry.poolNodeId, itemMaterialIdentityKey(entry.materialId, entry.itemMaterial)]);
    if (countedPools.has(key)) continue;
    countedPools.add(key);
    add(entry.materialId, entry.itemMaterial, -input.value, materialNodeDisplayName({
      kind: 'material', materialId: entry.materialId, itemMaterial: entry.itemMaterial,
    }));
  }

  for (const entry of ignoredProcessFlowSummary(nodes, solveTrace)) {
    add(entry.materialId, entry.itemMaterial, entry.net);
  }
  for (const entry of solveTrace?.ignoredDriverFlows ?? []) {
    add(entry.materialId, entry.itemMaterial, entry.net);
  }
  return [...netMap.values()];
}
