// 跑：npx tsx src/data/plantModel.check.ts
import {
  plantPorts, DEFAULT_PLANT_CONFIG, POLLINATORS, pollinatorTendingRateForPlant,
  plantAllowsPollination, plantPollinationTargetCount, plantPollinatorKeys,
  normalizePlantPollination, naturalDropRatio,
  SEA_FAIRY_MASS_KG,
  VINE_MAX_BRANCHES, VINE_SEED_DROP_MULTIPLIER,
  OXY_CORAL_LIME_G_S, OXY_CORAL_OXYGEN_G_S, OXY_CORAL_SALT_WATER_G_S,
  OXYFERN_CO2_G_S, OXYFERN_DIRT_G_S, OXYFERN_OXYGEN_G_S, OXYFERN_WATER_G_S,
  SPACE_TREE_SNOW_G_S,
  farmStationToolsPerCycle, farmStationToolsRateGs, harvestSeedChance, plantAllowsFarmStation, plantAllowsMutation,
  plantHarvestModeAvailability, plantHarvestModeOf,
  WHEEZEWORT_DOMESTIC_GAS_G_S, WHEEZEWORT_ENVIRONMENT_OPTIONS, WHEEZEWORT_GAS_OPTIONS,
  WHEEZEWORT_MAX_GAS_CONDENSATION_C, WHEEZEWORT_PHOSPHORITE_G_S,
  WHEEZEWORT_WILD_GAS_G_S, normalizeWheezewortGasId, wheezewortCoolingKDTUPerS,
} from './plantModel';
import { library } from './library';
import { driverTransformsConsuming } from './processes';
import { SPACE_TREE_NECTAR_FEED_ID } from './specialMaterials';
import { FARM_STATION_TOOLS_MASS_KG, FARM_STATION_TOOLS_MATERIAL_ID } from './specialMaterials';
import { MIMIKA_TENDING_ID } from './virtualResources';
import type { PlantConfig } from '../types';
import { flowDisplayValue, flowLabel, flowToGs, flowUnitLabel, flowUnitOf, materials, nameOf, visiblePlants } from './database';
import { itemMaterialDisplayName } from './itemMaterialDisplay';

let fails = 0;
const r3 = (n: number) => Math.round(n * 1e4) / 1e4;
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
const check = (label: string, cond: boolean, got?: unknown) => {
  console.log(`   ${cond ? '✅' : '❌'} ${label}${cond ? '' : `  得到 ${JSON.stringify(got)}`}`);
  if (!cond) fails++;
};
const cfg = (o: Partial<PlantConfig>): PlantConfig => ({ ...DEFAULT_PLANT_CONFIG, ...o });
const out = (ports: ReturnType<typeof plantPorts>, mat: string) => ports.outputs.find((x) => x.materialId === mat)?.rate ?? 0;
const inp = (ports: ReturnType<typeof plantPorts>, mat: string) => ports.inputs.find((x) => x.materialId === mat)?.rate ?? 0;
const kgc = (gs: number) => gs * 600 / 1000;
const countc = (ports: ReturnType<typeof plantPorts>, mat: string, massKg = 1) => kgc(out(ports, mat)) / massKg;

console.log('\n— 毛刺花 PrickleFlower（PrickleFruit 1/3600s, 浇水, 外壳48, 掉种）—');
const base = plantPorts('PrickleFlower', cfg({}));
const baseCrop = 1000 / 3600; // g/s（1/3600 收割频率 × 1 单位 × 1000）
check('原种·人工 主作物 = 1/3600/s', r3(out(base, 'PrickleFruit')) === r3(baseCrop), out(base, 'PrickleFruit'));
check('原种·人工 有浇水输入', base.inputs.length > 0, base.inputs);

const wild = plantPorts('PrickleFlower', cfg({ wild: true }));
check('野生 主作物 = ×0.25', r3(out(wild, 'PrickleFruit')) === r3(baseCrop * 0.25), out(wild, 'PrickleFruit'));
check('野生 无输入端口', wild.inputs.length === 0, wild.inputs);

const bountiful = plantPorts('PrickleFlower', cfg({ mutation: 'loadedWithFruit' }));
check('旺盛 主作物 = ×2', r3(out(bountiful, 'PrickleFruit')) === r3(baseCrop * 2), out(bountiful, 'PrickleFruit'));
check('旺盛 施肥 ×1.2', r3(inp(bountiful, 'PhosphoriteOre') || inp(bountiful, base.inputs[0]?.materialId)) === r3((base.inputs[0]?.rate ?? 0) * 1.2), bountiful.inputs);
check('旺盛 = 不育（sterile）', bountiful.meta.sterile === true, bountiful.meta);

const boost = plantPorts('PrickleFlower', cfg({ farmStation: true, pollination: 'grubgrub' }));
check('农业站+Grubgrub 增速 = ×2.5', boost.meta.growthSpeedMul === 2.5, boost.meta.growthSpeedMul);
check('增速后主作物 = ×2.5', r3(out(boost, 'PrickleFruit')) === r3(baseCrop * 2.5), out(boost, 'PrickleFruit'));
for (const [level, expectedItemsPerCycle] of [[0, 1], [5, 2 / 3], [10, 0.5]] as const) {
  const farm = plantPorts('PrickleFlower', cfg({ farmStation: true, farmStationFarmingLevel: level }));
  check(`农业站属性${level}：微肥=${r3(expectedItemsPerCycle)}个/周期`,
    r3(kgc(inp(farm, FARM_STATION_TOOLS_MATERIAL_ID)) / FARM_STATION_TOOLS_MASS_KG) === r3(expectedItemsPerCycle)
      && r3(inp(farm, FARM_STATION_TOOLS_MATERIAL_ID)) === r3(farmStationToolsRateGs(level))
      && r3(farmStationToolsPerCycle(level)) === r3(expectedItemsPerCycle),
    farm.inputs);
}
const wildFarm = plantPorts('PrickleFlower', cfg({ wild: true, farmStation: true, farmStationFarmingLevel: 5 }));
check('野生植物获得农业站增速时仍支付微肥', r3(kgc(inp(wildFarm, FARM_STATION_TOOLS_MATERIAL_ID)) / FARM_STATION_TOOLS_MASS_KG) === r3(2 / 3), wildFarm.inputs);

const expectedPlantsWithoutFarmStation = [
  'BasicSingleHarvestPlant',
  'ColdBreather',
  'DewDripperPlant',
  'Dinofern',
  'OxyCoral',
  'Oxyfern',
  'SaltySticksPlant',
  'TubeWorm',
].sort();
check('反编译确认的8种不可农业站照料植物完整匹配',
  visiblePlants.filter((plant) => !plantAllowsFarmStation(plant.id)).map((plant) => plant.id).sort().join(',')
    === expectedPlantsWithoutFarmStation.join(','),
  visiblePlants.filter((plant) => !plantAllowsFarmStation(plant.id)).map((plant) => plant.id).sort());

for (const [plantId, cropId] of [
  ['BasicSingleHarvestPlant', 'BasicPlantFood'],
  ['DewDripperPlant', 'DewDrip'],
  ['SaltySticksPlant', 'SaltySticksFood'],
  ['TubeWorm', 'Polypropylene'],
] as const) {
  const normal = plantPorts(plantId, cfg({}));
  const forcedFarm = plantPorts(plantId, cfg({ farmStation: true }));
  check(`${plantId} 不允许农业站强化`,
    !plantAllowsFarmStation(plantId)
      && forcedFarm.meta.growthSpeedMul === normal.meta.growthSpeedMul
      && inp(forcedFarm, FARM_STATION_TOOLS_MATERIAL_ID) === 0
      && r3(out(forcedFarm, cropId)) === r3(out(normal, cropId)),
    forcedFarm);
}

const exuberant = plantPorts('PrickleFlower', cfg({ mutation: 'rottenHeaps' }));
check('茂盛 成熟 ×0.25 → 主作物 ×4', r3(out(exuberant, 'PrickleFruit')) === r3(baseCrop * 4), out(exuberant, 'PrickleFruit'));
check('茂盛 副产 腐烂污泥 = 4×(收割频率×4)', r3(out(exuberant, 'RotPile')) === r3(4 * (4 / 3600) * 1000), out(exuberant, 'RotPile'));

const shell = plantPorts('PrickleFlower', cfg({ considerShell: true }));
check('考虑外壳 → PlantFiber = 48×收割频率', r3(out(shell, 'PlantFiber')) === r3((48 / 3600) * 1000), out(shell, 'PlantFiber'));

