// 剩余专用节点的画布 Tag 职责回归：node --import tsx src/annotations/specialNodeAnnotations.check.ts
import {
  duplicantFacilityAnnotations,
  genericHeatModeAnnotations,
  researchReactorAnnotations,
  temperatureChangeAnnotations,
  transitionAnnotations,
} from './specialNodeAnnotations';
import { processById } from '../data/processes';
import type { ProcessNodeData } from '../types';

let failures = 0;
const check = (label: string, condition: boolean, detail = '') => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` ${detail}` : ''}`);
};
const labels = (items: ReturnType<typeof researchReactorAnnotations>) => items.map((item) => item.kind === 'status' ? item.label : '');

check('研究反应堆直接热量模式只显示模式',
  JSON.stringify(labels(researchReactorAnnotations({ mode: 'heat' }))) === JSON.stringify(['直接热量模式']));
check('研究反应堆水冷模式显示入口水温',
  labels(researchReactorAnnotations({ mode: 'coolant', coolantInputTempC: 30 })).join('|') === '水冷模式|入口水温：30°C');

const hotTub = labels(duplicantFacilityAnnotations('b:HotTub#0', {
  lit: true,
  occupancy: 4,
  useMode: 'manual',
  usesPerCycle: 0.5,
}));
check('独立人物设施显示明亮工作区、共用人数与手动频率',
  ['明亮的工作区', '4人共用', '手动：0.5次/周期·人'].every((label) => hotTub.includes(label)), hotTub.join('|'));

check('温度变化节点同时显示输入与输出温度口径',
  labels(temperatureChangeAnnotations({ fromC: 20, toCMode: 'fromHeat' })).join('|') === '输入温度：20°C|输出温度：待求');

check('温度变化忽略热量时只显示忽略热量且不泄漏残留温度',
  labels(temperatureChangeAnnotations({ fromC: 95, toC: 25, heatMode: 'ignore' })).join('|') === '忽略热量');

const normalTransition = labels(transitionAnnotations('t:Water>Steam', {
  fromC: 25,
  phaseC: 102.85,
  heatMode: 'normal',
}));
check('自然相变考虑热量时仍显示类型与两端温度',
  normalTransition.join('|') === '自然相变|输入温度：25°C|相变温度：102.85°C', normalTransition.join('|'));

const transition = labels(transitionAnnotations('t:Water>Steam', {
  fromC: 25,
  phaseC: 102.85,
  heatMode: 'ignore',
}));
check('自然相变忽略热量时只显示忽略热量且不泄漏残留温度',
  transition.join('|') === '忽略热量', transition.join('|'));

const electrolyzer = processById.get('b:Electrolyzer#0');
if (electrolyzer) {
  const data = {
    kind: 'process', processId: electrolyzer.id, recipeIds: [electrolyzer.id], heatMode: 'ignore',
  } satisfies ProcessNodeData;
  check('普通过程忽略热量时只补充一个短 Tag',
    labels(genericHeatModeAnnotations(data, electrolyzer)).join('|') === '忽略热量');
} else {
  check('测试所需电解器过程存在', false);
}

console.log(failures === 0 ? '\n专用节点 Tag 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
