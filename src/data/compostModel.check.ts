// 堆肥堆配方展开回归：pnpm exec tsx src/data/compostModel.check.ts
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { consumerCards, flowLabel, flowUnitLabel, foodInfos, foods, iconUrl, nameOf, producerCards } from './database';
import dumpedFoodInfos from './oni/dump/foods.json';
import { library } from './library';
import {
  COMPOST_ACTIVE_MASS_KG,
  COMPOST_BUILDING_ID,
  COMPOST_INPUT_RATE_GS,
  compostCategoryOfMaterialId,
  compostInputs,
  compostSteadyStats,
} from './compostModel';
import { driverTransformsConsuming, driverTransformsProducing, processById, processesConsuming, type ProcPort } from './processes';
import { effectiveManualRecipePorts, manualWorkStats } from './manualFabricatorModel';

let fails = 0;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const rateOf = (ports: ProcPort[] | undefined, materialId: string): number => ports?.find((p) => p.materialId === materialId)?.rate ?? 0;

const compostProcesses = [...processById.values()].filter((p) => p.entityId === COMPOST_BUILDING_ID);
check('堆肥堆过程数量 = 具体可堆肥输入数量', compostProcesses.length === compostInputs.length, `got ${compostProcesses.length}/${compostInputs.length}`);
check('旧抽象 Compostable 配方不再进入过程库', !processById.has('b:Compost#0') && processesConsuming('Compostable').every((p) => p.entityId !== COMPOST_BUILDING_ID));
check('堆肥配方不再消费 CompostX 中间物质', compostProcesses.every((p) => p.inputs.every((input) => !input.materialId.startsWith('Compost'))));

for (const materialId of ['ToxicSand', 'RotPile', 'Carrot', 'MushroomSeed', 'EggShell']) {
  const proc = processById.get(`b:Compost:${materialId}`);
  check(`${nameOf(materialId)} 有堆肥堆配方`, !!proc);
  check(`${nameOf(materialId)} 输入 100g/s`, rateOf(proc?.inputs, materialId) === COMPOST_INPUT_RATE_GS, `got ${rateOf(proc?.inputs, materialId)}`);
  check(`${nameOf(materialId)} 输出泥土 100g/s`, rateOf(proc?.outputs, 'Dirt') === 100, `got ${rateOf(proc?.outputs, 'Dirt')}`);
}

const defaultCompost = processById.get('b:Compost:MushroomSeed')!;
const defaultSteady = compostSteadyStats(1);
const litSteady = compostSteadyStats(1.15);
const strongSteady = compostSteadyStats(3.5);
const defaultEffective = effectiveManualRecipePorts(defaultCompost, { attributeLevel: 0, lit: false });
const litEffective = effectiveManualRecipePorts(defaultCompost, { attributeLevel: 0, lit: true });
const strongEffective = effectiveManualRecipePorts(defaultCompost, { attributeLevel: 10, lit: false });
check('持续供料时每个 600 秒活动段最多转化 60kg', COMPOST_ACTIVE_MASS_KG === 60);
check('S0 暗处：600秒转换+20秒翻堆，长期速率 96.774g/s',
  Math.abs(defaultSteady.inputRateGs - 60000 / 620) < 1e-9
  && Math.abs(rateOf(defaultEffective.inputs, 'MushroomSeed') - defaultSteady.inputRateGs) < 1e-9
  && Math.abs(rateOf(defaultEffective.outputs, 'Dirt') - defaultSteady.outputRateGs) < 1e-9,
  JSON.stringify(defaultEffective));
check('翻堆使用力量每点+25%，光照+15%，只缩短停机而不突破活动期100g/s',
  Math.abs(manualWorkStats(defaultCompost, { attributeLevel: 10 }).efficiencyMultiplier - 3.5) < 1e-9
  && Math.abs(rateOf(litEffective.outputs, 'Dirt') - litSteady.outputRateGs) < 1e-9
  && Math.abs(rateOf(strongEffective.outputs, 'Dirt') - strongSteady.outputRateGs) < 1e-9
  && rateOf(litEffective.outputs, 'Dirt') < COMPOST_INPUT_RATE_GS
  && rateOf(strongEffective.outputs, 'Dirt') < COMPOST_INPUT_RATE_GS);
check('75°C 是最低输出温度说明，不会误锁成固定生产温度',
  defaultCompost.note?.includes('最低温度 75°C') === true
  && defaultCompost.outputs.every((port) => port.temperatureC == null));

