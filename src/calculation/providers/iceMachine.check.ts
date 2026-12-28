// 制冰机 Provider 回归：node --import tsx src/calculation/providers/iceMachine.check.ts
import {
  DEFAULT_ICE_MACHINE_NODE_CONFIG,
  ICE_MACHINE_ID,
  ICE_MACHINE_PROCESS_ID,
  ICE_MACHINE_TARGET_TEMPERATURE_C,
  iceMachineNodePorts,
} from '../../data/iceMachineModel';
import { processById } from '../../data/processes';
import type { ExplainedPort, ProcessIdentity } from '../runtime';
import {
  iceMachineCalculationProvider,
  normalizeIceMachineProviderConfig,
} from './iceMachine';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
};
const near = (left: number, right: number) => (
  Math.abs(left - right) <= 1e-9 * Math.max(1, Math.abs(left), Math.abs(right))
);
const rateOf = (port: ExplainedPort): number => {
  const exact = port.solverCoefficient.exact;
  if (exact.kind !== 'quantity') throw new Error(`${port.portKey} 缺少精确系数`);
  return exact.value;
};

const catalogProcess = processById.get(ICE_MACHINE_PROCESS_ID);
const identity: ProcessIdentity = Object.freeze({
  processId: ICE_MACHINE_PROCESS_ID,
  kind: 'building',
  entityId: ICE_MACHINE_ID,
  entityName: catalogProcess?.entityName ?? ICE_MACHINE_ID,
  unitLabel: '台',
});

check('目录包含制冰机动态过程且归制冰机 Provider 所有',
  catalogProcess?.calculation.providerId === 'ice-machine'
  && catalogProcess.inputs.some((port) => port.materialId === 'Water')
  && catalogProcess.outputs.some((port) => port.materialId === 'Ice'));

const scenarios = iceMachineCalculationProvider.scenarios(identity, {
  iceMachine: DEFAULT_ICE_MACHINE_NODE_CONFIG,
});
const issues: string[] = [];
for (const scenario of scenarios) {
  const bundle = iceMachineCalculationProvider.evaluate({
    identity,
    config: scenario.config,
    gameDataVersion: 'U59-check',
    activeRecipeIds: [ICE_MACHINE_PROCESS_ID],
  });
  const expected = iceMachineNodePorts(scenario.config.iceMachine);
  const heat = bundle.visiblePorts.filter(port => port.materialId === 'Heat');
  const displayed = heat[0]?.playerValue.exact;
  const net = bundle.metrics['ice-machine.net-deletion']?.exact;
  if (heat.length !== 1 || heat[0].direction !== 'output' || rateOf(heat[0]) !== 16
    || heat[0].temperature || bundle.evidence.evidence(heat[0].solverCoefficient.evidenceKey).kind !== 'formula'
    || displayed?.kind !== 'quantity' || !near(displayed.value, 9.6)
    || net?.kind !== 'quantity' || net.value !== 64) issues.push(`${scenario.scenarioId}/room-heat`);
  const expectedPorts = [
    ...expected.inputs.map((port) => ({ ...port, direction: 'input' as const })),
    ...expected.outputs.map((port) => ({ ...port, direction: 'output' as const })),
  ];
  expectedPorts.forEach((row, index) => {
    const actual = bundle.visiblePorts[index];
    if (!actual) issues.push(`${scenario.scenarioId}/missing:${index}`);
    else if (actual.direction !== row.direction || actual.materialId !== row.materialId || !near(rateOf(actual), row.rate)) {
      issues.push(`${scenario.scenarioId}/${actual.direction}/${actual.materialId}/${rateOf(actual)}!=${row.direction}/${row.materialId}/${row.rate}`);
    }
  });
  const solid = bundle.visiblePorts.find((port) => (
    port.direction === 'output' && (port.materialId === 'Ice' || port.materialId === 'Snow')
  ));
  const solidTemperature = solid?.temperature?.exact;
  if (solidTemperature?.kind !== 'quantity' || solidTemperature.value !== ICE_MACHINE_TARGET_TEMPERATURE_C) {
    issues.push(`${scenario.scenarioId}/solid-temperature`);
  }
}
check('20°C 制冰、20°C 制雪与 95°C 制冰场景逐端口对拍', scenarios.length === 3 && issues.length === 0, issues);

const capabilities = iceMachineCalculationProvider.capabilities?.(identity, {
  iceMachine: DEFAULT_ICE_MACHINE_NODE_CONFIG,
}) ?? [];
check('物质目录同时暴露 Water 输入、Ice 输出与 Snow 输出',
  capabilities.length === 2
  && capabilities.some((capability) => capability.expose.some((port) => port.direction === 'input' && port.materialId === 'Water'))
  && capabilities.some((capability) => capability.expose.some((port) => port.direction === 'output' && port.materialId === 'Ice'))
  && capabilities.some((capability) => capability.expose.some((port) => port.direction === 'output' && port.materialId === 'Snow')));

const normalized = normalizeIceMachineProviderConfig({
  nodeData: { iceMachine: { inputTemperatureC: 30, outputMaterialId: 'Snow' } },
});
check('画布节点配置可直接归一化为 Provider 配置',
  normalized.iceMachine.inputTemperatureC === 30
  && normalized.iceMachine.outputMaterialId === 'Snow');

console.log(failures === 0
  ? '\n制冰机 Provider 检查通过 ✅'
  : `\n制冰机 Provider：${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