const seeds = plantPorts('PrickleFlower', cfg({ considerSeeds: true, farmingLevel: 10 }));
check('考虑种子(等级10) → 概率 0.43×收割频率', r3(out(seeds, 'PrickleFlowerSeed')) === r3((0.43 / 3600) * 1000), out(seeds, 'PrickleFlowerSeed'));
check('种子概率等级27=99.1%、等级28起封顶100%', harvestSeedChance(27) === 0.991 && harvestSeedChance(28) === 1 && harvestSeedChance(30) === 1);
const seeds30 = plantPorts('PrickleFlower', cfg({ considerSeeds: true, farmingLevel: 30 }));
check('普通植物等级30每次收获最多1颗种子', r3(out(seeds30, 'PrickleFlowerSeed')) === r3((1 / 3600) * 1000), seeds30.outputs);
const seedsMut = plantPorts('PrickleFlower', cfg({ considerSeeds: true, farmingLevel: 10, mutation: 'loadedWithFruit' }));
check('变异株不育 → 无种子', out(seedsMut, 'PrickleFlowerSeed') === 0, seedsMut.outputs);
const natural = plantPorts('PrickleFlower', cfg({ harvestMode: 'natural', considerSeeds: true, farmingLevel: 30, considerShell: true }));
check('普通作物自然掉落周期=生长6+等待4=10周期',
  natural.meta.harvestMode === 'natural'
    && natural.meta.growthCycles === 6
    && natural.meta.harvestWaitCycles === 4
    && natural.meta.harvestCycleCycles === 10
    && r3(kgc(out(natural, 'PrickleFruit'))) === 0.1,
  natural.meta);
check('自然掉落只按10%基础概率掉种，不享受耕种等级且不产植物外壳',
  r3(countc(natural, 'PrickleFlowerSeed')) === 0.01 && out(natural, 'PlantFiber') === 0,
  natural.outputs);
check('成熟等待期间每株水肥输入保持不变',
  natural.inputs.every((port) => r3(port.rate) === r3(base.inputs.find((item) => item.materialId === port.materialId)?.rate ?? -1)),
  natural.inputs);
const naturalBoost = plantPorts('PrickleFlower', cfg({ harvestMode: 'natural', farmStation: true }));
check('生长加速只缩短生长段：自然掉落周期=3+4=7，而不是整段减半',
  naturalBoost.meta.growthCycles === 3 && naturalBoost.meta.harvestCycleCycles === 7,
  naturalBoost.meta);
const juicyFruit = plantPorts('PrickleFlower', cfg({ mutation: 'heavyFruit', harvestMode: 'manual' }));
check('硕果变异强制成熟即掉落，等待为0且不能切回人工收割',
  plantHarvestModeAvailability('PrickleFlower', { mutation: 'heavyFruit' }) === 'forced-natural'
    && plantHarvestModeOf('PrickleFlower', cfg({ mutation: 'heavyFruit', harvestMode: 'manual' })) === 'natural'
    && juicyFruit.meta.harvestWaitCycles === 0
    && r3(out(juicyFruit, 'PrickleFruit')) === r3(out(base, 'PrickleFruit')),
  juicyFruit.meta);

console.log('\n— 释气草 GasGrass（PlantFiber 400/2400s, 氯+泥土）—');
const gg = plantPorts('GasGrass', cfg({}));
check('原种 主作物 PlantFiber = 400/2400×1000 g/s', r3(out(gg, 'PlantFiber')) === r3((400 / 2400) * 1000), out(gg, 'PlantFiber'));
check('有 氯/泥土 输入', gg.inputs.length === 2, gg.inputs);
const ggWild = plantPorts('GasGrass', cfg({ wild: true }));
check('野生 无输入', ggWild.inputs.length === 0, ggWild.inputs);
check('野生 PlantFiber ×0.25', r3(out(ggWild, 'PlantFiber')) === r3((400 / 2400) * 1000 * 0.25), out(ggWild, 'PlantFiber'));

console.log('\n— 巨蕨 Dinofern（从环境抽氯气）—');
const dinofern = plantPorts('Dinofern', cfg({}));
check('人工巨蕨 输入氯气 54kg/周期', r3(kgc(inp(dinofern, 'ChlorineGas'))) === 54, dinofern.inputs);
check('人工巨蕨 输出巨蕨谷粒 4kg/周期', r3(kgc(out(dinofern, 'FernFood'))) === 4, dinofern.outputs);
const dinofernFarm = plantPorts('Dinofern', cfg({ farmStation: true }));
check('巨蕨不吃微肥且不被农业站加速', !inp(dinofernFarm, FARM_STATION_TOOLS_MATERIAL_ID) && r3(kgc(inp(dinofernFarm, 'ChlorineGas'))) === 54 && r3(kgc(out(dinofernFarm, 'FernFood'))) === 4, dinofernFarm);
const dinofernWild = plantPorts('Dinofern', cfg({ wild: true }));
check('野生巨蕨 输入氯气 13.5kg/周期', r3(kgc(inp(dinofernWild, 'ChlorineGas'))) === 13.5, dinofernWild.inputs);
check('野生巨蕨 输出巨蕨谷粒 1kg/周期', r3(kgc(out(dinofernWild, 'FernFood'))) === 1, dinofernWild.outputs);

console.log('\n— 环境气体消耗植物（反编译 ElementConsumer 校准）—');
const saltPlant = plantPorts('SaltPlant', cfg({}));
check('沙盐藤 输入氯气 3.6kg/周期', r3(kgc(inp(saltPlant, 'ChlorineGas'))) === 3.6, saltPlant.inputs);
check('沙盐藤 输入沙子 7kg/周期', r3(kgc(inp(saltPlant, 'Sand'))) === 7, saltPlant.inputs);
check('沙盐藤 输出盐 10.833kg/周期', r3(kgc(out(saltPlant, 'Salt'))) === r3(65 / 6), saltPlant.outputs);
const saltPlantWild = plantPorts('SaltPlant', cfg({ wild: true }));
check('野生沙盐藤 氯气不降速（仍 3.6kg/周期）', r3(kgc(inp(saltPlantWild, 'ChlorineGas'))) === 3.6, saltPlantWild.inputs);
check('野生沙盐藤 无沙子输入，盐产出×0.25', inp(saltPlantWild, 'Sand') === 0 && r3(kgc(out(saltPlantWild, 'Salt'))) === r3(65 / 24), saltPlantWild);
const blueGrass = plantPorts('BlueGrass', cfg({}));
check('气囊芦荟 输入CO₂ 1.2kg/周期', r3(kgc(inp(blueGrass, 'CarbonDioxide'))) === 1.2, blueGrass.inputs);
check('气囊芦荟 输入冰 20kg/周期', r3(kgc(inp(blueGrass, 'Ice'))) === 20, blueGrass.inputs);
const blueGrassWild = plantPorts('BlueGrass', cfg({ wild: true }));
check('野生气囊芦荟 输入CO₂ 0.3kg/周期', r3(kgc(inp(blueGrassWild, 'CarbonDioxide'))) === 0.3, blueGrassWild.inputs);
const filterPlant = plantPorts('FilterPlant', cfg({}));
check('仙水掌 输入氧气 5kg/周期', r3(kgc(inp(filterPlant, 'Oxygen'))) === 5, filterPlant.inputs);
const filterPlantWild = plantPorts('FilterPlant', cfg({ wild: true }));
check('野生仙水掌 氧气不降速（仍 5kg/周期）', r3(kgc(inp(filterPlantWild, 'Oxygen'))) === 5, filterPlantWild.inputs);

console.log('\n— 露饵花 FlyTrapPlant（食肉·活体捕食模型）—');
const ftIdle = plantPorts('FlyTrapPlant', cfg({}));
check('未选猎物 → 无产出', ftIdle.outputs.length === 0 && ftIdle.inputs.length === 0, ftIdle);
check('meta.carnivore=flytrap', ftIdle.meta.carnivore === 'flytrap', ftIdle.meta);
const ft = plantPorts('FlyTrapPlant', cfg({ prey: 'Mosquito' }));
check('选蚋虱·人工 出琥珀 264/12周期=36.67 g/s', r3(out(ft, 'Amber')) === r3(264 / 12 * 1000 / 600), out(ft, 'Amber'));
check('选蚋虱 吃活体蚋虱(LiveMosquito)', inp(ft, 'LiveMosquito') > 0, ft.inputs);
const ftBee = plantPorts('FlyTrapPlant', cfg({ prey: 'Bee' }));
check('露饵花可吃辐射蜂(LiveBee)', inp(ftBee, 'LiveBee') > 0 && out(ftBee, 'Amber') > 0, ftBee);
const ftMimika = plantPorts('FlyTrapPlant', cfg({ prey: 'Butterfly' }));
check('露饵花可直接消耗拟芽输出的拟蛾',
  inp(ftMimika, 'Butterfly') > 0 && out(ftMimika, 'Amber') > 0,
  ftMimika);
const ftWild = plantPorts('FlyTrapPlant', cfg({ prey: 'Mosquito', wild: true }));
check('野生消化×4慢 → 琥珀 = 人工 ÷4', r3(out(ftWild, 'Amber')) === r3(out(ft, 'Amber') / 4), out(ftWild, 'Amber'));
const ftSeeds30 = plantPorts('FlyTrapPlant', cfg({ prey: 'Mosquito', considerSeeds: true, farmingLevel: 30 }));
check('露饵花等级30每次消化最多1颗种子', r3(countc(ftSeeds30, 'FlyTrapPlantSeed')) === r3(1 / 12), ftSeeds30.outputs);
const ftNatural = plantPorts('FlyTrapPlant', cfg({ prey: 'Mosquito', harvestMode: 'natural', considerSeeds: true, farmingLevel: 30 }));
check('露饵花自然掉落按消化12+等待4=16周期重新捕食，并只按10%基础概率掉种',
  ftNatural.meta.harvestCycleCycles === 16
    && r3(kgc(out(ftNatural, 'Amber'))) === r3(264 / 16)
    && r3(countc(ftNatural, 'FlyTrapPlantSeed')) === r3(0.1 / 16),
  ftNatural);
