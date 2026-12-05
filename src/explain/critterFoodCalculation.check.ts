// 小动物食谱同源计算检查：node --import tsx src/explain/critterFoodCalculation.check.ts
import {
  critterFoodCalculations,
  critterFoodTable,
  critters,
} from '../data/database';

let failures = 0;
const check = (label: string, condition: boolean, value?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition ? '' : `：${JSON.stringify(value)}`}`);
};
const near = (actual: number, expected: number, epsilon = 1e-9) => Math.abs(actual - expected) <= epsilon;
const round2 = (value: number) => Math.round(value * 100) / 100;

const iceBelly = critters.find((critter) => critter.id === 'IceBelly');
if (!iceBelly) throw new Error('测试数据中没有绒羽兔。');

const calculations = critterFoodCalculations(iceBelly);
const defaultFood = calculations.find((row) => row.food === 'CarrotPlant');
if (!defaultFood) throw new Error('绒羽兔默认食谱中没有针刺胡萝卜。');

check('默认食谱记录食物和产物', defaultFood.product === 'IceBellyPoop', defaultFood);
check('基础消耗保留为 kcal/周期', near(defaultFood.baseCaloriesPerCycleKcal, 1777.7778), defaultFood.baseCaloriesPerCycleKcal);
check('食物热量密度保留为 kcal/kg', near(defaultFood.foodCaloriesPerKgKcal, 444.444438), defaultFood.foodCaloriesPerKgKcal);
check('未舍入进食量保留游戏公式原值', near(defaultFood.unroundedEatKg, 4.000000108000002), defaultFood.unroundedEatKg);
check('当前模型进食量仍为 4 kg/周期', defaultFood.eatKg === 4, defaultFood.eatKg);
check('转化率保留原始数值', defaultFood.conversionRate === 7.497111, defaultFood.conversionRate);
check('未舍入产量使用未舍入进食量', near(defaultFood.unroundedProduceKg, 29.988444809688), defaultFood.unroundedProduceKg);
check('当前模型产量仍为 29.99 kg/周期', defaultFood.produceKg === 29.99, defaultFood.produceKg);

// 独立重放改造前的 IceBelly 表算法，确认兼容接口没有数值漂移。
const legacyRows = (iceBelly.diet || []).flatMap((diet: any) => {
  if (!diet.caloriesPerKg) return [];
  const eatKg = round2((-iceBelly.calorieLossPerSec / diet.caloriesPerKg) * 600);
  const produceKg = round2(eatKg * (diet.producedConversionRate || 0));
  return (diet.consumes || []).map((food: string) => ({
    food,
    eatKg,
    product: diet.producedElement,
    produceKg,
  }));
});
const currentRows = critterFoodTable(iceBelly);
check('现有绒羽兔食物表与改造前算法完全一致', JSON.stringify(currentRows) === JSON.stringify(legacyRows), {
  currentRows,
  legacyRows,
});

console.log(failures === 0 ? '\n小动物食谱同源计算检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
