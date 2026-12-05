import type { Edge } from '@xyflow/react';
import type { AppNode } from '../../store';
import type { AppNodeData, MaterialNodeData, ProcessNodeData } from '../../types';
import { flowLabel, flowToGs, flowUnitOf, flowUnitWord, iconUrl } from '../../data/database';
import { materialNodeDisplayName } from '../../data/itemMaterialDisplay';
import { processById } from '../../data/processes';
import { processNodeDisplayName } from '../../data/testNodes';
import { localizedSystemNodeName } from '../../data/systemTemplates';
import { activeLocale } from '../../i18n';
import { DEFAULT_CRITTER_CONFIG } from '../../data/critterModel';
import {
  ExplainEngine,
  FormulaRegistry,
  SemanticRegistry,
  calculationDocumentToMarkdown,
  buildEdgeCoverageReport,
  divide,
  fact,
  input,
  mergeTraceCoverage,
  nearest,
  projectCalculationDocument,
  quantity,
  type CalculationDocument,
  type EdgeCoverageReport,
  type TraceCoverage,
} from '../core';
import { buildCritterMeatEdgeEvidence } from './critterMeatEdge';
import { buildCritterFoodEdgeEvidence } from './critterFoodEdge';
import { buildGeneratorTuneEdgeEvidence } from './generatorTuneEdge';
import { buildManualWorkEdgeEvidence } from './manualWorkEdge';
import { buildStationCraftEdgeEvidence } from './stationCraftEdge';
import { buildSteamTurbineEdgeEvidence } from './steamTurbineEdge';

export type CanvasEdgeEndpoint = Readonly<{
  id: string;
  name: string;
  icon: string;
  kind: AppNodeData['kind'] | 'unknown';
}>;

export type CanvasEdgePresentation = Readonly<{
  source: CanvasEdgeEndpoint;
  target: CanvasEdgeEndpoint;
  routeLabel: string;
  relationLabel: '产出' | '输入' | '转换' | '关系';
  materialId?: string;
  materialName?: string;
}>;

export type CanvasEdgeExplanation = Readonly<{
  edgeId: string;
  presentation: CanvasEdgePresentation;
  title: string;
  valueLabel: string;
  coverage: TraceCoverage;
  evidenceKind: 'formula' | 'adapter' | 'none';
  document?: CalculationDocument;
  missingMetricLabels: readonly string[];
  facts: readonly Readonly<{ label: string; value: string }>[];
  markdown?: string;
}>;

function endpointOf(node: AppNode | undefined, fallbackId: string): CanvasEdgeEndpoint {
  if (!node) return Object.freeze({ id: fallbackId, name: '未知节点', icon: '/oni-icons/ui/tool/box.png', kind: 'unknown' });
  if (node.data.kind === 'material') {
    const data = node.data as MaterialNodeData;
    return Object.freeze({
      id: node.id,
      name: materialNodeDisplayName(data),
      icon: data.testMaterial ? '/oni-icons/ui/tool/box.png' : iconUrl(data.materialId),
      kind: 'material',
    });
  }
  if (node.data.kind === 'process') {
    const data = node.data as ProcessNodeData;
    const process = processById.get(data.processId);
    return Object.freeze({
      id: node.id,
      name: processNodeDisplayName(data, process),
      icon: data.testDriver
        ? '/oni-icons/ui/tool/box.png'
        : process?.iconSrc ?? `/oni-icons/${process?.entityId ?? 'ui/tool/box'}.png`,
      kind: 'process',
    });
  }
  if (node.data.kind === 'group') {
    return Object.freeze({
      id: node.id,
      name: localizedSystemNodeName(node.data, activeLocale()),
      icon: '/oni-icons/ui/tool/box.png',
      kind: 'group',
    });
  }
  return Object.freeze({ id: node.id, name: '未知节点', icon: '/oni-icons/ui/tool/box.png', kind: 'unknown' });
}

