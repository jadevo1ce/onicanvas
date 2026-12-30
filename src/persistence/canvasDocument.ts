import { withoutLegacyBuildingMode } from '../utils/processQuantity';
import { validThermalPluginConfig } from '../data/thermalPluginConfig';
import { compileSystemGraph, projectSystemGraph, systemSourceFromView, type SystemSourceGraph } from '../systems/systemGraph';
import { normalizeLogisticsChannel } from '../logisticsChannels';
import { isIgnoredLinearFlowEdge } from '../diagnostics/analyzeTopology';
import type { AppNodeData } from '../types';
import type { Edge, Node } from '@xyflow/react';
import { rocketGraphProblem, migrateLegacyRocketTravelGraph, migrateRocketCountCapGraph } from './rocketSchema.mjs';
import { repairSystemEdgeCopies } from './repairSystemEdgeCopies';
import { withDefaultMaterialSurplusPolicy } from '../utils/materialSurplusPolicy';
import { withDefaultTerminalInputSettlements } from '../utils/defaultTerminalInputSettlements';
import { CANVAS_PERSIST_VERSION } from './canvasStorageKey';

export const CANVAS_FILE_FORMAT = 'oni-canvas' as const;
export const CANVAS_FILE_VERSION = 18;
export const CANVAS_FILE_SETTLEMENT_VERSION = 17;
export const CANVAS_FILE_STOCK_VERSION = 16;
export const CANVAS_FILE_BUILDING_MODE_VERSION = 15;
export const CANVAS_FILE_LEGACY_SURPLUS_VERSION = 14;
export const CANVAS_FILE_ROCKET_COUNT_VERSION = 13;
export const CANVAS_FILE_ENGINE_TRAVEL_VERSION = 12;
export const CANVAS_FILE_INSTANCE_ROCKET_VERSION = 11;
/** Directed transport, before per-instance rocket distance resources. */
export const CANVAS_FILE_PREVIOUS_VERSION = 10;
/** Fixed historical entrance: shared-node transport without declared directions. */
export const CANVAS_FILE_SHARED_VERSION = 9;
export const CANVAS_FILE_LEGACY_SOURCE_VERSION = 8;
/** Explicit compatibility entrance for the previous folded-view representation. */
export const CANVAS_FILE_LEGACY_FOLD_VERSION = 7;
export { CANVAS_PERSIST_KEY, CANVAS_PERSIST_VERSION } from './canvasStorageKey';
// File v18 is shared. Never let the two solver generations race on the
// same writable key, even when their document schemas are identical.
export const CANVAS_PERSIST_PRE_ENGINE_VERSION = 22;
export const CANVAS_PERSIST_HEAT_PREVIEW_VERSION = 21;
export const CANVAS_PERSIST_SPACE_RACER_VERSION = 20;
export const CANVAS_PERSIST_PRE_SPACE_RACER_VERSION = 19;
export const CANVAS_PERSIST_SETTLEMENT_VERSION = 18;
export const CANVAS_PERSIST_STOCK_VERSION = 17;
export const CANVAS_PERSIST_BUILDING_MODE_VERSION = 16;
export const CANVAS_PERSIST_LEGACY_SURPLUS_VERSION = 15;
export const CANVAS_PERSIST_ROCKET_COUNT_VERSION = 14;
export const CANVAS_PERSIST_ENGINE_TRAVEL_VERSION = 13;
export const CANVAS_PERSIST_INSTANCE_ROCKET_VERSION = 12;
export const CANVAS_PERSIST_PREVIOUS_VERSION = 11;
export const CANVAS_PERSIST_SHARED_VERSION = 10;
export const CANVAS_PERSIST_LEGACY_SOURCE_VERSION = 9;
export const CANVAS_PERSIST_LEGACY_FOLD_VERSION = 8;

/** Cache and file versions have different numbers; never infer one from a mutable previous-version alias. */
export function canvasFileVersionForPersist(version: number): 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | undefined {
  switch (version) {
    case CANVAS_PERSIST_VERSION: return CANVAS_FILE_VERSION;
    case CANVAS_PERSIST_PRE_ENGINE_VERSION: return 18;
    case CANVAS_PERSIST_HEAT_PREVIEW_VERSION: return CANVAS_FILE_VERSION;
    case CANVAS_PERSIST_SPACE_RACER_VERSION: return CANVAS_FILE_VERSION;
    case CANVAS_PERSIST_PRE_SPACE_RACER_VERSION: return CANVAS_FILE_VERSION;
    case CANVAS_PERSIST_SETTLEMENT_VERSION: return CANVAS_FILE_SETTLEMENT_VERSION;
    case CANVAS_PERSIST_STOCK_VERSION: return CANVAS_FILE_STOCK_VERSION;
    case CANVAS_PERSIST_BUILDING_MODE_VERSION: return CANVAS_FILE_BUILDING_MODE_VERSION;
    case CANVAS_PERSIST_LEGACY_SURPLUS_VERSION: return CANVAS_FILE_LEGACY_SURPLUS_VERSION;
    case CANVAS_PERSIST_ROCKET_COUNT_VERSION: return CANVAS_FILE_ROCKET_COUNT_VERSION;
    case CANVAS_PERSIST_ENGINE_TRAVEL_VERSION: return CANVAS_FILE_ENGINE_TRAVEL_VERSION;
    case CANVAS_PERSIST_INSTANCE_ROCKET_VERSION: return CANVAS_FILE_INSTANCE_ROCKET_VERSION;
    case CANVAS_PERSIST_PREVIOUS_VERSION: return CANVAS_FILE_PREVIOUS_VERSION;
    case CANVAS_PERSIST_SHARED_VERSION: return CANVAS_FILE_SHARED_VERSION;
    case CANVAS_PERSIST_LEGACY_SOURCE_VERSION: return CANVAS_FILE_LEGACY_SOURCE_VERSION;
    case CANVAS_PERSIST_LEGACY_FOLD_VERSION: return CANVAS_FILE_LEGACY_FOLD_VERSION;
    default: return undefined;
  }
}

