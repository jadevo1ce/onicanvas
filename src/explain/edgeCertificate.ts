import type { Edge, Node } from '@xyflow/react';
import { flowDisplayValue, flowLabel, flowToGs, flowUnitWord } from '../data/database';
import { materialNodeDisplayName } from '../data/itemMaterialDisplay';
import { isServiceVisitProcess, processById, processScaleUnitLabel, recipeIdsOf } from '../data/processes';
import { processNodeDisplayName } from '../data/testNodes';
import { localizedSystemNodeName, type BuiltinSystemNameMode } from '../data/systemTemplates';
import { activeLocale } from '../i18n';
import type {
  AppNodeData,
  FoldNodeData,
  MaterialNodeData,
  ProcessNodeData,
} from '../types';

/** An edge in the root graph, or in the nested folded graph named by groupPath. */
export type EdgeInspectionRef = {
  edgeId: string;
  /** Ordered group node ids, from the root graph to the graph containing edgeId. */
  groupPath?: readonly string[];
};

export type EdgeSemantic =
  | 'material-flow'
  | 'hidden-conversion'
  | 'logistics'
  | 'thermal'
  | 'pending'
  | 'fold-proxy'
  | 'unknown';

export type EdgeCertificateStatus = 'resolved' | 'partial' | 'unresolved';
export type EdgeFormulaStatus = 'resolved' | 'unresolved' | 'not-applicable';

export type EdgeEvidenceSource =
  | 'graph-path'
  | 'edge-data'
  | 'source-node'
  | 'target-node'
  | 'process-state'
  | 'process-definition'
  | 'semantic-rule';

export type EdgeCertificateEvidence = {
  id: string;
  label: string;
  value: string;
  source: EdgeEvidenceSource;
};

export type EdgeFormulaOperand = {
  id: string;
  label: string;
  status: 'known' | 'unknown';
  value?: number;
  display?: string;
  provenance: string;
};

export type EdgeCertificateFormula = {
  status: EdgeFormulaStatus;
  symbolic: string;
  substitution?: string;
  result?: string;
  operands: EdgeFormulaOperand[];
};

export type EdgeCertificateEndpoint = {
  nodeId: string;
  kind: AppNodeData['kind'];
  name: string;
  materialId?: string;
  processId?: string;
  /** Stable system semantics used when an open inspector changes locale. */
  systemTemplateId?: string;
  systemNameMode?: BuiltinSystemNameMode;
};

export type EdgeCertificateValues = {
  materialId?: string;
  direction?: 'input' | 'output';
  rate?: number;
  count?: number;
  total?: number;
  ratio?: number;
  rateLabel?: string;
  totalLabel?: string;
};

/** Stable, presentation-ready data. The UI need not know React Flow edge flags. */
export type EdgeCertificate = {
  edgeId: string;
  groupPath: string[];
  semantic: EdgeSemantic;
  status: EdgeCertificateStatus;
  title: string;
  conclusion: string;
  formula: EdgeCertificateFormula | null;
  reasons: string[];
  evidence: EdgeCertificateEvidence[];
  limitations: string[];
  source: EdgeCertificateEndpoint;
  target: EdgeCertificateEndpoint;
  values: EdgeCertificateValues;
};

export type LocatedGraph = {
  nodes: readonly Node<AppNodeData>[];
  edges: readonly Edge[];
  groupPath: string[];
  groups: Array<{ nodeId: string; name: string }>;
};

export type EdgeCertificateErrorCode =
  | 'invalid-reference'
  | 'group-not-found'
  | 'group-path-not-group'
  | 'invalid-fold-subgraph'
  | 'edge-not-found'
  | 'endpoint-not-found';

export type EdgeCertificateError = {
  code: EdgeCertificateErrorCode;
  message: string;
  edgeId: string;
  groupPath: string[];
  pathIndex?: number;
  nodeId?: string;
};

export type GraphLocationResult =
  | { ok: true; location: LocatedGraph }
  | { ok: false; error: EdgeCertificateError };

export type EdgeCertificateResult =
  | { ok: true; certificate: EdgeCertificate }
  | { ok: false; error: EdgeCertificateError };

type UnknownRecord = Record<string, unknown>;

type ProcessMaterialContext = {
  processNode: Node<AppNodeData>;
  materialNode: Node<AppNodeData>;
  process: ProcessNodeData;
  material: MaterialNodeData;
  direction: 'input' | 'output';
};

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const finiteNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const nonNegativeNumber = (value: unknown): number | undefined => {
  const number = finiteNumber(value);
  return number != null && number >= 0 ? number : undefined;
};

