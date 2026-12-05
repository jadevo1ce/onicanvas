import { isDeepStrictEqual } from 'node:util';
import { asUnit, constant, derived, fact, input, quantity, type Expression, type SourceKind } from '../../explain/core';
import { compareRational, rationalFromIntegers, rationalFromNumber } from '../../explain/core/rational';
import { CalculationSession, type CalculationEvidenceProjector } from '../runtime';
import { evaluateProcessNodeCalculations } from '../providers/registry';
import { replaySourceQuantity } from './sourceFormula';
import type { ProcessNodeData } from '../../types';
import fixture from '../../solver/fixtures/balance-breakpoint-brine-ice.canvas.json';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};
const r = (n: number, d = 1) => rationalFromIntegers(BigInt(n), BigInt(d))!;

const buildConversion = (sourceKind: SourceKind = 'game-data', adapter = false, expression?: Expression) => {
  const session = new CalculationSession('source-check');
  session.registerSource({ id: 'source-check.input', label: '原始周期用量', kind: sourceKind });
  session.registerMetric({ id: 'source-check.amount', label: '每周期用量', kind: 'fact', unitId: 'kg/cycle/process' });
  session.registerMetric({ id: 'source-check.rate', label: '每秒用量', kind: 'result', unitId: 'g/second/process' });
  session.formulas.register({
    id: 'source-check.convert', metricId: 'source-check.rate', outputUnitId: 'g/second/process',
    expression: expression ?? asUnit(input('source-check.amount'), 'g/second/process'),
  });
  const trace = session.engine.evaluateFormula('source-check.convert', {
    values: { 'source-check.amount': fact('source-check.amount', quantity(5, session.semantics.units.get('kg/cycle/process')), 'source-check.input') },
    ...(adapter ? { coverage: { mode: 'adapter' as const, level: 'full' as const } } : {}),
  });
  return { session, trace, calculated: session.fromTrace(trace) };
};

const native = buildConversion();
const exact = replaySourceQuantity(native.calculated, native.session);
check('native 源事实与声明单位 3/5 重放为 25/3，保留来源链',
  exact != null && compareRational(exact.value, r(25, 3)) === 0
    && exact.provenance.kind === 'native-formula'
    && isDeepStrictEqual(exact.provenance.sourceIds, ['source-check.input']), exact);
check('新增证明不会改写现有浮点求值或显示',
  native.calculated.exact.kind === 'quantity' && native.calculated.exact.value === 8.333333333333334);

native.session.registerMetric({ id: 'source-check.raw', label: '原始率', kind: 'fact', unitId: 'g/second/process' });
const raw = native.session.direct('source-check.raw', quantity(8.333334, native.session.semantics.units.get('g/second/process')), 'source-check.input');
const rawProof = replaySourceQuantity(raw, native.session);
check('目录直接给出的 8.333334 按原数保留，不能恢复成假想的 25/3',
  rawProof != null && compareRational(rawProof.value, rationalFromNumber(8.333334)!) === 0
    && compareRational(rawProof.value, r(25, 3)) !== 0
    && rawProof.provenance.kind === 'native-fact', rawProof);

const solverInput = buildConversion('solver');
check('公式输入即使叫 fact，只要来源是 solver 也不能证明当前物理系数',
  replaySourceQuantity(solverInput.calculated, solverInput.session) == null);
solverInput.session.registerMetric({ id: 'source-check.nested', label: '再包装后的速率', kind: 'result', unitId: 'g/second/process' });
solverInput.session.formulas.register({
  id: 'source-check.nested-formula', metricId: 'source-check.nested', expression: input('source-check.rate'),
});
const nested = solverInput.session.fromTrace(solverInput.session.engine.evaluateFormula('source-check.nested-formula', {
  values: { 'source-check.rate': derived(solverInput.trace) },
}));
check('嵌套 native trace 不能洗掉内层 solver 来源', replaySourceQuantity(nested, solverInput.session) == null);

const adapter = buildConversion('game-data', true);
check('adapter 兼容解释即使覆盖完整也不当作原生系数证明',
  replaySourceQuantity(adapter.calculated, adapter.session) == null);
const absentSources: CalculationEvidenceProjector = {
  evidence: (key) => native.session.evidence(key),
  allEvidence: () => native.session.allEvidence(),
  projectFormula: (key) => native.session.projectFormula(key),
};
check('来源表不可用时不给 formula 猜来源', replaySourceQuantity(native.calculated, absentSources) == null);