export const CANVAS_FILE_MAX_BYTES = 20 * 1024 * 1024;
export const CANVAS_GRAPH_MAX_DEPTH = 24;
export const CANVAS_TRANSPORT_CHANNEL_MAX_LENGTH = 128;
const MAX_NODES_PER_GRAPH = 20_000;
const MAX_EDGES_PER_GRAPH = 40_000;

export type CanvasTransportMigration = Readonly<{
  legacyTransportNodeIds: readonly string[];
  sharedTransportNodeIds: readonly string[];
  inferredTransportNodeIds: readonly string[];
  unresolvedTransportNodeIds: readonly string[];
}>;

export type CanvasDocument = Readonly<{
  format: typeof CANVAS_FILE_FORMAT;
  version: typeof CANVAS_FILE_VERSION;
  nodes: unknown[];
  edges: unknown[];
  moduleLabels: Record<string, string>;
  /** Generated by this decode only; never trust or replay imported notice metadata. */
  migration?: CanvasTransportMigration;
  calculationMigration?: { retiredUseNodeIds: string[]; retiredCapNodeIds?: string[] };
}>;

export type CanvasDocumentErrorCode =
  | 'invalid-json'
  | 'invalid-document'
  | 'wrong-format'
  | 'unsupported-version'
  | 'unsupported-quantity-reference'
  | 'invalid-graph'
  | 'document-too-large';

export type CanvasDocumentErrorTranslationKey = `app.errors.canvasDocument.${CanvasDocumentErrorCode}`;

export function canvasDocumentErrorTranslationKey(
  code: CanvasDocumentErrorCode,
): CanvasDocumentErrorTranslationKey {
  return `app.errors.canvasDocument.${code}`;
}

export class CanvasDocumentError extends Error {
  readonly code: CanvasDocumentErrorCode;