const edgeDataOf = (edge: Edge): UnknownRecord => isRecord(edge.data) ? edge.data : {};

const enabledFlag = (data: UnknownRecord, key: string): boolean => data[key] === true;

const presentValue = (data: UnknownRecord, key: string): boolean =>
  key in data && data[key] !== undefined && data[key] !== null && data[key] !== false;

const formatNumber = (value: number): string => {
  const rounded = Math.round(value * 1e6) / 1e6;
  return Object.is(rounded, -0) ? '0' : String(rounded);
};

const pathLabel = (groupPath: readonly string[]): string =>
  groupPath.length === 0 ? '主图' : `主图 / ${groupPath.join(' / ')}`;

const errorOf = (
  code: EdgeCertificateErrorCode,
  message: string,
  edgeId: string,
  groupPath: readonly string[],
  extra: Pick<EdgeCertificateError, 'pathIndex' | 'nodeId'> = {},
): EdgeCertificateError => ({
  code,
  message,
  edgeId,
  groupPath: [...groupPath],
  ...(extra.pathIndex == null ? {} : { pathIndex: extra.pathIndex }),
  ...(extra.nodeId == null ? {} : { nodeId: extra.nodeId }),
});

/** Resolve a folded graph without mutating or flattening it. */
export function locateGraphAtPath(
  nodes: readonly Node<AppNodeData>[],
  edges: readonly Edge[],
  ref: EdgeInspectionRef,
): GraphLocationResult {
  const groupPath = [...(ref.groupPath ?? [])];
  if (!ref.edgeId || groupPath.some((id) => !id)) {
    return {
      ok: false,
      error: errorOf('invalid-reference', '边 id 和 groupPath 中的节点 id 都不能为空。', ref.edgeId, groupPath),
    };
  }

  let currentNodes = nodes;
  let currentEdges = edges;
  const groups: LocatedGraph['groups'] = [];

  for (let index = 0; index < groupPath.length; index++) {
    const groupId = groupPath[index];
    const node = currentNodes.find((candidate) => candidate.id === groupId);
    if (!node) {
      return {
        ok: false,
        error: errorOf(
          'group-not-found',
          `在第 ${index + 1} 层图中找不到折叠组「${groupId}」。`,
          ref.edgeId,
          groupPath,
          { pathIndex: index, nodeId: groupId },
        ),
      };
    }
    if (node.data.kind !== 'group') {
      return {
        ok: false,
        error: errorOf(
          'group-path-not-group',
          `节点「${groupId}」不是折叠组，不能继续定位子图。`,
          ref.edgeId,
          groupPath,
          { pathIndex: index, nodeId: groupId },
        ),
      };
    }

    const data = node.data as FoldNodeData;
    const subgraph: unknown = data.subgraph;
    if (!isRecord(subgraph) || !Array.isArray(subgraph.nodes) || !Array.isArray(subgraph.edges)) {
      return {
        ok: false,
        error: errorOf(
          'invalid-fold-subgraph',
          `折叠组「${localizedSystemNodeName(data, activeLocale()) || groupId}」没有可读取的子图。`,
          ref.edgeId,
          groupPath,
          { pathIndex: index, nodeId: groupId },
        ),
      };
    }

    groups.push({ nodeId: groupId, name: localizedSystemNodeName(data, activeLocale()) || groupId });
    currentNodes = subgraph.nodes as Node<AppNodeData>[];
    currentEdges = subgraph.edges as Edge[];
  }

  return {
    ok: true,
    location: {
      nodes: currentNodes,
      edges: currentEdges,
      groupPath,
      groups,
    },
  };
}

function processMaterialContext(
  edge: Edge,
  source: Node<AppNodeData>,
  target: Node<AppNodeData>,
): ProcessMaterialContext | null {
  if (edge.source !== source.id || edge.target !== target.id) return null;
  if (source.data.kind === 'material' && target.data.kind === 'process') {
    return {
      processNode: target,
      materialNode: source,
      process: target.data as ProcessNodeData,
      material: source.data as MaterialNodeData,
      direction: 'input',
    };
  }
  if (source.data.kind === 'process' && target.data.kind === 'material') {
    return {
      processNode: source,
      materialNode: target,
      process: source.data as ProcessNodeData,
      material: target.data as MaterialNodeData,
      direction: 'output',
    };
  }
  return null;
}

