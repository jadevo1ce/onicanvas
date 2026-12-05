// 蛋类 UnitMass 回归：node --import tsx src/data/eggUnit.check.ts
// ComplexRecipe 的蛋 amount=枚数；过程速率和 UI 流量内部必须使用单枚蛋的真实质量。

import { complexRecipes, consumerCards, flowDisplayValue, flowToGs, flowUnitOf } from './database';
import {
  COUNTED_ITEM_MASS_KG,
  EGG_MASS_KG,
  catalogCountedItemMassKg,
  eggMassKg,
  physicalKgForCatalogAmount,
} from './itemUnitModel';
import { processById } from './processes';

let failures = 0;
const near = (actual: number | undefined, expected: number, tolerance = 1e-9): boolean =>
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance;
const check = (label: string, condition: boolean, actual?: unknown): void => {
  console.log(`   ${condition ? '✅' : '❌'} ${label}${condition ? '' : `  得到 ${JSON.stringify(actual)}`}`);
  if (!condition) failures++;
};

const eggCases = [
  { id: 'PuftEgg', massKg: 0.5 },
  { id: 'HatchEgg', massKg: 2 },
  { id: 'RaptorEgg', massKg: 8 },
] as const;

console.log('\n— 蛋质量权威映射与目录换算 —');
for (const { id, massKg } of eggCases) {
  check(`${id} 单枚质量=${massKg}kg`, eggMassKg(id) === massKg, eggMassKg(id));
  check(`${id} 配方 amount=1 换算为 ${massKg}kg`, physicalKgForCatalogAmount(id, 1) === massKg,
    physicalKgForCatalogAmount(id, 1));
  check(`${id} 流量单位仍为“个”且可逆`, flowUnitOf(id) === 'count'
    && near(flowDisplayValue(id, flowToGs(id, 1)), 1), {
    unit: flowUnitOf(id),
    rate: flowToGs(id, 1),
    displayed: flowDisplayValue(id, flowToGs(id, 1)),
  });
}
check('导出数据中的全部蛋都有正数质量', Object.keys(EGG_MASS_KG).length >= 53
  && Object.values(EGG_MASS_KG).every((mass) => mass > 0), EGG_MASS_KG);

console.log('\n— 不破坏既有 UnitMass 物品 —');
check('普通 UnitMass 仍复用原映射', catalogCountedItemMassKg('PowerStationTools') === COUNTED_ITEM_MASS_KG.PowerStationTools
  && physicalKgForCatalogAmount('PowerStationTools', 4) === 20);
check('普通 kg 物质不受影响', catalogCountedItemMassKg('IronOre') == null
  && physicalKgForCatalogAmount('IronOre', 12.5) === 12.5);

console.log('\n— 敲蛋桌过程质量守恒 —');
for (const { id, massKg } of eggCases) {
  const recipe = complexRecipes.find((entry) => entry.fabricator === 'EggCracker'
    && entry.ingredients?.some((ingredient: { materialId: string }) => ingredient.materialId === id));
  const process = recipe ? processById.get(`cr:${recipe.id}`) : undefined;
  const inputRate = process?.inputs.find((port) => port.materialId === id)?.rate;
  const outputRate = process?.outputs.reduce((sum, port) => sum + port.rate, 0);
  const expectedRate = massKg * 1000 / 5;
  check(`${id} 输入按真实质量=${expectedRate}g/s`, near(inputRate, expectedRate), inputRate);
  check(`${id} 敲蛋输出质量守恒`, near(outputRate, expectedRate), outputRate);
}

const crackerRecipes = complexRecipes.filter((entry) => entry.fabricator === 'EggCracker');
const unknownCrackerEggs = crackerRecipes.flatMap((recipe) => recipe.ingredients ?? [])
  .map((ingredient) => ingredient.materialId)
  .filter((materialId) => eggMassKg(materialId) == null);
const wrongInputRateCrackers = crackerRecipes.filter((recipe) => {
  const process = processById.get(`cr:${recipe.id}`);
  if (!process) return true;
  const actual = process.inputs.reduce((sum, port) => sum + port.rate, 0);
  const expected = (recipe.ingredients ?? []).reduce((sum: number, ingredient: { materialId: string; amountKg: number }) =>
    sum + physicalKgForCatalogAmount(ingredient.materialId, ingredient.amountKg) * 1000 / recipe.time_s, 0);
  return !near(actual, expected, 1e-6);
}).map((recipe) => recipe.id);
check('全部敲蛋桌配方都有蛋质量映射', crackerRecipes.length >= 45 && unknownCrackerEggs.length === 0, {
  count: crackerRecipes.length,
  unknownCrackerEggs,
});
check('全部敲蛋桌配方输入都按单枚蛋真实质量生成速率', wrongInputRateCrackers.length === 0, wrongInputRateCrackers);

console.log('\n— 配方卡显示枚数而不是千克 —');
for (const { id } of eggCases) {
  const cards = consumerCards(id).filter((card) => card.id === 'EggCracker');
  check(`${id} 敲蛋桌卡片显示“1个”`, cards.some((card) =>
    card.inputs.some((input) => input.id === id && input.text === '1个')), cards);
}

if (failures > 0) {
  console.error(`\n❌ ${failures} 项蛋类 UnitMass 回归失败`);
  process.exit(1);
}
console.log('\n🎉 蛋类 UnitMass 回归全部通过');