export function describeCanvasEdge(nodes: readonly AppNode[], edge: Edge): CanvasEdgePresentation {
  const sourceNode = nodes.find((node) => node.id === edge.source);
  const targetNode = nodes.find((node) => node.id === edge.target);
  const source = endpointOf(sourceNode, edge.source);
  const target = endpointOf(targetNode, edge.target);
  const sourceMaterial = sourceNode?.data.kind === 'material' ? (sourceNode.data as MaterialNodeData).materialId : undefined;
  const targetMaterial = targetNode?.data.kind === 'material' ? (targetNode.data as MaterialNodeData).materialId : undefined;
  const materialData = sourceNode?.data.kind === 'material'
    ? sourceNode.data as MaterialNodeData
    : targetNode?.data.kind === 'material' ? targetNode.data as MaterialNodeData : undefined;
  const materialId = sourceMaterial ?? targetMaterial;
  const relationLabel = source.kind === 'process' && target.kind === 'material' ? '产出'
    : source.kind === 'material' && target.kind === 'process' ? '输入'
      : source.kind === 'material' && target.kind === 'material' ? '转换'
        : '关系';
  return Object.freeze({
    source,
    target,
    routeLabel: `${source.name} → ${target.name}`,
    relationLabel,
    ...(materialId ? { materialId, materialName: materialData ? materialNodeDisplayName(materialData) : materialId } : {}),
  });
}

function parseDisplayedValue(label: string): { value: number; unitSymbol: string } | null {
  const match = /^\s*([+-]?\d+(?:\.\d+)?)\s*(.*)$/.exec(label);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  return { value, unitSymbol: match[2].trim() };
}

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-8 * scale;
}

/** Native evidence for a user-authored test-driver port coefficient. */
function buildTestDriverEdgeEvidence(
  processData: ProcessNodeData,
  materialData: MaterialNodeData,
  edge: Edge,
  direction: 'input' | 'output',
  edgeRate: number,
): Readonly<{ document: CalculationDocument; valueLabel: string }> | null {
  const config = processData.testDriver;
  const rawTestPort = (edge.data as { testPort?: unknown } | undefined)?.testPort;
  const portId = rawTestPort && typeof rawTestPort === 'object'
    ? (rawTestPort as { id?: unknown }).id
    : undefined;
  if (!config || typeof portId !== 'string') return null;
  const port = config.ports.find((candidate) => candidate.id === portId);
  if (!port || port.direction !== direction) return null;

  const expectedRate = flowToGs(materialData.materialId, port.amount);
  if (!(expectedRate > 0) || !Number.isFinite(expectedRate) || !near(expectedRate, edgeRate)) return null;

  const materialName = materialNodeDisplayName(materialData);
  const directionWord = direction === 'input' ? '输入' : '输出';
  const unitId = 'test-driver/port-amount';
  const semantics = new SemanticRegistry();
  semantics.units.register({
    id: unitId,
    symbol: `${flowUnitWord(materialData.materialId)}/周期·份驱动`,
    dimension: {},
    scale: 1,
  });
  semantics.registerSource({ id: 'source.test-port-setting', label: '测试驱动端口设置', kind: 'player-setting' });
  semantics.registerSource({ id: 'source.test-port-rule', label: '测试端口映射规则', kind: 'model-rule' });
  semantics.registerMetric({
    id: 'test-port.amount',
    label: `${materialName}${directionWord}端口数量`,
    unitId,
    kind: 'setting',
  });
  semantics.registerMetric({
    id: 'test-port.coefficient',
    label: `${materialName}${directionWord}量`,
    unitId,
    kind: 'result',
  });
  const formulas = new FormulaRegistry(semantics);
  const engine = new ExplainEngine(semantics, formulas);
  formulas.register({
    id: 'formula.test-port.coefficient',
    metricId: 'test-port.coefficient',
    expression: input('test-port.amount'),
    ruleSourceId: 'source.test-port-rule',
  });
  const trace = engine.evaluateFormula('formula.test-port.coefficient', {
    values: {
      'test-port.amount': fact(
        'test-port.amount',
        quantity(port.amount, semantics.units.get(unitId)),
        'source.test-port-setting',
      ),
    },
  });
  if (trace.result.kind !== 'quantity' || !near(trace.result.value, port.amount)) return null;
  return Object.freeze({
    document: projectCalculationDocument(trace, engine),
    valueLabel: flowLabel(materialData.materialId, expectedRate, ' · 每份驱动'),
  });
}