const isLogisticsEdge = (data: UnknownRecord): boolean =>
  enabledFlag(data, 'logistics')
  || presentValue(data, 'pool')
  || presentValue(data, 'pipeline')
  || presentValue(data, 'channel');

const isExplicitThermalEdge = (data: UnknownRecord): boolean =>
  enabledFlag(data, 'thermalPending') || presentValue(data, 'thermalSide') || presentValue(data, 'temperatureChange');

/** Classify by endpoint structure and explicit edge data; labels are never parsed. */
export function classifyEdgeSemantic(
  edge: Edge,
  source: Node<AppNodeData>,
  target: Node<AppNodeData>,
): EdgeSemantic {
  const data = edgeDataOf(edge);
  if (enabledFlag(data, 'fold')) return 'fold-proxy';
  if (presentValue(data, 'driver')) return 'hidden-conversion';
  if (isLogisticsEdge(data)) return 'logistics';
  if (isExplicitThermalEdge(data)) return 'thermal';
  if (enabledFlag(data, 'pending')) return 'pending';

  const context = processMaterialContext(edge, source, target);
  if (context?.material.materialId === 'Heat') return 'thermal';
  if (context) return 'material-flow';
  return 'unknown';
}

function endpointOf(node: Node<AppNodeData>): EdgeCertificateEndpoint {
  switch (node.data.kind) {
    case 'material': {
      const data = node.data as MaterialNodeData;
      return {
        nodeId: node.id,
        kind: 'material',
        name: materialNodeDisplayName(data),
        materialId: data.materialId,
      };
    }
    case 'process': {
      const data = node.data as ProcessNodeData;
      const processId = data.processId;
      const process = processById.get(processId);
      return {
        nodeId: node.id,
        kind: 'process',
        name: processNodeDisplayName(data, process) || processId,
        processId,
      };
    }
    case 'plugin': return { nodeId: node.id, kind: 'plugin', name: node.data.config.mode };
    case 'group': {
      const data = node.data as FoldNodeData;
      return {
        nodeId: node.id,
        kind: 'group',
        name: localizedSystemNodeName(data, activeLocale()) || node.id,
        ...(data.systemOrigin?.templateId ? { systemTemplateId: data.systemOrigin.templateId } : {}),
        ...(data.systemOrigin?.nameMode ? { systemNameMode: data.systemOrigin.nameMode } : {}),
      };
    }
  }
}

function baseEvidence(
  edge: Edge,
  groupPath: readonly string[],
  source: EdgeCertificateEndpoint,
  target: EdgeCertificateEndpoint,
): EdgeCertificateEvidence[] {
  return [
    { id: 'graph-path', label: '所在图', value: pathLabel(groupPath), source: 'graph-path' },
    { id: 'edge-id', label: '边 ID', value: edge.id, source: 'edge-data' },
    { id: 'source', label: '起点', value: `${source.name}（${source.kind} · ${source.nodeId}）`, source: 'source-node' },
    { id: 'target', label: '终点', value: `${target.name}（${target.kind} · ${target.nodeId}）`, source: 'target-node' },
  ];
}

function addEdgeFlagsEvidence(data: UnknownRecord, evidence: EdgeCertificateEvidence[]): void {
  const flags = [
    'pending',
    'thermalPending',
    'fold',
    'logistics',
  ].filter((key) => enabledFlag(data, key));
  if (flags.length > 0) {
    evidence.push({ id: 'edge-flags', label: '结构标记', value: flags.join(', '), source: 'edge-data' });
  }
}

