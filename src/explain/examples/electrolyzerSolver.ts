import { solveFlowGraph, type ComputationGraph as Graph, type ComponentResult as SolveResult } from 'rattle-flow-engine';
import {
  ExplainEngine,
  FormulaRegistry,
  SemanticRegistry,
  SolverModelRegistry,
  add,
  buildSolverEvidenceDocument,
  constant,
  fact,
  input,
  multiply,
  quantity,
  solverEvidenceToMarkdown,
  unknownValue,
  type SolverEvidenceDocument,
} from '../core';

export type ElectrolyzerSolverExample = Readonly<{
  solveResult: SolveResult;
  document: SolverEvidenceDocument;
  markdown: string;
}>;

function createEnvironment() {
  const semantics = new SemanticRegistry();
  semantics.registerSource({ id: 'source.game-data', label: '游戏数据', kind: 'game-data' });
  semantics.registerSource({ id: 'source.current-setting', label: '当前设置', kind: 'player-setting' });
  semantics.registerSource({ id: 'source.linear-solver', label: '线性求解器', kind: 'solver' });
  semantics.registerSource({ id: 'source.material-balance', label: '物质平衡规则', kind: 'model-rule' });
  semantics.registerMetric({ id: 'electrolyzer.oxygen-rate', label: '每台电解器产氧量', unitId: 'kg/cycle/building', kind: 'fact' });
  semantics.registerMetric({ id: 'electrolyzer.count', label: '电解器运行规模', unitId: 'building', kind: 'result' });
  semantics.registerMetric({ id: 'oxygen.demand', label: '氧气需求', unitId: 'kg/cycle', kind: 'constraint' });
  semantics.registerMetric({ id: 'electrolyzer.capacity', label: '电解器建造上限', unitId: 'building', kind: 'setting' });
  const formulas = new FormulaRegistry(semantics);
  const engine = new ExplainEngine(semantics, formulas);
  return { semantics, engine, solverModels: new SolverModelRegistry(engine) };
}

const oxygenRate = 888;
const waterRate = -1000;
const hydrogenRate = 112;

// This example solves for a continuous operating scale. Construction
// counts are displayed separately from the machine's utilization.
function solve(graph: Graph): SolveResult {
  const reply = solveFlowGraph({ version: 1, graph, maxSearchNodes: 512, exactVerification: false });
  if (reply.state !== 'result' || reply.unavailable.size) throw new Error('Electrolyzer solver unavailable');
  return reply.result;
}

function baseGraph(): Graph {
  return {
    drivers: [{
      id: 'electrolyzer',
      capCount: 2,
      recipes: [{ id: 'electrolysis', rates: { Oxygen: oxygenRate, Water: waterRate, Hydrogen: hydrogenRate } }],
    }],
    boundaries: [
      { material: 'Oxygen', fixedValue: -1000 },
      { material: 'Water' },
      { material: 'Hydrogen' },
    ],
  };
}