function withEdgeRatio(
  evidence: Readonly<{ document: CalculationDocument; valueLabel: string }>,
  edge: Edge,
  processNodeId: string,
  direction: 'input' | 'output',
  graphEdges: readonly Edge[],
  currentLabel: string,
): Readonly<{ document: CalculationDocument; valueLabel: string }> {
  const parsed = parseDisplayedValue(currentLabel);
  if (!parsed || parsed.unitSymbol) return evidence;
  const sideRates = graphEdges.flatMap((candidate) => {
    const connected = direction === 'input'
      ? candidate.target === processNodeId
      : candidate.source === processNodeId;
    const data = candidate.data as { rate?: number; pending?: boolean; thermalPending?: boolean; fold?: boolean } | undefined;
    return connected
      && !data?.pending
      && !data?.thermalPending
      && !data?.fold
      && typeof data?.rate === 'number'
      && Number.isFinite(data.rate)
      && data.rate >= 0
      ? [data.rate]
      : [];
  });
  const selectedRate = (edge.data as { rate?: number } | undefined)?.rate;
  const totalRate = sideRates.reduce((sum, rate) => sum + rate, 0);
  if (typeof selectedRate !== 'number' || !(totalRate > 0)) return evidence;
  const exactRatio = selectedRate / totalRate;
  const shownRatio = Math.round(exactRatio * 100) / 100;
  if (Math.abs(shownRatio - parsed.value) > 1e-9) return evidence;

  const semantics = new SemanticRegistry();
  semantics.units.register({ id: 'port-rate', symbol: 'g/s·台', dimension: { mass: 1, time: -1, building: -1 }, scale: 1 });
  semantics.registerSource({ id: 'source.current-model', label: '当前计算模型', kind: 'model-processing' });
  semantics.registerSource({ id: 'source.edge-label-rule', label: '同侧端口归一规则', kind: 'model-rule' });
  semantics.registerMetric({ id: 'edge.port-rate', label: '当前端口系数', unitId: 'port-rate', kind: 'fact' });
  semantics.registerMetric({ id: 'edge.side-total', label: `全部${direction === 'input' ? '输入' : '输出'}端口系数合计`, unitId: 'port-rate', kind: 'fact' });
  semantics.registerMetric({ id: 'edge.ratio', label: '边标签占比', unitId: 'scalar', kind: 'result' });
  const formulas = new FormulaRegistry(semantics);
  const engine = new ExplainEngine(semantics, formulas);
  formulas.register({
    id: 'formula.edge.ratio',
    metricId: 'edge.ratio',
    expression: divide(input('edge.port-rate'), input('edge.side-total')),
    ruleSourceId: 'source.edge-label-rule',
    displayRounding: nearest(2, '边标签保留两位小数'),
  });
  const trace = engine.evaluateFormula('formula.edge.ratio', {
    values: {
      'edge.port-rate': fact('edge.port-rate', quantity(selectedRate, semantics.units.get('port-rate')), 'source.current-model'),
      'edge.side-total': fact('edge.side-total', quantity(totalRate, semantics.units.get('port-rate')), 'source.current-model'),
    },
  });
  const ratioDocument = projectCalculationDocument(trace, engine);
  return Object.freeze({
    valueLabel: currentLabel,
    document: Object.freeze({
      ...ratioDocument,
      steps: Object.freeze([...evidence.document.steps, ...ratioDocument.steps]),
      facts: Object.freeze([...evidence.document.facts, ...ratioDocument.facts]),
      coverage: mergeTraceCoverage([evidence.document.coverage, ratioDocument.coverage]),
    }),
  });
}

