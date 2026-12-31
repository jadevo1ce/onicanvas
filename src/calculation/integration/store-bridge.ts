import {
  countSource, hasCountText, isUnavailable as isLegacySolveBlocked, strictExecution as rattleOnly,
  withVerification as withSolverScope, checkedQuantities, type ComputationGraph as Graph, type DriverNode,
  type Boundary, type Recipe, flowEnabled as flowKernelEnabled, quantities, type SourceRational,
} from 'rattle-flow-engine';
import { attachPhaseShares } from './sources/phaseShares';
import { isRetiredBiologicalHeatEdge, markRetiredBiologicalHeatEdges } from '../../data/retiredBiologicalHeat';
import { materialSettlementContext } from '../../utils/materialSettlementContext';
import { DATA_MINER_ID, DATA_MINER_PROCESS_ID, dataMinerPorts } from '../../data/dataMinerModel';
import { rocketPorts, rocketStats } from '../../data/rocketModel';
// 桥接:React Flow 画布图(store 的 nodes/edges)→ 线性求解器 Graph。
// 关键:线性系统**按物质节点(node id)平衡**(与老求解器一致,每个物质节点是一个池),
//       而非按 materialId 全局聚合 —— 用户可故意把同一物质拆成两个独立池。
import { electrobankExplosionProcessSpec } from '../../data/electrobankModel';
import type { Node, Edge } from '@xyflow/react';
import type { AppNodeData, ProcessNodeData, MaterialNodeData } from '../../types';
import type { IgnoredProcessPort } from '../../types';
import { isProcessPortIgnored, processPortKey } from '../../processPortState';
import { driverOf } from '../../driverPortState';
import { processById, recipeIdsOf, recipeOrderOf, recipeOrderPriority, bionicPorts, DEFAULT_BIONIC_CONFIG, duplicantFacilityByProcessId, duplicantFacilityPorts } from '../../data/processes';
import { duplicantFoodIdsOf, projectDuplicantProviderMaterialPorts } from '../providers/duplicant';
import { GEOTHERMAL_HEAT_PUMP_PROCESS_ID } from '../../data/geothermalHeatPumpModel';
import { isRobotEnergyProcess } from '../../data/robotEnergyModel';
import {
  applyProviderRecipeRates,
  projectProcessNodeProviderRecipes,
} from './solverProjection';
import { uniqueProviderPortRate } from './providerProjection';
import { critterPorts } from '../../data/critterModel';
import { plantIrrigationEls, plantPorts, DEFAULT_PLANT_CONFIG } from '../../data/plantModel';
import { DEFAULT_SAP_TREE_CONFIG, SAP_TREE_ID, sapTreePorts } from '../../data/sapTreeModel';
import { geyserPorts, geysers, validatedGeyserPeakInput } from '../../data/database';
import { heatTransferNodePorts, isThermalConditionerEntityId, isTemperatureChangeProcessId, steamTurbineNodePorts, STEAM_TURBINE, temperatureChangeNodePorts, transitionNodePorts } from '../../data/heatModel';
import { RADBOLT_GENERATOR_ID, radboltGeneratorPorts } from '../../data/radboltModel';
import { ALGAE_HABITAT_ID, algaeHabitatPorts } from '../../data/algaeHabitatModel';
import { streamsEnabled } from '../../graph/streamJunction';
import { ICE_MACHINE_ID, ICE_MACHINE_PROCESS_ID, iceMachineNodePorts } from '../../data/iceMachineModel';
import {
  normalizeTransportData,
  pendingTransportNodeIds as findPendingTransportNodeIds,
  transportPoolKeyOf,
  transportPriorityOf,
  transportRoleOf,
} from '../../transportGraph';
import { meaningfulEdgePriorityIds } from '../../priorityRules';
import { supportsMaterialSurplusPolicy } from '../../utils/materialSurplusPolicy';
import {
  POWER_CONTROL_STATION_ENTITY_ID,
  POWER_STATION_TOOLS_MATERIAL_ID,
  generatorTuneStats,
  isPowerTinkerableGenerator,
  normalizePowerControlStationConfig,
  powerControlStationProcessId,
  powerControlStationStats,
} from '../../data/generatorTuneModel';
import { effectiveManualRecipePorts } from '../../data/manualFabricatorModel';
import {
  FARM_STATION_ENTITY_ID,
  FARM_STATION_PROCESS_ID,
  farmStationPorts,
} from '../../data/farmStationModel';
import { itemMaterialIdentityKey } from '../../data/itemPhaseModel';
import { flowToGs } from '../../data/database';
import { plantSourceRates } from './sources/plantSource';
import { geyserExactRates } from './sources/geyserSource';
import { generatorTuneInputSource, applyGeneratorTuneInput } from './sources/buildingSource';
import { flowSourceRational, hasAuthoredFlowSource } from '../../data/flowSource';
import { type TestPortEdgeData } from '../../data/testNodes';
import {
  findAmbiguousProcessPorts,
  isIgnoredLinearFlowEdge,
  type AmbiguousProcessPortIssue,
} from '../../diagnostics/analyzeTopology';

const sumSource = checkedQuantities.addRational;
const invertSource = checkedQuantities.negateRational;
const addRational = quantities.addRational;
const negateRational = quantities.negateRational;
const rationalFromNumber = quantities.rationalFromNumber;

type AppNode = Node<AppNodeData>;

export const generatorTuneMaintenanceDriverId = (processNodeId: string): string => (
  `${processNodeId}:generatorTuneMaintenance`
);

export interface StoreToLinearOpts {
  /** 开口物质(缺产或缺耗)自动挂一个自由 slack 吸收盈亏(= 盈亏前移到开口处)。
   *  生产路径要打开,否则裸图全是「硬 net=0 → 冲突」。默认 false(纯桥接/对拍用)。 */
  autoSlackOpenEnds?: boolean;
  /** @deprecated Production always keeps source fractions. For isolated reference tests only. */
  exactVerification?: boolean;
  /**
   * 热学侧车先求出温度后得到的确定 Heat 需求。它们以隐藏的固定消费者
   * 回灌线性核，让可调热源的规模/利用率由真实焓差驱动，而不是把线性核
   * 首遍的 0 规模代表点误当成温度方程常数。
   * 每一项属于原物质节点；运输只传递流量，不归并这些本地贡献。
   */
  fixedMaterialDemands?: ReadonlyMap<string, number>;
  /**
   * 热学侧车已经由确定温差与物料流算出的 Heat 供给。它们以隐藏固定
   * 生产者回灌线性核，让下游热系统承接这部分热量；仅用于原本被
   * thermalPending 排除、因此不会重复进入 LP 的热学边。
   * 与 fixedMaterialDemands 一样保留真实物质节点的独立贡献。
   */
  fixedMaterialSupplies?: ReadonlyMap<string, number>;
}

export interface StoreToLinearResult {
  graph: Graph;
  topologyIssues: AmbiguousProcessPortIssue[];
  /** 旧共享节点档没有运输方向，不能把它们静默当作普通开口求解。 */
  pendingTransportNodeIds: string[];
  /** Reporting coefficients only: removed from the graph before any solve. */
  ignoredPortRates?: Array<{ processNodeId: string; recipeId: string; port: IgnoredProcessPort; rate: number }>;
  ignoredDriverPortRates?: Array<{
    driverId: string; edgeIds: string[]; anchorNodeIds: string[]; port: IgnoredProcessPort; rate: number;
  }>;
}

// Projection precedes component partitioning. Keep a failed receipt on
// its own quantity so a different, independent component can still solve.
function replayInput<T>(work: () => T): T | undefined {
  if (!rattleOnly) return work();
  try { return withSolverScope(work); }
  catch (error) {
    if (isLegacySolveBlocked(error)) return;
    throw error;
  }
}

function fixedCountEvidence(value: number | undefined, raw: unknown, capped = false):
    Pick<DriverNode, 'exactFixedCount' | 'sourceCountUnavailable'> {
  if (!hasCountText(value, raw, capped)) return {};
  const exactFixedCount = replayInput(() => countSource(value, raw, capped, true));
  if (exactFixedCount) return { exactFixedCount };
  return rattleOnly ? { sourceCountUnavailable: true } : {};
}

