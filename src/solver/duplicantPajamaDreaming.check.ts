// 标准复制人穿睡衣做梦与梦境日志账本回归：
// node --import tsx src/solver/duplicantPajamaDreaming.check.ts
import { calculateDuplicantBundleForCheck } from '../calculation/providers/duplicant';
import { flowDisplayValue, flowUnitOf, nameOf } from '../data/database';
import {
  DEFAULT_PAJAMA_DREAMING_CONFIG,
  DREAM_BLOCKS_PER_JOURNAL,
  DREAM_JOURNAL_ID,
  MAX_SLEEP_BLOCKS_PER_CYCLE,
  normalizePajamaDreamingConfig,
  pajamaDreamJournalStats,
} from '../data/duplicantDreamJournalModel';
import { countedItemMassKg } from '../data/itemUnitModel';
import { duplicantPorts, processById } from '../data/processes';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
};
const near = (left: number | undefined, right: number, epsilon = 1e-9) => (
  left != null && Math.abs(left - right) <= epsilon
);

check('睡衣做梦默认关闭并保留每周期 21 个睡眠格',
  DEFAULT_PAJAMA_DREAMING_CONFIG.enabled === false
  && DEFAULT_PAJAMA_DREAMING_CONFIG.sleepBlocksPerCycle === 21);
check('睡眠格数只接受 0–24 的整数',
  normalizePajamaDreamingConfig({ enabled: true, sleepBlocksPerCycle: -2 }).sleepBlocksPerCycle === 0
  && normalizePajamaDreamingConfig({ enabled: true, sleepBlocksPerCycle: 8.6 }).sleepBlocksPerCycle === 9
  && normalizePajamaDreamingConfig({ enabled: true, sleepBlocksPerCycle: 99 }).sleepBlocksPerCycle === MAX_SLEEP_BLOCKS_PER_CYCLE);

const defaultStats = pajamaDreamJournalStats({ enabled: true, sleepBlocksPerCycle: 21 });
check('21 格按每 12 格一份累计为 1.75 份梦境日志/周期·人',
  DREAM_BLOCKS_PER_JOURNAL === 12
  && defaultStats.scheduledDreamSecondsPerCycle === 525
  && near(defaultStats.journalsPerCycle, 1.75)
  && near(defaultStats.rateGs, 1.75 * 1000 / 600), defaultStats);
check('关闭模块时仍保留配置预览但不产生实际输出',
  near(pajamaDreamJournalStats({ enabled: false, sleepBlocksPerCycle: 21 }).scheduledJournalsPerCycle, 1.75)
  && pajamaDreamJournalStats({ enabled: false, sleepBlocksPerCycle: 21 }).journalsPerCycle === 0);
check('梦境日志按 1kg/份计件显示',
  countedItemMassKg(DREAM_JOURNAL_ID) === 1
  && flowUnitOf(DREAM_JOURNAL_ID) === 'count'
  && nameOf(DREAM_JOURNAL_ID) === '梦境日志');

const duplicantProcess = processById.get('d:standard');
if (!duplicantProcess) throw new Error('Missing standard duplicant process');
const onPorts = duplicantPorts(duplicantProcess, {
  pajamaDreaming: { enabled: true, sleepBlocksPerCycle: 21 },
});
const offPorts = duplicantPorts(duplicantProcess, {
  pajamaDreaming: { enabled: false, sleepBlocksPerCycle: 21 },
});
check('开启模块才向标准复制人添加真实梦境日志输出端口',
  onPorts.outputs.some((port) => port.materialId === DREAM_JOURNAL_ID && near(flowDisplayValue(port.materialId, port.rate), 1.75))
  && !offPorts.outputs.some((port) => port.materialId === DREAM_JOURNAL_ID));

const somnium = processById.get('b:MegaBrainTank#0');
const somniumJournal = somnium?.inputs.find((port) => port.materialId === DREAM_JOURNAL_ID);
check('梦境合成仪输入统一显示为 10 份梦境日志/周期',
  somnium?.entityId === 'MegaBrainTank'
  && near(flowDisplayValue(DREAM_JOURNAL_ID, somniumJournal?.rate ?? 0), 10), somniumJournal);

const bundle = calculateDuplicantBundleForCheck(duplicantProcess, {
  pajamaDreaming: { enabled: true, sleepBlocksPerCycle: 21 },
});
const explainedPort = bundle.visiblePorts.find((port) => (
  port.direction === 'output' && port.materialId === DREAM_JOURNAL_ID
));
const document = explainedPort
  ? bundle.evidence.projectFormula(explainedPort.solverCoefficient.evidenceKey)
  : undefined;
check('Provider 原生公式解释睡眠格数与每份所需 12 格',
  explainedPort?.playerValue.display.kind === 'quantity'
  && near(explainedPort.playerValue.display.value, 1.75)
  && !!document
  && document.facts.some((fact) => fact.label.includes('睡眠日程格数') && fact.value.kind === 'quantity' && near(fact.value.value, 21))
  && document.facts.some((fact) => fact.label.includes('每份梦境日志所需睡眠格数') && fact.value.kind === 'quantity' && near(fact.value.value, 12)), document);

const st = () => useStore.getState();
const materialIdOf = (nodeId: string | undefined): string | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material' ? node.data.materialId : undefined;
};
st().resetCanvas();
const duplicantId = st().addProcessNode('d:standard', { x: 0, y: 0 });
st().setDuplicantConfig(duplicantId, {
  pajamaDreaming: { enabled: true, sleepBlocksPerCycle: 21 },
});
const dreamEdge = st().edges.find((edge) => (
  edge.source === duplicantId && materialIdOf(edge.target) === DREAM_JOURNAL_ID
));
const processData = st().nodes.find((node) => node.id === duplicantId)?.data as ProcessNodeData | undefined;
check('画布启用模块后创建 1.75 份/周期·人的普通输出边并保存配置',
  !!dreamEdge
  && near(flowDisplayValue(DREAM_JOURNAL_ID, (dreamEdge.data as { rate?: number } | undefined)?.rate ?? 0), 1.75)
  && processData?.duplicant?.pajamaDreaming?.enabled === true
  && processData?.duplicant?.pajamaDreaming?.sleepBlocksPerCycle === 21,
  { dreamEdge, config: processData?.duplicant?.pajamaDreaming });

st().setDuplicantConfig(duplicantId, {
  pajamaDreaming: { enabled: false, sleepBlocksPerCycle: 21 },
});
check('关闭模块后移除梦境日志边与孤立物质节点',
  !st().edges.some((edge) => edge.source === duplicantId && materialIdOf(edge.target) === DREAM_JOURNAL_ID)
  && !st().nodes.some((node) => node.data.kind === 'material' && node.data.materialId === DREAM_JOURNAL_ID));

console.log(failures === 0
  ? '\n复制人睡衣做梦与梦境日志全部通过 ✅'
  : `\n复制人睡衣做梦与梦境日志 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