console.log('\n— 土星动物捕草 CritterTrapPlant（食肉·陆地类+水/氢）—');
const ct = plantPorts('CritterTrapPlant', cfg({ prey: 'Hatch' }));
check('土星动物捕草关闭通用自然掉落，旧自然设置仍按人工周期',
  plantHarvestModeAvailability('CritterTrapPlant') === 'unsupported'
    && plantHarvestModeOf('CritterTrapPlant', cfg({ harvestMode: 'natural' })) === 'manual'
    && plantPorts('CritterTrapPlant', cfg({ prey: 'Hatch', harvestMode: 'natural' })).meta.harvestWaitCycles === 0,
  ct.meta);
check('选哈奇 每次消化产10kg植物肉、人工30周期=0.3333kg/周期',
  ct.meta.cropPerHarvest === 10 && r3(kgc(out(ct, 'PlantMeat'))) === r3(10 / 30),
  { cropPerHarvest: ct.meta.cropPerHarvest, rateKgCycle: kgc(out(ct, 'PlantMeat')) });
check('排氢气 25kg/周期=41.67 g/s', r3(out(ct, 'Hydrogen')) === r3(1000 / 24), out(ct, 'Hydrogen'));
check('耗污水 10kg/周期=16.67 g/s', r3(inp(ct, 'DirtyWater')) === r3(1000 / 60), inp(ct, 'DirtyWater'));
check('吃活体哈奇(LiveHatch)', inp(ct, 'LiveHatch') > 0, ct.inputs);
const ctBeeBaby = plantPorts('CritterTrapPlant', cfg({ prey: 'BeeBaby' }));
check('土星动物捕草可吃辐射蜂幼虫(LiveBeeBaby)', inp(ctBeeBaby, 'LiveBeeBaby') > 0 && out(ctBeeBaby, 'Hydrogen') > 0, ctBeeBaby);
const ctOldBeeSpecies = plantPorts('CritterTrapPlant', cfg({ prey: 'Bee' }));
check('捕草不把旧物种 id Bee 回退解析为当前猎物 BeeBaby',
  ctOldBeeSpecies.inputs.length === 0 && ctOldBeeSpecies.outputs.length === 0,
  ctOldBeeSpecies);
// 氢气在消化中恒定；人工污水同样是固定速率，野生则完全免灌溉。猎物/肉随消化速度变 → 野生氢气/动物比=人工4倍。
const ctH2 = (o: Partial<PlantConfig>) => r3(out(plantPorts('CritterTrapPlant', cfg({ prey: 'Hatch', ...o })), 'Hydrogen'));
const ctPrey = (o: Partial<PlantConfig>) => inp(plantPorts('CritterTrapPlant', cfg({ prey: 'Hatch', ...o })), 'LiveHatch');
check('氢气恒定41.67(农业站/野生不变)', ctH2({}) === r3(1000 / 24) && ctH2({ farmStation: true }) === r3(1000 / 24) && ctH2({ wild: true }) === r3(1000 / 24));
check('农业站 → 氢气不变·吃小动物×2', r3(ctPrey({ farmStation: true })) === r3(ctPrey({}) * 2));
check('野生 → 氢气不变·吃小动物÷4(氢/动物比4×)', r3(ctPrey({ wild: true })) === r3(ctPrey({}) / 4));
const ctWild = plantPorts('CritterTrapPlant', cfg({ prey: 'Hatch', wild: true }));
check('野生捕草120周期产10kg植物肉且不消耗污染水',
  ctWild.meta.cropPerHarvest === 10
    && r3(kgc(out(ctWild, 'PlantMeat'))) === r3(10 / 120)
    && inp(ctWild, 'DirtyWater') === 0,
  ctWild);
const ctStaleMutation = plantPorts('CritterTrapPlant', cfg({ prey: 'Hatch', mutation: 'loadedWithFruit' }));
check('捕草没有 MutantPlant：禁止变异并忽略旧画布残留变异配置',
  !plantAllowsMutation('CritterTrapPlant')
    && r3(out(ctStaleMutation, 'PlantMeat')) === r3(out(ct, 'PlantMeat'))
    && ctStaleMutation.meta.sterile === false
    && ctStaleMutation.meta.mutationName == null,
  ctStaleMutation.meta);
check('露饵花仅活体输入(无水肥)', ft.inputs.length === 1 && ft.inputs[0].materialId === 'LiveMosquito', ft.inputs);
// 露饵花保留通用增速/变异；土星动物捕草则由 prefab 明确排除变异。
const baseAmber = out(ft, 'Amber');
check('农业站 → 消化×2(琥珀×2)', r3(out(plantPorts('FlyTrapPlant', cfg({ prey: 'Mosquito', farmStation: true })), 'Amber')) === r3(baseAmber * 2));
check('变异富饶 → 产量×2', r3(out(plantPorts('FlyTrapPlant', cfg({ prey: 'Mosquito', mutation: 'loadedWithFruit' })), 'Amber')) === r3(baseAmber * 2));
check('变异旺盛 → 成熟×0.25=消化快4倍(琥珀×4)', r3(out(plantPorts('FlyTrapPlant', cfg({ prey: 'Mosquito', mutation: 'rottenHeaps' })), 'Amber')) === r3(baseAmber * 4));
const mk = plantPorts('FlyTrapPlant', cfg({ prey: 'Mosquito', pollination: 'mimika' }));
check('拟蛾授粉 → +25%增速 + 普通拟蛾照料输入',
  r3(out(mk, 'Amber')) === r3(baseAmber * 1.25)
    && r3(kgc(inp(mk, MIMIKA_TENDING_ID))) === 1,
  mk.inputs);

console.log('\n— 拟蛾授粉供给链（普通拟蛾照料资源）—');
check('拟蛾物质名称不添加“活体”前缀', nameOf('Butterfly') === '拟蛾', nameOf('Butterfly'));
const mimika = plantPorts('PrickleFlower', cfg({ pollination: 'mimika' }));
const mimikaTending = mimika.inputs.find((p) => p.materialId === MIMIKA_TENDING_ID);
check('选拟蛾 → 每株每周期消耗1次拟蛾照料', r3(kgc(inp(mimika, MIMIKA_TENDING_ID))) === 1, mimikaTending);
check('拟蛾照料端口携带普通物质流计算证据', mimikaTending?.calculation?.kind === 'pollination-service', mimikaTending);
check('照料需求保留原始每周期1次来源，公开g/s数值不变',
  mimikaTending?.calculation?.kind === 'pollination-service'
    && mimikaTending.calculation.fullCoverageVisitsPerCycle === 1
    && mimikaTending.rate === 1.6666666666666667,
  mimikaTending);
check('选拟蛾 仍 +25% 增速', mimika.meta.growthSpeedMul === 1.25, mimika.meta.growthSpeedMul);
const legacyPartialMimika = plantPorts('PrickleFlower', cfg({ pollination: 'mimika', pollinationCoverage: 0.5 }));
check('旧画布的部分覆盖率字段被模型忽略，仍按完整授粉计算',
  legacyPartialMimika.meta.growthSpeedMul === 1.25
    && r3(kgc(inp(legacyPartialMimika, MIMIKA_TENDING_ID))) === 1,
  legacyPartialMimika);
const bp = plantPorts('ButterflyPlant', cfg({}));
check('拟芽缺省走完整生命周期：产0.2拟种/周期且不直接输出拟蛾',
  r3(kgc(out(bp, 'ButterflyPlantSeed'))) === 0.2 && out(bp, 'Butterfly') === 0,
  bp.outputs);
check('拟芽完整生命周期默认提供10次拟蛾照料/周期', r3(kgc(out(bp, MIMIKA_TENDING_ID))) === 10, bp.outputs);
const budTending = bp.outputs.find((port) => port.materialId === MIMIKA_TENDING_ID);
check('拟芽照料输出保留原始每周期10次来源，公开g/s数值不变',
  budTending?.calculation?.kind === 'tending-output'
    && budTending.calculation.visitsPerCycle === 10
    && budTending.rate === 16.666666666666668,
  budTending);
check('拟芽只接受两种异化虫授粉，不接受拟蛾授粉',
  plantPollinatorKeys('ButterflyPlant').join(',') === 'sweetle,grubgrub'
    && normalizePlantPollination('ButterflyPlant', 'mimika') == null
    && normalizePlantPollination('ButterflyPlant', 'sweetle') === 'sweetle'
    && normalizePlantPollination('ButterflyPlant', 'grubgrub') === 'grubgrub',
  plantPollinatorKeys('ButterflyPlant'));
