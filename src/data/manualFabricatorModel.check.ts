// 通用人工配方纯函数回归：node --import tsx src/data/manualFabricatorModel.check.ts
//
// 口径：普通人工配方的静态端口是「属性 0、无光」时的 100% 工作效率；人工工作速度
// 只改变批次吞吐，不改变单批物料质量。熏炉则是 600 秒自动熏制 + 50/E 秒人工清空，
// 金属精炼器另受 400 kg / (10 kg/s) = 40s 液管清空瓶颈约束。
import type { ManualWorkConfig } from '../types';
import {
  processById,
  processes,
  type ProcPort,
  type Process,
} from './processes';
import {
  effectiveManualRecipePorts,
  fabricatorSupportOf,
  manualRecipeIsAffected,
  manualWorkProfileOf,
  manualWorkStats,
} from './manualFabricatorModel';
import { processPowerProfile } from './powerModel';
import { flowDisplayValue, flowUnitLabel } from './database';

const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
);
let failures = 0;
const check = (label: string, condition: boolean, detail = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${detail ? ` ${detail}` : ''}`);
};
const proc = (id: string): Process => {
  const value = processById.get(id);
  if (!value) throw new Error(`缺少测试过程 ${id}`);
  return value;
};
const rateOf = (ports: readonly ProcPort[], materialId: string): number | undefined => (
  ports.find((port) => port.materialId === materialId)?.rate
);
const portsEqual = (actual: readonly ProcPort[], expected: readonly ProcPort[]): boolean => (
  actual.length === expected.length
  && expected.every((port) => near(rateOf(actual, port.materialId), port.rate))
);
const config = (
  attributeLevel: number,
  lit = false,
  inLaboratory = false,
): ManualWorkConfig => ({ attributeLevel, lit, inLaboratory });

// ---------------------------------------------------------------------------
// 人工设施覆盖清单与属性映射。用 A=10 的效率反查每个设施的属性系数，既约束覆盖面，
// 也避免模型只按「所有 ComplexRecipe」一刀切而误伤窑炉、脱水机等自动设备。
// ---------------------------------------------------------------------------
const expectedManualEntities: Record<string, { recipes: number; coefficient: number }> = {
  AdvancedCraftingTable: { recipes: 16, coefficient: 0.10 },
  ClothingFabricator: { recipes: 7, coefficient: 0.10 },
  CraftingTable: { recipes: 23, coefficient: 0.10 },
  DiamondPress: { recipes: 2, coefficient: 0.10 },
  FabricatedWoodMaker: { recipes: 1, coefficient: 0.10 },
  GlassForge: { recipes: 1, coefficient: 0.10 },
  ManualHighEnergyParticleSpawner: { recipes: 2, coefficient: 0.10 },
  MetalRefinery: { recipes: 14, coefficient: 0.10 },
  MilkPress: { recipes: 11, coefficient: 0.10 },
  MissileFabricator: { recipes: 36, coefficient: 0.10 },
  OrbitalResearchCenter: { recipes: 1, coefficient: 0.10 },
  RockCrusher: { recipes: 37, coefficient: 0.10 },
  SludgePress: { recipes: 2, coefficient: 0.10 },
  SuitFabricator: { recipes: 26, coefficient: 0.10 },
  SupermaterialRefinery: { recipes: 6, coefficient: 0.10 },
  CookingStation: { recipes: 17, coefficient: 0.05 },
  Deepfryer: { recipes: 6, coefficient: 0.05 },
  EggCracker: { recipes: 53, coefficient: 0.05 },
  GourmetCookingStation: { recipes: 15, coefficient: 0.05 },
  MicrobeMusher: { recipes: 22, coefficient: 0.05 },
  Smoker: { recipes: 24, coefficient: 0.05 },
  FoodDehydrator: { recipes: 9, coefficient: 0 },
  SushiBar: { recipes: 4, coefficient: 0.05 },
  Apothecary: { recipes: 10, coefficient: 0.10 },
  ChemicalRefinery: { recipes: 4, coefficient: 0.40 },
  ClothingAlterationStation: { recipes: 24, coefficient: 0.10 },
  FossilDig: { recipes: 1, coefficient: 0.10 },
};
const expectedAutomaticEntities: Record<string, number> = {
  Chlorinator: 1,
  DataMiner: 1,
  FoodDehydrator: 9,
  Kiln: 10,
  RubberMaker: 1,
  UraniumCentrifuge: 1,
};
const complexProcesses = [...processById.values()].filter((entry) => entry.id.startsWith('cr:'));
const affectedProcesses = complexProcesses.filter((entry) => manualRecipeIsAffected(entry));
const affectedEntityIds = new Set(affectedProcesses.map((entry) => entry.entityId));
const expectedAffectedCount = Object.values(expectedManualEntities).reduce((sum, entry) => sum + entry.recipes, 0);

check('人工配方与配方后处理覆盖 27 类设施 / 374 条已注册过程',
  affectedEntityIds.size === 27 && affectedProcesses.length === expectedAffectedCount,
  `entities=${affectedEntityIds.size} recipes=${affectedProcesses.length}`);
check('人工设施集合与审计清单完全一致',
  [...affectedEntityIds].every((id) => expectedManualEntities[id])
  && Object.keys(expectedManualEntities).every((id) => affectedEntityIds.has(id)),
  [...affectedEntityIds].filter((id) => !expectedManualEntities[id]).join(','));

for (const [entityId, expected] of Object.entries(expectedManualEntities)) {
  const entries = affectedProcesses.filter((entry) => entry.entityId === entityId);
  const sample = entries[0];
  check(`${entityId} 人工配方数量 = ${expected.recipes}`, entries.length === expected.recipes, `got ${entries.length}`);
  check(`${entityId} 可取得人工工作档案`, !!sample && manualWorkProfileOf(sample.entityId) != null);
  const stats = sample ? manualWorkStats(sample, config(10)) : undefined;
  const expectedEfficiency = 1 + expected.coefficient * 10 + (entityId === 'FossilDig' ? 0.15 : 0);
  check(`${entityId} 属性 10 效率 = ${expectedEfficiency}`,
    near(stats?.efficiencyMultiplier, expectedEfficiency),
    `got ${JSON.stringify(stats)}`);
}

const addedLeadSuitIds = new Set(['Amber', 'Diamond', 'Pearl'].flatMap((material) => [
  `cr:SuitFabricator_I_Lead_${material}_O_Lead_Suit`,
  `cr:SuitFabricator_I_Worn_Lead_Suit_${material}_O_Lead_Suit`,
]));
const suitEntries = affectedProcesses.filter((entry) => entry.entityId === 'SuitFabricator');
const addedLeadSuitRecipes = suitEntries.filter((entry) => addedLeadSuitIds.has(entry.id));
check('制衣站保留原有 20 条人工配方，并新增铅服的 3 条制作/3 条维修变体',
  suitEntries.length - addedLeadSuitRecipes.length === 20
  && addedLeadSuitRecipes.length === addedLeadSuitIds.size
  && addedLeadSuitRecipes.every((entry) => {
    const ports = effectiveManualRecipePorts(entry, config(0));
    const repair = entry.inputs.some((port) => port.materialId === 'Worn_Lead_Suit');
    const glass = entry.inputs.find((port) => ['Amber', 'Diamond', 'Pearl'].includes(port.materialId));
    const workSeconds = ports.stats.workSeconds;
    if (workSeconds == null || !glass) return false;
    const freshSuitsPerBatch = flowDisplayValue('Lead_Suit', rateOf(ports.outputs, 'Lead_Suit') ?? 0) * workSeconds / 600;
    const wornSuitsPerBatch = flowDisplayValue('Worn_Lead_Suit', rateOf(ports.inputs, 'Worn_Lead_Suit') ?? 0) * workSeconds / 600;
    return near(freshSuitsPerBatch, 1) && near(wornSuitsPerBatch, repair ? 1 : 0)
      && near((rateOf(ports.inputs, glass.materialId) ?? 0) * workSeconds / 1000, repair ? 5 : 10)
      && near((rateOf(ports.inputs, 'Lead') ?? 0) * workSeconds / 1000, repair ? 0 : 200);
  }));

for (const [entityId, expectedCount] of Object.entries(expectedAutomaticEntities)) {
  const entries = complexProcesses.filter((entry) => entry.entityId === entityId && (entityId !== 'FoodDehydrator' || !manualRecipeIsAffected(entry)));
  check(`${entityId} 自动设施 ${expectedCount} 条配方全部排除`,
    entries.length === expectedCount
    && entries.every((entry) => !manualRecipeIsAffected(entry) && (entityId === 'FoodDehydrator' || manualWorkProfileOf(entry.entityId) == null)),
    `got ${entries.length}`);
  const changed = entries.filter((entry) => {
    const effective = effectiveManualRecipePorts(entry, config(20, true, true));
    return !portsEqual(effective.inputs, entry.inputs) || !portsEqual(effective.outputs, entry.outputs);
  });
  check(`${entityId} 高属性/光照不改变任何自动配方端口`, changed.length === 0,
    changed.map((entry) => entry.id).join(','));
}

const smokerRecipes = processes.filter((entry) => entry.entityId === 'Smoker');
check('熏炉只保留24条真实熏制配方，不再生成独立CO₂伪配方',
  smokerRecipes.length === 24
  && smokerRecipes.every((entry) => entry.id.startsWith('cr:'))
  && !processById.has('b:Smoker#0'),
  smokerRecipes.map((entry) => entry.id).join(','));
check('24条熏制配方的原始数据全部同步携带20 g/s CO₂活跃输出',
  smokerRecipes.every((entry) => (
    near(rateOf(entry.outputs, 'CarbonDioxide'), 20)
    && entry.outputs.find((port) => port.materialId === 'CarbonDioxide')?.rateBasis === 'active'
  )));
const smokedDinosaur = proc('cr:Smoker_I_DinosaurMeat_WoodLog_O_SmokedDinosaurMeat');
check('熏硬肉原始配方保持原料与主产物，并把600秒内12kg CO₂并入同一过程',
  near(rateOf(smokedDinosaur.inputs, 'DinosaurMeat'), 10)
  && near(rateOf(smokedDinosaur.inputs, 'WoodLog'), 1000 / 6)
  && near(rateOf(smokedDinosaur.outputs, 'SmokedDinosaurMeat'), 16 / 3)
  && near(rateOf(smokedDinosaur.outputs, 'CarbonDioxide'), 20)
  && near(flowDisplayValue('CarbonDioxide', rateOf(smokedDinosaur.outputs, 'CarbonDioxide') ?? 0), 12));

const smokerBaselineStats = manualWorkStats(smokedDinosaur, config(0));
check('熏炉 C0 无光按 600 秒自动熏制 + 50 秒清空形成 650 秒轮次',
  near(smokerBaselineStats.efficiencyMultiplier, 1)
  && near(smokerBaselineStats.baseSeconds, 50)
  && near(smokerBaselineStats.workSeconds, 50)
  && near(smokerBaselineStats.batchIntervalSeconds, 650)
  && near(smokerBaselineStats.throughputMultiplier, 12 / 13)
  && near(smokerBaselineStats.activeDuty, 12 / 13)
  && smokerBaselineStats.periodicDowntime?.kind === 'smoker-empty'
  && near(smokerBaselineStats.periodicDowntime.laborSecondsPerCycle, 600 / 13));

const smokerDefault = effectiveManualRecipePorts(smokedDinosaur, config(20));
check('熏炉默认 C20 无光把清空缩至25秒，并将长期端口统一折为96%',
  near(smokerDefault.stats.efficiencyMultiplier, 2)
  && near(smokerDefault.stats.workSeconds, 25)
  && near(smokerDefault.stats.batchIntervalSeconds, 625)
  && near(smokerDefault.stats.throughputMultiplier, 0.96)
  && near(smokerDefault.stats.periodicDowntime?.laborSecondsPerCycle, 24)
  && near(rateOf(smokerDefault.inputs, 'DinosaurMeat'), 9.6)
  && near(rateOf(smokerDefault.inputs, 'WoodLog'), 160)
  && near(rateOf(smokerDefault.outputs, 'SmokedDinosaurMeat'), 5.12)
  && near(rateOf(smokerDefault.outputs, 'CarbonDioxide'), 19.2));

const smokerLit = effectiveManualRecipePorts(smokedDinosaur, config(20, true));
const smokerLitDuty = 600 / (600 + 50 / 2.15);
check('熏炉 C20 有光按 E=2.15 缩短清空，并继续受600秒自动阶段限制',
  near(smokerLit.stats.efficiencyMultiplier, 2.15)
  && near(smokerLit.stats.workSeconds, 50 / 2.15)
  && near(smokerLit.stats.batchIntervalSeconds, 600 + 50 / 2.15)
  && near(smokerLit.stats.throughputMultiplier, smokerLitDuty)
  && near(rateOf(smokerLit.outputs, 'CarbonDioxide'), 20 * smokerLitDuty));

const rubberMaker = proc('cr:RubberMaker_I_Latex_O_Rubber');
const rubberMakerCO2 = rubberMaker.outputs.find((port) => port.materialId === 'CarbonDioxide');
check('硫化器只消耗胶乳而不消耗硫',
  near(rateOf(rubberMaker.inputs, 'Latex'), 2500)
  && !rubberMaker.inputs.some((port) => port.materialId === 'Sulfur'));
check('硫化器配方同步携带50 g/s、76°C的活跃二氧化碳输出',
  near(rateOf(rubberMaker.outputs, 'Rubber'), 2500)
  && near(rubberMakerCO2?.rate, 50)
  && rubberMakerCO2?.rateBasis === 'active'
  && near(rubberMakerCO2?.temperatureC, 76));
check('硫化器每40秒一批产生2kg二氧化碳',
  near((rubberMakerCO2?.rate ?? 0) * (rubberMaker.batchSeconds ?? 0) / 1000, 2));

// 普通人工配方在 A0 档与静态注册端口相同；熏炉另需计入固定清空停机。
const changedAtDefault = affectedProcesses
  .filter((process) => process.entityId !== 'FossilDig' && process.entityId !== 'Smoker' && process.entityId !== 'FoodDehydrator')
  .filter((entry) => {
  const effective = effectiveManualRecipePorts(entry, config(0));
  return !portsEqual(effective.inputs, entry.inputs) || !portsEqual(effective.outputs, entry.outputs);
});
check('除固定有光遗迹与周期清空设备外，332 条普通人工配方的 A0 端口与静态数据一致',
  changedAtDefault.length === 0,
  changedAtDefault.map((entry) => entry.id).join(','));

const fossilDig = proc('cr:FossilDig_I_Diamond_O_Fossil');
const fossilDefault = effectiveManualRecipePorts(fossilDig, config(0));
check('远古标本的故事完成态固定有光：A0 默认效率 1.15',
  near(fossilDefault.stats.efficiencyMultiplier, 1.15)
  && fossilDefault.stats.normalized.lit === true
  && near(fossilDefault.stats.baseSeconds, 80)
  && near(fossilDefault.stats.workSeconds, 80 / 1.15));
check('远古标本默认端口包含遗迹自带 1000 lux 的 1.15 倍工速',
  near(rateOf(fossilDefault.inputs, 'Diamond'), 12.5 * 1.15)
  && near(rateOf(fossilDefault.outputs, 'Fossil'), 1250 * 1.15));

// ---------------------------------------------------------------------------
// 公式：E = max(0.5, 1 + k*A + 0.15*光照 + 0.10*实验室)。光照和实验室是
// 加法项；实验室只适用于轨道数据收集实验仪。
// ---------------------------------------------------------------------------
const rockCrusher = proc('cr:RockCrusher_I_IronOre_O_Iron_Sand');
const rockStats = manualWorkStats(rockCrusher, config(10, true, true));
check('碎石机 M10 + 光照 = 2.15，实验室项不误用',
  near(rockStats.efficiencyMultiplier, 2.15)
  && near(rockStats.throughputMultiplier, 2.15));
check('效率公式下限为 0.5', near(
  manualWorkStats(rockCrusher, config(-20)).efficiencyMultiplier,
  0.5,
));
check('碎石机 40s 基础批次按 E 缩短工作/批次间隔',
  near(rockStats.baseSeconds, 40)
  && near(rockStats.workSeconds, 40 / 2.15)
  && near(rockStats.batchIntervalSeconds, 40 / 2.15)
  && near(rockStats.activeDuty, 1));

const rockPorts = effectiveManualRecipePorts(rockCrusher, config(10, true, true));
check('碎石机 M10 + 光照同步放大所有输入输出',
  near(rateOf(rockPorts.inputs, 'IronOre'), 2500 * 2.15)
  && near(rateOf(rockPorts.outputs, 'Iron'), 1250 * 2.15)
  && near(rateOf(rockPorts.outputs, 'Sand'), 1250 * 2.15),
  JSON.stringify(rockPorts));

const electricGrill = proc('cr:CookingStation_I_BasicPlantFood_O_PickledMeal');
const grillStats = manualWorkStats(electricGrill, config(10, true));
const grillPorts = effectiveManualRecipePorts(electricGrill, config(10, true));
check('电动烤炉使用烹饪系数：C10 + 光照 = 1.65',
  near(grillStats.efficiencyMultiplier, 1.65)
  && near(grillStats.throughputMultiplier, 1.65));
check('电动烤炉腌制米虱按 30s 批次连续化后整体乘 1.65',
  near(grillStats.baseSeconds, 30)
  && near(grillStats.workSeconds, 30 / 1.65)
  && near(rateOf(grillPorts.inputs, 'BasicPlantFood'), 100 * 1.65)
  && near(rateOf(grillPorts.outputs, 'PickledMeal'), (100 / 3) * 1.65));

const gasRange = proc('cr:GourmetCookingStation_I_GrilledPrickleFruit_SpiceNut_O_Salsa');
const gasRangeStats = manualWorkStats(gasRange, config(10, true));
const gasRangePorts = effectiveManualRecipePorts(gasRange, config(10, true));
const allGasRangeRecipes = affectedProcesses.filter((entry) => entry.entityId === 'GourmetCookingStation');
check('燃气灶 15 条人工菜谱全部自带 100 g/s 甲烷与 25 g/s CO₂ active 端口',
  allGasRangeRecipes.length === 15
  && allGasRangeRecipes.every((entry) => (
    near(rateOf(entry.inputs, 'Methane'), 100)
    && entry.inputs.find((port) => port.materialId === 'Methane')?.rateBasis === 'active'
    && near(rateOf(entry.outputs, 'CarbonDioxide'), 25)
    && entry.outputs.find((port) => port.materialId === 'CarbonDioxide')?.rateBasis === 'active'
  )));
check('燃气灶人工菜谱同样使用烹饪系数和 50s 批次',
  near(gasRangeStats.efficiencyMultiplier, 1.65)
  && near(gasRangeStats.baseSeconds, 50)
  && near(rateOf(gasRangePorts.inputs, 'GrilledPrickleFruit'), 66)
  && near(rateOf(gasRangePorts.inputs, 'SpiceNut'), 66)
  && near(rateOf(gasRangePorts.outputs, 'Salsa'), 33));
check('燃气灶提速只放大批次食材/成品，活跃甲烷与 CO₂ 仍为 100/25 g/s',
  near(rateOf(gasRangePorts.inputs, 'Methane'), 100)
  && near(rateOf(gasRangePorts.outputs, 'CarbonDioxide'), 25),
  JSON.stringify(gasRangePorts));

const orbital = proc('cr:OrbitalResearchCenter_I_Polypropylene_O_OrbitalResearchDatabank');
const orbitalStats = manualWorkStats(orbital, config(10, true, true));
const orbitalPorts = effectiveManualRecipePorts(orbital, config(10, true, true));
check('轨道数据收集实验仪使用机械系数并叠加实验室 +10%',
  near(orbitalStats.efficiencyMultiplier, 2.25)
  && near(orbitalStats.baseSeconds, 33));
check('轨道仪 M10 + 光照 + 实验室按 2.25 倍换算端口',
  near(rateOf(orbitalPorts.inputs, 'Polypropylene'), (5000 / 33) * 2.25)
  && near(rateOf(orbitalPorts.outputs, 'OrbitalResearchDatabank'), (1000 / 33) * 2.25));

const researchStation = proc('b:ResearchCenter#0');
const researchBase = effectiveManualRecipePorts(researchStation, config(0));
const researchFast = effectiveManualRecipePorts(researchStation, config(10, true, true));
check('研究站默认叠加固有 +200%，每周期 2000kg 泥土 → 40 基础研究点',
  near(researchBase.stats.efficiencyMultiplier, 3)
  && near(flowDisplayValue('Dirt', rateOf(researchBase.inputs, 'Dirt') ?? 0), 2000)
  && near(flowDisplayValue('ResearchPointAlpha', rateOf(researchBase.outputs, 'ResearchPointAlpha') ?? 0), 40)
  && flowUnitLabel('ResearchPointAlpha') === '点/周期');
check('研究站 S10 + 光照 + 实验室总效率 7.25，单点仍固定消耗 50kg 泥土',
  near(researchFast.stats.efficiencyMultiplier, 7.25)
  && near(
    (rateOf(researchFast.inputs, 'Dirt') ?? 0)
      / (rateOf(researchFast.outputs, 'ResearchPointAlpha') ?? 1),
    50,
  ));

const nuclearResearch = proc('b:NuclearResearchCenter#0');
const nuclearBase = effectiveManualRecipePorts(nuclearResearch, config(0));
check('材料研究终端无固有 +200%：每周期 60 辐射粒子 → 6 应用科学研究点',
  near(nuclearBase.stats.efficiencyMultiplier, 1)
  && near(flowDisplayValue('HighEnergyParticle', rateOf(nuclearBase.inputs, 'HighEnergyParticle') ?? 0), 60)
  && near(flowDisplayValue('ResearchPointDelta', rateOf(nuclearBase.outputs, 'ResearchPointDelta') ?? 0), 6));

const chemical = proc('cr:ChemicalRefinery_I_Water_Salt_O_SaltWater');
check('化学精炼器使用学习系数，但不享受轨道仪专属实验室项',
  near(manualWorkStats(chemical, config(10, true, true)).efficiencyMultiplier, 5.15));

// ---------------------------------------------------------------------------
// 金属精炼器：工作动画可以被加速，但批次成品进入液管前必须等 400 kg 冷却液在
// 10 kg/s 管道中清空（40s）。因此高效率吞吐封顶，低效率仍按实际工作时间下降。
// ---------------------------------------------------------------------------
const metalRefinery = proc('cr:MetalRefinery_I_Iron_RefinedCarbon_Lime_O_Steel');
const metalFastStats = manualWorkStats(metalRefinery, config(10, true));
const metalFastPorts = effectiveManualRecipePorts(metalRefinery, config(10, true));
check('金属精炼器 M10 + 光照：工作 40/2.15s、批次间隔受管道封顶为 40s',
  near(metalFastStats.efficiencyMultiplier, 2.15)
  && near(metalFastStats.workSeconds, 40 / 2.15)
  && near(metalFastStats.batchIntervalSeconds, 40)
  && near(metalFastStats.throughputMultiplier, 1)
  && near(metalFastStats.activeDuty, 1 / 2.15),
  JSON.stringify(metalFastStats));
check('金属精炼器高效率不突破液管吞吐，原料/钢/冷却液热量端口保持基准',
  near(rateOf(metalFastPorts.inputs, 'Iron'), 1750)
  && near(rateOf(metalFastPorts.inputs, 'RefinedCarbon'), 500)
  && near(rateOf(metalFastPorts.inputs, 'Lime'), 250)
  && near(rateOf(metalFastPorts.outputs, 'Steel'), 2500)
  && near(rateOf(metalFastPorts.outputs, 'Heat'), 2339.113, 1e-3));

const metalSlowStats = manualWorkStats(metalRefinery, config(-20));
const metalSlowPorts = effectiveManualRecipePorts(metalRefinery, config(-20));
check('金属精炼器低效率时不受管道封顶：80s/批、吞吐 0.5、工作占空比 100%',
  near(metalSlowStats.efficiencyMultiplier, 0.5)
  && near(metalSlowStats.workSeconds, 80)
  && near(metalSlowStats.batchIntervalSeconds, 80)
  && near(metalSlowStats.throughputMultiplier, 0.5)
  && near(metalSlowStats.activeDuty, 1));
check('金属精炼器低效率时物料与热端口统一降为 0.5 倍',
  near(rateOf(metalSlowPorts.inputs, 'Iron'), 875)
  && near(rateOf(metalSlowPorts.outputs, 'Steel'), 1250)
  && near(rateOf(metalSlowPorts.outputs, 'Heat'), 2339.113 / 2, 1e-3));

// 钻石压机是人工机械配方；辐射粒子是单批投入，也必须随批次吞吐一起缩放。
const diamondPress = proc('cr:DiamondPress_I_RefinedCarbon_O_Diamond');
const diamondStats = manualWorkStats(diamondPress, config(10, true));
const diamondPorts = effectiveManualRecipePorts(diamondPress, config(10, true));
check('钻石压机 M10 + 光照按 80s 人工批次提速 2.15 倍',
  near(diamondStats.baseSeconds, 80)
  && near(diamondStats.workSeconds, 80 / 2.15)
  && near(diamondStats.throughputMultiplier, 2.15));
check('钻石压机的精炼碳、辐射粒子与钻石端口同步乘 2.15',
  near(rateOf(diamondPorts.inputs, 'RefinedCarbon'), 1250 * 2.15)
  && near(rateOf(diamondPorts.inputs, 'HighEnergyParticle'), 12500 * 2.15)
  && near(rateOf(diamondPorts.outputs, 'Diamond'), 1250 * 2.15));

// 爆破弹组装机的 CO₂ 是工作期间固定秒率，不是单批配方质量；提速只会
// 改变批次物料端口，不能把 12.5 g/s CO₂ 直接乘 E。
const missile = proc('cr:MissileFabricator_I_Nickel_Petroleum_O_MissileBasic');
const missilePorts = effectiveManualRecipePorts(missile, config(10, true));
const missileBatchInput = missile.inputs.find((port) => port.materialId !== 'CarbonDioxide');
const missileBatchOutput = missile.outputs.find((port) => port.materialId !== 'CarbonDioxide');
check('爆破弹组装机登记工作时固定 12.5 g/s CO₂ 端口',
  near(rateOf(missile.outputs, 'CarbonDioxide'), 12.5)
  && missile.outputs.find((port) => port.materialId === 'CarbonDioxide')?.rateBasis === 'active');
check('爆破弹组装机 M10 + 光照只放大批次端口，CO₂ 仍为 12.5 g/s',
  !!missileBatchInput
  && !!missileBatchOutput
  && near(rateOf(missilePorts.inputs, missileBatchInput.materialId), missileBatchInput.rate * 2.15)
  && near(rateOf(missilePorts.outputs, missileBatchOutput.materialId), missileBatchOutput.rate * 2.15)
  && near(rateOf(missilePorts.outputs, 'CarbonDioxide'), 12.5),
  JSON.stringify(missilePorts));

// 人工提速改变单位时间批次数，不把建筑铭牌功率直接乘效率。
for (const entry of [rockCrusher, gasRange, orbital, diamondPress]) {
  const base = processPowerProfile(entry, {
    kind: 'process', processId: entry.id, recipeIds: [entry.id], manualWork: config(0),
  });
  const boosted = processPowerProfile(entry, {
    kind: 'process', processId: entry.id, recipeIds: [entry.id], manualWork: config(10, true, true),
  });
  check(`${entry.entityId} 提速不误乘铭牌/运行时功率`,
    near(boosted.consumedW, base.consumedW)
    && near(boosted.nameplateConsumedW, base.nameplateConsumedW ?? base.consumedW),
    `base=${JSON.stringify(base)} boosted=${JSON.stringify(boosted)}`);
}

const metalPower = processPowerProfile(metalRefinery, {
  kind: 'process', processId: metalRefinery.id, recipeIds: [metalRefinery.id], manualWork: config(10, true),
});
check('金属精炼器铭牌仍为 1200W，管道等待期只降低周期平均功率',
  near(metalPower.nameplateConsumedW, 1200)
  && near(metalPower.consumedW, 1200)
  && near(metalPower.averageConsumedW, 1200 / 2.15)
  && metalPower.basis === 'active',
  JSON.stringify(metalPower));

for (const entityId of ['ResearchCenter', 'AdvancedResearchCenter', 'NuclearResearchCenter']) {
  const recipe = processes.find((candidate) => candidate.entityId === entityId && manualWorkStats(candidate).applicable)!;
  const old = manualWorkStats(recipe, config(10, true, true));
  const enhanced = manualWorkStats(recipe, { ...config(10, true, true), studyToolsCount: 2 });
  check(`${entityId} U60 研究工具按件叠加、不改变旧图默认`,
    near(old.studyToolsBonus, 0) && near(enhanced.studyToolsBonus, 0.10)
    && near(enhanced.efficiencyMultiplier, old.efficiencyMultiplier + 0.10));
}
const unaffected = processes.find((candidate) => candidate.entityId === 'OrbitalResearchCenter')!;
check('U60 研究工具不影响未登记的轨道实验仪',
  near(manualWorkStats(unaffected, { studyToolsCount: 8 }).studyToolsBonus, 0));

for (const entityId of ['CraftingTable', 'AdvancedCraftingTable', 'RockCrusher', 'FabricatedWoodMaker', 'SupermaterialRefinery',
  'CookingStation', 'GourmetCookingStation', 'Deepfryer', 'EggCracker', 'MicrobeMusher', 'SushiBar']) {
  const recipe = processes.find((candidate) => candidate.entityId === entityId && manualRecipeIsAffected(candidate))!;
  const ordinary = manualWorkStats(recipe, config(10, true));
  const supported = manualWorkStats(recipe, { ...config(10, true), fabricatorSupport: true });
  check(`${entityId} U60 支援工具只缩短原始工时，不改变操作员效率`,
    ordinary.workSeconds != null && near(supported.workSeconds, ordinary.workSeconds * 0.85)
    && near(supported.efficiencyMultiplier, ordinary.efficiencyMultiplier)
    && near(supported.throughputMultiplier, ordinary.throughputMultiplier / 0.85));
}
const glass = processes.find((candidate) => candidate.entityId === 'GlassForge' && manualRecipeIsAffected(candidate))!;
const ordinaryGlass = manualWorkStats(glass, config(10, true));
const supportedGlass = manualWorkStats(glass, { ...config(10, true), fabricatorSupport: true });
check('锻造工具缩短玻璃熔炉配方时长，不加速操作者',
  near(supportedGlass.workSeconds, ordinaryGlass.workSeconds! * 0.85)
  && near(supportedGlass.efficiencyMultiplier, ordinaryGlass.efficiencyMultiplier)
  && near(supportedGlass.throughputMultiplier, ordinaryGlass.throughputMultiplier / 0.85));
const ordinaryMetal = manualWorkStats(metalRefinery, config(-1));
const supportedMetal = manualWorkStats(metalRefinery, { ...config(-1), fabricatorSupport: true });
check('锻造工具先缩短金属精炼器工时，再保留液管 40 秒下限与占空比',
  ordinaryMetal.workSeconds! > 40 && near(supportedMetal.workSeconds, 34 / 0.9)
  && near(supportedMetal.batchIntervalSeconds, 40)
  && near(supportedMetal.activeDuty, (34 / 0.9) / 40)
  && near(supportedMetal.throughputMultiplier, 1));

check('自动或不同工作机制未套用人工配方倍率',
  ['RubberMaker', 'SpiceGrinder', 'Kiln', 'OxyliteRefinery', 'UraniumCentrifuge'].every((id) => fabricatorSupportOf(id) == null));

const boostedSmoker = effectiveManualRecipePorts(smokedDinosaur, { ...config(0), fabricatorSupport: true });
check('烹饪工具只缩短自动熏制时间；清空 50 秒且活跃、批量端口各算各的倍率',
  near(boostedSmoker.stats.workSeconds, 50)
  && near(boostedSmoker.stats.batchIntervalSeconds, 560)
  && near(boostedSmoker.stats.activeDuty, 510 / 560)
  && near(boostedSmoker.stats.throughputMultiplier, 600 / 560)
  && near(rateOf(boostedSmoker.inputs, 'WoodLog'), 100000 / 560)
  && near(rateOf(boostedSmoker.outputs, 'CarbonDioxide'), 10200 / 560));

console.log(failures === 0 ? '\n通用人工配方纯函数回归 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