export function storeToLinear(nodes: AppNode[], edges: Edge[], opts: StoreToLinearOpts = {}): StoreToLinearResult {
  const useSources = flowKernelEnabled || opts.exactVerification === true;
  // Legacy pool settings migrate per real node. No nodes, ports or temperatures
  // are merged: configured endpoints connect through a separate closed ledger.
  nodes = nodes.map((node) => {
    if (node.data.kind !== 'material') return node;
    const data = normalizeTransportData(node.data);
    return data === node.data ? node : { ...node, data };
  });
  edges = markRetiredBiologicalHeatEdges(nodes, edges).filter((edge) => !isRetiredBiologicalHeatEdge(edge));
  const settlementContext = materialSettlementContext(nodes, edges);
  const pendingTransportNodeIds = findPendingTransportNodeIds(nodes);
  if (pendingTransportNodeIds.length > 0) return {
    graph: { drivers: [], boundaries: [] }, topologyIssues: [], pendingTransportNodeIds,
  };
  const procNodes = nodes.filter((n) => n.data.kind === 'process');
  const reportPorts = new Map<string, { processNodeId: string; port: IgnoredProcessPort }>();
  const procIds = new Set(procNodes.map((n) => n.id));
  const matIds = new Set(nodes.filter((n) => n.data.kind === 'material').map((n) => n.id));
  const balanceBreakpointMatIds = new Set(nodes.flatMap((node) => {
    if (node.data.kind !== 'material') return [];
    const port = node.data.externalPort;
    return settlementContext.settlement(node.id, node.data) === 'breakpoint'
      && !(port?.mode === 'balance' && port.dir === 'in') ? [node.id] : [];
  }));
  // 断点从建模开始分别保留配方的生产和消费；仅用净系数会丢掉同材进出，
  // 例如输入 3、输出 5 不能在剪开后被误当成只有输出 2。投影期间保留完整端口，
  // 便于核对多配方的 Provider 身份；最终保留指定断点和同材料双向流的两侧系数。
  // Match each source to its own recipe before provider projection changes
  // the numeric row object. Never match two allocations by rounded values.
  const sources = new WeakMap<Recipe['rates'], NonNullable<Recipe['exactRates']>>();
  const materialFlowsByRates = new WeakMap<Record<string, number>, NonNullable<Recipe['materialFlows']>>();
  const addRate = (rates: Record<string, number>, material: string, rate: number) => {
    rates[material] = (rates[material] ?? 0) + rate;
    const flows = materialFlowsByRates.get(rates) ?? {};
    const flow = flows[material] ?? { input: 0, output: 0 };
    if (rate < 0) flow.input -= rate;
    else flow.output += rate;
    flows[material] = flow;
    materialFlowsByRates.set(rates, flows);
  };
  const topologyIssues = findAmbiguousProcessPorts(nodes, edges);
  // 重复逻辑端口没有真实、唯一的线性投影；必须在构造 driver 前阻断，不能让
  // 直接调用者按边数组顺序误选某个库存。
  if (topologyIssues.length > 0) return { graph: { drivers: [], boundaries: [] }, topologyIssues, pendingTransportNodeIds };
  const topologyIssueByKey = new Map<string, AmbiguousProcessPortIssue>();
  const addTopologyIssue = (issue: AmbiguousProcessPortIssue) => {
    const key = `${issue.processNodeId}\u0000${issue.direction}\u0000${issue.identityKey}`;
    const existing = topologyIssueByKey.get(key);
    if (!existing) {
      topologyIssueByKey.set(key, issue);
      topologyIssues.push(issue);
      return;
    }
    existing.materialNodeIds = [...new Set([...existing.materialNodeIds, ...issue.materialNodeIds])].sort();
    existing.edgeIds = [...new Set([...existing.edgeIds, ...issue.edgeIds])].sort();
    if (existing.processNodeIds || issue.processNodeIds) {
      existing.processNodeIds = [...new Set([
        ...(existing.processNodeIds ?? [existing.processNodeId]),
        ...(issue.processNodeIds ?? [issue.processNodeId]),
      ])].sort();
      existing.processNodeId = existing.processNodeIds[0];
    }
    if (existing.logicalIdentityKeys || issue.logicalIdentityKeys) {
      existing.logicalIdentityKeys = [...new Set([
        ...(existing.logicalIdentityKeys ?? []),
        ...(issue.logicalIdentityKeys ?? []),
      ])].sort();
    }
  };
  const priorityEdgeIds = meaningfulEdgePriorityIds(nodes, edges);

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const matIdOf = (matNodeId: string) => (nodeById.get(matNodeId)?.data as MaterialNodeData | undefined)?.materialId;
  const procOf = (nodeId: string) => {
    const data = nodeById.get(nodeId)?.data;
    return data?.kind === 'process' ? processById.get((data as ProcessNodeData).processId) : undefined;
  };
  const heatNodeParticipatesInLinearSolve = (heatNodeId: string): boolean => {
    if (reportPorts.has(heatNodeId)) return true;
    const heatNode = nodeById.get(heatNodeId);
    if (heatNode?.data.kind !== 'material' || (heatNode.data as MaterialNodeData).materialId !== 'Heat') return false;
    if (settlementContext.externalPort(heatNodeId, heatNode.data) || settlementContext.settlement(heatNode.id, heatNode.data) !== 'normal' || transportPoolKeyOf(heatNode.data)) return true;
    // A complete pair of phase-change ports with known specific heat
    // duties is a linear balance. A partial ledger must not force an
    // unknown-temperature branch to zero before temperatures are solved.
    let produces = false, consumes = false, pending = false;
    const transitions = new Set<string>();
    for (const e of edges) {
      if (e.source !== heatNodeId && e.target !== heatNodeId) continue;
      const otherId = e.source === heatNodeId ? e.target : e.source;
      const proc = procIds.has(otherId) ? procOf(otherId) : undefined;
      if (!proc) continue;
      if (isIgnoredLinearFlowEdge(e)) {
        if (e.data?.thermalPending) pending = true;
        continue;
      }
      if (proc.kind !== 'transition') return true;
      transitions.add(otherId);
      if (e.target === heatNodeId) produces = true;
      else consumes = true;
    }
    if (!streamsEnabled || !produces || !consumes || pending) return false;
    return !edges.some(edge => {
      const id = transitions.has(edge.source) ? edge.target : transitions.has(edge.target) ? edge.source : undefined;
      const data = id ? nodeById.get(id)?.data : undefined;
      return data?.kind === 'material' && data.materialId !== 'Heat'
        && (data.temperature?.mode === 'solve' || data.temperature?.mode === 'variable' || data.temperature?.mode === 'ignore');
    });
  };
  const fixedThermalDemandOf = (heatNodeId: string): number | undefined => {
    const demand = opts.fixedMaterialDemands?.get(heatNodeId);
    // 0 是二阶段已经确认的“无需补热”，仍需屏蔽旧的逐过程 Heat
    // 系数；负数/NaN 则不是合法需求，不能因此悄悄删掉原约束。
    return demand != null && Number.isFinite(demand) && demand >= 0 ? demand : undefined;
  };
  const heatNodeHasFixedThermalDemand = (heatNodeId: string): boolean => (
    fixedThermalDemandOf(heatNodeId) != null
  );
  const fixedThermalSupplyOf = (heatNodeId: string): number | undefined => {
    const supply = opts.fixedMaterialSupplies?.get(heatNodeId);
    return supply != null && Number.isFinite(supply) && supply >= 0 ? supply : undefined;
  };
  // 1) 每个过程节点 → 一个 DriverNode。**合并节点有多条配方**(各一个规模变量,共一个 count)。
  //    rates 来自配方数据(processById),键=连接的【物质节点 id】(用边把 materialId 映射到物质节点)。
  const drivers: DriverNode[] = [];
  type ExplicitItemClaim = {
    processNodeId: string;
    direction: 'input' | 'output';
    materialId: string;
    identityKey: string;
    edgeIds: string[];
  };
  const explicitItemClaimsByNode = new Map<string, Map<string, ExplicitItemClaim>>();
  for (const pn of procNodes) {
    const pd = pn.data as ProcessNodeData;
    if (pd.testDriver) {
      const rates: Record<string, number> = {};
      const priorityLevels = new Map<string, Set<number>>();
      let complete = true;
      for (const port of pd.testDriver.ports) {
        const edge = edges.find((candidate) => {
          if (isIgnoredLinearFlowEdge(candidate)) return false;
          const testPort = (candidate.data as Partial<TestPortEdgeData> | undefined)?.testPort;
          if (testPort?.id !== port.id) return false;
          return port.direction === 'input'
            ? candidate.target === pn.id && matIds.has(candidate.source)
            : candidate.source === pn.id && matIds.has(candidate.target);
        });
        if (!edge) {
          complete = false;
          break;
        }
        const materialNodeId = port.direction === 'input' ? edge.source : edge.target;
        const materialId = matIdOf(materialNodeId);
        const rate = flowToGs(materialId, port.amount);
        if (!(rate > 0) || !Number.isFinite(rate)) {
          complete = false;
          break;
        }
        addRate(rates, materialNodeId, (port.direction === 'input' ? -rate : rate));
        if (priorityEdgeIds.has(edge.id)) {
          const priority = (edge.data as { priority?: number } | undefined)?.priority ?? 5;
          const levels = priorityLevels.get(materialNodeId) ?? new Set<number>();
          levels.add(priority);
          priorityLevels.set(materialNodeId, levels);
        }
      }
      if (!complete || pd.testDriver.ports.length === 0 || Object.keys(rates).length === 0) continue;
      const edgePriority = Object.fromEntries([...priorityLevels].flatMap(([materialNodeId, levels]) => {
        // 多条视觉端口若携带冲突值，宁可回退默认级别也不按遍历顺序猜一个。
        if (levels.size !== 1) return [];
        const priority = [...levels][0];
        return priority === 5 ? [] : [[materialNodeId, priority]];
      }));
      const fixedCount = pd.pinned && pd.count != null && pd.count > 0 ? pd.count : undefined;
      drivers.push({
        id: pn.id,
        ...fixedCountEvidence(fixedCount, pd.countInput),
        recipes: [{ id: `${pn.id}:test`, rates }],
        fixedCount,
        discrete: pd.testDriver.discrete,
        edgePriority: Object.keys(edgePriority).length ? edgePriority : undefined,
      });
      continue;
    }
    const proc = processById.get(pd.processId);
    if (!proc) continue;

    // 该过程连到的物质节点:materialId → 物质节点 id。**按边方向分两张表**——
    //  入边(物质→过程)进 matIdToNodeIn、出边(过程→物质)进 matIdToNodeOut。
    //  这样当同一材料被拆成「食物入」「产物出」两个独立节点(剪刀/肉食吃自产料)时,
    //  输入端口落到入边节点、输出端口落到出边节点,各算各的、互不串(否则单表后写覆盖会把两端口并到一个节点上)。
    //  只有一个同名节点时,nodeForIn/Out 回退到另一向,行为与旧单表一致。
    //  同材料同方向多条边已在函数入口作为阻断型拓扑错误拒绝，不能在这里按遍历顺序覆盖。
    const matIdToNodeIn = new Map<string, string>();
    const matIdToNodeOut = new Map<string, string>();
    const materialNodesIn = new Map<string, string[]>();
    const materialNodesOut = new Map<string, string[]>();
    const materialEdgeIdsIn = new Map<string, string[]>();
    const materialEdgeIdsOut = new Map<string, string[]>();
    const requestedExplicitIdentitiesByMaterial = new Map<string, Set<string>>();
    const explicitlyClaimedEdgeIds = new Set<string>();
    const edgePriority: Record<string, number> = {};
    for (const e of edges) {
      if (isIgnoredLinearFlowEdge(e)) continue;
      let mid: string | undefined, dir: 'in' | 'out' | undefined;
      if (e.target === pn.id && matIds.has(e.source)) { mid = e.source; dir = 'in'; }
      else if (e.source === pn.id && matIds.has(e.target)) { mid = e.target; dir = 'out'; }
      if (!mid) continue;
      const materialData = nodeById.get(mid)?.data as MaterialNodeData | undefined;
      const matId = materialData?.materialId;
      if (matId) {
        const identityKey = itemMaterialIdentityKey(matId, materialData.itemMaterial);
        const identityMap = dir === 'in' ? matIdToNodeIn : matIdToNodeOut;
        const baseMap = dir === 'in' ? materialNodesIn : materialNodesOut;
        const edgeMap = dir === 'in' ? materialEdgeIdsIn : materialEdgeIdsOut;
        identityMap.set(identityKey, mid);
        baseMap.set(matId, [...(baseMap.get(matId) ?? []), mid]);
        edgeMap.set(mid, [...(edgeMap.get(mid) ?? []), e.id]);
      }
      const pr = priorityEdgeIds.has(e.id) ? (e.data as { priority?: number })?.priority : undefined;
      if (pr != null && pr !== 5) edgePriority[mid] = pr;
    }
    type PortRef = string | { materialId: string; itemMaterial?: { primaryElementId: string } };
    const nodeFor = (
      primaryIdentity: Map<string, string>,
      primaryBase: Map<string, string[]>,
      primaryEdges: Map<string, string[]>,
      fallbackIdentity: Map<string, string>,
      fallbackBase: Map<string, string[]>,
      fallbackEdges: Map<string, string[]>,
      direction: 'input' | 'output',
      port: PortRef,
    ): string | undefined => {
      const materialId = typeof port === 'string' ? port : port.materialId;
      const itemMaterial = typeof port === 'string' ? undefined : port.itemMaterial;
      const identityKey = itemMaterialIdentityKey(materialId, itemMaterial as MaterialNodeData['itemMaterial']);
      const portRef: IgnoredProcessPort = { materialId, direction, itemMaterial: itemMaterial as MaterialNodeData['itemMaterial'] };
      if (isProcessPortIgnored(pd, portRef)) {
        const reportId = `\u0000ignored:${pn.id}:${processPortKey(portRef)}`;
        reportPorts.set(reportId, { processNodeId: pn.id, port: portRef });
        return reportId;
      }
      if (itemMaterial != null) {
        const identities = requestedExplicitIdentitiesByMaterial.get(materialId) ?? new Set<string>();
        identities.add(identityKey);
        requestedExplicitIdentitiesByMaterial.set(materialId, identities);
      }
      const primaryCandidates = primaryBase.get(materialId) ?? [];
      const reportVariantAmbiguity = (
        candidates: string[],
        edgeIdsByMaterial: Map<string, string[]>,
      ) => addTopologyIssue({
        kind: 'ambiguous-process-port',
        reason: 'ambiguous-material-variant',
        processNodeId: pn.id,
        direction,
        materialId,
        identityKey,
        materialNodeIds: [...new Set(candidates)].sort(),
        edgeIds: [...new Set(candidates.flatMap((nodeId) => edgeIdsByMaterial.get(nodeId) ?? []))].sort(),
      });
      const materialIdentityOf = (nodeId: string): string => {
        const data = nodeById.get(nodeId)?.data as MaterialNodeData | undefined;
        return data?.materialId
          ? itemMaterialIdentityKey(data.materialId, data.itemMaterial)
          : materialId;
      };
      const claim = (nodeId: string, edgeIdsByMaterial: Map<string, string[]>): string => {
        if (itemMaterial == null) return nodeId;
        const claims = explicitItemClaimsByNode.get(nodeId) ?? new Map<string, ExplicitItemClaim>();
        const claimKey = `${pn.id}\u0000${direction}\u0000${identityKey}`;
        const claimedEdgeIds = [...new Set(edgeIdsByMaterial.get(nodeId) ?? [])].sort();
        claims.set(claimKey, {
          processNodeId: pn.id,
          direction,
          materialId,
          identityKey,
          edgeIds: claimedEdgeIds,
        });
        for (const edgeId of claimedEdgeIds) explicitlyClaimedEdgeIds.add(edgeId);
        explicitItemClaimsByNode.set(nodeId, claims);
        return nodeId;
      };
      const reportVariantMismatch = (
        candidates: string[],
        edgeIdsByMaterial: Map<string, string[]>,
      ) => addTopologyIssue({
        kind: 'ambiguous-process-port',
        reason: 'mismatched-material-variant',
        processNodeId: pn.id,
        direction,
        materialId,
        identityKey,
        materialNodeIds: [...new Set(candidates)].sort(),
        edgeIds: [...new Set(candidates.flatMap((nodeId) => edgeIdsByMaterial.get(nodeId) ?? []))].sort(),
        logicalIdentityKeys: [...new Set([
          identityKey,
          ...candidates.map(materialIdentityOf),
        ])].sort(),
      });

      // 先尊重当前端口方向，只有当前方向完全没有候选时才回退另一向。
      // 泛型端口必须先确认 base 候选唯一；否则一个未绑定库存形成的 exact key
      // 会遮住旁边已绑定主要元素的库存，造成可见边被静默忽略。
      const primaryExact = primaryIdentity.get(identityKey);
      if (itemMaterial != null) {
        if (primaryExact) return claim(primaryExact, primaryEdges);
        if (primaryCandidates.length > 0) {
          const unboundCandidates = primaryCandidates.filter((candidate) => (
            materialIdentityOf(candidate) === materialId
          ));
          if (unboundCandidates.length === 1) return claim(unboundCandidates[0], primaryEdges);
          if (unboundCandidates.length > 1) {
            reportVariantAmbiguity(unboundCandidates, primaryEdges);
            return undefined;
          }
          reportVariantMismatch(primaryCandidates, primaryEdges);
          return undefined;
        }
      } else {
        if (primaryCandidates.length > 1) {
          reportVariantAmbiguity(primaryCandidates, primaryEdges);
          return undefined;
        }
        if (primaryCandidates.length === 1) return primaryCandidates[0];
      }

      const fallbackCandidates = fallbackBase.get(materialId) ?? [];
      const fallbackExact = fallbackIdentity.get(identityKey);
      if (itemMaterial != null) {
        if (fallbackExact) return claim(fallbackExact, fallbackEdges);
        if (fallbackCandidates.length > 0) {
          const unboundCandidates = fallbackCandidates.filter((candidate) => (
            materialIdentityOf(candidate) === materialId
          ));
          if (unboundCandidates.length === 1) return claim(unboundCandidates[0], fallbackEdges);
          if (unboundCandidates.length > 1) {
            reportVariantAmbiguity(unboundCandidates, fallbackEdges);
            return undefined;
          }
          reportVariantMismatch(fallbackCandidates, fallbackEdges);
        }
        return undefined;
      }
      if (fallbackCandidates.length > 1) {
        reportVariantAmbiguity(fallbackCandidates, fallbackEdges);
        return undefined;
      }
      // 当前方向没有连接时，另一向也只在同名候选唯一时才可回退复用。
      return fallbackCandidates.length === 1 ? fallbackCandidates[0] : undefined;
    };
    const nodeForIn = (port: PortRef) => nodeFor(
      matIdToNodeIn,
      materialNodesIn,
      materialEdgeIdsIn,
      matIdToNodeOut,
      materialNodesOut,
      materialEdgeIdsOut,
      'input',
      port,
    );
    const nodeForOut = (port: PortRef) => nodeFor(
      matIdToNodeOut,
      materialNodesOut,
      materialEdgeIdsOut,
      matIdToNodeIn,
      materialNodesIn,
      materialEdgeIdsIn,
      'output',
      port,
    );

    // 每条配方 → 一个 recipe-instance(按配方数据建带符号 rates,键=物质节点 id)
    const recipes: Recipe[] = [];
    let projectedRates: ReturnType<typeof projectProcessNodeProviderRecipes> | undefined;
    let critterNetEggs = 0; // 本体蛋净额(>0 余蛋出 / <0 缺蛋入=种群靠外部蛋补充)→ 决定散养是否动态(小数)
    if (proc.kind === 'rocket') {
      const ports = rocketPorts(pd.rocket);
      const rates: Record<string, number> = {};
      for (const port of ports.inputs) { const node = nodeForIn(port); if (node) addRate(rates, node, -port.rate); }
      for (const port of ports.outputs) { const node = nodeForOut(port); if (node) addRate(rates, node, port.rate); }
      recipes.push({ id: `${pn.id}:rocket`, rates });
    } else if (isRobotEnergyProcess(proc.id) || proc.id === GEOTHERMAL_HEAT_PUMP_PROCESS_ID) {
      // Battery choice, zero load and geothermal feed/vent settings may
      // replace ports entirely. A static recipe keyed by the default water
      // inlet cannot carry the current material balance or its evidence.
      projectedRates = projectProcessNodeProviderRecipes(pd, (port) => (
        port.direction === 'input' ? nodeForIn(port.materialId) : nodeForOut(port.materialId)
      ));
      for (const recipe of projectedRates) recipes.push({
        id: recipe.recipeKey, rates: { ...recipe.rates },
        materialFlows: { ...recipe.materialFlows }, exactRates: recipe.exactRates,
      });
    } else if (proc.kind === 'duplicant' && proc.id === 'd:bionic') {
      // 仿生人：端口由电池/润滑配置(bionicPorts)算出，非静态配方。
      const ports = bionicPorts(pd.bionic ?? DEFAULT_BIONIC_CONFIG);
      const rates: Record<string, number> = {};
      for (const port of ports.inputs) { const mn = nodeForIn(port); if (mn) addRate(rates, mn, -port.rate); }
      for (const port of ports.outputs) { const mn = nodeForOut(port); if (mn) addRate(rates, mn, port.rate); }
      recipes.push({ id: pn.id + ':bionic', rates });
    } else if (proc.kind === 'duplicant') {
      // 标准复制人：每种具体食物是一条可替代配方，公共的氧气/排泄/设施端口随每条配方共同缩放。
      // foodIds 顺序由 Provider 投影为严格递减优先级；旧画布未记录选择时迁移为默认冰霜汉堡。
      let hasHeat = false;
      const allRecipes = projectProcessNodeProviderRecipes(pd, (port) => {
        if (port.materialId === 'Heat') hasHeat = true;
        return port.direction === 'input'
          ? nodeForIn({ materialId: port.materialId, itemMaterial: port.itemMaterial })
          : nodeForOut({ materialId: port.materialId, itemMaterial: port.itemMaterial });
      });
      // Only heat ports have different resolution rules in the canonical pass.
      if (!hasHeat) projectedRates = allRecipes;
      const projected = allRecipes.filter((recipe) => recipe.providerId === 'duplicant');
      if (projected.length > 0) {
        for (const recipe of projected) recipes.push({
          id: projected.length === 1 ? `${pn.id}:duplicant` : `${pn.id}:${recipe.recipeKey}`,
          rates: { ...recipe.rates },
          materialFlows: Object.fromEntries(Object.entries(recipe.materialFlows)
            .map(([material, flow]) => [material, { ...flow }])),
          ...(recipe.exactRates ? { exactRates: { ...recipe.exactRates } } : {}),
          ...(recipe.priority != null ? { priority: recipe.priority } : {}),
        });
      } else {
        const ports = projectDuplicantProviderMaterialPorts(proc, pd);
        const rates: Record<string, number> = {};
        for (const port of ports.inputs) { const mn = nodeForIn(port.materialId); if (mn) addRate(rates, mn, -port.rate); }
        for (const port of ports.outputs) { const mn = nodeForOut(port.materialId); if (mn) addRate(rates, mn, port.rate); }
        recipes.push({ id: pn.id + ':duplicant', rates });
      }
    } else if (proc.kind === 'critter' && pd.critter) {
      // 小动物：速率由牧场配置(野生/驯化·喂食·幸福度·收获·补充)算出，不取静态配方数据。
      // 照料、叮咬等交互均已投影为普通物质端口，与食物/蛋等端口使用同一套守恒求解。
      const ports = critterPorts(proc.entityId, pd.critter);
      const m = ports.meta;
      critterNetEggs = m.netEggsPerCycle;
      const buildRates = (ins: { materialId: string; rate: number }[], outs: { materialId: string; rate: number }[]) => {
        const rates: Record<string, number> = {};
        for (const port of ins) { const mn = nodeForIn(port.materialId); if (mn) addRate(rates, mn, -port.rate); }
        for (const port of outs) { const mn = nodeForOut(port.materialId); if (mn) addRate(rates, mn, port.rate); }
        return rates;
      };
      if (m.multiFood) {
        // 多食物：每食物一条配方 = 共享端口(蛋/肉/奶/壳…) + 该食物吃料/产物。fixedCount 钉的是 Σscale=总台数;
        //  foodIds/卡片顺序就是优先级：高位食物先吃满，剩余规模再溢出。
        for (const [foodIndex, fp] of m.foodPorts.entries()) {
          const ins = fp.inPort ? [...m.sharedInputs, fp.inPort] : m.sharedInputs;
          const outs = [
            ...m.sharedOutputs,
            ...(fp.outPort ? [fp.outPort] : []),
            ...(fp.extraOutputs ?? []),
          ];
          recipes.push({ id: pn.id + ':critter:' + fp.foodId, rates: buildRates(ins, outs), priority: 9 - foodIndex });
        }
      } else {
        recipes.push({ id: pn.id + ':critter', rates: buildRates(ports.inputs, ports.outputs) });
      }
    } else if (proc.entityId === SAP_TREE_ID) {
      // 试验体52B：固定一棵；每种食物一条配方，共享同一棵树的进食时间。
      const ports = sapTreePorts(pd.sapTree ?? DEFAULT_SAP_TREE_CONFIG);
      for (const [foodIndex, fp] of ports.meta.foodPorts.entries()) {
        const rates: Record<string, number> = {};
        const inNode = nodeForIn(fp.foodId);
        const outNode = nodeForOut(ports.meta.resinMaterialId);
        if (inNode) addRate(rates, inNode, -fp.foodRate);
        if (outNode) addRate(rates, outNode, fp.resinRate);
        recipes.push({ id: pn.id + ':sapTree:' + fp.foodId, rates, priority: 9 - foodIndex });
      }
    } else if (proc.kind === 'plant') {
      // 植物：速率由种植配置(野生/变异/增速/种子/外壳/授粉)算出(plantPorts)，非静态配方。
      // 照料需求也是普通物质输入；提供方产出“次”，植物按完整加成所需次数消耗。
      const plantConfig = pd.plant ?? DEFAULT_PLANT_CONFIG;
      const ports = plantPorts(proc.entityId, plantConfig);
      const m = ports.meta;
      // Retain the original rates for a possible certificate retry even
      // when the first solve uses the numeric projection. The first
      // tableau still reads projectionRates below.
      const exact = plantSourceRates(proc.entityId, plantConfig, ports);
      type Port = { materialId: string; rate: number };
      const buildPlantRates = (ins: Port[], outs: Port[]) => {
        const rates: Record<string, number> = {};
        const terms = new Map<string, SourceRational | undefined>();
        const append = (port: Port, node: string | undefined, input: boolean) => {
          if (!node) return;
          addRate(rates, node, input ? -port.rate : port.rate);
          const value = exact.get(port);
          const term = value && (input ? negateRational(value) : value);
          const previous = terms.get(node);
          terms.set(node, !terms.has(node) ? term : previous && term && addRational(previous, term));
        };
        for (const port of ins) append(port, nodeForIn(port.materialId), true);
        for (const port of outs) append(port, nodeForOut(port.materialId), false);
        if (terms.size) sources.set(rates, Object.fromEntries([...terms].flatMap(([node, q]) => q ? [[node, q]] : [])));
        return rates;
      };
      if (m.multiIrrigation) {
        // 多灌溉(如管虫:污染浓盐水/浓盐水)：每种液体一条配方 = 共享端口(施肥/照料/作物) + 该液体输入。
        //  fixedCount 钉 Σscale=总株;UI 用 irrigationEls 顺序生成优先级,上位液体先满足,剩余株数再溢出到后续液体。
        const irrigationOrder = plantIrrigationEls(plantConfig, proc.entityId);
        for (const ip of m.irrigationPorts) {
          recipes.push({
            id: pn.id + ':plant:' + ip.el,
            rates: buildPlantRates([...m.sharedInputs, ip.inPort], m.sharedOutputs),
            priority: recipeOrderPriority(irrigationOrder, ip.el),
          });
        }
      } else {
        recipes.push({ id: pn.id + ':plant', rates: buildPlantRates(ports.inputs, ports.outputs) });
      }
    } else if (proc.kind === 'geyser') {
      // 间歇泉:quick/game 时间参数 + 调谐(tuners)→ geyserPorts 算端口(增产×(1+0.2N)、温度越沸点换相变产物、调谐料按实际喷发占比平均)。
      const g = (geysers as any[]).find((x) => `geyser/${x.id}` === proc.entityId);
      const ports = g ? geyserPorts(g, pd.geyser ?? {}) : { inputs: [], outputs: [] };
      const rates: Record<string, number> = {};
      for (const p of ports.inputs) { const mn = nodeForIn(p.materialId); if (mn) addRate(rates, mn, -p.rate); }
      for (const p of ports.outputs) { const mn = nodeForOut(p.materialId); if (mn) addRate(rates, mn, p.rate); }
      // A numeric candidate can request a strict replay later. Keep the
      // declared time ratios available even before the backend is chosen.
      const authored = rattleOnly && !!g && !g.outputs?.length && !!validatedGeyserPeakInput(pd.geyser);
      const exact = replayInput(() => geyserExactRates(g, ports, nodeForIn, nodeForOut, authored));
      if (exact) sources.set(rates, exact);
      recipes.push({ id: pn.id + ':geyser', rates, ...(authored && !exact ? { sourceRateUnavailable: true } : {}) });
    } else if (proc.kind === 'building' && duplicantFacilityByProcessId.has(proc.id)) {
      // 独立设施节点以“完成 1 次使用”为规模单位。娱乐设施的光照/热水浴缸共享人数
      // 保存在设施自身配置；热水浴缸漂白石需使用动态端口，不能回退到默认暗光单人静态值。
      const ports = duplicantFacilityPorts(proc.id, pd.duplicantFacility);
      const rates: Record<string, number> = {};
      for (const p of ports.inputs) { const mn = nodeForIn(p.materialId); if (mn) addRate(rates, mn, -p.rate); }
      for (const p of ports.outputs) { const mn = nodeForOut(p.materialId); if (mn) addRate(rates, mn, p.rate); }
      recipes.push({ id: pn.id + ':duplicantFacility', rates });
    } else if (proc.kind === 'building' && proc.entityId === ALGAE_HABITAT_ID) {
      // 藻类箱的主转换、污染水副产和可选 CO₂ 吸收属于同一台建筑的同步组件，
      // 必须落进同一个 recipe/规模变量，不能再按反编译 converter 分配台数。
      const ports = algaeHabitatPorts(pd.algaeHabitat ?? {});
      const rates: Record<string, number> = {};
      for (const p of ports.inputs) { const mn = nodeForIn(p.materialId); if (mn) addRate(rates, mn, -p.rate); }
      for (const p of ports.outputs) { const mn = nodeForOut(p.materialId); if (mn) addRate(rates, mn, p.rate); }
      recipes.push({ id: pn.id + ':algaeHabitat', rates });
    } else if (proc.kind === 'building' && proc.entityId === RADBOLT_GENERATOR_ID) {
      // 辐射粒子发生器:端口由采样格辐射强度决定，静态过程只作为默认兜底。
      const ports = radboltGeneratorPorts(pd.radboltGenerator ?? {});
      const rates: Record<string, number> = {};
      for (const p of ports.inputs) { const mn = nodeForIn(p.materialId); if (mn) addRate(rates, mn, -p.rate); }
      for (const p of ports.outputs) { const mn = nodeForOut(p.materialId); if (mn) addRate(rates, mn, p.rate); }
      recipes.push({ id: pn.id + ':radboltGenerator', rates });
    } else if (proc.kind === 'building' && proc.entityId === POWER_CONTROL_STATION_ENTITY_ID) {
      // 电控站制作速度随制作者机械属性/光照变化；输入元素由专属面板选定。
      const config = normalizePowerControlStationConfig({
        materialId: proc.inputs[0]?.materialId,
        ...(pd.powerControlStation ?? {}),
      });
      const ports = powerControlStationStats(config);
      const rates: Record<string, number> = {};
      const inputNode = nodeForIn(config.materialId);
      const outputNode = nodeForOut({
        materialId: POWER_STATION_TOOLS_MATERIAL_ID,
        itemMaterial: { primaryElementId: config.materialId },
      });
      if (inputNode) addRate(rates, inputNode, -ports.inputRateGs);
      if (outputNode) addRate(rates, outputNode, ports.outputRateGs);
      recipes.push({ id: powerControlStationProcessId(config.materialId), rates });
    } else if (proc.kind === 'building' && proc.entityId === FARM_STATION_ENTITY_ID) {
      // 农业站制肥吞吐随制作者机械属性和工作格光照变化；不能回退到静态 M0 配方。
      const ports = farmStationPorts(pd.farmStation ?? {});
      const rates: Record<string, number> = {};
      for (const p of ports.inputs) {
        const mn = nodeForIn(p);
        if (mn) addRate(rates, mn, -p.rate);
      }
      for (const p of ports.outputs) {
        const mn = nodeForOut(p);
        if (mn) addRate(rates, mn, p.rate);
      }
      recipes.push({ id: FARM_STATION_PROCESS_ID, rates });
    } else if (proc.kind === 'building' && proc.entityId === DATA_MINER_ID) {
      const ports = dataMinerPorts(pd.dataMiner);
      const rates: Record<string, number> = {};
      for (const port of ports.inputs) { const node = nodeForIn(port.materialId); if (node) addRate(rates, node, -port.rate); }
      for (const port of ports.outputs) { const node = nodeForOut(port.materialId); if (node) addRate(rates, node, port.rate); }
      recipes.push({ id: DATA_MINER_PROCESS_ID, rates });
    } else if (proc.kind === 'building' && proc.entityId === ICE_MACHINE_ID) {
      // 产物可在 Ice/Snow 间切换，必须先按当前配置建拓扑，Provider 才能投影系数。
      const ports = iceMachineNodePorts(pd.iceMachine);
      const rates: Record<string, number> = {};
      for (const port of ports.inputs) { const node = nodeForIn(port.materialId); if (node) addRate(rates, node, -port.rate); }
      for (const port of ports.outputs) { const node = nodeForOut(port.materialId); if (node) addRate(rates, node, port.rate); }
      recipes.push({ id: ICE_MACHINE_PROCESS_ID, rates });
    } else if (proc.kind === 'building' && proc.entityId === STEAM_TURBINE.id) {
      // 蒸汽涡轮:真实建筑端口由热模型动态给出；涡轮+液冷机热电系统走系统模板折叠图。
      const ports = steamTurbineNodePorts(pd.steamTurbine ?? {});
      const rates: Record<string, number> = {};
      for (const p of ports.inputs) { const mn = nodeForIn(p.materialId); if (mn) addRate(rates, mn, -p.rate); }
      for (const p of ports.outputs) { const mn = nodeForOut(p.materialId); if (mn) addRate(rates, mn, p.rate); }
      recipes.push({ id: pn.id + ':steamTurbine', rates });
    } else if (proc.kind === 'building' && isThermalConditionerEntityId(proc.entityId)) {
      // 温控器:冷端吸热 + 耗电 -> 热端放热。输入 Heat 与输出 Heat 必须按不同物质节点平衡。
      const ports = heatTransferNodePorts(pd.heatTransfer ?? {}, proc.entityId);
      const rates: Record<string, number> = {};
      for (const p of ports.inputs) { const mn = nodeForIn(p.materialId); if (mn) addRate(rates, mn, -p.rate); }
      for (const p of ports.outputs) { const mn = nodeForOut(p.materialId); if (mn) addRate(rates, mn, p.rate); }
      recipes.push({ id: pn.id + ':heatTransfer', rates });
    } else if (isTemperatureChangeProcessId(proc.id)) {
      // 温度变化:手填模式下热量系数由温差决定；反推模式只把物质流交给线性求解器，
      // Heat 的正负与未知温度由后续热量方程共同确定，不能预设成吸热或放热端口。
      const ports = temperatureChangeNodePorts(pd.temperatureChange ?? {}, proc.id);
      if (ports.meta.config.fromCMode === 'fromHeat' || ports.meta.config.toCMode === 'fromHeat') {
        const materialRates: Record<string, number> = {};
        for (const p of ports.inputs.filter((port) => port.materialId !== 'Heat')) {
          const mn = nodeForIn(p.materialId);
          if (mn) addRate(materialRates, mn, -p.rate);
        }
        for (const p of ports.outputs.filter((port) => port.materialId !== 'Heat')) {
          const mn = nodeForOut(p.materialId);
          if (mn) addRate(materialRates, mn, p.rate);
        }
        recipes.push({ id: pn.id + ':temperatureChange:material', rates: materialRates });
      } else {
        const rates: Record<string, number> = {};
        for (const p of ports.inputs) {
          const mn = nodeForIn(p.materialId);
          if (mn && !(p.materialId === 'Heat' && heatNodeHasFixedThermalDemand(mn))) {
            addRate(rates, mn, -p.rate);
          }
        }
        for (const p of ports.outputs) {
          const mn = nodeForOut(p.materialId);
          if (mn && !(p.materialId === 'Heat' && heatNodeHasFixedThermalDemand(mn))) {
            addRate(rates, mn, p.rate);
          }
        }
        recipes.push({ id: pn.id + ':temperatureChange', rates });
      }
    } else if (proc.kind === 'transition') {
      // 相变:显式物质转换；温度已知时 Heat 端口是线性系数,可参与 LP 驱动相变吞吐。
      // 只在线性锚定的 Heat 节点上启用;纯相变共享的 Heat 账本仍交给热账方程,避免硬平衡把物料链压成 0。
      // 待求温度/待求热量的 Heat 边带 thermalPending,已由 isIgnoredLinearFlowEdge 跳过。
      const ports = transitionNodePorts(proc, pd.transition ?? {});
      const rates: Record<string, number> = {};
      for (const p of ports.inputs) {
        const mn = nodeForIn(p);
        if (mn && (p.materialId !== 'Heat'
          || (heatNodeParticipatesInLinearSolve(mn) && !heatNodeHasFixedThermalDemand(mn)))) {
          addRate(rates, mn, -p.rate);
        }
      }
      for (const p of ports.outputs) {
        const mn = nodeForOut(p);
        if (mn && (p.materialId !== 'Heat'
          || (heatNodeParticipatesInLinearSolve(mn) && !heatNodeHasFixedThermalDemand(mn)))) {
          addRate(rates, mn, p.rate);
        }
      }
      recipes.push({ id: pn.id + ':transition', rates });
    } else {
      const orderedRecipeIds = recipeOrderOf(pd);
      for (const rid of orderedRecipeIds) {
        const r = processById.get(rid);
        if (!r) continue;
        const ports = effectiveManualRecipePorts(r, pd.manualWork);
        const rates: Record<string, number> = {};
        for (const port of ports.inputs) { const mn = nodeForIn(port); if (mn) addRate(rates, mn, -port.rate); }
        for (const port of ports.outputs) { const mn = nodeForOut(port); if (mn) addRate(rates, mn, port.rate); }
        recipes.push({ id: rid, rates, priority: recipeOrderPriority(orderedRecipeIds, rid) }); // 配方排序(多配方溢出)
      }
    }
    // Provider Bundle is the canonical coefficient source whenever its recipe
    // topology maps unambiguously to the existing LP recipe. Specialized
    // multi-path or capacity rules keep their topology but are shadow-checked
    // until their Provider declares the same split.
    const providerRecipes = projectedRates ?? projectProcessNodeProviderRecipes(pd, (port) => {
      const nodeId = port.direction === 'input'
        ? nodeForIn({ materialId: port.materialId, itemMaterial: port.itemMaterial })
        : nodeForOut({ materialId: port.materialId, itemMaterial: port.itemMaterial });
      if (port.materialId === 'Heat' && nodeId && (
        !heatNodeParticipatesInLinearSolve(nodeId)
        || ((isTemperatureChangeProcessId(proc.id) || proc.kind === 'transition')
          && heatNodeHasFixedThermalDemand(nodeId))
      )) return undefined;
      return nodeId;
    });
    for (const recipe of recipes) {
      const materialFlows = materialFlowsByRates.get(recipe.rates);
      if (materialFlows) recipe.materialFlows = materialFlows;
    }
    const authored = recipes.map(recipe => ({ rates: recipe.rates, terms: sources.get(recipe.rates) }));
    applyProviderRecipeRates(recipes, providerRecipes);
    for (const [i, recipe] of recipes.entries()) {
      const { terms, rates } = authored[i];
      if (!terms) continue;
      // Direct port evaluation and provider evaluation may associate products
      // differently. Only the same unambiguous recipe may use this evidence.
      // Reject drift here, never round the source fraction to the stored rate.
      const kept = Object.entries(terms).filter(([node]) => {
        const rate = recipe.rates[node], direct = rates[node];
        return Object.is(rate, direct) || (recipes.length === 1 && providerRecipes.length === 1
          && Number.isFinite(rate) && Number.isFinite(direct) && Math.sign(rate) === Math.sign(direct)
          && Math.abs(rate - direct) <= 32 * Number.EPSILON * Math.max(Math.abs(rate), Math.abs(direct)));
      });
      if (!kept.length) continue;
      recipe.projectionRates = recipe.exactRates ?? {};
      recipe.exactRates = Object.freeze({ ...recipe.exactRates, ...Object.fromEntries(kept) });
    }

    if (proc.kind === 'transition' && recipes.length === 1) {
      attachPhaseShares(proc.id, recipes[0], materialId => {
        const node = nodeForOut(materialId);
        return node && !reportPorts.has(node) ? node : undefined;
      });
    }

    const tune = isPowerTinkerableGenerator(proc.entityId) ? generatorTuneStats(pd.generatorTune ?? {}) : undefined;
    const tuneProviderRate = tune?.enabled
      ? uniqueProviderPortRate(pd, {
          materialId: POWER_STATION_TOOLS_MATERIAL_ID,
          direction: 'input',
          portKeyIncludes: 'generator-tune',
        })
      : undefined;
    if (tune?.enabled && tuneProviderRate == null) {
      throw new Error(`Generator tune maintenance for ${proc.entityId} has no Provider coefficient`);
    }
    const tuneChipNode = tune?.enabled ? nodeForIn(POWER_STATION_TOOLS_MATERIAL_ID) : undefined;
    const tuneInput = tuneChipNode ? generatorTuneInputSource(pd, tuneProviderRate) : undefined;
    const countEvidence = pd.pinned && proc.entityId !== SAP_TREE_ID
      ? fixedCountEvidence(pd.count, pd.countInput, proc.kind === 'rocket') : {};
    const tuneMaintenanceDriverFor = (count: number): DriverNode => ({
      id: generatorTuneMaintenanceDriverId(pn.id),
      recipes: [{
        id: generatorTuneMaintenanceDriverId(pn.id),
        rates: { [tuneChipNode!]: -(tuneProviderRate ?? 0) },
        ...(tuneInput ? { exactRates: { [tuneChipNode!]: tuneInput }, projectionRates: {} } : {}),
      }],
      fixedCount: count,
      ...countEvidence,
      discrete: false,
    });
    if (!recipes.length) {
      // 裸发电机尚未选燃料配方时，若用户已明确钉死安装数量并开启 Buff，
      // 仍按安装台数计芯片维护；只是没有燃料配方，不会产生任何发电运行流。
      if (tune?.enabled && tuneChipNode && pd.pinned && pd.count != null && pd.count > 0) {
        drivers.push(tuneMaintenanceDriverFor(pd.count));
      }
      continue;
    }

    // 电控站调校的芯片按「效果持续时间 + 下一次安装净工时」的完整维护间隔消耗，
    // 与发电机当下是否运行无关；安装空窗也会同步进入长期平均发电倍率。
    // 固定数量就是实际运行规模；每条燃料配方按相同维护系数计费。
    if (tune?.enabled && tuneChipNode) {
      for (const recipe of recipes) {
        const rate = tuneProviderRate ?? 0;
        applyGeneratorTuneInput(recipe, tuneChipNode, rate, tuneInput);
        if (balanceBreakpointMatIds.has(tuneChipNode)) {
          const materialFlows = recipe.materialFlows ??= {};
          const flow = materialFlows[tuneChipNode] ??= { input: 0, output: 0 };
          flow.input += rate;
        }
      }
    }

    // 每条可见的多主要元素物品连接都必须被当前活动端口实际认领。只找到一个
    // 可用端口还不够：否则旁边多余的错误主要元素边会被端口同步静默删除。
    for (const [materialId, requestedIdentities] of [...requestedExplicitIdentitiesByMaterial.entries()]
      .sort(([left], [right]) => left.localeCompare(right))) {
      const requestedIdentityKeys = [...requestedIdentities].sort();
      const checkDirection = (
        direction: 'input' | 'output',
        candidatesByMaterial: Map<string, string[]>,
        edgeIdsByMaterial: Map<string, string[]>,
      ) => {
        const unmatchedNodeIds = [...new Set(candidatesByMaterial.get(materialId) ?? [])]
          .filter((nodeId) => (edgeIdsByMaterial.get(nodeId) ?? []).some((edgeId) => (
            !explicitlyClaimedEdgeIds.has(edgeId)
          )))
          .sort();
        if (unmatchedNodeIds.length === 0) return;
        addTopologyIssue({
          kind: 'ambiguous-process-port',
          reason: 'unmatched-material-connection',
          processNodeId: pn.id,
          direction,
          materialId,
          identityKey: `unmatched:${materialId}`,
          materialNodeIds: unmatchedNodeIds,
          edgeIds: [...new Set(unmatchedNodeIds.flatMap((nodeId) => (
            (edgeIdsByMaterial.get(nodeId) ?? []).filter((edgeId) => (
              !explicitlyClaimedEdgeIds.has(edgeId)
            ))
          )))].sort(),
          logicalIdentityKeys: [...new Set([
            ...requestedIdentityKeys,
            ...unmatchedNodeIds.map((nodeId) => {
              const data = nodeById.get(nodeId)?.data as MaterialNodeData | undefined;
              return data?.materialId
                ? itemMaterialIdentityKey(data.materialId, data.itemMaterial)
                : materialId;
            }),
          ])].sort(),
        });
      };
      checkDirection('input', materialNodesIn, materialEdgeIdsIn);
      checkDirection('output', materialNodesOut, materialEdgeIdsOut);
    }

    // fixedCount(整节点总台数):钉死动物·复制人·植物·间歇泉 / 钉死满载建筑。
    //  间歇泉未钉(待求解)→ 自由(fixedCount=undefined,由下游需求反求口数);走下面通用「pd.pinned」分支即可,不再 ??1 强制 1。
    // 小动物：**用户钉死**数量 N(种群)→ 驱动全图；留空/求解回填(未钉死) → 自由(由下游普通物质需求反求 N，可随上游变化重算)。
    //  pd.pinned 必须有：solveGraph 会把求解出的只数回填到 pd.count(供显示)，若不查 pinned，被下游反推的养殖会在下次求解被自己回填值钉死。
    let fixedCount: number | undefined;
    if (proc.entityId === SAP_TREE_ID) {
      fixedCount = 1;
    } else if (proc.kind === 'critter' && pd.critter && pd.pinned && pd.count != null && pd.count > 0) fixedCount = pd.count;
    else if (pd.pinned && pd.count != null && pd.count > 0) fixedCount = pd.count;
    // discrete:整数台数(目标=最小化总台数,Phase B 取整)。两类小动物驱动:
    //  · **固定群(整数)** = 建造/圈养、自持种群(净蛋≥0,如田鼠只摸不喂产蛋) → 建 N 只,整数。
    //  · **动态种群(小数)** = 种群靠**外部蛋输入**补充(净蛋<0,数量随蛋速率浮动,如散养壁虎 ×10.09) → 不取整,允许小数。
    //  自动判据=净蛋<0(缺蛋入);用户可 cfg.fractional 显式覆盖(食物限种群等特殊场景手动开 / 强制整数)。植物默认整数，可显式开启小数株数。
    //  卫生/娱乐设施按总服务人次/周期连续缩放；人次不是建筑台数，绝不取整。
    const autoFrac = proc.kind === 'critter' && critterNetEggs < -1e-9;
    const isFractional = proc.kind === 'plant' ? pd.plant?.fractional === true : pd.critter?.fractional ?? autoFrac;
    const discrete = proc.entityId === SAP_TREE_ID ? false : (proc.kind === 'critter' || proc.kind === 'plant') && !isFractional;
    // cap(上限)建筑 → capCount(总规模≤cap,被动封顶);新核里是不等式约束,不再靠 solveGraph 迭代夹紧。
    // An invalid assembly has zero runnable capacity while retaining its complete
    // recipe. The component becomes infeasible instead of inventing open-end supply.
    const rocketIncomplete = proc.kind === 'rocket' && (!pd.rocket || !rocketStats(pd.rocket).valid
      || rocketPorts(pd.rocket).inputs.some((port) => !nodeForIn(port))
      || rocketPorts(pd.rocket).outputs.some((port) => !nodeForOut(port)));
    // A blocked assembly remains a visible configuration conflict even without a demand.
    if (rocketIncomplete) fixedCount ??= 1;
    const capCount = rocketIncomplete ? 0 : proc.kind === 'rocket' ? 1 : undefined;
    drivers.push({ id: pn.id, recipes, fixedCount, ...countEvidence, discrete, capCount, edgePriority: Object.keys(edgePriority).length ? edgePriority : undefined });
  }

  // 一个未绑定主要元素的物品库存可以作为旧画布兼容入口，但不能同时被不同
  // 明确物质身份的端口占用。声明按物质节点全局汇总，覆盖同一过程的多配方，
  // 也覆盖生产者与消费者位于不同过程节点的情况。
  for (const [materialNodeId, claimMap] of [...explicitItemClaimsByNode.entries()]
    .sort(([left], [right]) => left.localeCompare(right))) {
    const claims = [...claimMap.values()].sort((left, right) => (
      `${left.processNodeId}\u0000${left.direction}\u0000${left.identityKey}`
        .localeCompare(`${right.processNodeId}\u0000${right.direction}\u0000${right.identityKey}`)
    ));
    const logicalIdentityKeys = [...new Set(claims.map((claim) => claim.identityKey))].sort();
    if (logicalIdentityKeys.length <= 1) continue;
    const processNodeIds = [...new Set(claims.map((claim) => claim.processNodeId))].sort();
    const first = claims[0];
    addTopologyIssue({
      kind: 'ambiguous-process-port',
      reason: 'shared-material-variant-node',
      processNodeId: processNodeIds[0],
      processNodeIds,
      direction: first.direction,
      materialId: first.materialId,
      identityKey: `shared-node:${materialNodeId}`,
      materialNodeIds: [materialNodeId],
      edgeIds: [...new Set(claims.flatMap((claim) => claim.edgeIds))].sort(),
      logicalIdentityKeys,
    });
  }

  // 泛型物品端口只有在映射实际配方时才能发现“多个不同主要元素库存”这一类歧义。
  // 即使前面已经构造了其他驱动，也必须丢弃整张投影，避免直接调用者误用不完整系数。
  if (topologyIssues.length > 0) {
    topologyIssues.sort((left, right) => (
      `${left.processNodeId}\u0000${left.direction}\u0000${left.identityKey}`
        .localeCompare(`${right.processNodeId}\u0000${right.direction}\u0000${right.identityKey}`)
    ));
    return { graph: { drivers: [], boundaries: [] }, topologyIssues, pendingTransportNodeIds };
  }

  // 1.5) 驱动边(driver) 后处理。
  //   · driver(死亡/相变等：物质A→物质B)：一条边 = 一个**隐藏的消耗→产出过程**(无可见过程节点)。
  //       建一个独立 DriverNode {A: -1, B: +ratio}，规模自由(由 A 供给/B 需求逼定)。拟蛾→拟种即此(1:1)。
  const driverEdges: { id: string; src: string; tgt: string; ratio: number; group?: string; ignoredInput?: boolean; ignoredOutput?: boolean }[] = [];
  for (const e of edges) {
    if (e.data?.boundary || e.data?.pending || e.data?.fold || e.data?.thermalPending) continue;
    const ed = e.data as { driver?: { ratio: number; group?: string; transformId?: string } } | undefined;
    if (ed?.driver) {
      const src = matIds.has(e.source) ? e.source : undefined;
      const tgt = matIds.has(e.target) ? e.target : undefined;
      if (src && tgt) {
        // 固定爆炸事件从当前模型取系数，旧画布第一次求解就不能再用缓存的 120kDTU。
        const explosion = electrobankExplosionProcessSpec(ed.driver.transformId ?? '');
        const output = explosion && explosion.inputMaterialId === matIdOf(src)
          ? explosion.outputs.find((candidate) => candidate.materialId === matIdOf(tgt)) : undefined;
        const ratio = explosion && output ? output.rate / explosion.inputRateGs : ed.driver.ratio;
        driverEdges.push({ id: e.id, src, tgt, ratio, group: ed.driver.group,
          ignoredInput: driverOf(e)?.ignoredInput === true,
          ignoredOutput: driverOf(e)?.ignoredOutput === true });
      }
    }
  }
  // 驱动边 → 隐藏过程(消耗 src 1、产 tgt ratio)。命名 `${edgeId}:driver` 便于 solve() 回查该边吞吐(拟种产率)。
  //  带 group 的边(蛋转化:一颗蛋→多产物)按 group 合成**一个**过程:消耗 1 个共同 src、产出各 tgt → 一颗蛋同时出两样、不被重复消耗。
  const groupedDrv = new Map<string, typeof driverEdges>();
  for (const de of driverEdges) {
    const key = de.group ? `${de.group}|${de.src}` : de.id;
    const group = groupedDrv.get(key) ?? [];
    group.push(de);
    groupedDrv.set(key, group);
  }
  const ignoredDriverPortRates: NonNullable<StoreToLinearResult['ignoredDriverPortRates']> = [];
  for (const group of groupedDrv.values()) {
    const first = group[0];
    const driverId = `${first.id}:driver`;
    const rates: Record<string, number> = {};
    const anchorNodeIds: string[] = [];
    const reports: Array<{ nodeId: string; direction: 'input' | 'output'; rate: number }> = [];
    if (group.some((edge) => edge.ignoredInput)) reports.push({ nodeId: first.src, direction: 'input', rate: -1 });
    else { addRate(rates, first.src, -1); anchorNodeIds.push(first.src); }
    for (const edge of group) {
      if (edge.ignoredOutput) reports.push({ nodeId: edge.tgt, direction: 'output', rate: edge.ratio });
      else { addRate(rates, edge.tgt, edge.ratio); anchorNodeIds.push(edge.tgt); }
    }
    if (Object.keys(rates).length) drivers.push({ id: driverId, recipes: [{ id: driverId, rates }] });
    for (const report of reports) {
      const material = nodeById.get(report.nodeId)?.data;
      if (material?.kind !== 'material') continue;
      ignoredDriverPortRates.push({ driverId, edgeIds: group.map((edge) => edge.id), anchorNodeIds,
        port: { materialId: material.materialId, itemMaterial: material.itemMaterial, direction: report.direction }, rate: report.rate });
    }
  }

  // 热学第二阶段把已经由温度方程确定的 Heat 需求投影为隐藏固定消费者。
  // 该 Driver 不对应画布节点，只负责在同一个线性物料账中反求普通 Heat
  // 生产者的实际 scale；结果回填时会自然被 canvas 节点过滤掉。
  for (const [materialNodeId] of opts.fixedMaterialDemands ?? []) {
    const demand = fixedThermalDemandOf(materialNodeId);
    if (!matIds.has(materialNodeId) || demand == null || !(demand > 1e-9)) continue;
    const driverId = `thermal-demand:${materialNodeId}`;
    drivers.push({
      id: driverId,
      recipes: [{ id: driverId, rates: { [materialNodeId]: -demand } }],
      fixedCount: 1,
    });
  }
  // 与固定热需求对称：已由热学侧车算出的 pending 放热作为隐藏固定生产者。
  // 不屏蔽系统内部原有 Heat 消费系数，后者正是需要由这份供给反求规模的路径。
  for (const [materialNodeId] of opts.fixedMaterialSupplies ?? []) {
    const supply = fixedThermalSupplyOf(materialNodeId);
    if (!matIds.has(materialNodeId) || supply == null || !(supply > 1e-9)) continue;
    const driverId = `thermal-supply:${materialNodeId}`;
    drivers.push({
      id: driverId,
      recipes: [{ id: driverId, rates: { [materialNodeId]: supply } }],
      fixedCount: 1,
    });
  }

  // 每个运输端点都是一个无容量的连续转运过程，优先级同时作用于两侧。
  // 开口识别只看端点拓扑：只要有送入端点，即使它最终流量为零，池也严格闭合。
  const poolHasDeposit = new Map<string, boolean>();
  const transportEndpointIds = new Set<string>();
  for (const node of nodes) {
    if (node.data.kind !== 'material') continue;
    const poolKey = transportPoolKeyOf(node.data);
    if (poolKey == null) continue;
    const priority = transportPriorityOf(node.data);
    const deposit = transportRoleOf(node.data) === 'deposit';
    const rates: Record<string, number> = {};
    addRate(rates, node.id, deposit ? -1 : 1);
    addRate(rates, poolKey, deposit ? 1 : -1);
    // 1:1 转运是模型自身的精确事实。缺失这两项会使原本完整的来源方程
    // 因新加入的无证明系数退回 raw 浮点，破坏本来可认证的分数流量。
    const exactRates: Record<string, SourceRational> = {
      [node.id]: { numerator: deposit ? '-1' : '1', denominator: '1' },
      [poolKey]: { numerator: deposit ? '1' : '-1', denominator: '1' },
    };
    const driverId = `${node.id}:pool`;
    drivers.push({
      id: driverId,
      reportRangeFor: node.id,
      recipes: [{ id: driverId, rates, exactRates, requiresExactRates: true }],
      edgePriority: { [node.id]: priority, [poolKey]: priority },
    });
    poolHasDeposit.set(poolKey, deposit || poolHasDeposit.get(poolKey) === true);
    transportEndpointIds.add(node.id);
  }
  // 完全没有送入端点的池可以作为普通源头，且只有一个模型输入口。
  // 这不是平衡断点，也不允许池自动外排；关闭端点推断时仍保持全部池闭合。
  const sourcePoolMaterials = new Set([...poolHasDeposit]
    .filter(([, hasDeposit]) => opts.autoSlackOpenEnds && !hasDeposit)
    .map(([poolKey]) => poolKey));
  const strictClosedMaterials = new Set([...poolHasDeposit.keys()]
    .filter((poolKey) => !sourcePoolMaterials.has(poolKey)));

  // Extract reporting coefficients after native recipe projection. These keys
  // never reach the LP, its objectives, transport pools or material balances.
  const ignoredPortRates: NonNullable<StoreToLinearResult['ignoredPortRates']> = [];
  for (const driver of drivers) for (const recipe of driver.recipes) {
    for (const [reportId, report] of reportPorts) {
      const rate = recipe.rates[reportId];
      if (rate == null) continue;
      ignoredPortRates.push({ ...report, recipeId: recipe.id, rate });
      delete recipe.rates[reportId];
      if (recipe.materialFlows) delete recipe.materialFlows[reportId];
      if (recipe.exactRates?.[reportId]) {
        const exactRates = { ...recipe.exactRates };
        delete exactRates[reportId];
        recipe.exactRates = exactRates;
      }
      if (recipe.projectionRates?.[reportId]) {
        const projection = { ...recipe.projectionRates };
        delete projection[reportId];
        recipe.projectionRates = projection;
      }
      const cached = materialFlowsByRates.get(recipe.rates);
      if (cached) delete cached[reportId];
    }
  }

  // 同材双向端口始终保留 gross：不因节点是否带运输设置而改变真实配方语义，
  // 净零不能被误判成没有生产者/消费者。单向材料仅断点需要附带两侧数据。
  // 源公式系数及其他派生信息不会写回画布或变成用户固定值。
  for (const driver of drivers) for (const recipe of driver.recipes) {
    const flows = recipe.materialFlows ?? materialFlowsByRates.get(recipe.rates);
    const breakpointFlows = Object.fromEntries(Object.entries(flows ?? {})
      .filter(([material, flow]) => (balanceBreakpointMatIds.has(material) || (flow.input > 0 && flow.output > 0))
        && (flow.input > 0 || flow.output > 0))
      .map(([material, flow]) => [material, { ...flow }]));
    if (Object.keys(breakpointFlows).length > 0) recipe.materialFlows = breakpointFlows;
    else delete recipe.materialFlows;
  }

  // 2) 物质节点的对外开口 externalPort → Boundary。
  //    balance 从建模起分开供需规划，并在同一模型内结算净余缺；pin 保持原语义。
  // Transport never creates implicit local supply/disposal. The single source
  // boundary of a withdraw-only pool belongs to the shared ledger above.
  const explicitBoundaryMatIds = new Set(transportEndpointIds);
  type MaterialBoundarySummary = {
    auto: boolean; fixedSum: number; exactFixedSum?: SourceRational; authoredLimit?: true;
    hasFixed: boolean; balancePri: number; supply: boolean; dir?: 'in' | 'out';
  };
  const byMat = new Map<string, MaterialBoundarySummary>();
  for (const mn of nodes) {
    if (mn.data.kind !== 'material') continue;
    const authoredPort = (mn.data as MaterialNodeData).externalPort;
    const mode = settlementContext.settlement(mn.id, mn.data);
    const ep = authoredPort?.mode === 'balance' && mode === 'normal' ? undefined
      : mode === 'breakpoint' && authoredPort?.mode !== 'pin' && authoredPort?.mode !== 'pool'
        ? authoredPort ?? { mode: 'balance' as const, dir: 'out' as const }
        : authoredPort;
    if (!ep) continue;
    explicitBoundaryMatIds.add(mn.id);
    if (ep.mode === 'pool') continue; // 仅类型兼容；入口规范化已将旧 pool 转为 transport。
    const cur = byMat.get(mn.id) ?? {
      auto: false, fixedSum: 0, exactFixedSum: rationalFromNumber(0),
      hasFixed: false, balancePri: 1, supply: false,
    };
    if (ep.mode === 'balance') {
      cur.auto = true;
      cur.balancePri = ep.priority ?? 1;
      // 旧存档没有 dir 时也使用剪开的断点：两侧分别计算，最后结算余缺。
      cur.dir = ep.dir ?? 'out';
    }
    else if (ep.mode === 'pin') {
      cur.fixedSum += -ep.value; cur.hasFixed = true;
      const materialId = (mn.data as MaterialNodeData).materialId;
      const authored = rattleOnly && hasAuthoredFlowSource(materialId, ep.value, ep.source);
      const previous = cur.exactFixedSum;
      const source = replayInput(() => flowSourceRational(materialId, ep.value, ep.source, authored));
      if (authored || (source && ep.source?.rawDisplayValue != null && useSources)) cur.authoredLimit = true;
      cur.exactFixedSum = replayInput(() => {
        const exactLimit = source && (authored ? invertSource : negateRational)(source);
        return previous && exactLimit ? (authored ? sumSource : addRational)(previous, exactLimit) : undefined;
      });
      // 固定值统一心智:**输入(value<0)= 受限供给**(≤X 且严格尽量用满)。输出(value>0)= 固定需求(≥Y)。
      if (ep.value < 0) cur.supply = true;
    }
    byMat.set(mn.id, cur);
  }
  const boundaries: Boundary[] = [...sourcePoolMaterials].sort().map((material) => ({
    material, importOnly: true, directionOrigin: 'model',
  }));
  for (const [mid, info] of byMat) {
    // balanceBreakpoint 从建模开始剪开供需两侧，并按真正跨区的供给驱动消费。
    // 缺口可补入，但外补最小化先于继承供给的利用目标，不能为吃完余量而进口。
    if (info.auto) boundaries.push({
      material: mid,
      balanceBreakpoint: info.dir === 'out' ? true : undefined,
      importPriority: info.dir === 'out' ? 1 : info.balancePri,
      minimizeImport: info.dir === 'out' ? true : undefined,
      exportPriority: info.dir === 'out' ? 1 : undefined,
      importOnly: info.dir === 'in' ? true : undefined,
      directionOrigin: info.dir ? 'user' : undefined,
    });
    // 供给输入:0≤ext≤X，并在硬约束后、普通优先级和台数目标前严格最大化实际消耗。
    else if (info.hasFixed && info.supply) boundaries.push({
      material: mid,
      maxImport: info.fixedSum,
      ...(info.exactFixedSum ? { exactLimit: info.exactFixedSum } : {}),
      ...(info.authoredLimit && (rattleOnly || info.exactFixedSum) ? { authoredLimit: true } : {}),
      maximizeImport: true,
      importOnly: true,
      directionOrigin: 'user',
    });
    else if (info.hasFixed) boundaries.push({
      material: mid, minExport: -info.fixedSum,
      ...(info.exactFixedSum ? { exactLimit: info.exactFixedSum } : {}),
      ...(info.authoredLimit && (rattleOnly || info.exactFixedSum) ? { authoredLimit: true } : {}),
    });
  }
  // A breakpoint and a written quantity are independent conditions. Retain the
  // pin while cutting this incidence for supply/need planning.
  for (const boundary of boundaries) if (balanceBreakpointMatIds.has(boundary.material)) {
    boundary.balanceBreakpoint = true;
    // 已明确填写的供给仍按其硬上限和尽量利用目标计算；不能反过来最小化该供给。
    boundary.minimizeImport = boundary.maxImport == null;
    boundary.importPriority ??= 1;
    // A quantity limits the available input; the independent breakpoint still
    // allows surplus from internal producers to leave this node.
    boundary.importOnly = false;
    boundary.exportPriority ??= 1;
  }
  // 3) 开口物质自动 slack:没有显式边界、且(无生产者 或 无消耗者)的物质 → 给自由 slack。
  //    中间物质(既被产又被耗)保持硬 net=0 → 让下游需求/上游供给逼定中间规模(确定量)。
  //    **按最终配方 rates 统计**(而非边)，让所有普通物质（包括“次”单位的交互资源）
  //    使用完全相同的开口识别规则；管线池等内部合成键不参与此处自动 slack。
  if (opts.autoSlackOpenEnds) {
    const hasBoundary = explicitBoundaryMatIds;
    const producedCnt = new Map<string, number>();
    const consumedCnt = new Map<string, number>();
    const batchInlets = new Set<string>();
    for (const d of drivers) for (const r of d.recipes) {
      for (const k of new Set([...Object.keys(r.rates), ...Object.keys(r.materialFlows ?? {})])) {
        if (!matIds.has(k)) continue;
        const gross = r.materialFlows?.[k];
        if (gross ? gross.output > 0 : (r.rates[k] ?? 0) > 0) producedCnt.set(k, (producedCnt.get(k) ?? 0) + 1);
        if (gross ? gross.input > 0 : (r.rates[k] ?? 0) < 0) {
          consumedCnt.set(k, (consumedCnt.get(k) ?? 0) + 1);
          if (r.id === GEOTHERMAL_HEAT_PUMP_PROCESS_ID && d.fixedCount === 1) batchInlets.add(k);
        }
      }
    }
    for (const mid of matIds) {
      if (hasBoundary.has(mid)) continue;
      const prod = producedCnt.get(mid) ?? 0;
      const cons = consumedCnt.get(mid) ?? 0;
      if ((prod === 0 || cons === 0) && (prod > 0 || cons > 0)) boundaries.push({ material: mid }); // 开口端
      // A fixed full-batch pump reports the shortfall of its dedicated
      // inlet (#4). Charge only the uncovered demand. A shared input,
      // an explicit boundary or an all-processing rule stays authoritative.
      else if (cons === 1 && batchInlets.has(mid) && !strictClosedMaterials.has(mid)) {
        boundaries.push({ material: mid, minimizeImport: true, directionOrigin: 'model' });
      }
    }
  }

  // Internal all-processing nodes stay closed without introducing redundant
  // external variables. Quantified deliveries/imports retain their authored boundary.
  const mustProcessMaterials: string[] = [];
  for (const node of nodes) {
    if (node.data.kind !== 'material' || settlementContext.settlement(node.id, node.data) !== 'all'
      || !supportsMaterialSurplusPolicy(node.data) || strictClosedMaterials.has(node.id)) continue;
    // Pending thermal edges are absent from the linear model. Closing only its
    // known half would reject a fixed heater before the unknown coolant can
    // absorb its heat. The complete thermal ledger certifies this rule below;
    // a feedback pass with known supply/demand can enforce it here as usual.
    if (node.data.materialId === 'Heat'
      && !opts.fixedMaterialDemands?.has(node.id) && !opts.fixedMaterialSupplies?.has(node.id)
      && edges.some(edge => (edge.source === node.id || edge.target === node.id)
        && (edge.data as { thermalPending?: boolean } | undefined)?.thermalPending)) continue;
    mustProcessMaterials.push(node.id);
    const authoredInput = node.data.externalPort?.mode === 'balance' && node.data.externalPort.dir === 'in';
    const hasProducer = drivers.some((driver) => driver.recipes.some((recipe) => (
      (recipe.materialFlows?.[node.id]?.output ?? Math.max(0, recipe.rates[node.id] ?? 0)) > 0
    )));
    if (hasProducer && node.data.externalPort?.mode !== 'pin' && !authoredInput) {
      const index = boundaries.findIndex((candidate) => candidate.material === node.id);
      if (index >= 0) boundaries.splice(index, 1);
      strictClosedMaterials.add(node.id);
      continue;
    }
    let boundary = boundaries.find((candidate) => candidate.material === node.id);
    if (!boundary) {
      boundary = { material: node.id, exportOnly: true, directionOrigin: 'user' };
      boundaries.push(boundary);
    }
    if (node.data.externalPort?.mode === 'balance' && node.data.externalPort.dir === 'in') {
      // An authored external source is independent of the pool's stock rule.
      // Keep its permission and show it as an on-demand source in the UI.
      boundary.exportOnly = false;
      boundary.directionOrigin = 'user';
    } else if (node.data.externalPort?.mode !== 'pin') {
      // Ordinary stock never authorizes an external source for material already
      // produced inside the graph. The input permission above is explicit.
      boundary.exportOnly = hasProducer || !opts.autoSlackOpenEnds || transportEndpointIds.has(node.id);
      boundary.directionOrigin = 'model';
      delete boundary.importPriority;
      delete boundary.priority;
    }
    boundary.surplusPolicy = 'all';
    boundary.balanceBreakpoint = false;
  }

  return {
    graph: { drivers, boundaries, ...(strictClosedMaterials.size ? { strictClosedMaterials: [...strictClosedMaterials].sort() } : {}),
      ...(mustProcessMaterials.length ? { mustProcessMaterials: mustProcessMaterials.sort() } : {}) },
    topologyIssues,
    pendingTransportNodeIds,
    ignoredPortRates,
    ignoredDriverPortRates,
  };
}