const bpStaleMimikaPollination = plantPorts('ButterflyPlant', cfg({ pollination: 'mimika' }));
check('拟芽旧配置中的拟蛾授粉被归一化：无拟蛾照料输入且不获得+25%增速',
  inp(bpStaleMimikaPollination, MIMIKA_TENDING_ID) === 0
    && bpStaleMimikaPollination.meta.growthSpeedMul === 1
    && r3(kgc(out(bpStaleMimikaPollination, 'ButterflyPlantSeed'))) === 0.2,
  bpStaleMimikaPollination);
const bpLive = plantPorts('ButterflyPlant', cfg({ mimikaOutput: 'live', provideTending: true }));
check('拟芽输出拟蛾时可同时提供拟蛾照料',
  r3(kgc(out(bpLive, 'Butterfly'))) === 0.2
    && out(bpLive, 'ButterflyPlantSeed') === 0
    && r3(kgc(out(bpLive, MIMIKA_TENDING_ID))) === 10,
  bpLive.outputs);
const bpLiveNoTending = plantPorts('ButterflyPlant', cfg({ mimikaOutput: 'live', provideTending: false }));
check('拟芽输出拟蛾时可独立关闭照料',
  r3(kgc(out(bpLiveNoTending, 'Butterfly'))) === 0.2
    && out(bpLiveNoTending, MIMIKA_TENDING_ID) === 0,
  bpLiveNoTending.outputs);
const bpNoTending = plantPorts('ButterflyPlant', cfg({ mimikaOutput: 'seed', provideTending: false }));
check('拟芽完整生命周期可关闭照料但仍产拟种',
  out(bpNoTending, MIMIKA_TENDING_ID) === 0 && r3(kgc(out(bpNoTending, 'ButterflyPlantSeed'))) === 0.2,
  bpNoTending.outputs);
const bpWild = plantPorts('ButterflyPlant', cfg({ wild: true }));
check('野生拟芽 拟种产率×0.25，照料仍按开启项固定10次/周期',
  r3(kgc(out(bpWild, 'ButterflyPlantSeed'))) === 0.05
    && r3(kgc(out(bpWild, MIMIKA_TENDING_ID))) === 10,
  bpWild.outputs);
const bpStaleMutation = plantPorts('ButterflyPlant', cfg({ mutation: 'loadedWithFruit' }));
check('拟芽没有 MutantPlant：禁止变异并忽略旧画布残留配置',
  !plantAllowsMutation('ButterflyPlant')
    && r3(kgc(out(bpStaleMutation, 'ButterflyPlantSeed'))) === 0.2
    && bpStaleMutation.meta.sterile === false
    && bpStaleMutation.meta.mutationName == null,
  bpStaleMutation);

console.log('\n— 甜素甲虫/虫果果虫授粉（普通照料资源）—');
for (const key of ['sweetle', 'grubgrub'] as const) {
  const pol = POLLINATORS[key];
  const pp = plantPorts('PrickleFlower', cfg({ pollination: key }));
  check(`选${pol.label} → 每株每周期消耗1次对应照料`,
    r3(kgc(inp(pp, pol.tendingMaterial))) === 1,
    pp.inputs);
  check(`选${pol.label} 仍 +${pol.boost * 100}% 增速`, pp.meta.growthSpeedMul === 1 + pol.boost, pp.meta.growthSpeedMul);
}

console.log('\n— 汗甜玉米 Sweatcorn（必须授粉才生长）—');
const cornIdle = plantPorts('GardenFoodPlant', cfg({}));
check('汗甜玉米未授粉 → 停止生长，无汗甜玉米输出', out(cornIdle, 'GardenFoodPlantFood') === 0 && cornIdle.meta.missingRequiredPollination === true, cornIdle);
check('汗甜玉米未授粉 → 不消耗泥炭', inp(cornIdle, 'Peat') === 0, cornIdle.inputs);
const cornMimika = plantPorts('GardenFoodPlant', cfg({ pollination: 'mimika' }));
check('汗甜玉米拟蛾授粉 → 恢复产出且 +25% 增速', r3(out(cornMimika, 'GardenFoodPlantFood')) === r3((1 / 1800) * 1000 * 1.25) && cornMimika.meta.growthSpeedMul === 1.25, cornMimika);
check('汗甜玉米拟蛾授粉 → 有普通拟蛾照料输入', r3(kgc(inp(cornMimika, MIMIKA_TENDING_ID))) === 1, cornMimika.inputs);
const cornGrub = plantPorts('GardenFoodPlant', cfg({ pollination: 'grubgrub' }));
check('汗甜玉米虫果果虫授粉 → 恢复产出且 +50% 增速', r3(out(cornGrub, 'GardenFoodPlantFood')) === r3((1 / 1800) * 1000 * 1.5), cornGrub);

console.log('\n— 虫果/贫瘠虫果（只检查异化虫照料，不自动切换节点产物）—');
const spindly = plantPorts('WormPlant', cfg({}));
check('贫瘠虫果芽默认产贫瘠虫果', out(spindly, 'WormBasicFruit') > 0 && out(spindly, 'WormSuperFruit') === 0, spindly.outputs);
const spindlyTended = plantPorts('WormPlant', cfg({ pollination: 'grubgrub' }));
check('贫瘠虫果芽被异化虫照料 → 不自动切到虫果产物，只给检查提示', out(spindlyTended, 'WormBasicFruit') > 0 && out(spindlyTended, 'WormSuperFruit') === 0 && !!spindlyTended.meta.pollinationWarning, spindlyTended);
const superUntended = plantPorts('SuperWormPlant', cfg({}));
check('虫果芽未选异化虫照料 → 仍保持虫果节点产物，但给缺照料检查提示', out(superUntended, 'WormSuperFruit') > 0 && !!superUntended.meta.pollinationWarning, superUntended);
const superMimika = plantPorts('SuperWormPlant', cfg({ pollination: 'mimika' }));
check('虫果芽不接受拟蛾作为异化虫照料 → 归一化为未照料检查', superMimika.meta.growthSpeedMul === 1 && !!superMimika.meta.pollinationWarning, superMimika);
const superTended = plantPorts('SuperWormPlant', cfg({ pollination: 'sweetle' }));
check('虫果芽甜素甲虫照料 → 检查通过且 +5% 增速', !superTended.meta.pollinationWarning && superTended.meta.growthSpeedMul === 1.05 && out(superTended, 'WormSuperFruit') > out(superUntended, 'WormSuperFruit'), superTended);

console.log('\n— 生长度输出 + 自然掉落（顶针芦苇 BasicFabricPlant: crop=BasicFabric, num=1, dur=1200）—');
const reedG = plantPorts('BasicFabricPlant', cfg({ output: 'growth' }));
check('生长度物质名称显示为「植物名+生长度」',
  itemMaterialDisplayName('DewDripperPlant') === '露珠藤生长度',
  itemMaterialDisplayName('DewDripperPlant'));
check('生长度模式 输出 plantId 食物材料', reedG.outputs.some((o) => o.materialId === 'BasicFabricPlant'), reedG.outputs.map((o) => o.materialId));
check('生长度模式 不再出作物 BasicFabric', !reedG.outputs.some((o) => o.materialId === 'BasicFabric'), reedG.outputs.map((o) => o.materialId));
check('生长度输出内部速率 = 1kg/周期·株（=1000/600 g/s，常态）', r3(out(reedG, 'BasicFabricPlant')) === r3(1000 / 600), out(reedG, 'BasicFabricPlant'));
check('生长度 UI 数值 = 50% 生长度/周期', flowDisplayValue('BasicFabricPlant', out(reedG, 'BasicFabricPlant')) === 50 && flowUnitLabel('BasicFabricPlant') === '% 生长度/周期' && flowLabel('BasicFabricPlant', out(reedG, 'BasicFabricPlant')) === '50% 生长度/周期', flowLabel('BasicFabricPlant', out(reedG, 'BasicFabricPlant')));
check('仍消耗污染水（生长中）', reedG.inputs.some((i) => i.materialId === 'DirtyWater'), reedG.inputs.map((i) => i.materialId));
check('自然掉落 R = 1/6（常态：600/(1200+2400)）', r3(naturalDropRatio('BasicFabricPlant', cfg({ output: 'growth' }))) === r3(1 / 6), naturalDropRatio('BasicFabricPlant', cfg({ output: 'growth' })));
check('硕果变异成熟即掉落：R=1/2 且不受野生/农业站改变',
  r3(naturalDropRatio('BasicFabricPlant', cfg({ output: 'growth', mutation: 'heavyFruit' }))) === 0.5
    && r3(naturalDropRatio('BasicFabricPlant', cfg({ output: 'growth', mutation: 'heavyFruit', wild: true, farmStation: true }))) === 0.5,
  naturalDropRatio('BasicFabricPlant', cfg({ output: 'growth', mutation: 'heavyFruit' })));