  constructor(code: CanvasDocumentErrorCode, message: string) {
    super(message);
    this.name = 'CanvasDocumentError';
    this.code = code;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => (
  !!value && typeof value === 'object' && !Array.isArray(value)
);

function validateSurplusPolicy(data: Record<string, unknown>, allowLegacyUse = false): void {
  if (isRecord(data.externalPort) && data.externalPort.mode === 'reference') {
    throw new CanvasDocumentError('unsupported-quantity-reference', '此存档含已暂停的数量关联实验。请在实验分支解除关联后再打开；原始存档未修改。');
  }
  if (data.settlement !== undefined && (data.kind !== 'material'
    || typeof data.settlement !== 'string' || !['normal', 'breakpoint', 'all'].includes(data.settlement))) {
    throw new CanvasDocumentError('invalid-graph', '物料处理方式必须为普通、平衡断点或全部处理');
  }
  if (data.surplusPolicy !== undefined
    && (data.kind !== 'material' || typeof data.surplusPolicy !== 'string'
      || !['hold', 'all', ...(allowLegacyUse ? ['use'] : [])].includes(data.surplusPolicy))) {
    throw new CanvasDocumentError('invalid-graph', '物料结算方式必须为平衡断点或必须用完');
  }
}

function validateIgnoredPorts(data: Record<string, unknown>): void {
  if (data.ignoredPorts === undefined) return;
  if (data.kind !== 'process' || !Array.isArray(data.ignoredPorts)
    || data.ignoredPorts.length > 512 || data.ignoredPorts.some((port) => !isRecord(port)
      || Object.keys(port).some((key) => !['materialId', 'direction', 'itemMaterial', 'materialNodeId'].includes(key))
      || typeof port.materialId !== 'string' || !port.materialId.trim()
      || (port.direction !== 'input' && port.direction !== 'output')
      || (port.materialNodeId !== undefined && (typeof port.materialNodeId !== 'string' || !port.materialNodeId))
      || (port.itemMaterial !== undefined && (!isRecord(port.itemMaterial)
        || typeof port.itemMaterial.primaryElementId !== 'string'
        || !port.itemMaterial.primaryElementId
        || !['manual', 'recipe', 'prefab', 'state'].includes(String(port.itemMaterial.source)))))) {
    throw new CanvasDocumentError('invalid-graph', '不关心的端口需要有效的物质身份与输入输出方向');
  }
}

type TransportReadOptions = Readonly<{
  allowLegacyTransport?: boolean;
  allowDirectedTransport?: boolean;
  allowLegacySurplusUse?: boolean;
  allowLegacyBuildingMode?: boolean;
}>;
type TransportDeclaration = Readonly<{
  channel: string;
  role?: 'deposit' | 'withdraw';
  priority?: number;
}>;

function checkedTransportChannel(value: unknown, allowDefault = false): string {
  if (allowDefault && value === undefined) return normalizeLogisticsChannel();
  if (typeof value !== 'string' || value.length > CANVAS_TRANSPORT_CHANNEL_MAX_LENGTH
    || /[\u0000-\u001f\u007f]/u.test(value) || (!allowDefault && value.trim().length === 0)) {
    throw new CanvasDocumentError('invalid-graph', '运输频道必须是1–128字符的有效名称或颜色');
  }
  return normalizeLogisticsChannel(value);
}

/** Old pool fields are accepted only at their explicitly versioned entrance. */
function validateTransportData(data: Record<string, unknown>, options: TransportReadOptions): TransportDeclaration | undefined {
  if (data.kind === 'process' && data.mode !== undefined
    && (!options.allowLegacyBuildingMode || !['run', 'cap'].includes(String(data.mode)))) {
    throw new CanvasDocumentError('invalid-graph', '运行方式已取消，请先导入旧版画布迁移固定数量');
  }
  let transport: TransportDeclaration | undefined;
  if (data.transport !== undefined) {
    if (data.kind !== 'material' || !isRecord(data.transport)
      || Object.keys(data.transport).some((key) => key !== 'channel' && key !== 'role' && key !== 'priority')
      || (options.allowDirectedTransport === false
        && (data.transport.role !== undefined || data.transport.priority !== undefined))
      || (data.transport.role !== undefined && data.transport.role !== 'deposit' && data.transport.role !== 'withdraw')
      || (data.transport.priority !== undefined && (!Number.isInteger(data.transport.priority)
        || (data.transport.priority as number) < 1 || (data.transport.priority as number) > 9))) {
      throw new CanvasDocumentError('invalid-graph', '运输标记需要有效频道、存入或取出方向以及1–9整数优先级');
    }
    transport = {
      channel: checkedTransportChannel(data.transport.channel),
      ...(data.transport.role === undefined ? {} : { role: data.transport.role as 'deposit' | 'withdraw' }),
      ...(data.transport.priority === undefined ? {} : { priority: data.transport.priority as number }),
    };
  }
  if (isRecord(data.externalPort) && data.externalPort.mode === 'pool') {
    const legacy = data.externalPort;
    if (!options.allowLegacyTransport || data.kind !== 'material'
      || (legacy.role !== 'deposit' && legacy.role !== 'withdraw')
      || (legacy.priority !== undefined && (!Number.isInteger(legacy.priority)
        || (legacy.priority as number) < 1 || (legacy.priority as number) > 9))) {
      throw new CanvasDocumentError('invalid-graph', '旧运输端口必须通过v7或v8入口迁移，当前运输配置独立于外部边界');
    }
    const legacyChannel = checkedTransportChannel(legacy.pool, true);
    if (transport !== undefined && (transport.channel !== legacyChannel
      || (transport.role !== undefined && transport.role !== legacy.role)
      || (transport.priority !== undefined && transport.priority !== legacy.priority))) {
      throw new CanvasDocumentError('invalid-graph', '同一物质的新旧运输频道不一致，不能静默覆盖');
    }
    transport = {
      channel: legacyChannel,
      role: legacy.role as 'deposit' | 'withdraw',
      ...(legacy.priority === undefined ? {} : { priority: legacy.priority as number }),
    };
  }
  return transport;
}

type TransportMigrationSets = {
  legacy: Set<string>;
  shared: Set<string>;
  inferred: Set<string>;
  unresolved: Set<string>;
};

function migrateTransportNodes(nodes: unknown[], migration: TransportMigrationSets, oldVersion: boolean): unknown[] {
  return nodes.map((rawNode) => {
    const node = rawNode as Record<string, unknown>;
    const data = node.data as Record<string, unknown>;
    if (data.kind === 'material') {
      const legacy = isRecord(data.externalPort) && data.externalPort.mode === 'pool';
      const transport = validateTransportData(data, { allowLegacyTransport: oldVersion });
      if (!transport) return node;
      if (legacy) {
        migration.legacy.add(node.id as string);
        migration.shared.delete(node.id as string);
      } else if (oldVersion && transport.role === undefined && !migration.legacy.has(node.id as string)) {
        migration.shared.add(node.id as string);
      }
      const { externalPort, ...rest } = data;
      return { ...node, data: {
        ...rest,
        ...(externalPort === undefined || legacy ? {} : { externalPort }),
        transport,
      } };
    }
    const field = data.kind === 'system' ? 'implementation' : data.kind === 'group' ? 'subgraph' : undefined;
    if (!field) return node;
    const graph = data[field] as Record<string, unknown>;
    return { ...node, data: { ...data, [field]: { ...graph, nodes: migrateTransportNodes(graph.nodes as unknown[], migration, oldVersion) } } };
  });
}

/**
 * Only a legacy shared record may acquire a direction from actual process ports
 * or declared material-to-material conversion edges (hidden processes).
 * Net rates, fixed bounds, system display ports and representative solve results
 * are not evidence of direction. Both-sided and isolated records remain intact.
 */
function inferLegacySharedTransportRoles(graph: SystemSourceGraph, migration: TransportMigrationSets): SystemSourceGraph {
  if (migration.shared.size === 0) return graph;
  const compiled = compileSystemGraph(graph);
  const byId = new Map(compiled.nodes.map((node) => [node.id, node]));
  const producers = new Set<string>();
  const consumers = new Set<string>();
  const uncertain = new Set<string>();
  for (const edge of compiled.edges) {
    if (isIgnoredLinearFlowEdge(edge)) continue;
    if (byId.get(edge.source)?.data.kind === 'process' && byId.get(edge.target)?.data.kind === 'material') {
      producers.add(edge.target);
    }
    if (byId.get(edge.source)?.data.kind === 'material' && byId.get(edge.target)?.data.kind === 'process') {
      consumers.add(edge.source);
    }
    if (byId.get(edge.source)?.data.kind === 'material' && byId.get(edge.target)?.data.kind === 'material'
      && edge.data?.driver !== undefined) {
      const driver = edge.data.driver;
      // Egg conversion and phase changes store a hidden consumer of one source
      // unit and a nonnegative declared output ratio. Bad declarations cannot
      // provide evidence for assigning a direction at either endpoint.
      if (!isRecord(driver) || typeof driver.ratio !== 'number' || !Number.isFinite(driver.ratio) || driver.ratio < 0) {
        uncertain.add(edge.source);
        uncertain.add(edge.target);
      } else {
        consumers.add(edge.source);
        if (driver.ratio > 0) producers.add(edge.target);
      }
    }
  }
  const roles = new Map<string, 'deposit' | 'withdraw'>();
  for (const id of migration.shared) {
    if (uncertain.has(id) || producers.has(id) === consumers.has(id)) migration.unresolved.add(id);
    else {
      roles.set(id, producers.has(id) ? 'deposit' : 'withdraw');
      migration.inferred.add(id);
    }
  }
  const visit = (scope: SystemSourceGraph): SystemSourceGraph => ({
    ...scope,
    nodes: scope.nodes.map((node) => {
      if (node.data.kind === 'system') return { ...node, data: {
        ...node.data, implementation: { ...node.data.implementation, ...visit(node.data.implementation) },
      } };
      const role = roles.get(node.id);
      if (node.data.kind !== 'material' || !role || !node.data.transport) return node;
      return { ...node, data: { ...node.data, transport: { ...node.data.transport, role } } };
    }),
  });
  return visit(graph);
}

/** Validate source ownership before constructing any boundary rendering. */
function validateSystemSourceGraph(nodes: unknown[], edges: unknown[], options: TransportReadOptions = {}): void {
  const entityIds = new Set<string>();
  const portIds = new Set<string>();
  const visit = (items: unknown[], links: unknown[], parentMaterials: ReadonlySet<string>, depth: number) => {
    if (depth > CANVAS_GRAPH_MAX_DEPTH) throw new CanvasDocumentError('invalid-graph', '系统层级过深');
    if (items.length > MAX_NODES_PER_GRAPH || links.length > MAX_EDGES_PER_GRAPH) {
      throw new CanvasDocumentError('document-too-large', '系统节点或连线数量过多');
    }
    const materials = new Set(parentMaterials);
    for (const item of items) {
      if (!isRecord(item) || typeof item.id !== 'string' || !isRecord(item.data)) {
        throw new CanvasDocumentError('invalid-graph', '系统包含无效节点');
      }
      if (entityIds.has(item.id)) throw new CanvasDocumentError('invalid-graph', `系统实体 ID 重复：${item.id}`);
      entityIds.add(item.id);
      validateTransportData(item.data, options);
      validateIgnoredPorts(item.data);
      validateSurplusPolicy(item.data, options.allowLegacySurplusUse);
      if (item.data.kind === 'group' || item.data.subgraph !== undefined) {
        throw new CanvasDocumentError('invalid-graph', '当前版本不能保存旧折叠副本');
      }
      if (item.data.kind === 'material') {
        if (item.data.foldPortDirection !== undefined) throw new CanvasDocumentError('invalid-graph', '系统方向必须属于端口');
        materials.add(item.id);
      }
    }
    const systemIds = new Set(items.filter((item) => (item as { data: { kind: string } }).data.kind === 'system')
      .map((item) => (item as { id: string }).id));
    if (links.some((link) => isRecord(link) && ((isRecord(link.data) && link.data.fold === true)
      || systemIds.has(link.source as string) || systemIds.has(link.target as string)))) {
      throw new CanvasDocumentError('invalid-graph', '实体源图不能保存系统视觉边');
    }
    for (const item of items) {
      const data = (item as Record<string, unknown>).data as Record<string, unknown>;
      if (data.kind !== 'system') continue;
      const impl = data.implementation;
      if (!isRecord(impl) || !Array.isArray(impl.nodes) || !Array.isArray(impl.edges) || !Array.isArray(impl.ports)) {
        throw new CanvasDocumentError('invalid-graph', '系统实现或端口无效');
      }
      const bindings = new Set<string>();
      for (const port of impl.ports) {
        if (!isRecord(port) || typeof port.id !== 'string' || typeof port.materialNodeId !== 'string'
          || !isRecord(port.position) || !Number.isFinite(port.position.x) || !Number.isFinite(port.position.y)
          || (port.direction !== undefined && port.direction !== 'input' && port.direction !== 'output')
          || port.data !== undefined || port.externalPort !== undefined || port.temperature !== undefined || port.transport !== undefined
          || !materials.has(port.materialNodeId) || portIds.has(port.id) || bindings.has(port.materialNodeId)) {
          throw new CanvasDocumentError('invalid-graph', '系统端口引用或身份无效');
        }
        portIds.add(port.id);
        bindings.add(port.materialNodeId);
      }
      visit(impl.nodes, impl.edges, bindings, depth + 1);
    }
  };
  visit(nodes, edges, new Set(), 0);
}

export function decodeSystemSourceGraph(nodes: unknown[], edges: unknown[]): SystemSourceGraph {
  validateSystemSourceGraph(nodes, edges);
  const rocketProblem = rocketGraphProblem(nodes, edges);
  if (rocketProblem) throw new CanvasDocumentError('invalid-graph', rocketProblem);
  const graph = { nodes, edges } as SystemSourceGraph;
  try {
    const view = projectSystemGraph(graph);
    validateGraph(view.nodes, view.edges);
  } catch (error) {
    if (error instanceof CanvasDocumentError) throw error;
    throw new CanvasDocumentError('invalid-graph', '系统图无法解析');
  }
  return graph;
}

function validateModuleLabels(value: unknown): Record<string, string> {
  if (value == null) return {};
  if (!isRecord(value) || Object.values(value).some((label) => typeof label !== 'string')) {
    throw new CanvasDocumentError('invalid-document', '画布标签数据无效');
  }
  return value as Record<string, string>;
}

type PersistedMaterialIdentity = Readonly<{
  materialId: string;
  itemPrimaryElementId?: string;
  testMaterialName?: string;
}>;

type PersistedNodeIdentity = Readonly<{
  kind: string;
  material?: PersistedMaterialIdentity;
  transport?: TransportDeclaration;
}>;

type GraphValidationContext = {
  nodesById: Map<string, PersistedNodeIdentity>;
  edgeIds: Set<string>;
};

type GraphValidationOptions = TransportReadOptions & Readonly<{
  allowRepairableMaterialIdentity?: boolean;
}>;

function materialIdentityOf(rawNode: Record<string, unknown>): PersistedMaterialIdentity {
  const data = rawNode.data as Record<string, unknown>;
  if (typeof data.materialId !== 'string') {
    throw new CanvasDocumentError('invalid-graph', `物质节点 ${rawNode.id as string} 缺少物质身份`);
  }

  let itemPrimaryElementId: string | undefined;
  if (data.itemMaterial != null) {
    if (!isRecord(data.itemMaterial) || typeof data.itemMaterial.primaryElementId !== 'string') {
      throw new CanvasDocumentError('invalid-graph', `物质节点 ${rawNode.id as string} 的主要元素身份无效`);
    }
    itemPrimaryElementId = data.itemMaterial.primaryElementId;
  }

  let testMaterialName: string | undefined;
  if (data.testMaterial != null) {
    if (!isRecord(data.testMaterial) || typeof data.testMaterial.name !== 'string') {
      throw new CanvasDocumentError('invalid-graph', `测试物质节点 ${rawNode.id as string} 的身份无效`);
    }
    testMaterialName = data.testMaterial.name;
  }

  return { materialId: data.materialId, itemPrimaryElementId, testMaterialName };
}

function sameMaterialIdentity(a: PersistedMaterialIdentity, b: PersistedMaterialIdentity): boolean {
  return a.materialId === b.materialId
    && a.itemPrimaryElementId === b.itemPrimaryElementId
    && a.testMaterialName === b.testMaterialName;
}

function validateGraph(
  nodes: unknown[],
  edges: unknown[],
  depth = 0,
  context: GraphValidationContext = { nodesById: new Map(), edgeIds: new Set() },
  boundaryAliasIds: ReadonlySet<string> = new Set(),
  options: GraphValidationOptions = {},
): void {
  if (depth > CANVAS_GRAPH_MAX_DEPTH) {
    throw new CanvasDocumentError('invalid-graph', '折叠图层级过深');
  }
  if (nodes.length > MAX_NODES_PER_GRAPH || edges.length > MAX_EDGES_PER_GRAPH) {
    throw new CanvasDocumentError('document-too-large', '画布节点或连线数量过多');
  }

  const nodeIds = new Set<string>();
  const nodeById = new Map<string, Record<string, unknown>>();
  for (const rawNode of nodes) {
    if (!isRecord(rawNode)
      || typeof rawNode.id !== 'string'
      || !isRecord(rawNode.position)
      || !Number.isFinite(rawNode.position.x)
      || !Number.isFinite(rawNode.position.y)
      || !isRecord(rawNode.data)
      || typeof rawNode.data.kind !== 'string') {
      throw new CanvasDocumentError('invalid-graph', '画布包含结构无效的节点');
    }
    if (nodeIds.has(rawNode.id)) {
      throw new CanvasDocumentError('invalid-graph', `画布包含重复节点 ID：${rawNode.id}`);
    }
    nodeIds.add(rawNode.id);
    nodeById.set(rawNode.id, rawNode);

    const kind = rawNode.data.kind;
    if (kind === 'process' && isRecord(rawNode.data.critter) && rawNode.data.critter.eggChanceOverrides !== undefined) {
      const overrides = rawNode.data.critter.eggChanceOverrides;
      if (!isRecord(overrides) || Object.keys(overrides).length > 64
        || Object.values(overrides).some((value) => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)
        || Object.values(overrides).reduce<number>((sum, value) => sum + (value as number), 0) > 1 + 1e-10) {
        throw new CanvasDocumentError('invalid-graph', '变种蛋概率必须介于 0% 与 100% 之间，合计不能超过 100%');
      }
    }
    if (kind === 'plugin' && (rawNode.data.pluginType !== 'thermal' || !validThermalPluginConfig(rawNode.data.config))) {
      throw new CanvasDocumentError('invalid-graph', 'Invalid thermal plugin configuration');
    }
    validateIgnoredPorts(rawNode.data);
    validateSurplusPolicy(rawNode.data, options.allowLegacySurplusUse);
    const transport = validateTransportData(rawNode.data, options);
    let material: PersistedMaterialIdentity | undefined;
    if (kind === 'material') {
      if (options.allowRepairableMaterialIdentity) {
        try {
          material = materialIdentityOf(rawNode);
        } catch (error) {
          if (!(error instanceof CanvasDocumentError) || error.code !== 'invalid-graph') throw error;
        }
      } else {
        material = materialIdentityOf(rawNode);
      }
    }
    if (kind === 'material') {
      const direction = rawNode.data.foldPortDirection;
      if (direction !== undefined && direction !== 'input' && direction !== 'output') {
        throw new CanvasDocumentError('invalid-graph', `物质节点 ${rawNode.id} 的系统接口方向无效`);
      }
      if (direction !== undefined && !boundaryAliasIds.has(rawNode.id)) {
        throw new CanvasDocumentError('invalid-graph', `物质节点 ${rawNode.id} 在所属图层不是系统边界，不能保存接口方向`);
      }
    }

    const existing = context.nodesById.get(rawNode.id);
    if (existing) {
      if (!boundaryAliasIds.has(rawNode.id)
        || existing.kind !== 'material'
        || kind !== 'material'
        || !existing.material
        || !material
        || !sameMaterialIdentity(existing.material, material)) {
        throw new CanvasDocumentError('invalid-graph', `画布包含非法的跨层节点 ID：${rawNode.id}`);
      }
      if (transport !== undefined && (transport.channel !== existing.transport?.channel
        || (transport.role !== undefined && transport.role !== existing.transport.role)
        || (transport.priority !== undefined && transport.priority !== existing.transport.priority))) {
        throw new CanvasDocumentError('invalid-graph', `系统边界 ${rawNode.id} 的运输配置与所属物质不一致`);
      }
    } else {
      context.nodesById.set(rawNode.id, { kind, material, transport });
    }

    if (rawNode.data.kind !== 'group') continue;
    if (typeof rawNode.data.name !== 'string' || !isRecord(rawNode.data.subgraph)) {
      throw new CanvasDocumentError('invalid-graph', '折叠图数据无效');
    }
    const subgraph = rawNode.data.subgraph;
    if (!Array.isArray(subgraph.nodes)
      || !Array.isArray(subgraph.edges)
      || !Array.isArray(subgraph.boundaryNodeIds)
      || subgraph.boundaryNodeIds.some((id) => typeof id !== 'string')) {
      throw new CanvasDocumentError('invalid-graph', '折叠图边界数据无效');
    }
  }

  const edgeIds = new Set<string>();
  const associationPorts = new Set<string>();
  const foldEdgeKeys = new Set<string>();
  for (const rawEdge of edges) {
    if (!isRecord(rawEdge)
      || typeof rawEdge.id !== 'string'
      || typeof rawEdge.source !== 'string'
      || typeof rawEdge.target !== 'string') {
      throw new CanvasDocumentError('invalid-graph', '画布包含结构无效的连线');
    }
    if (edgeIds.has(rawEdge.id)) {
      throw new CanvasDocumentError('invalid-graph', `画布包含重复连线 ID：${rawEdge.id}`);
    }
    edgeIds.add(rawEdge.id);
    if (context.edgeIds.has(rawEdge.id)) {
      throw new CanvasDocumentError('invalid-graph', `画布包含跨层重复连线 ID：${rawEdge.id}`);
    }
    context.edgeIds.add(rawEdge.id);
    if (!nodeIds.has(rawEdge.source) || !nodeIds.has(rawEdge.target)) {
      throw new CanvasDocumentError('invalid-graph', `连线 ${rawEdge.id} 引用了不存在的节点`);
    }
    const edgeData = isRecord(rawEdge.data) ? rawEdge.data : undefined;
    const associationSourceKind = (nodeById.get(rawEdge.source)?.data as Record<string, unknown> | undefined)?.kind;
    const associationTargetKind = (nodeById.get(rawEdge.target)?.data as Record<string, unknown> | undefined)?.kind;
    if (rawEdge.type === 'association') {
      const association = edgeData && isRecord(edgeData.association) ? edgeData.association : undefined;
      const role = association?.role;
      const port = `${rawEdge.target}:${role}`;
      if (associationTargetKind !== 'plugin' || (role !== 'subject' && role !== 'environment')
        || associationSourceKind !== (role === 'subject' ? 'process' : 'material') || associationPorts.has(port)
        || edgeData?.driver !== undefined || edgeData?.rate !== undefined) {
        throw new CanvasDocumentError('invalid-graph', 'Invalid plugin association');
      }
      associationPorts.add(port);
    } else if (associationSourceKind === 'plugin' || associationTargetKind === 'plugin') {
      throw new CanvasDocumentError('invalid-graph', 'Plugins require association edges');
    }

    const driverData = edgeData?.driver;
    if (isRecord(driverData) && ['ignoredInput', 'ignoredOutput'].some((key) =>
      driverData[key] !== undefined && typeof driverData[key] !== 'boolean')) {
      throw new CanvasDocumentError('invalid-graph', '驱动边的不关心标记必须为布尔值');
    }
    const rate = edgeData?.rate;
    if (rate != null && !Number.isFinite(rate)) {
      throw new CanvasDocumentError('invalid-graph', `连线 ${rawEdge.id} 的速率无效`);
    }
    if (edgeData && edgeData.fold !== undefined && typeof edgeData.fold !== 'boolean') {
      throw new CanvasDocumentError('invalid-graph', `连线 ${rawEdge.id} 的折叠标记无效`);
    }
    if (edgeData?.fold !== true) continue;

    const sourceNode = nodeById.get(rawEdge.source)!;
    const targetNode = nodeById.get(rawEdge.target)!;
    const sourceKind = (sourceNode.data as Record<string, unknown>).kind;
    const targetKind = (targetNode.data as Record<string, unknown>).kind;
    const inputDirection = sourceKind === 'material' && targetKind === 'group';
    const outputDirection = sourceKind === 'group' && targetKind === 'material';
    if (!inputDirection && !outputDirection) {
      throw new CanvasDocumentError('invalid-graph', `折叠视觉边 ${rawEdge.id} 必须连接系统与物质`);
    }

    const groupNode = (inputDirection ? targetNode : sourceNode);
    const materialNode = (inputDirection ? sourceNode : targetNode);
    const materialId = materialNode.id as string;
    const groupData = groupNode.data as Record<string, unknown>;
    const subgraph = groupData.subgraph as Record<string, unknown>;
    const boundaryIds = subgraph.boundaryNodeIds as unknown[];
    if (!boundaryIds.includes(materialId)) {
      throw new CanvasDocumentError('invalid-graph', `折叠视觉边 ${rawEdge.id} 引用了系统未声明的边界物质`);
    }
    const childMaterial = (subgraph.nodes as unknown[]).find((candidate) => (
      isRecord(candidate) && candidate.id === materialId
    ));
    if (!isRecord(childMaterial)
      || !isRecord(childMaterial.data)
      || childMaterial.data.kind !== 'material') {
      throw new CanvasDocumentError('invalid-graph', `折叠视觉边 ${rawEdge.id} 缺少对应的边界副本`);
    }
    const declaredDirection = childMaterial.data.foldPortDirection;
    if ((declaredDirection === 'input' && !inputDirection)
      || (declaredDirection === 'output' && !outputDirection)) {
      throw new CanvasDocumentError('invalid-graph', `折叠视觉边 ${rawEdge.id} 与系统接口方向不一致`);
    }
    const foldEdgeKey = `${groupNode.id as string}:${materialId}:${inputDirection ? 'input' : 'output'}`;
    if (foldEdgeKeys.has(foldEdgeKey)) {
      throw new CanvasDocumentError('invalid-graph', `系统边界 ${materialId} 包含重复的折叠视觉边`);
    }
    foldEdgeKeys.add(foldEdgeKey);
  }

  for (const rawNode of nodes) {
    const node = rawNode as Record<string, unknown>;
    const data = node.data as Record<string, unknown>;
    if (data.kind !== 'group') continue;
    const subgraph = data.subgraph as Record<string, unknown>;
    const boundaryNodeIds = subgraph.boundaryNodeIds as string[];
    if (new Set(boundaryNodeIds).size !== boundaryNodeIds.length) {
      throw new CanvasDocumentError('invalid-graph', `折叠图 ${node.id as string} 包含重复边界 ID`);
    }
    const childById = new Map<string, Record<string, unknown>>();
    for (const child of subgraph.nodes as unknown[]) {
      if (isRecord(child) && typeof child.id === 'string') childById.set(child.id, child);
    }
    for (const boundaryId of boundaryNodeIds) {
      const root = nodeById.get(boundaryId);
      const child = childById.get(boundaryId);
      if (!root
        || !isRecord(root.data)
        || root.data.kind !== 'material'
        || !child
        || !isRecord(child.data)
        || child.data.kind !== 'material') {
        throw new CanvasDocumentError('invalid-graph', `折叠图 ${node.id as string} 的边界 ${boundaryId} 缺少直接根物质或边界副本`);
      }
      if (!sameMaterialIdentity(materialIdentityOf(root), materialIdentityOf(child))) {
        throw new CanvasDocumentError('invalid-graph', `折叠图 ${node.id as string} 的边界 ${boundaryId} 与根物质身份不一致`);
      }
    }
    validateGraph(
      subgraph.nodes as unknown[],
      subgraph.edges as unknown[],
      depth + 1,
      context,
      new Set(boundaryNodeIds),
      options,
    );
  }
}

function repairInvalidMaterialIdentities(
  nodes: unknown[],
  edges: unknown[],
): { nodes: unknown[]; edges: unknown[] } {
  const removedIds = new Set<string>();
  const repairedNodes = nodes.flatMap((rawNode) => {
    const node = rawNode as Record<string, unknown>;
    const data = node.data as Record<string, unknown>;
    if (data.kind === 'material') {
      try {
        materialIdentityOf(node);
      } catch {
        removedIds.add(node.id as string);
        return [];
      }
      return [rawNode];
    }
    if (data.kind !== 'group') return [rawNode];
    const subgraph = data.subgraph as Record<string, unknown>;
    const repaired = repairInvalidMaterialIdentities(
      subgraph.nodes as unknown[],
      subgraph.edges as unknown[],
    );
    return [{
      ...node,
      data: {
        ...data,
        subgraph: {
          ...subgraph,
          nodes: repaired.nodes,
          edges: repaired.edges,
        },
      },
    }];
  });
  const repairedEdges = edges.filter((rawEdge) => {
    const edge = rawEdge as Record<string, unknown>;
    return !removedIds.has(edge.source as string) && !removedIds.has(edge.target as string);
  });
  return { nodes: repairedNodes, edges: repairedEdges };
}

/**
 * 本地缓存先恢复旧折叠逻辑生成的相同连线副本，再校验结构。
 * 其后只允许丢弃身份损坏的普通物质节点及其断边；
 * 边界、方向、跨层 ID、视觉边和递归深度错误仍会在任何裁剪前被拒绝。
 */
export function repairRecoverableCanvasCacheGraph(
  rawNodes: unknown,
  rawEdges: unknown,
): { nodes: unknown[]; edges: unknown[] } {
  if (!Array.isArray(rawNodes) || !Array.isArray(rawEdges)) {
    throw new CanvasDocumentError('invalid-document', '本地画布缺少节点或连线数据');
  }
  const { nodes, edges } = repairSystemEdgeCopies(rawNodes, rawEdges);
  validateGraph(
    nodes,
    edges,
    0,
    { nodesById: new Map(), edgeIds: new Set() },
    new Set(),
    { allowRepairableMaterialIdentity: true, allowLegacyTransport: true, allowLegacySurplusUse: true, allowLegacyBuildingMode: true },
  );
  return repairInvalidMaterialIdentities(nodes, edges);
}

/** Recover identical historical edge copies before applying the material-identity repair policy. */
export function repairSystemSourceCacheGraph(rawNodes: unknown, rawEdges: unknown): SystemSourceGraph {
  if (!Array.isArray(rawNodes) || !Array.isArray(rawEdges)) {
    throw new CanvasDocumentError('invalid-document', '本地画布缺少节点或连线数据');
  }
  const { nodes, edges } = repairSystemEdgeCopies(rawNodes, rawEdges);
  // Repair does not erase migration evidence. The subsequent versioned decoder
  // accepts legacy transport only when the caller supplied its actual old version.
  validateSystemSourceGraph(nodes, edges, { allowLegacyTransport: true, allowLegacySurplusUse: true, allowLegacyBuildingMode: true });
  const view = projectSystemGraph({ nodes, edges } as SystemSourceGraph);
  const repaired = repairRecoverableCanvasCacheGraph(view.nodes, view.edges);
  return systemSourceFromView(repaired.nodes as Node<AppNodeData>[], repaired.edges as Edge[]);
}

export function decodeCanvasDocument(text: string): CanvasDocument {
  if (text.length > CANVAS_FILE_MAX_BYTES || new TextEncoder().encode(text).byteLength > CANVAS_FILE_MAX_BYTES) {
    throw new CanvasDocumentError('document-too-large', '画布文件过大');
  }

  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new CanvasDocumentError('invalid-json', '文件不是有效的 JSON');
  }
  if (!isRecord(value)) {
    throw new CanvasDocumentError('invalid-document', '不是有效的 ONI-Canvas 画布文件');
  }
  if (value.format !== CANVAS_FILE_FORMAT) {
    throw new CanvasDocumentError('wrong-format', '不是 ONI-Canvas 画布文件');
  }
  if (value.version !== CANVAS_FILE_VERSION && value.version !== CANVAS_FILE_SETTLEMENT_VERSION && value.version !== CANVAS_FILE_STOCK_VERSION && value.version !== CANVAS_FILE_BUILDING_MODE_VERSION && value.version !== CANVAS_FILE_LEGACY_SURPLUS_VERSION && value.version !== CANVAS_FILE_ROCKET_COUNT_VERSION
    && value.version !== CANVAS_FILE_ENGINE_TRAVEL_VERSION
    && value.version !== CANVAS_FILE_INSTANCE_ROCKET_VERSION && value.version !== CANVAS_FILE_PREVIOUS_VERSION
    && value.version !== CANVAS_FILE_SHARED_VERSION
    && value.version !== CANVAS_FILE_LEGACY_SOURCE_VERSION
    && value.version !== CANVAS_FILE_LEGACY_FOLD_VERSION) {
    const received = Number.isInteger(value.version) ? `v${value.version}` : '未标记版本';
    throw new CanvasDocumentError(
      'unsupported-version',
      `该画布为${received}，当前支持 v${CANVAS_FILE_LEGACY_FOLD_VERSION}–v${CANVAS_FILE_VERSION}。为避免错误计算，未导入。`,
    );
  }
  if (!Array.isArray(value.nodes) || !Array.isArray(value.edges)) {
    throw new CanvasDocumentError('invalid-document', '画布缺少节点或连线数据');
  }
  const rocketProblem = rocketGraphProblem(value.nodes, value.edges, {
    allowRockets: value.version === CANVAS_FILE_VERSION || value.version === CANVAS_FILE_SETTLEMENT_VERSION
      || value.version === CANVAS_FILE_STOCK_VERSION
      || value.version === CANVAS_FILE_BUILDING_MODE_VERSION
      || value.version === CANVAS_FILE_LEGACY_SURPLUS_VERSION
      || value.version === CANVAS_FILE_ROCKET_COUNT_VERSION
      || value.version === CANVAS_FILE_ENGINE_TRAVEL_VERSION
      || value.version === CANVAS_FILE_INSTANCE_ROCKET_VERSION,
    legacyInstanceTravel: value.version === CANVAS_FILE_INSTANCE_ROCKET_VERSION,
    allowOversizedRocketCount: value.version === CANVAS_FILE_ENGINE_TRAVEL_VERSION,
  });
  if (rocketProblem) throw new CanvasDocumentError('invalid-graph', rocketProblem);
  let { nodes, edges } = repairSystemEdgeCopies(value.nodes, value.edges);
  if (value.version === CANVAS_FILE_INSTANCE_ROCKET_VERSION) {
    ({ nodes, edges } = migrateLegacyRocketTravelGraph(nodes, edges));
  } else if (value.version === CANVAS_FILE_ENGINE_TRAVEL_VERSION) {
    ({ nodes, edges } = migrateRocketCountCapGraph(nodes, edges));
  }
  const migration: TransportMigrationSets = {
    legacy: new Set(), shared: new Set(), inferred: new Set(), unresolved: new Set(),
  };
  // Upgrading v10 adds rocket semantics only; unresolved directed-transport
  // records must not be reinterpreted as old shared nodes and gain a role.
  const oldVersion = (value.version as number) <= CANVAS_FILE_SHARED_VERSION;
  const readOptions = {
    allowLegacyTransport: value.version === CANVAS_FILE_LEGACY_FOLD_VERSION
      || value.version === CANVAS_FILE_LEGACY_SOURCE_VERSION,
    allowDirectedTransport: !oldVersion,
    allowLegacySurplusUse: (value.version as number) <= CANVAS_FILE_LEGACY_SURPLUS_VERSION,
    allowLegacyBuildingMode: (value.version as number) <= CANVAS_FILE_BUILDING_MODE_VERSION,
  };
  let source: SystemSourceGraph;
  if (value.version === CANVAS_FILE_LEGACY_FOLD_VERSION) {
    validateGraph(nodes, edges, 0, { nodesById: new Map(), edgeIds: new Set() }, new Set(), readOptions);
    nodes = migrateTransportNodes(nodes, migration, oldVersion);
    source = systemSourceFromView(nodes as Node<AppNodeData>[], edges as Edge[]);
  } else {
    validateSystemSourceGraph(nodes, edges, readOptions);
    nodes = migrateTransportNodes(nodes, migration, oldVersion);
    source = { nodes, edges } as SystemSourceGraph;
  }
  const retiredUseNodeIds: string[] = [];
  const retiredCapNodeIds: string[] = [];
  const normalizeStock = (graph: SystemSourceGraph): SystemSourceGraph => ({
    ...graph,
    nodes: graph.nodes.map((node) => {
      if (node.data.kind === 'system') return { ...node, data: {
        ...node.data, implementation: { ...normalizeStock(node.data.implementation), ports: node.data.implementation.ports },
      } };
      if (node.data.kind === 'process') {
        if (node.data.mode === 'cap') retiredCapNodeIds.push(node.id);
        return { ...node, data: withoutLegacyBuildingMode(node.data) };
      }
      if (node.data.kind !== 'material') return node;
      if ((node.data as { surplusPolicy?: unknown }).surplusPolicy === 'use') retiredUseNodeIds.push(node.id);
      return { ...node, data: withDefaultMaterialSurplusPolicy(node.data) };
    }),
  });
  source = normalizeStock(source);
  source = inferLegacySharedTransportRoles(decodeSystemSourceGraph(source.nodes, source.edges), migration);
  source = withDefaultTerminalInputSettlements(source);
  const view = projectSystemGraph(source);
  nodes = view.nodes;
  edges = view.edges;
  return {
    format: CANVAS_FILE_FORMAT,
    version: CANVAS_FILE_VERSION,
    nodes,
    edges,
    moduleLabels: validateModuleLabels(value.moduleLabels),
    ...(retiredUseNodeIds.length || retiredCapNodeIds.length ? { calculationMigration: { retiredUseNodeIds,
      ...(retiredCapNodeIds.length ? { retiredCapNodeIds } : {}),
    } } : {}),
    ...(migration.legacy.size > 0 || migration.shared.size > 0 ? { migration: {
      legacyTransportNodeIds: [...migration.legacy],
      sharedTransportNodeIds: [...migration.shared],
      inferredTransportNodeIds: [...migration.inferred],
      unresolvedTransportNodeIds: [...migration.unresolved],
    } } : {}),
  };
}

export type PersistedEnvelopeInspection =
  | { ok: true; raw: string | null }
  | { ok: false; raw: string; reason: string; newerVersion?: number };

export function inspectPersistedEnvelope(raw: string | null): PersistedEnvelopeInspection {
  if (raw == null) return { ok: true, raw };
  if (raw.length > CANVAS_FILE_MAX_BYTES) {
    return { ok: false, raw, reason: '本地画布数据量超过安全上限' };
  }
  try {
    const value = JSON.parse(raw) as unknown;
    if (!isRecord(value) || !isRecord(value.state)) {
      return { ok: false, raw, reason: '本地画布结构已损坏' };
    }
    if (Number.isSafeInteger(value.version) && (value.version as number) > CANVAS_PERSIST_VERSION) {
      return { ok: false, raw, newerVersion: value.version as number, reason: '本地画布由更新版本保存' };
    }
    if (typeof value.version !== 'number' || canvasFileVersionForPersist(value.version) === undefined) {
      return { ok: false, raw, reason: '本地画布缓存已过期' };
    }
    return { ok: true, raw };
  } catch {
    return { ok: false, raw, reason: '本地画布 JSON 已损坏' };
  }
}