function materialFlowCertificate(
  edge: Edge,
  groupPath: readonly string[],
  source: EdgeCertificateEndpoint,
  target: EdgeCertificateEndpoint,
  sourceNode: Node<AppNodeData>,
  targetNode: Node<AppNodeData>,
): EdgeCertificate {
  const context = processMaterialContext(edge, sourceNode, targetNode)!;
  const data = edgeDataOf(edge);
  const edgeRate = nonNegativeNumber(data.rate);
  const count = nonNegativeNumber(context.process.count);
  const testDriver = context.process.testDriver;
  const testPortData = isRecord(data.testPort) ? data.testPort : undefined;
  const testPortId = typeof testPortData?.id === 'string' ? testPortData.id : undefined;
  const testPort = testDriver && testPortId
    ? testDriver.ports.find((candidate) => candidate.id === testPortId)
    : undefined;
  const testPortDirectionMatches = !!testPort && testPort.direction === context.direction;
  const expectedTestRate = testPortDirectionMatches
    ? flowToGs(context.material.materialId, testPort.amount)
    : undefined;
  const testRateMatches = edgeRate != null
    && expectedTestRate != null
    && Number.isFinite(expectedTestRate)
    && expectedTestRate > 0
    && Math.abs(edgeRate - expectedTestRate) <= 1e-8 * Math.max(1, Math.abs(edgeRate), Math.abs(expectedTestRate));
  // 测试驱动的真值来自稳定 port id 对应的当前端口配置。edge.data.rate 只是
  // 可视边缓存；只有二者一致时才允许把它用于证明，避免旧边或串端口伪造结果。
  const rate = testDriver ? (testRateMatches ? expectedTestRate : undefined) : edgeRate;
  const configuredRecipeIds = recipeIdsOf(context.process);
  const identityProcess = processById.get(context.process.processId);
  // 蒸汽涡轮、温度节点等专用驱动直接用 processId + 专用配置生成端口，并不维护 recipeIds。
  // pending 已在分类阶段先行截走；因此一条真实的非 pending 过程端口可安全回退到自身过程定义。
  const inferredIdentityRecipe = !testDriver && configuredRecipeIds.length === 0 && !!identityProcess;
  const activeRecipeIds = testDriver ? [] : inferredIdentityRecipe ? [identityProcess.id] : configuredRecipeIds;
  const singleRecipe = testDriver ? true : activeRecipeIds.length === 1;
  const activeRecipe = singleRecipe ? processById.get(activeRecipeIds[0]) : undefined;
  const processDefinition = activeRecipe ?? identityProcess;
  const unitLabel = testDriver ? '份' : processDefinition?.unitLabel || '单位';
  const scaleUnitLabel = testDriver ? '份' : processScaleUnitLabel(processDefinition) || unitLabel;
  const serviceVisits = !testDriver && isServiceVisitProcess(processDefinition);
  const materialName = materialNodeDisplayName(context.material);
  const processName = processNodeDisplayName(context.process, identityProcess) || context.process.processId;
  const action = context.direction === 'input' ? '消耗' : '产出';
  // A configured fixed quantity is the actual operating scale.
  const canResolve = singleRecipe && rate != null && count != null;
  const total = canResolve ? rate * count : undefined;
  const rateDisplay = rate == null
    ? undefined
    : testDriver
      ? flowLabel(context.material.materialId, rate, ' · 每份驱动')
      : serviceVisits
      ? `${flowDisplayValue(context.material.materialId, rate)} ${flowUnitWord(context.material.materialId)}/人次`
      : flowLabel(context.material.materialId, rate, `·${unitLabel}`);
  const totalDisplay = total == null ? undefined : flowLabel(context.material.materialId, total);
  const evidence = baseEvidence(edge, groupPath, source, target);

  evidence.push(
    {
      id: 'direction',
      label: '流向语义',
      value: context.direction === 'input' ? `物质 → 驱动（${action}）` : `驱动 → 物质（${action}）`,
      source: 'semantic-rule',
    },
    {
      id: 'material',
      label: '物质',
      value: `${materialName}（${context.material.materialId}）`,
      source: context.materialNode.id === sourceNode.id ? 'source-node' : 'target-node',
    },
  );
  if (testDriver) {
    evidence.push({
      id: 'test-driver',
      label: '测试驱动',
      value: `${processName}（${testDriver.discrete ? '整数' : '连续'}）`,
      source: 'process-state',
    });
    if (testPortId) {
      evidence.push({ id: 'test-port-id', label: '端口 ID', value: testPortId, source: 'edge-data' });
    }
    if (testPort) {
      evidence.push({
        id: 'test-port-setting',
        label: '端口设置',
        value: `${testPort.direction === 'input' ? '输入' : '输出'} · ${formatNumber(testPort.amount)} ${flowUnitWord(context.material.materialId)}/周期·份驱动`,
        source: 'process-state',
      });
    }
    if (edgeRate != null) {
      evidence.push({
        id: 'edge-rate-cache',
        label: '边内速率',
        value: flowLabel(context.material.materialId, edgeRate, ' · 每份驱动'),
        source: 'edge-data',
      });
    }
  } else {
    evidence.push({
      id: 'active-recipes',
      label: inferredIdentityRecipe ? '过程定义（回退）' : '激活配方',
      value: activeRecipeIds.length === 0 ? '未激活' : activeRecipeIds.join(', '),
      source: inferredIdentityRecipe ? 'process-definition' : 'process-state',
    });
  }
  if (rate != null) {
    evidence.push({
      id: 'rate',
      label: testDriver ? '每份驱动端口量' : '单位速率',
      value: rateDisplay!,
      source: testDriver ? 'process-state' : 'edge-data',
    });
  }
  if (count != null) {
    evidence.push({
      id: 'count',
      label: serviceVisits ? '总服务量' : context.process.pinned ? '固定数量' : '当前数量',
      value: `${formatNumber(count)} ${scaleUnitLabel}`,
      source: 'process-state',
    });
  }
  if (processDefinition) {
    evidence.push({
      id: 'process-definition',
      label: '过程定义',
      value: `${processDefinition.name}（${processDefinition.id}）`,
      source: 'process-definition',
    });
  }
  if (data.undetermined === true) {
    evidence.push({ id: 'undetermined', label: '求解标记', value: 'undetermined', source: 'edge-data' });
  }

  const formula: EdgeCertificateFormula = {
    status: canResolve ? 'resolved' : 'unresolved',
    symbolic: testDriver
      ? '总流量 = 每份驱动端口量 × 驱动数量'
      : serviceVisits ? '总流量 = 每人次用量 × 总服务人次/周期' : '总流量 = 单位速率 × 数量',
    ...(rate != null && count != null
      ? { substitution: `${rateDisplay} × ${formatNumber(count)} ${scaleUnitLabel}` }
      : {}),
    ...(totalDisplay == null ? {} : { result: totalDisplay }),
    operands: [
      {
        id: 'rate',
        label: testDriver ? '每份驱动端口量' : '单位速率',
        status: rate == null ? 'unknown' : 'known',
        ...(rate == null ? {} : { value: rate, display: rateDisplay }),
        provenance: testDriver ? 'processNode.data.testDriver.ports + edge.data.testPort.id' : 'edge.data.rate',
      },
      {
        id: 'count',
        label: serviceVisits ? '总服务量' : '数量',
        status: count == null ? 'unknown' : 'known',
        ...(count == null ? {} : { value: count, display: `${formatNumber(count)} ${scaleUnitLabel}` }),
        provenance: 'processNode.data.count',
      },
    ],
  };

  const reasons = [
    `端点结构表明这是${context.direction === 'input' ? '输入' : '输出'}物质边。`,
    testDriver
      ? '端口身份读取 edge.data.testPort.id，并与 processNode.data.testDriver.ports 中的真实端口匹配。'
      : '单位速率直接读取 edge.data.rate；实际数量读取过程节点 data.count。',
  ];
  if (inferredIdentityRecipe) {
    reasons.push('该专用驱动不维护 recipeIds；边已是非待配置真实端口，因此采用 processNode.data.processId 对应的过程定义。');
  }
  const limitations = [
    '凭证不解析 edge.data.label；标签仅用于显示，不作为数值真值。',
  ];

  if (testDriver) {
    if (!testPortId) {
      reasons.push('边没有稳定的 edge.data.testPort.id。');
      limitations.push('无法确定这条边对应测试驱动中的哪一个端口。');
    } else if (!testPort) {
      reasons.push(`测试驱动配置中不存在端口「${testPortId}」。`);
      limitations.push('端口已被删除或边引用已失效，不能沿用边上的旧速率。');
    } else if (!testPortDirectionMatches) {
      reasons.push(`端口「${testPortId}」配置为${testPort.direction === 'input' ? '输入' : '输出'}，与边的实际方向冲突。`);
      limitations.push('请重新对账测试驱动端口与边方向。');
    } else if (!testRateMatches) {
      reasons.push('端口当前设置换算出的速率与 edge.data.rate 不一致。');
      limitations.push('边缓存可能陈旧；完成端口对账前不发布总流量。');
    }
  } else if (activeRecipeIds.length === 0) {
    reasons.push('过程节点尚未激活配方，因此不能证明该速率属于一个可缩放配方。');
    limitations.push('请先完成过程配置并激活配方，再计算总流量。');
  } else if (!singleRecipe) {
    reasons.push(`过程节点同时激活 ${activeRecipeIds.length} 个配方，单个 count 不能证明本边分到了多少份额。`);
    limitations.push('多配方分配需要求解器提供逐配方份额；当前节点总数量 × 本边速率会产生误导，因此未计算。');
  }
  if (rate == null && !testDriver) {
    reasons.push('edge.data.rate 缺失、为负数或不是有限数。');
    limitations.push('不能从可视标签反推单位速率。');
  }
  if (count == null) {
    reasons.push('过程节点 data.count 尚未得到有限的非负数量。');
    limitations.push('当前求解器尚未提供 count 的逐约束来源链；这里只使用节点中已写回的结果。');
  } else if (!context.process.pinned) {
    limitations.push('当前数量是节点中的求解写回值；本凭证尚不能展开它由哪些边界和约束共同推导。');
  }
  if (data.undetermined === true) {
    limitations.push('边仍带 undetermined 标记；即使存在局部操作数，也应结合当前求解状态复核。');
  }

  if (canResolve) {
    reasons.push(`${formatNumber(count)} ${scaleUnitLabel} × ${rateDisplay} = ${totalDisplay}。`);
  }

  return {
    edgeId: edge.id,
    groupPath: [...groupPath],
    semantic: 'material-flow',
    status: canResolve ? 'resolved' : 'unresolved',
    title: `${materialName} · ${context.direction === 'input' ? '输入' : '输出'}流量`,
    conclusion: canResolve
      ? `${processName} ${action} ${totalDisplay} ${materialName}。`
      : `该边表示 ${processName} ${action} ${materialName}，但当前证据不足以得到总流量。`,
    formula,
    reasons,
    evidence,
    limitations,
    source,
    target,
    values: {
      materialId: context.material.materialId,
      direction: context.direction,
      ...(rate == null ? {} : { rate, rateLabel: rateDisplay }),
      ...(count == null ? {} : { count }),
      ...(total == null ? {} : { total, totalLabel: totalDisplay }),
    },
  };
}

