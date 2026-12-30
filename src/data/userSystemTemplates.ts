import type { Edge, Node, XYPosition } from '@xyflow/react';
import type { AppNodeData, FoldNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import { processById } from './processes';
import { displayedMaterialTemperature } from '../utils/temperatureSource';
import { localizedBuiltinSystemName, type SystemPublicPort } from './systemTemplates';
import { isTestMaterialId, testMaterialIdForNode } from './testNodes';
import { normalizeTemperatureVariableName, validTemperatureVariableRef } from '../temperatureVariables';
import { supportsFoldSystemInterfaceDirection } from '../foldSystemInterfaces';
import { rocketGraphProblem } from '../persistence/rocketSchema.mjs';

export type SystemGraph = {
  nodes: Node<AppNodeData>[];
  edges: Edge[];
};

export type UserSystemPublicPort = SystemPublicPort & {
  /** 保存快照中的边界物质节点 id；实例化时会被重新分配。 */
  boundaryNodeId: string;
};

export type UserSystemTemplate = {
  schemaVersion: 1;
  id: string;
  name: string;
  iconUrl: string;
  createdAt: number;
  groupId: string;
  /** 黑盒配方清单：只描述折叠卡片当前真正公开的物质端口。 */
  publicPorts: UserSystemPublicPort[];
  graph: SystemGraph;
};

export const USER_SYSTEM_SCHEMA_VERSION = 1 as const;
export const FALLBACK_SYSTEM_ICON = '/oni-icons/ui/tool/box.png';

type RuntimeNodeFields = {
  autoPlacement?: unknown;
  measured?: unknown;
  resizing?: boolean;
  width?: number;
  height?: number;
  initialWidth?: number;
  initialHeight?: number;
};

const cloneJSON = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function cleanEdge(edge: Edge): Edge {
  const { selected: _selected, ...rest } = edge as Edge & { selected?: boolean };
  const cleaned = cloneJSON(rest);
  if (cleaned.data) {
    // A copied inlet keeps its setting, but flow and solved temperature belong to the old instance.
    delete cleaned.data.streamFlowGs;
    delete cleaned.data.inletSolvedC;
    const inlet = cleaned.data.inletTemperature as MaterialNodeData['temperature'];
    if (inlet?.mode === 'variable' || inlet?.mode === 'solve') delete inlet.valueC;
  }
  return { ...cleaned, selected: false };
}

/** Remove React Flow runtime measurements from a reusable graph snapshot. */
export function cleanSystemNode(node: Node<AppNodeData>): Node<AppNodeData> {
  const {
    autoPlacement: _autoPlacement,
    selected: _selected,
    dragging: _dragging,
    measured: _measured,
    resizing: _resizing,
    width: _width,
    height: _height,
    initialWidth: _initialWidth,
    initialHeight: _initialHeight,
    ...rest
  } = node as Node<AppNodeData> & RuntimeNodeFields;

  if (node.data.kind !== 'group') {
    return { ...cloneJSON(rest), selected: false, dragging: false } as Node<AppNodeData>;
  }
  const data = node.data as FoldNodeData;
  return {
    ...cloneJSON(rest),
    selected: false,
    dragging: false,
    data: {
      ...cloneJSON(data),
      subgraph: {
        ...cloneJSON(data.subgraph),
        nodes: data.subgraph.nodes.map((child) => cleanSystemNode(child)),
        edges: data.subgraph.edges.map(cleanEdge),
      },
    } as FoldNodeData,
  } as Node<AppNodeData>;
}

function contentHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function revisionTemperature(data: MaterialNodeData['temperature']): MaterialNodeData['temperature'] {
  if (!data) return undefined;
  const {
    editedAt: _editedAt,
    variableId: _variableId,
    valueC: solvedOrConfiguredValue,
    ...rest
  } = cloneJSON(data);
  return {
    ...rest,
    ...(data.mode === 'fixed' && solvedOrConfiguredValue != null
      ? { valueC: solvedOrConfiguredValue }
      : {}),
    ...(data.mode === 'variable' && data.variableName
      ? { variableName: normalizeTemperatureVariableName(data.variableName) }
      : {}),
  };
}

function revisionNodeData(data: AppNodeData): AppNodeData {
  if (data.kind === 'material') {
    const next = cloneJSON(data) as MaterialNodeData & Record<string, unknown>;
    delete next.actualScale;
    delete next.solvedAmount;
    delete next.solvedValue;
    if (next.externalPort?.mode === 'pin') {
      // The pin amount belongs to the shared root material's current operating
      // condition. It is mirrored into the fold boundary, but is not a change
      // to the reusable system itself.
      next.externalPort = { mode: 'pin' } as MaterialNodeData['externalPort'];
    }
    next.temperature = revisionTemperature(next.temperature);
    return next;
  }
  if (data.kind === 'process') {
    const next = cloneJSON(data) as ProcessNodeData & Record<string, unknown>;
    delete next.actualScale;
    delete next.solvedAmount;
    delete next.solvedValue;
    if (!data.pinned) {
      delete next.count;
      delete next.pinned;
    }
    if (next.temperatureChange) {
      const config = { ...next.temperatureChange };
      delete config.fromTempEditedAt;
      delete config.toTempEditedAt;
      if (config.fromCMode === 'fromHeat') delete config.fromC;
      if (config.toCMode === 'fromHeat') delete config.toC;
      next.temperatureChange = config;
    }
    if (next.transition) {
      const config = { ...next.transition };
      delete config.fromTempEditedAt;
      delete config.phaseTempEditedAt;
      if (config.fromCMode === 'fromHeat') delete config.fromC;
      if (config.phaseCMode === 'fromHeat') delete config.phaseC;
      next.transition = config;
    }
    return next;
  }
  const group = cloneJSON(data) as FoldNodeData;
  const { systemOrigin: _systemOrigin, ...rest } = group;
  // Bindings are view adapter metadata. Their topology, direction and layout are
  // already represented below; adding stable port IDs must not modify old baselines.
  const { ports: _ports, ...subgraph } = rest.subgraph;
  return {
    ...rest,
    subgraph: {
      ...subgraph,
      nodes: rest.subgraph.nodes.map(revisionNode),
      edges: rest.subgraph.edges.map(revisionEdge),
    },
  } as FoldNodeData;
}

function revisionNode(node: Node<AppNodeData>): Node<AppNodeData> {
  const cleaned = cleanSystemNode(node);
  return { ...cleaned, data: revisionNodeData(cleaned.data) };
}

function revisionEdge(edge: Edge): Edge {
  const cleaned = cleanEdge(edge) as Edge & Record<string, unknown>;
  delete cleaned.label;
  delete cleaned.markerStart;
  delete cleaned.markerEnd;
  delete cleaned.animated;
  const data = cloneJSON(cleaned.data ?? {}) as Record<string, unknown>;
  // These values are all rebuilt by solve/display projection. Structural and
  // user-authored edge semantics (priority, driver, testPort, pending, fold)
  // deliberately remain in the fingerprint.
  for (const key of [
    'actualRate',
    'actualScale',
    'calculationEvidence',
    'continuous',
    'label',
    'rate',
    'range',
    'solvedAmount',
    'solvedValue',
    'thermalPending',
    'thermalSide',
    'undetermined',
    'value',
  ]) delete data[key];
  const inlet = data.inletTemperature as MaterialNodeData['temperature'];
  if (inlet?.mode === 'fixed' || inlet?.mode === 'solve' || validTemperatureVariableRef(inlet)) {
    data.inletTemperature = revisionTemperature(inlet);
  }
  if (Object.keys(data).length > 0) cleaned.data = data;
  else delete cleaned.data;
  return cleaned;
}

/** 比较内置系统是否被用户修改；只纳入拓扑与语义配置，忽略求解/展示回填。 */
export function foldSystemContentRevision(data: FoldNodeData): string {
  const { systemOrigin: _systemOrigin, ...content } = data;
  const canonicalName = data.systemOrigin?.source === 'builtin'
    ? localizedBuiltinSystemName(
      data.name,
      data.systemOrigin.templateId,
      'zh-CN',
      data.systemOrigin.nameMode,
    )
    : data.name;
  const cleaned = revisionNode({
    id: 'fold-revision',
    type: 'foldnode',
    position: { x: 0, y: 0 },
    data: { ...content, name: canonicalName } as FoldNodeData,
  });
  // A deliberate rename is itself a modification, even when the user happens
  // to type the same characters as one of the catalog defaults.
  const customNameMarker = data.systemOrigin?.nameMode === 'custom' ? '\0custom-system-name' : '';
  return contentHash(`${JSON.stringify(cleaned.data)}${customNameMarker}`);
}

export function withBuiltinSystemOrigin(data: FoldNodeData, templateId: string): FoldNodeData {
  const { systemOrigin: _systemOrigin, foldNameMode: _foldNameMode, ...content } = data;
  const cleanData = content as FoldNodeData;
  const defaultOrigin = {
    source: 'builtin' as const,
    templateId,
    baselineRevision: '',
    nameMode: 'default' as const,
  };
  const baselineRevision = foldSystemContentRevision({
    ...cleanData,
    systemOrigin: defaultOrigin,
  });
  return {
    ...cleanData,
    systemOrigin: {
      ...defaultOrigin,
      baselineRevision,
    },
  };
}

function representativeIcon(nodes: readonly Node<AppNodeData>[]): string | undefined {
  for (const node of nodes) {
    if (node.data.kind === 'process') {
      const process = processById.get((node.data as ProcessNodeData).processId);
      if (process && process.unitLabel !== '') {
        return process.iconSrc ?? `/oni-icons/${process.entityId}.png`;
      }
    }
    if (node.data.kind === 'group') {
      const nested = representativeIcon((node.data as FoldNodeData).subgraph.nodes);
      if (nested) return nested;
    }
  }
  return undefined;
}

/**
 * 从折叠视觉边生成黑盒端口清单。boundaryNodeIds 中还可能包含当前隐藏的
 * 潜在端口；没有 group↔material 公开边的节点不能进入系统配方搜索。
 */
export function publicPortsOfSystemGraph(graph: SystemGraph, groupId: string): UserSystemPublicPort[] {
  const group = graph.nodes.find((node) => node.id === groupId && node.data.kind === 'group');
  if (!group || group.data.kind !== 'group') return [];
  const subgraph = (group.data as FoldNodeData).subgraph;
  const boundaryIds = new Set(subgraph.boundaryNodeIds);
  const materialById = new Map(
    graph.nodes
      .filter((node) => boundaryIds.has(node.id) && node.data.kind === 'material')
      .map((node) => [node.id, node.data as MaterialNodeData] as const),
  );
  const childMaterialById = new Map(
    subgraph.nodes
      .filter((node) => boundaryIds.has(node.id) && node.data.kind === 'material')
      .map((node) => [node.id, node.data as MaterialNodeData] as const),
  );
  const ports: UserSystemPublicPort[] = [];
  const seen = new Set<string>();
  const addPort = (boundaryNodeId: string, direction: UserSystemPublicPort['direction']) => {
    const materialData = materialById.get(boundaryNodeId);
    const key = `${boundaryNodeId}|${direction}`;
    if (!materialData || seen.has(key)) return;
    seen.add(key);
    const temperatureC = displayedMaterialTemperature(
      subgraph.nodes,
      subgraph.edges,
      boundaryNodeId,
      materialData.materialId,
    );
    ports.push({
      boundaryNodeId,
      materialId: materialData.materialId,
      ...(materialData.itemMaterial ? { itemMaterial: materialData.itemMaterial } : {}),
      direction,
      ...(temperatureC == null ? {} : { temperatureC }),
    });
  };

  // 新快照以子图中的显式方向为稳定 API；旧模板没有该字段时再兼容读取视觉边。
  for (const boundaryNodeId of boundaryIds) {
    const direction = childMaterialById.get(boundaryNodeId)?.foldPortDirection;
    if (direction) addPort(boundaryNodeId, direction);
  }
  for (const edge of graph.edges) {
    if (!(edge.data as { fold?: boolean } | undefined)?.fold) continue;
    let boundaryNodeId: string | undefined;
    let direction: UserSystemPublicPort['direction'] | undefined;
    if (edge.source === groupId && boundaryIds.has(edge.target)) {
      boundaryNodeId = edge.target;
      direction = 'output';
    } else if (edge.target === groupId && boundaryIds.has(edge.source)) {
      boundaryNodeId = edge.source;
      direction = 'input';
    }
    if (!boundaryNodeId || !direction) continue;
    addPort(boundaryNodeId, direction);
  }
  return ports;
}

/**
 * Capture one root-level fold card plus its public material ports. External
 * processes and their real edges are deliberately excluded from the template.
 */
export function snapshotUserSystem(
  graph: SystemGraph,
  groupId: string,
  metadata: Pick<UserSystemTemplate, 'id' | 'name' | 'createdAt'>,
): UserSystemTemplate | undefined {
  const sourceGroup = graph.nodes.find((node) => node.id === groupId && node.data.kind === 'group');
  if (!sourceGroup || sourceGroup.data.kind !== 'group') return undefined;
  const sourceData = sourceGroup.data as FoldNodeData;
  const boundaryIds = new Set(sourceData.subgraph.boundaryNodeIds);
  const boundaryNodes = graph.nodes.filter((node) => boundaryIds.has(node.id) && node.data.kind === 'material');
  if (boundaryNodes.length !== boundaryIds.size) return undefined;
  const sourcePorts = publicPortsOfSystemGraph(graph, groupId);
  const frozenDirectionByBoundary = new Map<string, 'input' | 'output'>();
  for (const port of sourcePorts) {
    const previous = frozenDirectionByBoundary.get(port.boundaryNodeId);
    if (previous && previous !== port.direction) return undefined;
    if (!supportsFoldSystemInterfaceDirection(sourceData.subgraph, port.boundaryNodeId, port.direction)) {
      return undefined;
    }
    frozenDirectionByBoundary.set(port.boundaryNodeId, port.direction);
  }

  const rootBoundaryById = new Map(boundaryNodes.map((node) => [node.id, node]));
  const cleanedGroup = cleanSystemNode(sourceGroup);
  const cleanedData = cleanedGroup.data as FoldNodeData;
  const { systemOrigin: _systemOrigin, ...userSystemData } = cleanedData;
  // The root material node is the source of truth for public-port configuration;
  // its child copy keeps the preview position and this card's private interface direction.
  const syncedChildren = cleanedData.subgraph.nodes.map((child) => {
    const rootBoundary = rootBoundaryById.get(child.id);
    if (!rootBoundary || child.data.kind !== 'material') return child;
    const childData = child.data as MaterialNodeData;
    const { foldPortDirection: _rootDirection, ...rootData } = cloneJSON(rootBoundary.data as MaterialNodeData);
    const frozenDirection = frozenDirectionByBoundary.get(child.id) ?? childData.foldPortDirection;
    return {
      ...child,
      data: frozenDirection
        ? { ...rootData, foldPortDirection: frozenDirection }
        : rootData,
    };
  });
  const group: Node<AppNodeData> = {
    ...cleanedGroup,
    data: {
      ...userSystemData,
      name: metadata.name,
      foldNameMode: 'custom',
      subgraph: { ...cleanedData.subgraph, nodes: syncedChildren },
    } as FoldNodeData,
  };
  const nodes = [group, ...boundaryNodes.map(cleanSystemNode)];
  const rootIds = new Set(nodes.map((node) => node.id));
  const edges = graph.edges
    .filter((edge) => (
      !!(edge.data as { fold?: boolean } | undefined)?.fold
      && rootIds.has(edge.source)
      && rootIds.has(edge.target)
      && (edge.source === groupId || edge.target === groupId)
    ))
    .map(cleanEdge);

  // Validate rocket configurations and ordinary shared travel resources.
  if (rocketGraphProblem(nodes, edges)) return undefined;

  return {
    schemaVersion: USER_SYSTEM_SCHEMA_VERSION,
    ...metadata,
    iconUrl: representativeIcon(sourceData.subgraph.nodes) ?? FALLBACK_SYSTEM_ICON,
    groupId,
    publicPorts: sourcePorts,
    graph: { nodes, edges },
  };
}

function nodePrefix(node: Node<AppNodeData>): string {
  if (node.data.kind === 'material') return 'mat';
  if (node.data.kind === 'process') return 'proc';
  return 'grp';
}

export type UserSystemInstantiationOptions = Readonly<{
  freshTemperatureVariableId: () => string;
  unavailableTemperatureVariableNames?: readonly string[];
}>;

function uniqueTemperatureVariableName(baseName: string, unavailableNames: Set<string>): string {
  const base = normalizeTemperatureVariableName(baseName) || 'x';
  if (!unavailableNames.has(base)) {
    unavailableNames.add(base);
    return base;
  }
  for (let index = 2; index < 10000; index++) {
    const suffix = ` (${index})`;
    const headLength = Math.max(1, 12 - Array.from(suffix).length);
    const candidate = normalizeTemperatureVariableName(
      `${Array.from(base).slice(0, headLength).join('')}${suffix}`,
    );
    if (unavailableNames.has(candidate)) continue;
    unavailableNames.add(candidate);
    return candidate;
  }
  throw new Error('无法为系统温度变量生成唯一名称');
}

/** Clone a saved system at a new anchor and replace every graph identity. */
export function instantiateUserSystem(
  template: UserSystemTemplate,
  position: XYPosition,
  freshId: (prefix: string) => string,
  options: UserSystemInstantiationOptions,
): (SystemGraph & { groupId: string }) | undefined {
  if (rocketGraphProblem(template.graph.nodes, template.graph.edges)) return undefined;
  const sourceGroup = template.graph.nodes.find((node) => node.id === template.groupId && node.data.kind === 'group');
  if (!sourceGroup) return undefined;
  const offset = {
    x: position.x - sourceGroup.position.x,
    y: position.y - sourceGroup.position.y,
  };

  const sourceNodeById = new Map<string, Node<AppNodeData>>();
  const collectNodes = (nodes: readonly Node<AppNodeData>[]) => {
    for (const node of nodes) {
      if (!sourceNodeById.has(node.id)) sourceNodeById.set(node.id, node);
      if (node.data.kind === 'group') collectNodes((node.data as FoldNodeData).subgraph.nodes);
    }
  };
  collectNodes(template.graph.nodes);
  const nodeIds = new Map<string, string>();
  for (const [oldId, node] of sourceNodeById) nodeIds.set(oldId, freshId(nodePrefix(node)));

  const rocketInstanceIds = new Map<string, string>();
  const rocketModuleIds = new Map<string, string>();
  for (const node of sourceNodeById.values()) {
    if (node.data.kind !== 'process' || !node.data.rocket) continue;
    const config = node.data.rocket;
    rocketInstanceIds.set(config.instanceId, freshId('rocket'));
    for (const module of config.modules) {
      rocketModuleIds.set(`${config.instanceId}/${module.instanceId}`, freshId('rocketmodule'));
    }
  }

  // Variable identity is graph data rather than a React Flow node id. Keep
  // every relationship inside one instance, but never let two placements (or
  // the source canvas) accidentally share the same unknown temperature.
  const unavailableVariableNames = new Set(
    (options.unavailableTemperatureVariableNames ?? []).map(normalizeTemperatureVariableName),
  );
  const freshVariable = (name: string) => ({
    id: options.freshTemperatureVariableId(),
    name: uniqueTemperatureVariableName(name, unavailableVariableNames),
  });
  const temperatureVariables = new Map<string, ReturnType<typeof freshVariable>>();
  const inletVariablesByName = new Map<string, ReturnType<typeof freshVariable>>();
  for (const node of sourceNodeById.values()) {
    if (node.data.kind !== 'material') continue;
    const temperature = (node.data as MaterialNodeData).temperature;
    if (!validTemperatureVariableRef(temperature) || temperatureVariables.has(temperature.variableId)) continue;
    const variable = freshVariable(temperature.variableName);
    temperatureVariables.set(temperature.variableId, variable);
    inletVariablesByName.set(normalizeTemperatureVariableName(temperature.variableName), variable);
  }

  // Test-node identities live inside node/edge data rather than React Flow's
  // top-level id fields. Every placed system must receive an independent set,
  // just like its nodes and edges, otherwise expanded instances can cross-edit.
  const testPortIds = new Map<string, string>();
  const rememberTestPort = (oldId: string) => {
    if (!testPortIds.has(oldId)) testPortIds.set(oldId, freshId('testport'));
  };
  for (const node of sourceNodeById.values()) {
    if (node.data.kind === 'process') {
      for (const port of (node.data as ProcessNodeData).testDriver?.ports ?? []) rememberTestPort(port.id);
    } else if (node.data.kind === 'material') {
      const createdForPortId = (node.data as MaterialNodeData).testMaterial?.createdForPortId;
      if (createdForPortId) rememberTestPort(createdForPortId);
    }
  }
  const testMaterialIds = new Map<string, string>();
  for (const [oldNodeId, node] of sourceNodeById) {
    if (node.data.kind !== 'material') continue;
    const data = node.data as MaterialNodeData;
    if (!data.testMaterial || !isTestMaterialId(data.materialId) || testMaterialIds.has(data.materialId)) continue;
    const newNodeId = nodeIds.get(oldNodeId);
    if (newNodeId) testMaterialIds.set(data.materialId, testMaterialIdForNode(newNodeId));
  }

  const remapEdge = (edge: Edge): Edge => {
    const source = nodeIds.get(edge.source);
    const target = nodeIds.get(edge.target);
    if (!source || !target) throw new Error('自定义系统包含无效连线端点');
    const isFold = !!(edge.data as { fold?: boolean } | undefined)?.fold;
    let id = freshId('e');
    if (isFold) {
      const sourceKind = sourceNodeById.get(edge.source)?.data.kind;
      const targetKind = sourceNodeById.get(edge.target)?.data.kind;
      if (sourceKind === 'group') id = `fold:${source}:${target}:out`;
      else if (targetKind === 'group') id = `fold:${target}:${source}:in`;
    }
    const cloned = cleanEdge(edge);
    const inlet = cloned.data?.inletTemperature as MaterialNodeData['temperature'];
    if (cloned.data && validTemperatureVariableRef(inlet)) {
      // Equation identity is the normalized name, even for older references with distinct IDs.
      const name = normalizeTemperatureVariableName(inlet.variableName);
      const variable = inletVariablesByName.get(name) ?? freshVariable(name);
      inletVariablesByName.set(name, variable);
      cloned.data.inletTemperature = { ...inlet, variableId: variable.id, variableName: variable.name };
    }
    const evidence = cloned.data?.calculationEvidence;
    if (evidence && typeof evidence === 'object') {
      const ref = evidence as { nodeId?: string; groupPath?: string[] };
      cloned.data = {
        ...cloned.data,
        calculationEvidence: {
          ...ref,
          ...(ref.nodeId ? { nodeId: nodeIds.get(ref.nodeId) ?? ref.nodeId } : {}),
          ...(ref.groupPath ? { groupPath: ref.groupPath.map((oldId) => nodeIds.get(oldId) ?? oldId) } : {}),
        },
      };
    }
    const oldTestPortId = (cloned.data as { testPort?: { id?: unknown } } | undefined)?.testPort?.id;
    const newTestPortId = typeof oldTestPortId === 'string' ? testPortIds.get(oldTestPortId) : undefined;
    return {
      ...cloned,
      id,
      source,
      target,
      selected: false,
      ...(newTestPortId ? {
        data: {
          ...(cloned.data as object),
          testPort: {
            ...((cloned.data as { testPort?: object } | undefined)?.testPort ?? {}),
            id: newTestPortId,
          },
        },
      } : {}),
    };
  };

  const remapNodeData = (data: AppNodeData): AppNodeData => {
    if (data.kind === 'process' && data.ignoredPorts) {
      data = { ...data, ignoredPorts: data.ignoredPorts.map(({ materialNodeId, ...port }) => ({
        ...port,
        ...(materialNodeId && nodeIds.has(materialNodeId) ? { materialNodeId: nodeIds.get(materialNodeId)! } : {}),
      })) };
    }
    if (data.kind === 'process' && data.rocket) {
      const config = data.rocket;
      return {
        ...data,
        rocket: {
          ...config,
          instanceId: rocketInstanceIds.get(config.instanceId)!,
          modules: config.modules.map((module) => ({
            ...module,
            instanceId: rocketModuleIds.get(`${config.instanceId}/${module.instanceId}`)!,
          })),
        },
      };
    }
    if (data.kind === 'process' && data.testDriver) {
      return {
        ...data,
        testDriver: {
          ...data.testDriver,
          ports: data.testDriver.ports.map((port) => ({
            ...port,
            id: testPortIds.get(port.id) ?? port.id,
          })),
        },
      };
    }
    if (data.kind === 'material') {
      let materialData = data as MaterialNodeData;
      if (materialData.testMaterial) {
        const createdForPortId = materialData.testMaterial.createdForPortId;
        materialData = {
          ...materialData,
          materialId: testMaterialIds.get(materialData.materialId) ?? materialData.materialId,
          testMaterial: {
            ...materialData.testMaterial,
            ...(createdForPortId
              ? { createdForPortId: testPortIds.get(createdForPortId) ?? createdForPortId }
              : {}),
          },
        };
      }
      if (validTemperatureVariableRef(materialData.temperature)) {
        const variable = temperatureVariables.get(materialData.temperature.variableId);
        if (variable) {
          const { valueC: _staleSolvedValue, ...temperature } = materialData.temperature;
          materialData = {
            ...materialData,
            temperature: {
              ...temperature,
              variableId: variable.id,
              variableName: variable.name,
            },
          };
        }
      }
      return materialData;
    }
    return data;
  };

  const remapNode = (node: Node<AppNodeData>, root = false): Node<AppNodeData> => {
    const id = nodeIds.get(node.id);
    if (!id) throw new Error('自定义系统包含无效节点');
    const base: Node<AppNodeData> = {
      ...cleanSystemNode(node),
      id,
      position: { x: node.position.x + offset.x, y: node.position.y + offset.y },
      selected: root && node.id === template.groupId,
      dragging: false,
    };
    if (node.data.kind !== 'group') return { ...base, data: remapNodeData(base.data) };
    const data = node.data as FoldNodeData;
    return {
      ...base,
      data: {
        ...cloneJSON(data),
        name: root && node.id === template.groupId ? template.name : data.name,
        ...(root && node.id === template.groupId ? { foldNameMode: 'custom' as const } : {}),
        subgraph: {
          ...cloneJSON(data.subgraph),
          nodes: data.subgraph.nodes.map((child) => remapNode(child)),
          edges: data.subgraph.edges.map(remapEdge),
          boundaryNodeIds: data.subgraph.boundaryNodeIds.map((oldId) => nodeIds.get(oldId)).filter((id): id is string => !!id),
          ports: data.subgraph.ports?.map((port) => ({
            ...port,
            id: `port:${id}:${nodeIds.get(port.materialNodeId)}`,
            materialNodeId: nodeIds.get(port.materialNodeId)!,
            position: { x: port.position.x + offset.x, y: port.position.y + offset.y },
          })),
        },
      } as FoldNodeData,
    };
  };

  const groupId = nodeIds.get(template.groupId);
  if (!groupId) return undefined;
  return {
    nodes: template.graph.nodes.map((node) => remapNode(node, true)),
    edges: template.graph.edges.map(remapEdge),
    groupId,
  };
}

export function isUserSystemTemplateCandidate(value: unknown): value is UserSystemTemplate {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<UserSystemTemplate>;
  return (candidate.schemaVersion === USER_SYSTEM_SCHEMA_VERSION || [2, 3, 4, 5, 6, 7].includes((candidate as { schemaVersion?: number }).schemaVersion ?? 0))
    && typeof candidate.id === 'string'
    && typeof candidate.name === 'string'
    && typeof candidate.iconUrl === 'string'
    && typeof candidate.createdAt === 'number'
    && typeof candidate.groupId === 'string'
    && !!candidate.graph
    && Array.isArray(candidate.graph.nodes)
    && Array.isArray(candidate.graph.edges);
}
