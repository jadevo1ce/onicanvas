// 潮汐泉+潮汐涡轮长期平均模型回归：node --import tsx src/solver/reefGeneratorLongTermAverage.store.check.ts
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';
import { REEF_GENERATOR_PROCESS_ID, processById } from '../data/processes';
import { powerSummaryForNodes, processPowerProfile } from '../data/powerModel';
import { generatorTuneStats } from '../data/generatorTuneModel';

const st = () => useStore.getState();
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
let failures = 0;
const check = (label: string, condition: boolean, detail = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` ${detail}` : ''}`);
};

st().resetCanvas();
const reefId = st().addProcessNode(REEF_GENERATOR_PROCESS_ID, { x: 0, y: 0 });
st().setProcessCount(reefId, 2);
const reefProc = processById.get(REEF_GENERATOR_PROCESS_ID)!;
const reefData = () => st().nodes.find((node) => node.id === reefId)?.data as ProcessNodeData | undefined;
const reefSummary = () => powerSummaryForNodes(st().nodes, st().solveTrace.processes);

check('潮汐组合入口归入间歇泉菜单并使用组合图标',
  reefProc.paletteKind === 'geyser'
    && reefProc.iconSrc === '/oni-icons/geyser/SmallReefGeyser_ReefGenerator.png');
check('单台固定按长期平均 225W 计算',
  near(processPowerProfile(reefProc, reefData()).generatedW, 225));
check('默认 2 台节点与汇总均计入 450W / 270kJ 每周期',
  near(reefSummary().generatedW, 450)
    && near(reefSummary().generatedKJPerCycle, 270),
  JSON.stringify(reefSummary()));

// 旧存档即使残留曾经的 peak 字段，也必须被新模型忽略，不能恢复已经移除的选择。
const legacyPeakData = {
  ...reefData(),
  reefGenerator: { powerMode: 'peak' },
} as ProcessNodeData;
check('旧存档残留峰值字段也统一按长期平均解释',
  near(processPowerProfile(reefProc, legacyPeakData).generatedW, 225)
    && processPowerProfile(reefProc, legacyPeakData).basis === 'cycle-average');

st().setGeneratorTuneConfig(reefId, { enabled: true, tunerMachinery: 0, installerLit: false });
const m0Tune = generatorTuneStats({ enabled: true, tunerMachinery: 0, installerLit: false });
const tunedAverageTotalW = 2 * 225 * m0Tune.powerMultiplier;
check('调校后节点和周期账本仍只使用长期平均稳态倍率',
  near(processPowerProfile(reefProc, reefData()).generatedW, 225 * m0Tune.powerMultiplier)
    && near(reefSummary().generatedW, tunedAverageTotalW)
    && near(reefSummary().generatedKJPerCycle, tunedAverageTotalW * 0.6),
  JSON.stringify(reefSummary()));

console.log(failures === 0 ? '\n潮汐涡轮长期平均模型 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