function foldProxyCertificate(
  edge: Edge,
  groupPath: readonly string[],
  source: EdgeCertificateEndpoint,
  target: EdgeCertificateEndpoint,
): EdgeCertificate {
  const evidence = baseEvidence(edge, groupPath, source, target);
  addEdgeFlagsEvidence(edgeDataOf(edge), evidence);
  return {
    edgeId: edge.id,
    groupPath: [...groupPath],
    semantic: 'fold-proxy',
    status: 'partial',
    title: '折叠子图代理边',
    conclusion: '这条边只表示折叠组与边界物质之间存在内部生产或消耗关系。',
    formula: null,
    reasons: [
      '边带有 fold 标记，是折叠视图生成的代理关系。',
      '代理边没有承诺某一个单位速率或总流量。',
    ],
    evidence,
    limitations: [
      '真实计算依据位于折叠组的 subgraph 内；请用 groupPath 检查对应内部边。',
      '多个内部贡献可能汇总到同一代理边，不能安全地套用 count × rate。',
    ],
    source,
    target,
    values: {},
  };
}

function hiddenConversionCertificate(
  edge: Edge,
  groupPath: readonly string[],
  source: EdgeCertificateEndpoint,
  target: EdgeCertificateEndpoint,
): EdgeCertificate {
  const data = edgeDataOf(edge);
  const driver = isRecord(data.driver) ? data.driver : {};
  const ratio = nonNegativeNumber(driver.ratio);
  const evidence = baseEvidence(edge, groupPath, source, target);
  evidence.push({ id: 'driver', label: '结构标记', value: 'edge.data.driver', source: 'edge-data' });
  if (ratio != null) {
    evidence.push({ id: 'ratio', label: '显式转化比', value: formatNumber(ratio), source: 'edge-data' });
  }
  if (typeof driver.note === 'string' && driver.note) {
    evidence.push({ id: 'driver-note', label: '模型说明', value: driver.note, source: 'edge-data' });
  }

  return {
    edgeId: edge.id,
    groupPath: [...groupPath],
    semantic: 'hidden-conversion',
    status: ratio == null ? 'unresolved' : 'partial',
    title: '隐藏转化关系',
    conclusion: ratio == null
      ? '这条边表示隐藏转化，但当前没有可验证的数值转化比。'
      : `代码声明目标量为来源量的 ${formatNumber(ratio)} 倍；当前缺少来源实际流量，不能得到目标总量。`,
    formula: {
      status: 'unresolved',
      symbolic: '目标量 = 来源量 × 转化比',
      ...(ratio == null ? {} : { substitution: `目标量 = 来源量 × ${formatNumber(ratio)}` }),
      operands: [
        { id: 'source-flow', label: '来源实际流量', status: 'unknown', provenance: 'not present on this edge' },
        {
          id: 'ratio',
          label: '转化比',
          status: ratio == null ? 'unknown' : 'known',
          ...(ratio == null ? {} : { value: ratio, display: formatNumber(ratio) }),
          provenance: 'edge.data.driver.ratio',
        },
      ],
    },
    reasons: [
      'edge.data.driver 明确将其标记为材料之间的隐藏转换。',
      '这不是一个过程节点的普通输入/输出端口，因此不使用 count × rate。',
    ],
    evidence,
    limitations: [
      '来源实际流量通常由相邻计算或求解结果决定，但当前边数据没有携带该来源值。',
      '显示标签可能含比例文本，本凭证不会解析它补足缺失数字。',
    ],
    source,
    target,
    values: { ...(ratio == null ? {} : { ratio }) },
  };
}