const reedGF = plantPorts('BasicFabricPlant', cfg({ output: 'growth', farmStation: true }));
check('农业站 → 生长度 ×2（100% 生长度/周期）', r3(out(reedGF, 'BasicFabricPlant')) === r3(2000 / 600), flowLabel('BasicFabricPlant', out(reedGF, 'BasicFabricPlant')));
check('农业站 → R=0.1（等待惩罚相对更重）', r3(naturalDropRatio('BasicFabricPlant', cfg({ output: 'growth', farmStation: true }))) === r3(0.1), naturalDropRatio('BasicFabricPlant', cfg({ output: 'growth', farmStation: true })));
check('收割模式仍正常出作物（回归）', plantPorts('BasicFabricPlant', cfg({})).outputs.some((o) => o.materialId === 'BasicFabric'), '');
check('粘胶棕榈自然掉落等待20周期，R=23.333333', r3(naturalDropRatio('DewPalm', cfg({ output: 'growth' }))) === r3(700 * 600 / (6000 + 12000)), naturalDropRatio('DewPalm', cfg({ output: 'growth' })));
check('拟芽自收不等待，R=0.2', r3(naturalDropRatio('ButterflyPlant', cfg({ output: 'growth' }))) === 0.2, naturalDropRatio('ButterflyPlant', cfg({ output: 'growth' })));
for (const [plantId, expected] of [['DewPalm', 700 * 600 / (6000 + 12000)], ['ForestTree', 300 * 600 / (2700 + 12000)], ['ButterflyPlant', 0.2]] as const) {
  const transform = driverTransformsConsuming(plantId).find((d) => d.id === `drop:${plantId}`);
  check(`${plantId} 自然掉落默认占位与运行时公式一致`, r3(transform?.ratio ?? -1) === r3(expected), transform?.ratio);
}
const reedSeeds = plantPorts('BasicFabricPlant', cfg({ considerSeeds: true, farmingLevel: 1 }));
check('顶针芦苇计入种子 → 输出顶针芦苇种子', r3(out(reedSeeds, 'BasicFabricMaterialPlantSeed')) === r3((0.133 / 1200) * 1000), reedSeeds.outputs);
const reedSeeds30 = plantPorts('BasicFabricPlant', cfg({ considerSeeds: true, farmingLevel: 30 }));
check('顶针芦苇等级30封顶0.5颗/周期', r3(countc(reedSeeds30, 'BasicFabricMaterialPlantSeed')) === 0.5, reedSeeds30.outputs);
const wheatSeeds = plantPorts('ColdWheat', cfg({ considerSeeds: true, farmingLevel: 10 }));
check('冰霜小麦作物本身就是种子 → 不额外双算种子端口', wheatSeeds.outputs.filter((o) => o.materialId === 'ColdWheatSeed').length === 1, wheatSeeds.outputs);
const wheat = plantPorts('ColdWheat', cfg({}));
check('冰霜小麦水肥采用独立周期事实：水20kg、土5kg，不携带dump尾差',
  near(kgc(inp(wheat, 'Water')), 20, 1e-12) && near(kgc(inp(wheat, 'Dirt')), 5, 1e-12), wheat.inputs);
check('冰霜小麦周期用量和模型来源保留在端口计算记录中',
  [['Water', 20], ['Dirt', 5]].every(([materialId, amount]) => {
    const calculation = wheat.inputs.find((port) => port.materialId === materialId)?.calculation;
    return calculation?.kind === 'cultivation-input'
      && calculation.baseAmountPerCycleKg === amount
      && calculation.baseAmountSource === 'model-rule';
  }), wheat.inputs);
const wheatMutated = plantPorts('ColdWheat', cfg({ mutation: 'loadedWithFruit' }));
check('小麦周期校准仍应用变异水肥倍率，野生仍无水肥输入',
  near(kgc(inp(wheatMutated, 'Water')), 24, 1e-12)
    && near(kgc(inp(wheatMutated, 'Dirt')), 6, 1e-12)
    && plantPorts('ColdWheat', cfg({ wild: true })).inputs.length === 0,
  wheatMutated.inputs);
const beanDirt = plantPorts('BeanPlant', cfg({})).inputs.find((port) => port.materialId === 'Dirt');
check('小吃豆按统一规划精度取整，同时保留8.333334原始值，不冒用小麦周期事实',
  beanDirt?.rate === 25 / 3 && beanDirt.calculation.kind === 'cultivation-input'
    && beanDirt.calculation.rawBaseRateGs === 8.333334
    && beanDirt.calculation.baseAmountPerCycleKg == null,
  beanDirt);

console.log('\n— 乔木树 ForestTree（主干耗水肥，最多5根分枝产木材）—');
check('乔木树生长度材料登记在库中（存档清洗保留）', library.materials.ForestTree?.unit === 'g/s', library.materials.ForestTree);
const forest = plantPorts('ForestTree', cfg({}));
check('人工满5枝 木材=5×300/4.5=333.33kg/周期', r3(kgc(out(forest, 'WoodLog'))) === r3(5 * 300 / 4.5), forest.outputs);
check('人工乔木树 污染水70kg/周期', r3(kgc(inp(forest, 'DirtyWater'))) === 70, forest.inputs);
check('人工乔木树 泥土10kg/周期', r3(kgc(inp(forest, 'Dirt'))) === 10, forest.inputs);
const forestTwo = plantPorts('ForestTree', cfg({ forestTreeBranches: 2 }));
check('乔木树2枝 木材按枝杈线性缩放', r3(kgc(out(forestTwo, 'WoodLog'))) === r3(2 * 300 / 4.5), forestTwo.outputs);
check('乔木树2枝 水肥不随枝杈数变化', r3(kgc(inp(forestTwo, 'DirtyWater'))) === 70 && r3(kgc(inp(forestTwo, 'Dirt'))) === 10, forestTwo.inputs);
const forestFarm = plantPorts('ForestTree', cfg({ forestTreeBranches: 5, farmStation: true }));
check('乔木树分枝可用农业站：木材×2且每枝1份微肥',
  plantAllowsFarmStation('ForestTree')
    && r3(kgc(out(forestFarm, 'WoodLog'))) === r3(2 * 5 * 300 / 4.5)
    && r3(kgc(inp(forestFarm, FARM_STATION_TOOLS_MATERIAL_ID)) / FARM_STATION_TOOLS_MASS_KG) === 5,
  forestFarm);
const forestMimika = plantPorts('ForestTree', cfg({ forestTreeBranches: 5, pollination: 'mimika' }));
const forestMimikaTending = forestMimika.inputs.find((port) => port.materialId === MIMIKA_TENDING_ID);
check('乔木树允许授粉，且5根有效分枝作为5个独立照料目标',
  plantAllowsPollination('ForestTree')
    && plantPollinationTargetCount('ForestTree', cfg({ forestTreeBranches: 5 })) === 5
    && r3(kgc(pollinatorTendingRateForPlant(
      'ForestTree',
      cfg({ forestTreeBranches: 5, pollination: 'mimika' }),
    ))) === 5,
  forestMimika);
check('拟蛾照料满5枝：木材+25%，普通照料需求按5枝放大',
  forestMimika.meta.growthSpeedMul === 1.25
    && r3(kgc(out(forestMimika, 'WoodLog'))) === r3(1.25 * 5 * 300 / 4.5)
    && r3(kgc(inp(forestMimika, MIMIKA_TENDING_ID))) === 5
    && forestMimikaTending?.calculation?.kind === 'pollination-service'
    && forestMimikaTending.calculation.targetCount === 5,
  forestMimika);
const forestFarmMimika = plantPorts('ForestTree', cfg({ forestTreeBranches: 5, farmStation: true, pollination: 'mimika' }));
check('乔木树农业站与拟蛾按加法叠加为×2.25',
  forestFarmMimika.meta.growthSpeedMul === 2.25
    && r3(kgc(out(forestFarmMimika, 'WoodLog'))) === r3(2.25 * 5 * 300 / 4.5),
  forestFarmMimika);
const forestWild = plantPorts('ForestTree', cfg({ wild: true }));
check('野生满5枝 木材=5×300/18=83.33kg/周期且无水肥', r3(kgc(out(forestWild, 'WoodLog'))) === r3(5 * 300 / 18) && forestWild.inputs.length === 0, forestWild);
const forestGrowth = plantPorts('ForestTree', cfg({ output: 'growth', wild: true }));
check('野生乔木树生长度=5枝×4.5/18=1.25kg/周期(可供约3.12只树鼠)', r3(kgc(out(forestGrowth, 'ForestTree'))) === 1.25, forestGrowth.outputs);
check('人工乔木树自然掉落默认比例=12.244898', r3(naturalDropRatio('ForestTree', cfg({ output: 'growth' }))) === r3(300 * 600 / (2700 + 12000)), naturalDropRatio('ForestTree', cfg({ output: 'growth' })));
check('乔木树自然掉落比例使用20周期挂留', r3(naturalDropRatio('ForestTree', cfg({ output: 'growth', wild: true }))) === r3(300 * 18 / (4.5 * (18 + 20))), naturalDropRatio('ForestTree', cfg({ output: 'growth', wild: true })));
check('乔木树农业站自然掉落比例使用加速后的2.25周期生长',
  r3(naturalDropRatio('ForestTree', cfg({ output: 'growth', farmStation: true }))) === r3(300 * 2.25 / (4.5 * (2.25 + 20))),
  naturalDropRatio('ForestTree', cfg({ output: 'growth', farmStation: true })));