function buildAdapterDocument(metricLabel: string, value: number, unitSymbol: string): CalculationDocument {
  const semantics = new SemanticRegistry();
  semantics.units.register({ id: 'edge/display-unit', symbol: unitSymbol, dimension: {}, scale: 1 });
  semantics.registerSource({ id: 'source.current-model', label: '当前计算模型', kind: 'model-processing' });
  semantics.registerSource({ id: 'source.edge-adapter', label: '现有边数据适配', kind: 'model-processing' });
  semantics.registerMetric({ id: 'adapter.port-value', label: '模型端口数值', unitId: 'edge/display-unit', kind: 'fact' });
  semantics.registerMetric({ id: 'adapter.edge-value', label: metricLabel, unitId: 'edge/display-unit', kind: 'result' });
  semantics.registerMetric({ id: 'adapter.derivation', label: '端口数值的上游推导', unitId: 'edge/display-unit', kind: 'derived' });
  const formulas = new FormulaRegistry(semantics);
  const engine = new ExplainEngine(semantics, formulas);
  formulas.register({
    id: 'formula.adapter.edge-value',
    metricId: 'adapter.edge-value',
    expression: input('adapter.port-value'),
    ruleSourceId: 'source.edge-adapter',
  });
  const trace = engine.evaluateFormula('formula.adapter.edge-value', {
    values: {
      'adapter.port-value': fact(
        'adapter.port-value',
        quantity(value, semantics.units.get('edge/display-unit')),
        'source.current-model',
      ),
    },
    coverage: { level: 'partial', mode: 'adapter', missingMetricIds: ['adapter.derivation'] },
  });
  return projectCalculationDocument(trace, engine);
}

function missingExplanation(
  edge: Edge,
  presentation: CanvasEdgePresentation,
  reason: string,
  valueLabel: string,
): CanvasEdgeExplanation {
  return Object.freeze({
    edgeId: edge.id,
    presentation,
    title: `${presentation.materialName ?? presentation.relationLabel}${presentation.relationLabel === '关系' ? '' : presentation.relationLabel}`,
    valueLabel,
    coverage: Object.freeze({ level: 'missing', mode: 'adapter' }),
    evidenceKind: 'none',
    missingMetricLabels: Object.freeze([reason]),
    facts: Object.freeze([
      Object.freeze({ label: '连接', value: presentation.routeLabel }),
      Object.freeze({ label: '当前标签', value: valueLabel || '无独立数值' }),
      Object.freeze({ label: '关系类型', value: presentation.relationLabel }),
    ]),
  });
}

