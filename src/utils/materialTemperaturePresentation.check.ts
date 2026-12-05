// 物质温度 UI presentation/context 纯函数回归：
// pnpm exec tsx src/utils/materialTemperaturePresentation.check.ts
import type { Edge } from '@xyflow/react';
import { isTemperatureChangeProcessId, TEMPERATURE_CHANGE, TEMPERATURE_COOLING, TEMPERATURE_HEATING } from '../data/heatModel';
import type { AppNodeData, MaterialTemperatureConfig } from '../types';
import {
  materialTemperatureContext,
  materialTemperaturePresentation,
  type MaterialTemperatureGraphNode,
} from './materialTemperaturePresentation';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `\n   ${JSON.stringify(detail)}`}`);
};

const material = (
  id: string,
  temperature?: MaterialTemperatureConfig,
  materialId = 'Water',
): MaterialTemperatureGraphNode => ({
  id,
  data: {
    kind: 'material',
    materialId,
    ...(temperature ? { temperature } : {}),
  } as AppNodeData,
});

const processNode = (id: string, processId: string, config?: {
  heatMode?: 'normal' | 'ignore';
  fromC?: number;
  toC?: number;
  phaseC?: number;
}): MaterialTemperatureGraphNode => ({
  id,
  data: {
    kind: 'process',
    processId,
    ...(isTemperatureChangeProcessId(processId)
      ? { temperatureChange: { materialId: 'Water', ...config } }
      : { transition: config }),
  } as AppNodeData,
});

let edgeSequence = 0;
const edge = (source: string, target: string, data?: Record<string, unknown>): Edge => ({
  id: `edge-${++edgeSequence}`,
  source,
  target,
  ...(data ? { data } : {}),
});

const activeTemperatureProcess = processNode('temperature-change', TEMPERATURE_CHANGE.processId, { heatMode: 'normal' });
const thermalEdge = edge('water', activeTemperatureProcess.id);

const residualConfigOnly = materialTemperaturePresentation(
  [material('water', { mode: 'fixed', valueC: 90 })],
  [],
  'water',
  false,
);
check('残留的物质温度配置不能单独触发可见性',
  !residualConfigOnly.visible && residualConfigOnly.reason === 'no-active-thermal-context', residualConfigOnly);

const ordinaryTemperatureEdge = materialTemperaturePresentation(
  [material('water'), processNode('ordinary', 'b:unrelated')],
  [edge('ordinary', 'water', { temperatureC: 95 })],
  'water',
  false,
);
check('普通过程边即使携带 temperatureC 也不触发温度 UI',
  !ordinaryTemperatureEdge.visible && ordinaryTemperatureEdge.reason === 'no-active-thermal-context', ordinaryTemperatureEdge);

const fixedProducerTemperature = materialTemperaturePresentation(
  [material('water'), processNode('fixed-producer', 'b:unrelated')],
  [edge('fixed-producer', 'water', { temperatureC: 95, fixedProducerTemperature: true })],
  'water',
  false,
);
check('明确锁定温度的生产者边显示只读产物温度', fixedProducerTemperature.visible
  && fixedProducerTemperature.variant === 'derived'
  && fixedProducerTemperature.status === 'resolved'
  && fixedProducerTemperature.valueC === 95
  && fixedProducerTemperature.source === 'producer'
  && !fixedProducerTemperature.editable, fixedProducerTemperature);

const temperatureChangeContext = materialTemperatureContext(
  [material('water'), activeTemperatureProcess],
  [thermalEdge],
  'water',
);
check('实际相连的温度变化过程触发热学上下文',
  temperatureChangeContext.active
  && JSON.stringify(temperatureChangeContext.processNodeIds) === JSON.stringify(['temperature-change']), temperatureChangeContext);

for (const definition of [TEMPERATURE_HEATING, TEMPERATURE_COOLING]) {
  const directionalProcess = processNode(definition.id, definition.processId, { heatMode: 'normal' });
  const context = materialTemperatureContext(
    [material('water'), directionalProcess],
    [edge('water', directionalProcess.id)],
    'water',
  );
  check(`${definition.id} 连接同样触发物质温度 UI`, context.active, context);
}

for (const definition of [TEMPERATURE_HEATING, TEMPERATURE_COOLING]) {
  const ignoredProcess = processNode(`${definition.id}-ignore`, definition.processId, { heatMode: 'ignore' });
  const context = materialTemperatureContext(
    [material('water'), ignoredProcess],
    [edge('water', ignoredProcess.id)],
    'water',
  );
  check(`${definition.id} 单独忽略热量时不授予温度编辑能力`, !context.active, context);
}

const ignoredHeating = processNode('heating-ignore', TEMPERATURE_HEATING.processId, { heatMode: 'ignore' });
const activeCooling = processNode('cooling-normal', TEMPERATURE_COOLING.processId, { heatMode: 'normal' });
const mixedDirectionalContext = materialTemperatureContext(
  [material('water'), ignoredHeating, activeCooling],
  [edge('water', ignoredHeating.id), edge(activeCooling.id, 'water')],
  'water',
);
check('同一物质存在 ignored 与 normal 温变连接时仍可编辑温度，且只记录 normal 过程',
  mixedDirectionalContext.active
  && JSON.stringify(mixedDirectionalContext.processNodeIds) === JSON.stringify(['cooling-normal']),
  mixedDirectionalContext);

const allIgnoredContext = materialTemperatureContext(
  [material('water'), ignoredHeating, processNode('cooling-ignore', TEMPERATURE_COOLING.processId, { heatMode: 'ignore' })],
  [edge('water', ignoredHeating.id), edge('cooling-ignore', 'water')],
  'water',
);
check('同一物质的全部热学连接都忽略热量时隐藏温度设置', !allIgnoredContext.active, allIgnoredContext);

const ignoredLegacyTransition = processNode('transition-ignore-with-temperature', 't:Water>Steam', {
  heatMode: 'ignore',
  fromC: 95,
});
const activeHeatingForLegacyBridge = processNode('heating-normal-for-legacy-bridge', TEMPERATURE_HEATING.processId, {
  heatMode: 'normal',
});
const mixedLegacyPresentation = materialTemperaturePresentation(
  [material('water'), ignoredLegacyTransition, activeHeatingForLegacyBridge],
  [
    edge('water', ignoredLegacyTransition.id, { temperatureC: 95 }),
    edge('water', activeHeatingForLegacyBridge.id),
  ],
  'water',
  false,
);
check('混合连接中 ignored 相变的残留边温与旧配置不会成为 normal 升温的温度来源',
  mixedLegacyPresentation.visible
  && mixedLegacyPresentation.variant === 'solve'
  && mixedLegacyPresentation.status === 'pending'
  && mixedLegacyPresentation.valueC == null,
  mixedLegacyPresentation);

const ignoredTransition = processNode('transition-ignore', 't:Water>Steam', { heatMode: 'ignore' });
const ignoredTransitionContext = materialTemperatureContext(
  [material('water'), ignoredTransition],
  [edge('water', ignoredTransition.id)],
  'water',
);
check('关闭 Heat 核算的相变不触发温度 UI', !ignoredTransitionContext.active, ignoredTransitionContext);

const activeTransition = processNode('transition-normal', 't:Water>Steam', { heatMode: 'normal' });
const activeTransitionContext = materialTemperatureContext(
  [material('water'), activeTransition],
  [edge(activeTransition.id, 'water')],
  'water',
);
check('Heat 核算开启时相变输入或输出方向都可触发上下文', activeTransitionContext.active, activeTransitionContext);

const heatMaterialContext = materialTemperatureContext(
  [material('heat', undefined, 'Heat'), activeTemperatureProcess],
  [edge('heat', activeTemperatureProcess.id)],
  'heat',
);
check('Heat 账本节点本身不会被误认为有温度', !heatMaterialContext.active, heatMaterialContext);

const pending = materialTemperaturePresentation(
  [material('water'), activeTemperatureProcess],
  [thermalEdge],
  'water',
  false,
);
check('无配置的活跃热学物质默认为独立待求',
  pending.visible && pending.variant === 'solve' && pending.status === 'pending' && pending.valueC == null, pending);

const solved = materialTemperaturePresentation(
  [material('water', { mode: 'solve', valueC: 123.4 }), activeTemperatureProcess],
  [thermalEdge],
  'water',
  false,
);
check('solve 已有结果时发布求解值',
  solved.visible && solved.variant === 'solve' && solved.status === 'resolved' && solved.valueC === 123.4 && !solved.stale, solved);

const dirtySolved = materialTemperaturePresentation(
  [material('water', { mode: 'solve', valueC: 123.4 }), activeTemperatureProcess],
  [thermalEdge],
  'water',
  true,
);
check('solveDirty 隐藏 solve 的旧解并标记 stale',
  dirtySolved.visible && dirtySolved.status === 'pending' && dirtySolved.valueC == null && dirtySolved.stale, dirtySolved);

const fixed = materialTemperaturePresentation(
  [material('water', { mode: 'fixed', valueC: 200 }), activeTemperatureProcess],
  [thermalEdge],
  'water',
  true,
);
check('solveDirty 不隐藏 fixed 值',
  fixed.visible && fixed.variant === 'fixed' && fixed.status === 'resolved' && fixed.valueC === 200 && fixed.tone === 'fixed', fixed);

const variable = materialTemperaturePresentation(
  [material('water', { mode: 'variable', variableId: 'temperature-variable-1', variableName: 'T回', valueC: 249.6 }), activeTemperatureProcess],
  [thermalEdge],
  'water',
  false,
);
check('变量 presentation 保留稳定 ID、显示名和已求值',
  variable.visible
  && variable.variant === 'variable'
  && variable.variableId === 'temperature-variable-1'
  && variable.variableName === 'T回'
  && variable.valueC === 249.6
  && variable.tone === 'variable', variable);

const dirtyVariable = materialTemperaturePresentation(
  [material('water', { mode: 'variable', variableId: 'temperature-variable-1', variableName: 'T回', valueC: 249.6 }), activeTemperatureProcess],
  [thermalEdge],
  'water',
  true,
);
check('solveDirty 隐藏变量旧解但保留变量身份',
  dirtyVariable.visible
  && dirtyVariable.status === 'pending'
  && dirtyVariable.valueC == null
  && dirtyVariable.variableId === 'temperature-variable-1'
  && dirtyVariable.variableName === 'T回'
  && dirtyVariable.stale, dirtyVariable);

const derived = materialTemperaturePresentation(
  [material('water', { mode: 'default', valueC: 402.9, defaultSource: 'transition' }), activeTransition],
  [edge(activeTransition.id, 'water')],
  'water',
  true,
);
check('default 映射为不受 solveDirty 影响的 derived 状态',
  derived.visible
  && derived.variant === 'derived'
  && derived.status === 'resolved'
  && derived.valueC === 402.9
  && derived.source === 'transition'
  && derived.tone === 'fixed'
  && !derived.editable, derived);

const producerDerived = materialTemperaturePresentation(
  [material('water', { mode: 'default', valueC: 95, defaultSource: 'producer' }), activeTemperatureProcess],
  [thermalEdge],
  'water',
  false,
);
check('生产者给定的 default 温度也使用固定值蓝色语义',
  producerDerived.visible
  && producerDerived.variant === 'derived'
  && producerDerived.source === 'producer'
  && producerDerived.valueC === 95
  && producerDerived.tone === 'fixed'
  && !producerDerived.editable,
  producerDerived);

if (failures > 0) process.exit(1);
console.log('\n物质温度 UI presentation/context 全部通过 ✅');