check('乔木树拟蛾自然掉落比例使用加速后的3.6周期生长',
  r3(naturalDropRatio('ForestTree', cfg({ output: 'growth', pollination: 'mimika' }))) === r3(300 * 3.6 / (4.5 * (3.6 + 20))),
  naturalDropRatio('ForestTree', cfg({ output: 'growth', pollination: 'mimika' })));
const forestSeeds = plantPorts('ForestTree', cfg({ considerSeeds: true, farmingLevel: 10 }));
check('乔木树收获不掉乔木橡实', out(forestSeeds, 'ForestTreeSeed') === 0, forestSeeds.outputs);
const forestMut = plantPorts('ForestTree', cfg({ mutation: 'loadedWithFruit' }));
check('乔木树不吃通用变异：仍按原种满5枝', r3(kgc(out(forestMut, 'WoodLog'))) === r3(5 * 300 / 4.5) && !forestMut.meta.sterile, forestMut.meta);
const forestNatural = plantPorts('ForestTree', cfg({ harvestMode: 'natural' }));
check('乔木树自然掉落按单枝生长4.5+等待20周期计算',
  forestNatural.meta.harvestCycleCycles === 24.5
    && r3(kgc(out(forestNatural, 'WoodLog'))) === r3(5 * 300 / 24.5),
  forestNatural);

console.log('\n— 漫殖藤主干 VineMother（固定用水，0–24根藤蔓独立结果/受照料）—');
const vine = plantPorts('VineMother', cfg({}));
check('人工默认满24枝 漫花果=24/3=8kg/周期',
  vine.meta.vineMother === true
    && vine.meta.vineBranches === VINE_MAX_BRANCHES
    && r3(kgc(out(vine, 'VineFruit'))) === 8,
  vine);
check('人工漫殖藤主干固定用水90kg/周期',
  r3(kgc(inp(vine, 'Water'))) === 90,
  vine.inputs);
const vineTwelve = plantPorts('VineMother', cfg({ vineBranches: 12 }));
check('12枝漫花果减半为4kg/周期，但主干用水仍为90kg/周期',
  r3(kgc(out(vineTwelve, 'VineFruit'))) === 4
    && r3(kgc(inp(vineTwelve, 'Water'))) === 90,
  vineTwelve);
const vineZero = plantPorts('VineMother', cfg({ vineBranches: 0, farmStation: true, pollination: 'mimika' }));
check('0枝只保留主干用水，不创建果实、微肥或照料端口',
  r3(kgc(inp(vineZero, 'Water'))) === 90
    && out(vineZero, 'VineFruit') === 0
    && inp(vineZero, FARM_STATION_TOOLS_MATERIAL_ID) === 0
    && inp(vineZero, MIMIKA_TENDING_ID) === 0,
  vineZero);
const vineWild = plantPorts('VineMother', cfg({ wild: true }));
check('野生满24枝=2kg漫花果/周期且无主干灌溉',
  r3(kgc(out(vineWild, 'VineFruit'))) === 2
    && inp(vineWild, 'Water') === 0,
  vineWild);
const vineDrop = plantPorts('VineMother', cfg({ vineMode: 'drop', considerSeeds: true, considerShell: true }));
check('自然掉落=24/(3+4)=3.4286kg/周期，保留基础种子且不产植物外壳',
  r3(kgc(out(vineDrop, 'VineFruit'))) === r3(24 / 7)
    && r3(countc(vineDrop, 'VineMotherSeed')) === r3((24 / 7) * 0.1 * VINE_SEED_DROP_MULTIPLIER)
    && out(vineDrop, 'PlantFiber') === 0,
  vineDrop);
const vineExtras = plantPorts('VineMother', cfg({ considerSeeds: true, farmingLevel: 10, considerShell: true }));
check('改良耕种II：满24枝额外48kg植物外壳/周期',
  r3(kgc(out(vineExtras, 'PlantFiber'))) === 48,
  vineExtras.outputs);
check('主干种子概率=基础43%×1/6×8次收获/周期',
  r3(countc(vineExtras, 'VineMotherSeed')) === r3(8 * 0.43 * VINE_SEED_DROP_MULTIPLIER),
  vineExtras.outputs);
const vineFarmMimika = plantPorts('VineMother', cfg({ farmStation: true, pollination: 'mimika' }));
check('农业站+拟蛾按加法×2.25，24枝产18kg/周期并各消耗照料/微肥',
  vineFarmMimika.meta.growthSpeedMul === 2.25
    && r3(kgc(out(vineFarmMimika, 'VineFruit'))) === 18
    && r3(kgc(inp(vineFarmMimika, MIMIKA_TENDING_ID))) === 24
    && r3(kgc(inp(vineFarmMimika, FARM_STATION_TOOLS_MATERIAL_ID)) / FARM_STATION_TOOLS_MASS_KG) === 24,
  vineFarmMimika);
check('漫殖藤不允许变异，24根藤蔓分别作为授粉目标',
  !plantAllowsMutation('VineMother')
    && plantAllowsPollination('VineMother')
    && plantPollinationTargetCount('VineMother', cfg({ vineBranches: 24 })) === 24,
  vineFarmMimika.meta);

console.log('\n— 塔藻 SeaTree（8 枝杈→藻蝌蚪；无变异；自然释放等待 4 周期）—');
const st = plantPorts('SeaTree', cfg({}));
check('人工满8枝 收获 → 8/3=2.667 只藻蝌蚪/周期', r3(countc(st, 'SeaFairy', SEA_FAIRY_MASS_KG)) === r3(8 / 3), countc(st, 'SeaFairy', SEA_FAIRY_MASS_KG));
check('人工塔藻 污染水 30kg/周期', r3(kgc(inp(st, 'DirtyWater'))) === 30, kgc(inp(st, 'DirtyWater')));
check('人工塔藻 污染土 40kg/周期', r3(kgc(inp(st, 'ToxicSand'))) === 40, kgc(inp(st, 'ToxicSand')));
const stWild = plantPorts('SeaTree', cfg({ wild: true }));
check('野生满8枝 收获 → 8/12=0.667 只/周期', r3(countc(stWild, 'SeaFairy', SEA_FAIRY_MASS_KG)) === r3(8 / 12), countc(stWild, 'SeaFairy', SEA_FAIRY_MASS_KG));
check('野生塔藻 无水肥输入', stWild.inputs.length === 0, stWild.inputs);
const stRelease = plantPorts('SeaTree', cfg({ seaTreeMode: 'release' }));
check('人工满8枝 自然释放 → 8/(3+4)=1.143 只/周期', r3(countc(stRelease, 'SeaFairy', SEA_FAIRY_MASS_KG)) === r3(8 / 7), countc(stRelease, 'SeaFairy', SEA_FAIRY_MASS_KG));
const stFarm = plantPorts('SeaTree', cfg({ farmStation: true }));
check('农业站满8枝 收获 → 16/3=5.333 只/周期', r3(countc(stFarm, 'SeaFairy', SEA_FAIRY_MASS_KG)) === r3(16 / 3), countc(stFarm, 'SeaFairy', SEA_FAIRY_MASS_KG));
check('塔藻农业站微肥按枝杈：8个/周期', r3(kgc(inp(stFarm, FARM_STATION_TOOLS_MATERIAL_ID)) / FARM_STATION_TOOLS_MASS_KG) === 8, kgc(inp(stFarm, FARM_STATION_TOOLS_MATERIAL_ID)));
const stSeeds = plantPorts('SeaTree', cfg({ considerSeeds: true, farmingLevel: 10 }));
check('塔藻种子：收获概率(10%+3.3%×10)×0.125', r3(countc(stSeeds, 'SeaTreeSeed')) === r3((8 / 3) * 0.43 * 0.125), countc(stSeeds, 'SeaTreeSeed'));
const stSeeds30 = plantPorts('SeaTree', cfg({ considerSeeds: true, farmingLevel: 30 }));
check('塔藻等级30先把基础概率封顶1，再乘0.125', r3(countc(stSeeds30, 'SeaTreeSeed')) === r3((8 / 3) * 0.125), countc(stSeeds30, 'SeaTreeSeed'));
const stFarmLevel5 = plantPorts('SeaTree', cfg({ farmStation: true, farmStationFarmingLevel: 5 }));
check('塔藻农业站属性5：8枝微肥=5.333个/周期', r3(kgc(inp(stFarmLevel5, FARM_STATION_TOOLS_MATERIAL_ID)) / FARM_STATION_TOOLS_MASS_KG) === r3(16 / 3), stFarmLevel5.inputs);
const stWildFarm = plantPorts('SeaTree', cfg({ wild: true, farmStation: true }));
check('野生塔藻农业站仍按8枝支付8个/周期微肥', r3(kgc(inp(stWildFarm, FARM_STATION_TOOLS_MATERIAL_ID)) / FARM_STATION_TOOLS_MASS_KG) === 8, stWildFarm.inputs);
const stReleaseSeeds = plantPorts('SeaTree', cfg({ seaTreeMode: 'release', considerSeeds: true, farmingLevel: 10 }));
check('自然释放不掉塔藻种子', out(stReleaseSeeds, 'SeaTreeSeed') === 0, stReleaseSeeds.outputs);
const stMut = plantPorts('SeaTree', cfg({ mutation: 'loadedWithFruit' }));
check('塔藻不吃变异：产量仍等于原种', r3(countc(stMut, 'SeaFairy', SEA_FAIRY_MASS_KG)) === r3(8 / 3) && !stMut.meta.sterile, stMut.meta);

