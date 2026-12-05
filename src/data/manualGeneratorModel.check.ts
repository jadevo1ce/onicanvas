// 人力发电机专项回归：纯发电建筑注册、长期运行率、复制人工时与电力账本。
import { processAnnotations } from '../annotations/processAnnotations';
import { driverKindOf } from '../components/detail/driverRegistry';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';
import {
  MANUAL_GENERATOR_ID,
  MANUAL_GENERATOR_PROCESS_ID,
  manualGeneratorStats,
  normalizeManualGeneratorConfig,
} from './manualGeneratorModel';
import { powerContributionForProcessNode, processPowerProfile } from './powerModel';
import { processById, processes } from './processes';

let failures = 0;
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || !detail ? '' : `：${detail}`}`);
  if (!ok) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);

const normalizedLow = normalizeManualGeneratorConfig({ utilization: -2 });
const normalizedHigh = normalizeManualGeneratorConfig({ utilization: 3 });
check('运行率归一到 0-100%', normalizedLow.utilization === 0 && normalizedHigh.utilization === 1);

const half = manualGeneratorStats({ utilization: 0.5 });
check('50% 单台平均发电 200W、周期发电 120kJ', half.averagePowerW === 200 && half.energyKJPerCycle === 120);
check('50% 单台平均占用 0.5 人、人工 300秒/周期', half.averageDuplicants === 0.5 && half.laborSecondsPerCycle === 300);

const manualProcesses = processes.filter((process) => process.entityId === MANUAL_GENERATOR_ID);
const proc = processById.get(MANUAL_GENERATOR_PROCESS_ID);
check('过程目录只显式注册一个人力发电机', manualProcesses.length === 1 && manualProcesses[0]?.id === MANUAL_GENERATOR_PROCESS_ID);
check('人力发电机进入专用驱动面板', !!proc && driverKindOf(proc) === 'manualGenerator');
check('过程记录 400W 铭牌且不生成物质端口', !!proc
  && proc.powerGenerated === 400
  && proc.nameplatePowerGeneratedW === 400
  && proc.inputs.length === 0
  && proc.outputs.length === 0);

if (proc) {
  const data: ProcessNodeData = {
    kind: 'process', processId: proc.id, recipeIds: [proc.id], count: 2, pinned: true,
    manualGenerator: { utilization: 0.25 },
  };
  const profile = processPowerProfile(proc, data);
  const contribution = powerContributionForProcessNode(proc, data, { actualScale: 2, determined: true });
  check('25% 配置按周期平均 100W/台、铭牌仍为 400W', profile.generatedW === 100
    && profile.averageGeneratedW === 100 && profile.nameplateGeneratedW === 400);
  check('2台×25% 合计 200W、120kJ/周期、300人秒/周期', contribution?.status === 'exact'
    && near(contribution.averageGeneratedW, 200)
    && near(contribution.generatedKJPerCycle, 120)
    && near(contribution.activeUnitSecondsPerCycle, 300), JSON.stringify(contribution));
  const annotations = processAnnotations(data, proc);
  check('图上只提示长期运行率，平均功率由统一功率标签表达',
    annotations.statuses.some((item) => item.label === '长期运行：25%')
    && !annotations.statuses.some((item) => item.label.includes('平均占用')));
}

const state = () => useStore.getState();
state().resetCanvas();
const nodeId = state().addProcessNode(MANUAL_GENERATOR_PROCESS_ID, { x: 0, y: 0 });
const nodeData = () => state().nodes.find((node) => node.id === nodeId)?.data as ProcessNodeData | undefined;
check('落子默认钉死 1 台并激活专用过程', nodeData()?.count === 1 && nodeData()?.pinned === true
  && JSON.stringify(nodeData()?.recipeIds) === JSON.stringify([MANUAL_GENERATOR_PROCESS_ID]));
check('落子不生成任何建筑发热物质节点或边', state().edges.length === 0 && state().nodes.length === 1);

state().setManualGeneratorConfig(nodeId, { utilization: 0.4 });
check('修改运行率后配置同步到 40% 且不新增物质端口', nodeData()?.manualGenerator?.utilization === 0.4
  && state().edges.length === 0 && state().nodes.length === 1);

state().setManualGeneratorConfig(nodeId, { utilization: 0 });
check('运行率归零仍保留人力发电机节点与合法激活配置', !!nodeData()
  && nodeData()?.manualGenerator?.utilization === 0
  && JSON.stringify(nodeData()?.recipeIds) === JSON.stringify([MANUAL_GENERATOR_PROCESS_ID]));

console.log(failures === 0 ? '\n人力发电机模型 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
