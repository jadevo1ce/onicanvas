// 玩家边单位投影回归：node --import tsx src/calculation/providers/playerFlow.check.ts
import { flowDisplayValue } from '../../data/database';
import { quantity } from '../../explain/core';
import { CalculationSession } from '../runtime';
import {
  playerFlowUnitId,
  projectPlayerFlowValue,
  solverFlowUnitId,
} from './playerFlow';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

const samples = Object.freeze([
  Object.freeze({ materialId: 'Oxygen', rate: 888, unit: 'kg/周期·台' }),
  Object.freeze({ materialId: 'SquirrelEgg', rate: 0.31666666666666665, unit: '个/周期·只' }),
  Object.freeze({ materialId: 'Food', rate: 191.66666666666666, unit: 'kcal/周期·台' }),
  Object.freeze({ materialId: 'Power', rate: 1200, unit: 'kJ/周期·台' }),
  Object.freeze({ materialId: 'Heat', rate: 4.064, unit: 'MDTU/周期·台' }),
  Object.freeze({ materialId: 'BasicFabricPlant', rate: 0.1, unit: '% 生长度/周期·株' }),
]);

for (const [index, sample] of samples.entries()) {
  const session = new CalculationSession(`player-flow-check-${index}`);
  const sourceId = `source.${index}`;
  const solverKey = `solver.${index}`;
  const playerKey = `player.${index}`;
  const unitLabel = sample.materialId === 'SquirrelEgg' ? '只'
    : sample.materialId === 'BasicFabricPlant' ? '株'
      : '台';
  session.registerSource({ id: sourceId, label: '游戏数据', kind: 'game-data' });
  session.registerMetric({ id: solverKey, label: '原始求解系数', unitId: solverFlowUnitId(sample.materialId), kind: 'fact' });
  const solver = session.direct(
    solverKey,
    quantity(sample.rate, session.semantics.units.get(solverFlowUnitId(sample.materialId))),
    sourceId,
  );
  const player = projectPlayerFlowValue({
    session,
    key: playerKey,
    label: '玩家边数值',
    materialId: sample.materialId,
    unitLabel,
    solverCoefficient: solver,
  });
  const evidence = session.evidence(player.evidenceKey);
  const displayed = player.display.kind === 'quantity' ? player.display.value : Number.NaN;
  check(`${sample.materialId} 从求解系数投影为玩家显示值`,
    evidence.kind === 'formula'
    && player.exact.kind === 'quantity'
    && player.exact.unit.id === playerFlowUnitId(sample.materialId, unitLabel)
    && player.exact.unit.symbol === sample.unit
    && displayed === flowDisplayValue(sample.materialId, sample.rate),
    { exact: player.exact, display: player.display, expected: flowDisplayValue(sample.materialId, sample.rate) });
  const document = session.projectFormula(player.evidenceKey);
  check(`${sample.materialId} 单位投影链保留游戏原始事实`,
    document?.facts.some((item) => item.sourceLabel === '游戏数据') === true,
    document?.facts);
}

const debtSession = new CalculationSession('player-flow-debt-check');
const debt = debtSession.unexplained({
  key: 'solver.debt',
  exact: quantity(7.777, debtSession.semantics.units.get('g/second/process')),
  reasonCode: 'domain-formula-missing',
  reasonLabel: '领域公式尚未迁移',
  owner: 'calculation-provider/test',
  expiresAtPhase: 'P6',
});
const projectedDebt = projectPlayerFlowValue({
  session: debtSession,
  key: 'player.debt',
  label: '玩家值',
  materialId: 'Oxygen',
  unitLabel: '台',
  solverCoefficient: debt,
});
const projectedDebtEvidence = debtSession.evidence(projectedDebt.evidenceKey);
check('单位投影不会把 unexplained 伪装成公式',
  projectedDebtEvidence.kind === 'unexplained'
  && projectedDebtEvidence.reasonCode === 'domain-formula-missing'
  && projectedDebt.display.kind === 'quantity'
  && projectedDebt.display.value === flowDisplayValue('Oxygen', 7.777),
  projectedDebtEvidence);

if (failures > 0) process.exit(1);
console.log('\n玩家边单位投影检查全部通过 ✅');