const seedCompostCard = consumerCards('MushroomSeed').find((card) => card.id === COMPOST_BUILDING_ID);
const dirtFromSeedCard = producerCards('Dirt').find((card) => card.inputs.some((port) => port.id === 'MushroomSeed'));
check('资料卡复用S0暗处长期速率，并保持种子计件单位',
  seedCompostCard?.inputs.some((port) => port.id === 'MushroomSeed' && port.text === '58.06 个/周期') === true
  && seedCompostCard.outputs.some((port) => port.id === 'Dirt' && port.text === '58.06 kg/周期')
  && dirtFromSeedCard?.inputs.some((port) => port.id === 'MushroomSeed' && port.text === '58.06 个/周期') === true,
  JSON.stringify({ seedCompostCard, dirtFromSeedCard }));

check('种子保持计件显示', flowUnitLabel('MushroomSeed') === '个/周期', `got ${flowUnitLabel('MushroomSeed')}`);
check('100g/s 种子输入按 60 个/周期显示', flowLabel('MushroomSeed', COMPOST_INPUT_RATE_GS) === '60 个/周期', `got ${flowLabel('MushroomSeed', COMPOST_INPUT_RATE_GS)}`);
check('堆肥配方使用原物品图标', iconUrl('MushroomSeed') === '/oni-icons/MushroomSeed.png', `got ${iconUrl('MushroomSeed')}`);
check('原物品进入物质库', library.materials.MushroomSeed?.unit === 'count');
check('原物品直接进入堆肥堆', processesConsuming('MushroomSeed').some((p) => p.id === 'b:Compost:MushroomSeed'));
check('不再生成标记堆肥驱动转换', !driverTransformsConsuming('MushroomSeed').some((d) => d.id.startsWith('compost-mark:')));
check('污染土归入废弃物', compostCategoryOfMaterialId('ToxicSand') === 'waste');
check('腐烂物归入废弃物', compostCategoryOfMaterialId('RotPile') === 'waste');
check('夜幕菇孢子归入种子', compostCategoryOfMaterialId('MushroomSeed') === 'seed');
check('毛刺浆果归入食物', compostCategoryOfMaterialId('PrickleFruit') === 'food');
check('植物外壳归入外壳', compostCategoryOfMaterialId('PlantFiber') === 'shell');
const categoryCounts = Object.fromEntries(['waste', 'seed', 'food', 'shell', 'other'].map((category) => [category, compostInputs.filter((input) => input.recipeCategory === category).length]));
check('所有堆肥物均进入分类', Object.values(categoryCounts).reduce((sum, count) => sum + count, 0) === compostInputs.length, JSON.stringify(categoryCounts));
check('堆肥分类数量稳定', JSON.stringify(categoryCounts) === JSON.stringify({ waste: 2, seed: 50, food: 62, shell: 6, other: 1 }), JSON.stringify(categoryCounts));
const missingIcons = compostInputs
  .map((input) => input.materialId)
  .filter((materialId) => !existsSync(join(process.cwd(), 'public', iconUrl(materialId))));
check('所有堆肥输入都有图标', missingIcons.length === 0, missingIcons.map(nameOf).join('、'));
const nonRotFoodIds = [
  'FieldRation',
  'BasicForagePlant',
  'ForestForagePlant',
  'SwampForagePlant',
  'IceCavesForagePlant',
  'GardenForagePlant',
  'Pemmican',
  'MusselTongue',
  'FruitCake',
];
check('9 种 CanRot=false 食物真值已进入规范化数据', nonRotFoodIds.every((id) => foods.find((food) => food.id === id)?.canRot === false));
check('CanRot=false 食物不再生成腐烂转换', nonRotFoodIds.every((id) =>
  !driverTransformsConsuming(id).some((transform) => transform.id === `spoil:${id}`)));
const perishableFoodItems = foodInfos.filter((food) => food.canRot !== false && typeof food.spoilCycles === 'number' && food.spoilCycles > 0);
const spoilTransforms = perishableFoodItems.flatMap((food) =>
  driverTransformsConsuming(food.id).filter((transform) => transform.id === `spoil:${food.id}`),
);
check('所有带正腐烂时间且 CanRot 的 FoodInfo 项都有腐烂物去处', spoilTransforms.length === perishableFoodItems.length, `got ${spoilTransforms.length}/${perishableFoodItems.length}`);
check('食物腐烂保持质量 1:1', spoilTransforms.every((transform) => transform.target === 'RotPile' && transform.ratio === 1));
check('食物腐烂不显示热量到质量的伪比值', spoilTransforms.every((transform) => transform.hideRatio === true));
check('食物腐烂在画布只显示简洁名称', spoilTransforms.every((transform) =>
  transform.short === '食物腐烂' && transform.nameOnly === true && transform.icon == null));
