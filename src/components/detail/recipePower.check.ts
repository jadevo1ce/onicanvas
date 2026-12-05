// 配方卡功率映射回归：node --import tsx src/components/detail/recipePower.check.ts
import { REEF_GENERATOR_PROCESS_ID, processById } from '../../data/processes';
import { DIAMOND_PRESS_PROCESS_ID } from '../../data/radboltModel';
import { generatorTuneStats } from '../../data/generatorTuneModel';
import { recipeCardPowerForProcess } from './recipePower';

let failures = 0;
const check = (label: string, condition: boolean, detail = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` ${detail}` : ''}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-9) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);
const reef = processById.get(REEF_GENERATOR_PROCESS_ID)!;
const cardPower = (tuned = false) => recipeCardPowerForProcess(reef, {
  kind: 'process',
  processId: reef.id,
  recipeIds: [reef.id],
  generatorTune: { enabled: tuned, tunerMachinery: 0, installerLit: false },
}).powerGenerated;

check('潮汐涡轮配方卡固定显示长期平均 225W', cardPower() === 225);
const m0Tune = generatorTuneStats({ enabled: true, tunerMachinery: 0, installerLit: false });
check('潮汐涡轮配方卡调校后仍显示稳态长期功率',
  near(cardPower(true), 225 * m0Tune.powerMultiplier));
check('潮汐涡轮配方卡固定把长期平均口径传给渲染层',
  recipeCardPowerForProcess(reef, {
    kind: 'process', processId: reef.id, recipeIds: [reef.id],
  }).powerBasis === 'cycle-average');

const diamondPress = processById.get(DIAMOND_PRESS_PROCESS_ID)!;
check('钻石压机配方卡显示运行耗电 240W', recipeCardPowerForProcess(diamondPress).power === 240);

console.log(failures === 0 ? '\n配方卡动态功率映射 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