console.log('\n— 烟囱珊瑚 OxyCoral（盐水+石灰+≥2500lux→氧气；野生×0.25）—');
const oxy = plantPorts('OxyCoral', cfg({}));
check('人工有光：氧气 150g/s = 90kg/周期', r3(out(oxy, 'Oxygen')) === r3(OXY_CORAL_OXYGEN_G_S), out(oxy, 'Oxygen'));
check('人工有光：盐水 20kg/周期', r3(inp(oxy, 'SaltWater')) === r3(OXY_CORAL_SALT_WATER_G_S), oxy.inputs);
check('人工有光：石灰 5kg/周期', r3(inp(oxy, 'Lime')) === r3(OXY_CORAL_LIME_G_S), oxy.inputs);
check('烟囱珊瑚不吃变异/授粉', oxy.meta.oxyCoral === true && oxy.meta.harvestPerCycle === 0 && oxy.meta.cropId === 'Oxygen', oxy.meta);
const oxyWild = plantPorts('OxyCoral', cfg({ wild: true }));
check('野生有光：氧气 ×0.25 = 37.5g/s', r3(out(oxyWild, 'Oxygen')) === r3(OXY_CORAL_OXYGEN_G_S * 0.25), out(oxyWild, 'Oxygen'));
check('野生无水肥输入', oxyWild.inputs.length === 0, oxyWild.inputs);
const oxyPartialLight = plantPorts('OxyCoral', cfg({ oxyCoralLit: true, oxyCoralLitFraction: 0.4 }));
check('平均每周期 40% 时间光照充足：平均氧气 60g/s',
  r3(out(oxyPartialLight, 'Oxygen')) === r3(OXY_CORAL_OXYGEN_G_S * 0.4)
    && oxyPartialLight.meta.oxyCoralLitFraction === 0.4,
  oxyPartialLight);
check('部分光照只缩放产氧，人工株盐水与石灰维护输入保持不变',
  r3(inp(oxyPartialLight, 'SaltWater')) === r3(inp(oxy, 'SaltWater'))
    && r3(inp(oxyPartialLight, 'Lime')) === r3(inp(oxy, 'Lime')),
  oxyPartialLight.inputs);
const oxyClampedLight = plantPorts('OxyCoral', cfg({ oxyCoralLitFraction: 2 }));
check('光照充足占比限制在 0-100%',
  r3(out(oxyClampedLight, 'Oxygen')) === r3(OXY_CORAL_OXYGEN_G_S)
    && oxyClampedLight.meta.oxyCoralLitFraction === 1,
  oxyClampedLight);
const oxyDark = plantPorts('OxyCoral', cfg({ oxyCoralLit: false }));
check('光照不足：停产氧气', out(oxyDark, 'Oxygen') === 0 && oxyDark.meta.oxyCoralLit === false, oxyDark);
check('光照不足：人工株仍显示盐水/石灰维护输入', inp(oxyDark, 'SaltWater') > 0 && inp(oxyDark, 'Lime') > 0, oxyDark.inputs);

console.log('\n— 氧齿蕨 Oxyfern（水+泥土+CO₂→氧气；野生×0.25且无水肥）—');
const fern = plantPorts('Oxyfern', cfg({}));
check('人工氧齿蕨：氧气 31.25g/s = 18.75kg/周期', r3(out(fern, 'Oxygen')) === r3(OXYFERN_OXYGEN_G_S), fern.outputs);
check('人工氧齿蕨：二氧化碳 0.625g/s', r3(inp(fern, 'CarbonDioxide')) === r3(OXYFERN_CO2_G_S), fern.inputs);
check('人工氧齿蕨：水 19kg/周期', r3(inp(fern, 'Water')) === r3(OXYFERN_WATER_G_S), fern.inputs);
check('人工氧齿蕨：泥土 4kg/周期', r3(inp(fern, 'Dirt')) === r3(OXYFERN_DIRT_G_S), fern.inputs);
check('氧齿蕨不吃变异/授粉', fern.meta.oxyfern === true && fern.meta.harvestPerCycle === 0 && fern.meta.cropId === 'Oxygen', fern.meta);
const fernWild = plantPorts('Oxyfern', cfg({ wild: true }));
check('野生氧齿蕨：氧气×0.25', r3(out(fernWild, 'Oxygen')) === r3(OXYFERN_OXYGEN_G_S * 0.25), fernWild.outputs);
check('野生氧齿蕨：仍吃CO₂×0.25', r3(inp(fernWild, 'CarbonDioxide')) === r3(OXYFERN_CO2_G_S * 0.25), fernWild.inputs);
check('野生氧齿蕨：不吃水/泥土', inp(fernWild, 'Water') === 0 && inp(fernWild, 'Dirt') === 0, fernWild.inputs);

console.log('\n— 冰息萝卜 ColdBreather（环境气体降 5°C → 删除热量；默认氧气）—');
const eligibleGasIds = materials
  .filter((material) => material.state === 'Gas'
    && (material.lowTemp == null || material.lowTemp - 273.15 <= WHEEZEWORT_MAX_GAS_CONDENSATION_C))
  .map((material) => material.id);
const ineligibleGasIds = materials
  .filter((material) => material.state === 'Gas'
    && material.lowTemp != null && material.lowTemp - 273.15 > WHEEZEWORT_MAX_GAS_CONDENSATION_C)
  .map((material) => material.id);
check('冰息萝卜目录只覆盖在 95°C 仍为气体的元素并额外提供真空',
  WHEEZEWORT_GAS_OPTIONS.length === eligibleGasIds.length
    && eligibleGasIds.every((id) => WHEEZEWORT_GAS_OPTIONS.includes(id))
    && ineligibleGasIds.every((id) => !WHEEZEWORT_GAS_OPTIONS.includes(id))
    && WHEEZEWORT_ENVIRONMENT_OPTIONS[0] === 'Vacuum'
    && WHEEZEWORT_ENVIRONMENT_OPTIONS.length === eligibleGasIds.length + 1,
  WHEEZEWORT_ENVIRONMENT_OPTIONS);
check('蒸汽凝结点 99.35°C 高于生长上限，因此不在目录且旧配置回落到氧气',
  !WHEEZEWORT_GAS_OPTIONS.includes('Steam') && normalizeWheezewortGasId('Steam') === 'Oxygen',
  { gases: WHEEZEWORT_GAS_OPTIONS, normalized: normalizeWheezewortGasId('Steam') });
const wheezeO2 = plantPorts('ColdBreather', cfg({}));
check('人工冰息萝卜默认氧气环境，吸热 = 1.005×5×1000/1000 = 5.025 kDTU/s', r3(inp(wheezeO2, 'Heat')) === r3(5.025), wheezeO2.inputs);
const wheezeIgnoreHeat = plantPorts('ColdBreather', cfg({ heatMode: 'ignore' }));
check('冰息萝卜可关闭 Heat 输入且仍保留其他物料配置', inp(wheezeIgnoreHeat, 'Heat') === 0 && inp(wheezeIgnoreHeat, 'Phosphorite') === WHEEZEWORT_PHOSPHORITE_G_S, wheezeIgnoreHeat.inputs);
check('人工冰息萝卜吃磷矿 4kg/周期', r3(inp(wheezeO2, 'Phosphorite')) === r3(WHEEZEWORT_PHOSPHORITE_G_S), wheezeO2.inputs);
check('默认气体流量 1000g/s', wheezeO2.meta.wheezewortGasId === 'Oxygen' && wheezeO2.meta.wheezewortGasFlowGs === WHEEZEWORT_DOMESTIC_GAS_G_S, wheezeO2.meta);
const wheezeH2 = plantPorts('ColdBreather', cfg({ wheezewortGasId: 'Hydrogen' }));
check('氢气环境吸热 = 2.4×5×1000/1000 = 12 kDTU/s', r3(inp(wheezeH2, 'Heat')) === 12 && r3(wheezewortCoolingKDTUPerS('Hydrogen')) === 12, wheezeH2.inputs);
const wheezeEthanol = plantPorts('ColdBreather', cfg({ wheezewortGasId: 'EthanolGas' }));
check('可用目录中的乙醇气体按自身比热容计算吸热', r3(inp(wheezeEthanol, 'Heat')) === r3(2.148 * 5), wheezeEthanol.inputs);
const wheezeVacuum = plantPorts('ColdBreather', cfg({ wheezewortGasId: 'Vacuum' }));
check('真空环境没有气体流量且不生成 Heat 输入', wheezeVacuum.meta.wheezewortGasId === 'Vacuum'
  && wheezeVacuum.meta.wheezewortGasFlowGs === 0
  && wheezeVacuum.meta.wheezewortCoolingKDTUPerS === 0
  && inp(wheezeVacuum, 'Heat') === 0,
wheezeVacuum);
const wheezeWild = plantPorts('ColdBreather', cfg({ wild: true }));
check('野生冰息萝卜气体流量 250g/s，氧气吸热为人工 1/4', wheezeWild.meta.wheezewortGasFlowGs === WHEEZEWORT_WILD_GAS_G_S && near(inp(wheezeWild, 'Heat'), 5.025 / 4), wheezeWild);
check('野生冰息萝卜不吃磷矿', inp(wheezeWild, 'Phosphorite') === 0, wheezeWild.inputs);
check('冰息萝卜不净消耗气体，只建 Heat 输入', !wheezeO2.inputs.some((p) => p.materialId === 'Oxygen') && wheezeO2.outputs.length === 0, wheezeO2);