check('腐烂物可由所有可腐烂 FoodInfo 项产生', driverTransformsProducing('RotPile').filter((transform) => transform.id.startsWith('spoil:')).length === perishableFoodItems.length);
const rotPileDecay = driverTransformsConsuming('RotPile').find((transform) => transform.id === 'decay:RotPile');
check('腐烂物经过 1 周期自然分解为等质量污染土',
  rotPileDecay?.target === 'ToxicSand'
  && rotPileDecay.ratio === 1
  && rotPileDecay.note?.includes('1 周期') === true,
  JSON.stringify(rotPileDecay));
check('腐烂物自然分解在画布只显示简洁名称',
  rotPileDecay?.short === '自然分解'
  && rotPileDecay.nameOnly === true
  && rotPileDecay.hideRatio === true
  && rotPileDecay.icon == null,
  JSON.stringify(rotPileDecay));
check('污染土来源包含腐烂物自然分解',
  driverTransformsProducing('ToxicSand').some((transform) => transform.id === 'decay:RotPile'));
const carrotSpoil = driverTransformsConsuming('Carrot').find((transform) => transform.id === 'spoil:Carrot');
check('羽叶果薯腐败说明包含 16 周期', carrotSpoil?.note?.includes('16 周期') === true, carrotSpoil?.note);
const zeroCaloriePerishableIds = dumpedFoodInfos
  .filter((food) => food.calories === 0 && food.spoilTime_s > 0)
  .map((food) => food.id);
const zeroCaloriePerishables = foodInfos.filter((food) => food.calories === 0 && (food.spoilCycles ?? 0) > 0);
check('游戏导出确认有 8 种 0 kcal 但带正腐烂时间的 FoodInfo 项',
  zeroCaloriePerishableIds.length === 8
  && zeroCaloriePerishableIds.includes('ButterflyPlantSeed')
  && zeroCaloriePerishableIds.includes('DinosaurMeat'),
  JSON.stringify(zeroCaloriePerishableIds));
check('游戏数据中的 8 种 0 kcal 可腐烂物全部进入规范化数据',
  JSON.stringify(zeroCaloriePerishables.map((food) => food.id)) === JSON.stringify(zeroCaloriePerishableIds)
  && zeroCaloriePerishables.every((food) => {
    const dumped = dumpedFoodInfos.find((candidate) => candidate.id === food.id);
    return food.spoilCycles === (dumped?.spoilTime_s ?? 0) / 600;
  }),
  JSON.stringify(zeroCaloriePerishables));
check('0 kcal 可腐烂物不会混入复制人可食用列表',
  zeroCaloriePerishableIds.every((id) => !foods.some((food) => food.id === id)));
check('0 kcal 可腐烂物保持自身物理单位',
  flowUnitLabel('DinosaurMeat') === 'kg/周期'
  && flowUnitLabel('ButterflyPlantSeed') === '个/周期',
  `${flowUnitLabel('DinosaurMeat')} / ${flowUnitLabel('ButterflyPlantSeed')}`);
check('8 种 0 kcal 可腐烂物都有腐烂驱动',
  zeroCaloriePerishableIds.every((id) => driverTransformsConsuming(id).some((transform) => transform.id === `spoil:${id}`)),
  zeroCaloriePerishableIds.filter((id) => !driverTransformsConsuming(id).some((transform) => transform.id === `spoil:${id}`)).join('、'));
const dinosaurMeat = foodInfos.find((food) => food.id === 'DinosaurMeat');
const dinosaurMeatSpoil = driverTransformsConsuming('DinosaurMeat')
  .find((transform) => transform.id === 'spoil:DinosaurMeat');
check('0 kcal 硬肉仍保留 4 周期腐烂数据', dinosaurMeat?.calories === 0 && dinosaurMeat.spoilCycles === 4, JSON.stringify(dinosaurMeat));
check('硬肉可选食物腐烂驱动',
  dinosaurMeatSpoil?.target === 'RotPile'
  && dinosaurMeatSpoil.ratio === 1
  && dinosaurMeatSpoil.note?.includes('4 周期') === true,
  JSON.stringify(dinosaurMeatSpoil));
const mimilletSpoil = driverTransformsConsuming('ButterflyPlantSeed')
  .find((transform) => transform.id === 'spoil:ButterflyPlantSeed');
check('拟种可选 8 周期食物腐烂驱动',
  mimilletSpoil?.target === 'RotPile'
  && mimilletSpoil.ratio === 1
  && mimilletSpoil.note?.includes('8 周期') === true,
  JSON.stringify(mimilletSpoil));
const smokedVegetables = foods.find((food) => food.id === 'SmokedVegetables');
check('爆米花精确热量=2862.5 kcal/kg', smokedVegetables?.calories === 2862.5, `got ${smokedVegetables?.calories}`);
check('真实食物不再生成供给 Food 代理转换', foods.every((food) => (
  !driverTransformsConsuming(food.id).some((transform) => transform.id.startsWith('food:'))
)));

console.log(fails === 0 ? '\n堆肥堆模型 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