export function explainCanvasEdge(nodes: readonly AppNode[], edge: Edge, graphEdges: readonly Edge[] = [edge]): CanvasEdgeExplanation {
  const presentation = describeCanvasEdge(nodes, edge);
  const data = edge.data as {
    label?: string;
    rate?: number;
    pending?: boolean;
    thermalPending?: boolean;
    fold?: boolean;
    driver?: unknown;
    undetermined?: boolean;
    generatorTuneMaintenance?: boolean;
  } | undefined;
  const currentLabel = data?.label?.trim() ?? '';
  if (data?.pending) return missingExplanation(edge, presentation, '过程尚未配置', currentLabel);
  if (data?.thermalPending) return missingExplanation(edge, presentation, '热量数值尚未确定', currentLabel);
  if (data?.fold) return missingExplanation(edge, presentation, '折叠边界尚未映射到内部证据', currentLabel);

  const sourceNode = nodes.find((node) => node.id === edge.source);
  const targetNode = nodes.find((node) => node.id === edge.target);
  const processNode = sourceNode?.data.kind === 'process'
    ? sourceNode
    : targetNode?.data.kind === 'process' ? targetNode : undefined;
  const materialNode = sourceNode?.data.kind === 'material'
    ? sourceNode
    : targetNode?.data.kind === 'material' ? targetNode : undefined;
  const direction = processNode === sourceNode ? 'output' as const : 'input' as const;
  if (processNode && presentation.materialId && typeof data?.rate === 'number') {
    const processData = processNode.data as ProcessNodeData;
    const process = processById.get(processData.processId);
    const materialData = materialNode?.data.kind === 'material'
      ? materialNode.data as MaterialNodeData
      : undefined;
    const testDriverEvidence = materialData
      ? buildTestDriverEdgeEvidence(processData, materialData, edge, direction, data.rate)
      : null;
    const processEvidence = process
      ? (
        data.generatorTuneMaintenance
          ? buildGeneratorTuneEdgeEvidence(process, processData, presentation.materialId, direction, data.rate)
          : null
      )
        ?? buildStationCraftEdgeEvidence(process, processData, presentation.materialId, direction, data.rate)
        ?? buildManualWorkEdgeEvidence(process, processData, presentation.materialId, direction, data.rate)
        ?? buildSteamTurbineEdgeEvidence(process, processData, presentation.materialId, direction, data.rate)
        ?? (process.kind === 'critter' ? buildCritterMeatEdgeEvidence(
        process.entityId,
        processData.critter ?? DEFAULT_CRITTER_CONFIG,
        presentation.materialId,
        data.rate,
      ) : null)
        ?? (process.kind === 'critter' ? buildCritterFoodEdgeEvidence(
          process,
          processData.critter ?? DEFAULT_CRITTER_CONFIG,
          presentation.materialId,
          data.rate,
        ) : null)
      : null;
    const rawNativeEvidence = testDriverEvidence ?? processEvidence;
    const nativeEvidence = rawNativeEvidence
      ? withEdgeRatio(rawNativeEvidence, edge, processNode.id, direction, graphEdges, currentLabel)
      : null;
    if (nativeEvidence) {
      const document = nativeEvidence.document;
      return Object.freeze({
        edgeId: edge.id,
        presentation,
        title: document.title,
        valueLabel: nativeEvidence.valueLabel,
        coverage: document.coverage,
        evidenceKind: 'formula',
        document,
        missingMetricLabels: Object.freeze([]),
        facts: Object.freeze([
          Object.freeze({ label: '连接', value: presentation.routeLabel }),
          Object.freeze({ label: '当前标签', value: nativeEvidence.valueLabel }),
        ]),
        markdown: calculationDocumentToMarkdown(document),
      });
    }
  }

  let parsed = currentLabel ? parseDisplayedValue(currentLabel) : null;
  if (!parsed && typeof data?.rate === 'number' && presentation.materialId && presentation.relationLabel !== '转换') {
    // Standard building edges omit the neutral 1:1 ratio from the canvas.
    const endpointProcess = processNode ? processById.get((processNode.data as ProcessNodeData).processId) : undefined;
    if (endpointProcess?.kind === 'building' && !currentLabel) parsed = { value: 1, unitSymbol: '' };
  }
  if (!parsed) {
    const reason = data?.undetermined ? '边数值尚未唯一确定'
      : data?.driver ? '转换驱动尚未迁移到公式证据'
        : '该边尚未建立可执行公式';
    return missingExplanation(edge, presentation, reason, currentLabel);
  }

  const metricLabel = `${presentation.materialName ?? '边'}${presentation.relationLabel}值`;
  const document = buildAdapterDocument(metricLabel, parsed.value, parsed.unitSymbol);
  const valueLabel = currentLabel || `${parsed.value}${parsed.unitSymbol ? ` ${parsed.unitSymbol}` : '（边上省略）'}`;
  return Object.freeze({
    edgeId: edge.id,
    presentation,
    title: metricLabel,
    valueLabel,
    coverage: document.coverage,
    evidenceKind: 'adapter',
    document,
    missingMetricLabels: Object.freeze(['端口数值的上游推导']),
    facts: Object.freeze([
      Object.freeze({ label: '连接', value: presentation.routeLabel }),
      Object.freeze({ label: '当前标签', value: valueLabel }),
      Object.freeze({ label: '内部单位类型', value: presentation.materialId ? flowUnitOf(presentation.materialId) : '未登记' }),
    ]),
    markdown: calculationDocumentToMarkdown(document),
  });
}

/** Produces the audit catalog from the live graph rather than a hand-maintained edge list. */
export function buildCanvasEdgeCoverageReport(nodes: readonly AppNode[], edges: readonly Edge[]): EdgeCoverageReport {
  const explanations = edges.map((edge) => explainCanvasEdge(nodes, edge, edges));
  return buildEdgeCoverageReport(explanations.map((explanation) => ({
    edgeId: explanation.edgeId,
    routeLabel: explanation.presentation.routeLabel,
    metricId: explanation.document?.metricId ?? `canvas-edge:${explanation.edgeId}`,
    metricLabel: explanation.title,
    ...(explanation.document
      ? { evidence: { kind: 'formula' as const, document: explanation.document } }
      : { reason: explanation.missingMetricLabels.join('、') || '尚未建立计算证据' }),
  })), {
    resolveMetricLabel: (metricId) => metricId === 'adapter.derivation' ? '端口数值的上游推导' : undefined,
  });
}