console.log('\n— 糖心树 SpaceTree（5枝+光照→花蜜 / 海豹直饮 / 木材）—');
const sugar = plantPorts('SpaceTree', cfg({}));
check('人工满5枝 产花蜜 80kg/周期', r3(kgc(out(sugar, 'SugarWater'))) === 80, sugar.outputs);
check('人工糖心树 耗雪100kg/周期', r3(inp(sugar, 'Snow')) === r3(SPACE_TREE_SNOW_G_S), sugar.inputs);
const sugarHalfLux = plantPorts('SpaceTree', cfg({ spaceTreeLux: 5000 }));
check('5000lux 产花蜜减半=40kg/周期', r3(kgc(out(sugarHalfLux, 'SugarWater'))) === 40, sugarHalfLux.outputs);
const sugarDark = plantPorts('SpaceTree', cfg({ spaceTreeLux: 299 }));
check('低于300lux 停止产花蜜', out(sugarDark, 'SugarWater') === 0, sugarDark.outputs);
const sugarWild = plantPorts('SpaceTree', cfg({ wild: true }));
check('野生满光 花蜜×0.25=20kg/周期且无雪输入', r3(kgc(out(sugarWild, 'SugarWater'))) === 20 && sugarWild.inputs.length === 0, sugarWild);
const sugarSeal = plantPorts('SpaceTree', cfg({ spaceTreeMode: 'seal' }));
check('喂海豹模式 输出糖心树直饮80kg/周期', r3(kgc(out(sugarSeal, SPACE_TREE_NECTAR_FEED_ID))) === 80 && sugarSeal.meta.spaceTreeSealsSupported === 2, sugarSeal);
const sugarWood = plantPorts('SpaceTree', cfg({ spaceTreeMode: 'wood' }));
check('收木材模式 满5枝=83.33kg/周期', r3(kgc(out(sugarWood, 'WoodLog'))) === r3(5 * 75 / 4.5), sugarWood.outputs);
const sugarNectarFarmForced = plantPorts('SpaceTree', cfg({ spaceTreeMode: 'nectar', farmStation: true }));
check('糖心树花蜜模式不应用农业站也不消耗微肥',
  r3(kgc(out(sugarNectarFarmForced, 'SugarWater'))) === 80
    && inp(sugarNectarFarmForced, FARM_STATION_TOOLS_MATERIAL_ID) === 0,
  sugarNectarFarmForced);
const sugarWoodFarm = plantPorts('SpaceTree', cfg({ spaceTreeMode: 'wood', farmStation: true }));
check('糖心树木材分枝可用农业站：再生×2且每枝1份微肥',
  plantAllowsFarmStation('SpaceTree')
    && r3(kgc(out(sugarWoodFarm, 'WoodLog'))) === r3(2 * 5 * 75 / 4.5)
    && r3(kgc(inp(sugarWoodFarm, FARM_STATION_TOOLS_MATERIAL_ID)) / FARM_STATION_TOOLS_MASS_KG) === 5,
  sugarWoodFarm);
const sugarWoodDim = plantPorts('SpaceTree', cfg({ spaceTreeMode: 'wood', spaceTreeLux: 300 }));
check('收木材模式不乘光照效率，300lux仍为83.33kg/周期', r3(kgc(out(sugarWoodDim, 'WoodLog'))) === r3(5 * 75 / 4.5), sugarWoodDim.outputs);
check('收木材模式300lux元数据即为100%生产力', sugarWoodDim.meta.spaceTreeProductivity === 1, sugarWoodDim.meta);
const sugarWoodDark = plantPorts('SpaceTree', cfg({ spaceTreeMode: 'wood', spaceTreeLux: 299 }));
check('收木材模式低于300lux停产且元数据归零', out(sugarWoodDark, 'WoodLog') === 0 && sugarWoodDark.meta.spaceTreeWoodRate === 0 && sugarWoodDark.meta.harvestPerCycle === 0, sugarWoodDark);
const sugarWoodLoaded = plantPorts('SpaceTree', cfg({ spaceTreeMode: 'wood', spaceTreeLux: 500, mutation: 'loadedWithFruit' }));
check('糖心树保留 MutantPlant：富饶枝杈木材×2、雪×1.2且变异不育',
  plantAllowsMutation('SpaceTree')
    && r3(kgc(out(sugarWoodLoaded, 'WoodLog'))) === r3(2 * 5 * 75 / 4.5)
    && r3(inp(sugarWoodLoaded, 'Snow')) === r3(SPACE_TREE_SNOW_G_S * 1.2)
    && sugarWoodLoaded.meta.sterile
    && sugarWoodLoaded.meta.mutationName === '富饶',
  sugarWoodLoaded);
const sugarWoodLoadedTooDark = plantPorts('SpaceTree', cfg({ spaceTreeMode: 'wood', spaceTreeLux: 499, mutation: 'loadedWithFruit' }));
check('富饶糖心树枝杈基础300lux+变异200lux，低于500lux停止',
  out(sugarWoodLoadedTooDark, 'WoodLog') === 0
    && sugarWoodLoadedTooDark.meta.spaceTreeMinLux === 500,
  sugarWoodLoadedTooDark.meta);
const sugarWoodRotten = plantPorts('SpaceTree', cfg({ spaceTreeMode: 'wood', spaceTreeLux: 0, mutation: 'rottenHeaps' }));
check('旺盛糖心树在完全黑暗中木材成熟×4并按每枝收获副产4kg腐烂物',
  r3(kgc(out(sugarWoodRotten, 'WoodLog'))) === r3(4 * 5 * 75 / 4.5)
    && r3(kgc(out(sugarWoodRotten, 'RotPile'))) === r3(4 * 5 * 4 / 4.5)
    && sugarWoodRotten.meta.spaceTreeRequiresDarkness === true,
  sugarWoodRotten);
const sugarLoadedNectar = plantPorts('SpaceTree', cfg({ mutation: 'loadedWithFruit' }));
check('糖心树花蜜是自定义储液生产：富饶不翻倍花蜜，但树干雪消耗×1.2',
  r3(kgc(out(sugarLoadedNectar, 'SugarWater'))) === 80
    && r3(inp(sugarLoadedNectar, 'Snow')) === r3(SPACE_TREE_SNOW_G_S * 1.2)
    && out(sugarLoadedNectar, 'RotPile') === 0,
  sugarLoadedNectar);

console.log('\n— 针胆 Urchin（100kg/个的 UnitMass 作物）—');
const urchin = plantPorts('UrchinPlant', cfg({}));
check('针胆在材料库和统一流量层按个计数', library.materials.Urchin?.unit === 'count' && flowUnitOf('Urchin') === 'count', library.materials.Urchin);
check('1个针胆/周期 ↔ 100kg/周期内部质量往返',
  near(flowToGs('Urchin', 1), 100 / 0.6) && flowDisplayValue('Urchin', flowToGs('Urchin', 1)) === 1,
  flowToGs('Urchin', 1));
check('针胆团16周期产1个：0.0625个/周期=6.25kg/周期',
  near(out(urchin, 'Urchin'), 100 * 1000 / 9600)
    && flowDisplayValue('Urchin', out(urchin, 'Urchin')) === 0.0625,
  { rate: out(urchin, 'Urchin'), display: flowDisplayValue('Urchin', out(urchin, 'Urchin')) });
check('针胆自然掉落16+4周期：隐藏边比例=5kg/每1生长度', naturalDropRatio('UrchinPlant', cfg({ output: 'growth' })) === 5,
  naturalDropRatio('UrchinPlant', cfg({ output: 'growth' })));

console.log(`\n${fails === 0 ? '🎉 全部通过' : `❌ ${fails} 处失败`}\n`);
process.exit(fails === 0 ? 0 : 1);