export function createElectrolyzerSolverExample(): ElectrolyzerSolverExample {
  const { semantics, engine, solverModels } = createEnvironment();
  solverModels.register({
    id: 'solver.electrolyzer.minimum-scale',
    targetMetricId: 'electrolyzer.count',
    constraints: [
      {
        id: 'constraint.oxygen-demand',
        label: '氧气产出满足需求',
        left: multiply(input('electrolyzer.oxygen-rate'), input('electrolyzer.count')),
        relation: 'greater-or-equal',
        right: input('oxygen.demand'),
        role: 'boundary',
        sourceId: 'source.material-balance',
      },
      {
        id: 'constraint.electrolyzer-capacity',
        label: '运行规模不超过建造上限',
        left: input('electrolyzer.count'),
        relation: 'less-or-equal',
        right: input('electrolyzer.capacity'),
        role: 'capacity',
        sourceId: 'source.current-setting',
      },
    ],
    objective: {
      id: 'objective.minimum-buildings',
      label: '满足需求所需的最小运行规模',
      sense: 'minimize',
      expression: input('electrolyzer.count'),
      sourceId: 'source.linear-solver',
    },
    priorities: [{ id: 'priority.oxygen-source', label: '氧气来源优先级', sourceId: 'source.current-setting' }],
  });

  const solveResult = solve(baseGraph());
  const scale = solveResult.scales.find((item) => item.driver === 'electrolyzer')?.value;
  if (solveResult.status !== 'determined' || scale == null) throw new Error('Electrolyzer example did not produce a determined scale');
  const values = {
    'electrolyzer.oxygen-rate': fact('electrolyzer.oxygen-rate', quantity(oxygenRate, semantics.units.get('kg/cycle/building')), 'source.game-data'),
    'electrolyzer.count': fact('electrolyzer.count', quantity(scale, semantics.units.get('building')), 'source.linear-solver'),
    'oxygen.demand': fact('oxygen.demand', quantity(1000, semantics.units.get('kg/cycle')), 'source.current-setting'),
    'electrolyzer.capacity': fact('electrolyzer.capacity', quantity(2, semantics.units.get('building')), 'source.current-setting'),
  } as const;
  const document = buildSolverEvidenceDocument({
    modelId: 'solver.electrolyzer.minimum-scale',
    status: 'determined',
    result: values['electrolyzer.count'].value,
    resultSourceId: 'source.linear-solver',
    values,
    priorities: [{ id: 'priority.oxygen-source', level: 5 }],
    coverage: { level: 'full', mode: 'native' },
  }, engine, solverModels);
  return Object.freeze({ solveResult, document, markdown: solverEvidenceToMarkdown(document) });
}

export function createElectrolyzerConflictExample(): ElectrolyzerSolverExample {
  const { semantics, engine, solverModels } = createEnvironment();
  solverModels.register({
    id: 'solver.electrolyzer.exact-conflict',
    targetMetricId: 'electrolyzer.count',
    constraints: [
      {
        id: 'constraint.exact-oxygen-output',
        label: '氧气产出固定为目标值',
        left: multiply(input('electrolyzer.oxygen-rate'), input('electrolyzer.count')),
        relation: 'equal',
        right: input('oxygen.demand'),
        role: 'fixed',
        sourceId: 'source.material-balance',
      },
      {
        id: 'constraint.fixed-building-count',
        label: '电解器数量固定为两台',
        left: input('electrolyzer.count'),
        relation: 'equal',
        right: constant(quantity(2, semantics.units.get('building'))),
        role: 'fixed',
        sourceId: 'source.current-setting',
      },
    ],
  });
  const graph = baseGraph();
  graph.drivers[0].fixedCount = 2;
  // The example fixes the exact delivery. An unbounded surplus outlet
  // would allow both buildings to run and export the remaining oxygen.
  graph.boundaries[0].surplusPolicy = 'all';
  const solveResult = solve(graph);
  if (solveResult.status !== 'conflict') throw new Error('Electrolyzer conflict example did not produce a conflict');
  const values = {
    'electrolyzer.oxygen-rate': fact('electrolyzer.oxygen-rate', quantity(oxygenRate, semantics.units.get('kg/cycle/building')), 'source.game-data'),
    'electrolyzer.count': fact('electrolyzer.count', quantity(2, semantics.units.get('building')), 'source.current-setting'),
    'oxygen.demand': fact('oxygen.demand', quantity(1000, semantics.units.get('kg/cycle')), 'source.current-setting'),
  } as const;
  const document = buildSolverEvidenceDocument({
    modelId: 'solver.electrolyzer.exact-conflict',
    status: 'conflict',
    result: unknownValue('building', '固定约束互不相容'),
    resultSourceId: 'source.linear-solver',
    values,
    conflictConstraintIds: ['constraint.exact-oxygen-output', 'constraint.fixed-building-count'],
    coverage: { level: 'full', mode: 'native' },
  }, engine, solverModels);
  return Object.freeze({ solveResult, document, markdown: solverEvidenceToMarkdown(document) });
}