function logisticsCertificate(
  edge: Edge,
  groupPath: readonly string[],
  source: EdgeCertificateEndpoint,
  target: EdgeCertificateEndpoint,
): EdgeCertificate {
  const data = edgeDataOf(edge);
  const evidence = baseEvidence(edge, groupPath, source, target);
  addEdgeFlagsEvidence(data, evidence);
  const channel = typeof data.pool === 'string' ? data.pool
    : typeof data.pipeline === 'string' ? data.pipeline
      : typeof data.channel === 'string' ? data.channel
        : undefined;
  if (channel) evidence.push({ id: 'channel', label: '物流通道', value: channel, source: 'edge-data' });

  return {
    edgeId: edge.id,
    groupPath: [...groupPath],
    semantic: 'logistics',
    status: 'partial',
    title: '物流/管线关系',
    conclusion: '这条边表示跨节点的物流通道关系，本边没有足够证据给出实际输送总量。',
    formula: null,
    reasons: [
      '边带有 logistics、pool 或 pipeline 的显式结构数据。',
      '物流关系负责连接供需；实际净输送量需要通道汇总与竞争求解。',
    ],
    evidence,
    limitations: [
      '当前主模型把固定色管线主要保存在物质节点 externalPort 中，单条兼容边不一定对应独占流量。',
      '没有逐通道求解凭证时，不能把标签或某个局部 rate 当作最终输送量。',
    ],
    source,
    target,
    values: {},
  };
}

