import type { ProcessNodeData } from '../../types';
import type { Process } from '../../data/processes';
import { flowLabel, nameOf } from '../../data/database';
import {
  STEAM_TURBINE,
  specificHeatCapacityOf,
  steamTurbineNodePorts,
} from '../../data/heatModel';
import {
  ExplainEngine,
  FormulaRegistry,
  SemanticRegistry,
  add,
  asUnit,
  derived,
  fact,
  input,
  multiply,
  projectCalculationDocument,
  quantity,
  subtract,
  type CalculationDocument,
} from '../core';
import { edgeDisplaySpec, registerEdgeDisplayUnit } from './edgeDisplayUnit';

export type SteamTurbineEdgeEvidence = Readonly<{
  document: CalculationDocument;
  valueLabel: string;
}>;

function near(left: number, right: number): boolean {
  const scale = Math.max(1, Math.abs(left), Math.abs(right));
  return Math.abs(left - right) <= 1e-8 * scale;
}

/** Native material/heat coefficient evidence for a steam turbine edge. */
export function buildSteamTurbineEdgeEvidence(
  process: Process,
  processData: ProcessNodeData,
  materialId: string,
  direction: 'input' | 'output',
  edgeRateGs: number,
): SteamTurbineEdgeEvidence | null {
  if (process.entityId !== STEAM_TURBINE.id) return null;
  const ports = steamTurbineNodePorts(processData.steamTurbine);
  const port = (direction === 'input' ? ports.inputs : ports.outputs)
    .find((candidate) => candidate.materialId === materialId);
  if (!port || !near(port.rate, edgeRateGs)) return null;
  const display = edgeDisplaySpec(materialId);
  if (!display) return null;

  const stats = ports.meta.turbine;
  const semantics = new SemanticRegistry();
  registerEdgeDisplayUnit(semantics, display);
  semantics.units.register({
    id: 'kg/s/building',
    symbol: 'kg/s·台',
    dimension: { mass: 1, time: -1, building: -1 },
    scale: 600,
  });
  semantics.registerSource({ id: 'source.game-data', label: '游戏数据', kind: 'game-data' });
  semantics.registerSource({ id: 'source.current-setting', label: '当前设置', kind: 'player-setting' });
  semantics.registerSource({ id: 'source.turbine-rule', label: '蒸汽涡轮热力规则', kind: 'model-rule' });
  semantics.registerMetric({ id: 'turbine.inlets', label: '开启进气口数量', unitId: 'scalar', kind: 'setting' });
  semantics.registerMetric({ id: 'turbine.flow-per-inlet', label: '每口蒸汽流量', unitId: 'kg/s/building', kind: 'fact' });
  semantics.registerMetric({ id: 'turbine.steam-flow', label: '蒸汽流量', unitId: 'kg/s/building', kind: 'derived' });
  semantics.registerMetric({ id: 'edge.output', label: `${nameOf(materialId)}${direction === 'input' ? '输入' : '产出'}量`, unitId: display.unitId, kind: 'result' });

  const formulas = new FormulaRegistry(semantics);
  const engine = new ExplainEngine(semantics, formulas);
  formulas.register({
    id: 'formula.turbine.steam-flow',
    metricId: 'turbine.steam-flow',
    expression: multiply(input('turbine.inlets'), input('turbine.flow-per-inlet')),
    ruleSourceId: 'source.turbine-rule',
  });
  const steamFlow = engine.evaluateFormula('formula.turbine.steam-flow', {
    values: {
      'turbine.inlets': fact('turbine.inlets', quantity(stats.openInlets, semantics.units.get('scalar')), 'source.current-setting'),
      'turbine.flow-per-inlet': fact('turbine.flow-per-inlet', quantity(STEAM_TURBINE.steamFlowKgSPerInlet, semantics.units.get('kg/s/building')), 'source.game-data'),
    },
  });

  if (materialId === 'Heat') {
    if (!semantics.units.has('celsius')) {
      semantics.units.register({ id: 'celsius', symbol: '°C', dimension: { temperature: 1 }, scale: 1 });
    }
    semantics.units.register({
      id: 'kDTU/kg/celsius',
      symbol: 'kDTU/(kg·°C)',
      dimension: { heat: 1, mass: -1, temperature: -1 },
      scale: 0.001,
    });
    semantics.units.register({
      id: 'kDTU/s/building',
      symbol: 'kDTU/s·台',
      dimension: { heat: 1, time: -1, building: -1 },
      scale: 0.6,
    });
    semantics.registerMetric({ id: 'turbine.steam-temperature', label: '蒸汽温度', unitId: 'celsius', kind: 'setting' });
    semantics.registerMetric({ id: 'turbine.water-temperature', label: '出水温度', unitId: 'celsius', kind: 'fact' });
    semantics.registerMetric({ id: 'turbine.temperature-drop', label: '蒸汽降温温差', unitId: 'celsius', kind: 'derived' });
    semantics.registerMetric({ id: 'turbine.shc', label: '蒸汽比热容', unitId: 'kDTU/kg/celsius', kind: 'fact' });
    semantics.registerMetric({ id: 'turbine.absorbed-heat', label: '蒸汽释放热量', unitId: 'kDTU/s/building', kind: 'derived' });
    semantics.registerMetric({ id: 'turbine.waste-fraction', label: '回热比例', unitId: 'scalar', kind: 'fact' });
    semantics.registerMetric({ id: 'turbine.self-heat', label: '建筑自身发热', unitId: 'kDTU/s/building', kind: 'fact' });
    semantics.registerMetric({ id: 'turbine.returned-heat', label: '涡轮回热', unitId: 'kDTU/s/building', kind: 'derived' });
    formulas.register({
      id: 'formula.turbine.temperature-drop',
      metricId: 'turbine.temperature-drop',
      expression: subtract(input('turbine.steam-temperature'), input('turbine.water-temperature')),
      ruleSourceId: 'source.turbine-rule',
    });
    formulas.register({
      id: 'formula.turbine.absorbed-heat',
      metricId: 'turbine.absorbed-heat',
      expression: multiply(input('turbine.steam-flow'), input('turbine.shc'), input('turbine.temperature-drop')),
      outputUnitId: 'kDTU/s/building',
      ruleSourceId: 'source.turbine-rule',
    });
    formulas.register({
      id: 'formula.turbine.returned-heat',
      metricId: 'turbine.returned-heat',
      expression: add(
        multiply(input('turbine.absorbed-heat'), input('turbine.waste-fraction')),
        input('turbine.self-heat'),
      ),
      ruleSourceId: 'source.turbine-rule',
    });
    formulas.register({
      id: 'formula.edge.output',
      metricId: 'edge.output',
      expression: asUnit(input('turbine.returned-heat'), display.unitId),
      ruleSourceId: 'source.turbine-rule',
      displayRounding: display.displayRounding,
    });
    const temperatureDrop = engine.evaluateFormula('formula.turbine.temperature-drop', {
      values: {
        'turbine.steam-temperature': fact('turbine.steam-temperature', quantity(stats.steamTempC, semantics.units.get('celsius')), 'source.current-setting'),
        'turbine.water-temperature': fact('turbine.water-temperature', quantity(STEAM_TURBINE.outputWaterTempC, semantics.units.get('celsius')), 'source.game-data'),
      },
    });
    const absorbed = engine.evaluateFormula('formula.turbine.absorbed-heat', {
      values: {
        'turbine.steam-flow': derived(steamFlow),
        'turbine.shc': fact('turbine.shc', quantity(specificHeatCapacityOf(STEAM_TURBINE.steamMaterialId), semantics.units.get('kDTU/kg/celsius')), 'source.game-data'),
        'turbine.temperature-drop': derived(temperatureDrop),
      },
    });
    const returned = engine.evaluateFormula('formula.turbine.returned-heat', {
      values: {
        'turbine.absorbed-heat': derived(absorbed),
        'turbine.waste-fraction': fact('turbine.waste-fraction', quantity(STEAM_TURBINE.wasteHeatFraction, semantics.units.get('scalar')), 'source.turbine-rule'),
        'turbine.self-heat': fact('turbine.self-heat', quantity(STEAM_TURBINE.selfHeatKDTUPerS, semantics.units.get('kDTU/s/building')), 'source.game-data'),
      },
    });
    const output = engine.evaluateFormula('formula.edge.output', {
      values: { 'turbine.returned-heat': derived(returned) },
    });
    if (output.result.kind !== 'quantity' || !near(output.result.value, display.exactValue(edgeRateGs))) return null;
    return Object.freeze({
      document: projectCalculationDocument(output, engine),
      valueLabel: flowLabel(materialId, edgeRateGs, '·台'),
    });
  }

  formulas.register({
    id: 'formula.edge.output',
    metricId: 'edge.output',
    expression: asUnit(input('turbine.steam-flow'), display.unitId),
    ruleSourceId: 'source.turbine-rule',
    displayRounding: display.displayRounding,
  });
  const output = engine.evaluateFormula('formula.edge.output', {
    values: { 'turbine.steam-flow': derived(steamFlow) },
  });
  if (output.result.kind !== 'quantity' || !near(output.result.value, display.exactValue(edgeRateGs))) return null;
  return Object.freeze({
    document: projectCalculationDocument(output, engine),
    valueLabel: flowLabel(materialId, edgeRateGs, '·台'),
  });
}