const unavailableScale = native.session.semantics.units.register({
  id: 'source-check.unavailable-scale', symbol: '未知源尺度', dimension: { mass: 1, time: -1, instance: -1 },
  scale: 0.6, exactScale: null,
});
native.session.registerMetric({ id: 'source-check.unavailable', label: '源尺度超预算', kind: 'fact', unitId: unavailableScale.id });
const unavailable = native.session.direct('source-check.unavailable', quantity(10, unavailableScale), 'source-check.input');
check('单位有理传播超预算的 null 不回退成已舍入 number 的伪证据',
  replaySourceQuantity(unavailable, native.session) == null);

const rounded = buildConversion('game-data', false, {
  kind: 'round', operand: asUnit(input('source-check.amount'), 'g/second/process'),
  rule: { mode: 'nearest', digits: 2, label: '显式取整' },
});
const roundedProof = replaySourceQuantity(rounded.calculated, rounded.session);
check('只在公式显式要求取整时重放十进制8.33；普通显示精度不改变原始25/3',
  roundedProof != null && compareRational(roundedProof.value, r(833, 100)) === 0
    && exact != null && compareRational(exact.value, r(25, 3)) === 0);
for (const [value, digits, mode, numerator, denominator] of [
  [1.25, 1, 'nearest', 13, 10],
  [-1.25, 1, 'nearest', -12, 10],
  [-1.25, 1, 'floor', -13, 10],
  [-1.25, 1, 'ceil', -12, 10],
  [12345, -2, 'nearest', 12300, 1],
] as const) {
  const sample = buildConversion('game-data', false, {
    kind: 'round', operand: constant(quantity(value, native.session.semantics.units.get('g/second/process'))),
    rule: { mode, digits, label: '显式模型取整' },
  });
  const proof = replaySourceQuantity(sample.calculated, sample.session);
  check(`${value}/${digits}/${mode}取整精确保留符号和十进制步长`,
    proof != null && compareRational(proof.value, r(numerator, denominator)) === 0);
}
for (const [value, digits] of [[1.005, 2], [1, 301]] as const) {
  const sample = buildConversion('game-data', false, {
    kind: 'round', operand: constant(quantity(value, native.session.semantics.units.get('g/second/process'))),
    rule: { mode: 'nearest', digits, label: '临界或超预算取整' },
  });
  check(`${value}/${digits}临界分歧或超预算不能伪造认证`,
    replaySourceQuantity(sample.calculated, sample.session) == null);
}
const scalar = native.session.semantics.units.get('scalar');
const manyOperands = buildConversion('game-data', false, asUnit({
  kind: 'operation', operator: 'multiply',
  operands: [input('source-check.amount'), ...Array.from({ length: 513 }, () => constant(quantity(1, scalar)))],
}, 'g/second/process'));
check('过大的可重放表达式有节点预算，失败不输出部分有理值',
  replaySourceQuantity(manyOperands.calculated, manyOperands.session) == null);

const actual: Record<string, ReturnType<typeof replaySourceQuantity>> = {};
const displayed: Record<string, number> = {};
for (const node of fixture.nodes.filter((entry) => ['mother', 'dew-dripper', 'milk-press'].includes(entry.id))) {
  for (const evaluated of evaluateProcessNodeCalculations(node.data as ProcessNodeData)) {
    for (const port of evaluated.bundle.recipes.flatMap((recipe) => recipe.ports)) {
      if (!['DewDrip', 'Milk'].includes(port.materialId)) continue;
      const key = `${node.id}/${port.direction}/${port.materialId}`;
      actual[key] = replaySourceQuantity(port.solverCoefficient, evaluated.bundle.evidence);
      if (port.solverCoefficient.exact.kind === 'quantity') displayed[key] = port.solverCoefficient.exact.value;
    }
  }
}
const matches = (key: string, numerator: number, denominator = 1) => (
  actual[key] != null && compareRational(actual[key]!.value, r(numerator, denominator)) === 0
);
check('真实直饮器、露珠藤和植物粉碎机从各自源公式保留共同数量比例',
  matches('mother/input/Milk', 25, 3) && matches('dew-dripper/output/DewDrip', 5, 6)
    && matches('milk-press/input/DewDrip', 150) && matches('milk-press/output/Milk', 1500), actual);
check('真实人工工作路径不修改现有浮点倍率结果，仅附加明确来源的证据',
  displayed['milk-press/input/DewDrip'] === 150.00000000000003
    && displayed['milk-press/output/Milk'] === 1500.0000000000002
    && actual['milk-press/input/DewDrip']?.provenance.sourceIds.includes('manual-work.source.game-data') === true);

if (failures > 0) process.exit(1);
console.log('\n原生来源公式重放检查全部通过 ✅');