function thermalCertificate(
  edge: Edge,
  groupPath: readonly string[],
  source: EdgeCertificateEndpoint,
  target: EdgeCertificateEndpoint,
  sourceNode: Node<AppNodeData>,
  targetNode: Node<AppNodeData>,
): EdgeCertificate {
  const data = edgeDataOf(edge);
  const rate = nonNegativeNumber(data.rate);
  const pending = enabledFlag(data, 'thermalPending');
  const context = processMaterialContext(edge, sourceNode, targetNode);
  const evidence = baseEvidence(edge, groupPath, source, target);
  addEdgeFlagsEvidence(data, evidence);
  if (typeof data.thermalSide === 'string' && data.thermalSide) {
    evidence.push({ id: 'thermal-side', label: '热量方向', value: data.thermalSide, source: 'edge-data' });
  }
  if (rate != null) {
    evidence.push({
      id: 'thermal-rate',
      label: pending ? '热量系数/占位速率' : '显式热量速率',
      value: flowLabel('Heat', rate),
      source: 'edge-data',
    });
  }

  return {
    edgeId: edge.id,
    groupPath: [...groupPath],
    semantic: 'thermal',
    status: pending ? 'unresolved' : 'partial',
    title: '热量关系',
    conclusion: pending
      ? '这条热量边由温度/相变方程待求，当前边上的局部数据不能证明最终热量。'
      : '这条边属于热量账；已展示显式热量数据，但未把它冒充为通用物质流公式。',
    formula: null,
    reasons: [
      isExplicitThermalEdge(data)
        ? '边带有 thermalPending、thermalSide 或 temperatureChange 热量语义。'
        : '过程—物质端点中的物质是 Heat。',
      '热量可能由温差、比热、相变潜热和物质流量共同决定，不能一律套用普通端口公式。',
    ],
    evidence,
    limitations: [
      '当前证书没有收到热方程的结构化步骤，因此不从 label 读取求解结果。',
      context
        ? '即使过程节点存在 count，特殊温度/相变过程也可能把 count 用作物质流尺度，不能在此泛化为设备数量。'
        : '该热量边不是可识别的普通过程—物质端口。',
    ],
    source,
    target,
    values: {
      ...(context ? { materialId: context.material.materialId, direction: context.direction } : {}),
      ...(rate == null ? {} : { rate, rateLabel: flowLabel('Heat', rate) }),
    },
  };
}

