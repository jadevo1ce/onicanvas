// 小动物换代/死亡掉落同源检查：node --import tsx src/explain/critterTurnoverCalculation.check.ts
import {
  cycleToGs,
  flowLabel,
  foodCaloriesPerKgOf,
} from '../data/database';
import {
  critterPorts,
  critterTurnoverCalculation,
  DEFAULT_CRITTER_CONFIG,
} from '../data/critterModel';
import type { CritterConfig } from '../types';

let failures = 0;
const check = (label: string, condition: boolean, value?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `：${JSON.stringify(value)}`}`);
};
const near = (actual: number | undefined, expected: number, epsilon = 1e-9) => (
  actual != null && Math.abs(actual - expected) <= epsilon
);
const config = (overrides: Partial<CritterConfig> = {}): CritterConfig => ({
  ...DEFAULT_CRITTER_CONFIG,
  tame: true,
  fed: true,
  happiness: 8,
  foodIds: ['CarrotPlant'],
  replenish: 'adult',
  ...overrides,
});

const adult = critterTurnoverCalculation('IceBelly', config());
const adultMeat = adult.drops.find((drop) => drop.outputMaterialId === 'Meat');
check('绒犸兔补刚成年只统计 195 成年周期', adult.lifecycle.lifeCycles === 195, adult.lifecycle);
check('绒犸兔稳定换代率为 1/195', near(adult.deathsPerCycle, 1 / 195), adult.deathsPerCycle);
check('绒犸兔每次老死掉落 14kg 肉', adultMeat?.dropKgPerDeath === 14, adultMeat);
check('绒犸兔肉质量为 14/195 kg/周期·只', near(adultMeat?.outputKgPerCycle, 14 / 195), adultMeat);
check('肉热量密度来自统一食物数据', foodCaloriesPerKgOf('Meat') === 1600, foodCaloriesPerKgOf('Meat'));
check('统一展示换算得到 115 kcal/周期·只', adultMeat != null && flowLabel('Meat', cycleToGs(adultMeat.outputKgPerCycle), '·只') === '115 kcal/周期·只');

const adultPort = critterPorts('IceBelly', config()).outputs.find((port) => port.materialId === 'Meat');
check('真实肉端口直接投影自结构化换代记录', adultMeat != null && near(adultPort?.rate, cycleToGs(adultMeat.outputKgPerCycle)), {
  calculation: adultMeat,
  port: adultPort,
});

const baby = critterTurnoverCalculation('IceBelly', config({ replenish: 'baby' }));
const eggNatural = critterTurnoverCalculation('IceBelly', config({ replenish: 'egg', incubator: false }));
const eggIncubated = critterTurnoverCalculation('IceBelly', config({ replenish: 'egg', incubator: true }));
check('补幼崽把 5 周期幼体加入完整换代周期', baby.lifecycle.lifeCycles === 200 && baby.lifecycle.babyResidenceCycles === 5, baby.lifecycle);
check('补蛋把自然孵化40周期加入完整换代周期', eggNatural.lifecycle.lifeCycles === 240 && eggNatural.lifecycle.eggResidenceCycles === 40, eggNatural.lifecycle);
check('孵化器把蛋阶段40÷5=8周期并提高换代率', eggIncubated.lifecycle.lifeCycles === 208
  && eggIncubated.lifecycle.eggResidenceCycles === 8
  && eggIncubated.deathsPerCycle > eggNatural.deathsPerCycle, {
  natural: eggNatural.lifecycle,
  incubated: eggIncubated.lifecycle,
});
const babyMeat = baby.drops.find((drop) => drop.outputMaterialId === 'Meat');
check('补幼崽时边标签动态变为 112 kcal/周期·只', babyMeat != null && flowLabel('Meat', cycleToGs(babyMeat.outputKgPerCycle), '·只') === '112 kcal/周期·只');

const culledAdult = critterTurnoverCalculation('IceBelly', config({ cullAtCycles: 10 }));
const culledBaby = critterTurnoverCalculation('IceBelly', config({ replenish: 'baby', cullAtCycles: 10 }));
check('提前处死只截断成年阶段', culledAdult.cause === 'early-cull' && culledAdult.lifecycle.lifeCycles === 10, culledAdult);
check('补幼崽提前处死仍保留幼体 5 周期', culledBaby.lifecycle.lifeCycles === 15, culledBaby.lifecycle);

const starved = critterTurnoverCalculation('IceBelly', config({ fed: false }));
check('驯化未喂食动态走饿死生命周期', starved.cause === 'starvation' && starved.lifecycle.lifeCycles < 195, starved);

const live = critterTurnoverCalculation('IceBelly', config({ deathProduct: 'live' }));
const liveDrop = live.drops.find((drop) => drop.asLive);
const livePorts = critterPorts('IceBelly', config({ deathProduct: 'live' })).outputs;
check('活取模式沿用同一换代率但把肉替换为活体', liveDrop != null && near(live.deathsPerCycle, adult.deathsPerCycle) && !livePorts.some((port) => port.materialId === 'Meat'), {
  calculation: live,
  ports: livePorts,
});

console.log(failures === 0 ? '\n小动物换代/死亡掉落同源检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