export function createElectrolyzerUnderdeterminedExample(): ElectrolyzerSolverExample {
  const { semantics, engine, solverModels } = createEnvironment();
  semantics.registerMetric({ id: 'electrolyzer.primary-output', label: '一号电解器产氧量', unitId: 'kg/cycle', kind: 'result' });
  semantics.registerMetric({ id: 'electrolyzer.secondary-output', label: '二号电解器产氧量', unitId: 'kg/cycle', kind: 'result' });
  solverModels.register({
    id: 'solver.electrolyzer.free-split',
    targetMetricId: 'electrolyzer.primary-output',
    constraints: [
      {
        id: 'constraint.combined-oxygen-output',
        label: '两台电解器合计满足氧气需求',
        left: add(input('electrolyzer.primary-output'), input('electrolyzer.secondary-output')),
        relation: 'equal',
        right: input('oxygen.demand'),
        role: 'balance',
        sourceId: 'source.material-balance',
      },
      {
        id: 'constraint.primary-non-negative',
        label: '一号电解器产出不小于零',
        left: input('electrolyzer.primary-output'),
        relation: 'greater-or-equal',
        right: constant(quantity(0, semantics.units.get('kg/cycle'))),
        role: 'boundary',
        sourceId: 'source.material-balance',
      },
      {
        id: 'constraint.secondary-non-negative',
        label: '二号电解器产出不小于零',
        left: input('electrolyzer.secondary-output'),
        relation: 'greater-or-equal',
        right: constant(quantity(0, semantics.units.get('kg/cycle'))),
        role: 'boundary',
        sourceId: 'source.material-balance',
      },
    ],
  });

  const solveResult = solve({
    drivers: [
      { id: 'primary-electrolyzer', recipes: [{ id: 'primary-electrolysis', rates: { Oxygen: oxygenRate } }] },
      { id: 'secondary-electrolyzer', recipes: [{ id: 'secondary-electrolysis', rates: { Oxygen: oxygenRate } }] },
    ],
    boundaries: [{ material: 'Oxygen', fixedValue: -oxygenRate, surplusPolicy: 'all' }],
  });
  const primary = solveResult.edges.find((edge) => edge.driver === 'primary-electrolyzer' && edge.material === 'Oxygen');
  if (solveResult.status !== 'underdetermined' || !primary?.range || !Number.isFinite(primary.range.max)) {
    throw new Error('Electrolyzer split example did not produce a finite underdetermined range');
  }
  const values = {
    'electrolyzer.primary-output': fact(
      'electrolyzer.primary-output',
      unknownValue('kg/cycle', '两台等效产者的分配尚未确定'),
      'source.linear-solver',
    ),
    'electrolyzer.secondary-output': fact(
      'electrolyzer.secondary-output',
      unknownValue('kg/cycle', '两台等效产者的分配尚未确定'),
      'source.linear-solver',
    ),
    'oxygen.demand': fact(
      'oxygen.demand',
      quantity(oxygenRate, semantics.units.get('kg/cycle')),
      'source.current-setting',
    ),
  } as const;
  const document = buildSolverEvidenceDocument({
    modelId: 'solver.electrolyzer.free-split',
    status: 'underdetermined',
    result: values['electrolyzer.primary-output'].value,
    resultSourceId: 'source.linear-solver',
    values,
    range: {
      min: quantity(primary.range.min, semantics.units.get('kg/cycle')),
      max: quantity(primary.range.max, semantics.units.get('kg/cycle')),
    },
    coverage: { level: 'full', mode: 'native' },
  }, engine, solverModels);
  return Object.freeze({ solveResult, document, markdown: solverEvidenceToMarkdown(document) });
}