function pendingCertificate(
  edge: Edge,
  groupPath: readonly string[],
  source: EdgeCertificateEndpoint,
  target: EdgeCertificateEndpoint,
): EdgeCertificate {
  const data = edgeDataOf(edge);
  const evidence = baseEvidence(edge, groupPath, source, target);
  addEdgeFlagsEvidence(data, evidence);
  return {
    edgeId: edge.id,
    groupPath: [...groupPath],
    semantic: 'pending',
    status: 'unresolved',
    title: '待配置关系',
    conclusion: '这条边保留了连接意图，但配置尚未完成，暂不参与数值求解。',
    formula: null,
    reasons: ['edge.data.pending 明确表示端口仍在等待用户选择或迁移补全。'],
    evidence,
    limitations: [
      '没有经过端口对账的有效单位速率。',
      '不得把占位标签解释为数值。',
    ],
    source,
    target,
    values: {},
  };
}

function unknownCertificate(
  edge: Edge,
  groupPath: readonly string[],
  source: EdgeCertificateEndpoint,
  target: EdgeCertificateEndpoint,
): EdgeCertificate {
  const evidence = baseEvidence(edge, groupPath, source, target);
  addEdgeFlagsEvidence(edgeDataOf(edge), evidence);
  return {
    edgeId: edge.id,
    groupPath: [...groupPath],
    semantic: 'unknown',
    status: 'unresolved',
    title: '未识别的边语义',
    conclusion: '现有端点结构和显式 edge data 不足以安全解释这条边。',
    formula: null,
    reasons: ['它不符合普通过程—物质边，也没有已知的转换、接口、物流、热量或折叠标记。'],
    evidence,
    limitations: ['需要为这种边补充结构化语义数据；显示标签不能替代模型定义。'],
    source,
    target,
    values: {},
  };
}

/** Build a certificate from current graph state only. This function has no store/UI side effects. */
export function buildEdgeCertificate(
  nodes: readonly Node<AppNodeData>[],
  edges: readonly Edge[],
  ref: EdgeInspectionRef,
): EdgeCertificateResult {
  const located = locateGraphAtPath(nodes, edges, ref);
  if (!located.ok) return located;

  const { location } = located;
  const edge = location.edges.find((candidate) => candidate.id === ref.edgeId);
  if (!edge) {
    return {
      ok: false,
      error: errorOf(
        'edge-not-found',
        `在「${pathLabel(location.groupPath)}」中找不到边「${ref.edgeId}」。`,
        ref.edgeId,
        location.groupPath,
      ),
    };
  }

  const sourceNode = location.nodes.find((node) => node.id === edge.source);
  const targetNode = location.nodes.find((node) => node.id === edge.target);
  if (!sourceNode || !targetNode) {
    const missingNodeId = sourceNode ? edge.target : edge.source;
    return {
      ok: false,
      error: errorOf(
        'endpoint-not-found',
        `边「${edge.id}」的端点「${missingNodeId}」不在当前图中。`,
        ref.edgeId,
        location.groupPath,
        { nodeId: missingNodeId },
      ),
    };
  }

  const source = endpointOf(sourceNode);
  const target = endpointOf(targetNode);
  const semantic = classifyEdgeSemantic(edge, sourceNode, targetNode);
  let certificate: EdgeCertificate;

  switch (semantic) {
    case 'material-flow':
      certificate = materialFlowCertificate(edge, location.groupPath, source, target, sourceNode, targetNode);
      break;
    case 'fold-proxy':
      certificate = foldProxyCertificate(edge, location.groupPath, source, target);
      break;
    case 'hidden-conversion':
      certificate = hiddenConversionCertificate(edge, location.groupPath, source, target);
      break;
    case 'logistics':
      certificate = logisticsCertificate(edge, location.groupPath, source, target);
      break;
    case 'thermal':
      certificate = thermalCertificate(edge, location.groupPath, source, target, sourceNode, targetNode);
      break;
    case 'pending':
      certificate = pendingCertificate(edge, location.groupPath, source, target);
      break;
    case 'unknown':
      certificate = unknownCertificate(edge, location.groupPath, source, target);
      break;
  }

  return { ok: true, certificate };
}
