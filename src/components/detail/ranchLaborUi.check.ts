// 畜牧站台劳动面板静态回归：node --import tsx src/components/detail/ranchLaborUi.check.ts
import { readFileSync } from 'node:fs';
import { expandStaticTranslations } from '../../i18n/staticSourceCheck';

const source = expandStaticTranslations(
  readFileSync(new URL('./driverRegistry.tsx', import.meta.url), 'utf8'),
  'drivers',
  ['driverText'],
);
const start = source.indexOf('// ── 小动物:站台劳动负荷');
const end = source.indexOf('// ── 小动物:种群分解', start);
const panel = source.slice(start, end);
let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('面板提供畜牧属性输入', panel.includes('畜牧属性')
  && panel.includes('rancherHusbandry')
  && panel.includes('normalizeRancherHusbandry')
  && panel.includes('<OneCardSettingRow label="畜牧属性" labelClassName="text-xs font-bold text-ink">'));
check('面板分别显示梳理/挤奶/修剪站劳动', ['梳理站', '挤奶站', '修剪站']
  .every((label) => panel.includes(label)));
check('面板显示秒/周期与理论站台座数', panel.includes('秒/周期')
  && panel.includes('stationCount'));
check('树鼠默认折叠显示每只梳理时间与打扮持续周期',
  panel.includes('<CalculationDisclosure summary={laborSummary}')
  && panel.includes("driverText('dynamic.d001', { value0: groomingSecondsPerCritterCycle, value1: rounded(stats.groomedDurationCycles) })")
  && panel.includes('GROOMING_SECONDS_PER_EVENT'));
check('面板明确排除容量和调度假设', panel.includes('不计畜舍容量、寻路、排班、等待和中断'));
check('树鼠说明明确用于计算理论梳理站数量，并移除无劳动占位文案',
  panel.includes("'用作计算理论梳理站数量'")
  && !panel.includes('数量待求或当前没有启用站台劳动'));
check('畜牧属性字段接入声明式图覆盖', source.includes('graph: CRITTER_GRAPH_COVERAGE.rancherHusbandry'));

if (failures) process.exit(1);
console.log('\n畜牧站台劳动面板 全部通过 ✅');
