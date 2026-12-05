// 物品相变专项回归：真实单件质量、PrimaryElement 相变、存储内容释放、热账与 v4 迁移。
import {
  complexRecipes,
  flowDisplayValue,
  flowUnitOf,
  flowToGs,
  transitionsTo,
} from '../data/database';
import {
  defaultTransitionTemperatureC,
  transitionNodePorts,
  transitionThermalMaterialId,
} from '../data/heatModel';
import {
  ITEM_PHASE_ITEM_IDS,
  ITEM_PRIMARY_ELEMENT_SPECS,
} from '../data/itemPhaseModel';
import {
  COUNTED_ITEM_MASS_KG,
  countedItemMassKg,
  physicalKgForCatalogAmount,
} from '../data/itemUnitModel';
import {
  DEFAULT_BIONIC_CONFIG,
  bionicPorts,
  processById,
  processes,
} from '../data/processes';
import { FARM_STATION_TOOLS_MATERIAL_ID } from '../data/specialMaterials';
import { DATA_MINER_ID, dataMinerPorts } from '../data/dataMinerModel';
import { CANVAS_FILE_VERSION } from '../persistence/canvasDocument';
import { useStore, type AppNode } from '../store';
import type { MaterialNodeData } from '../types';

let failures = 0;
const check = (label: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || detail === '' ? '' : `：${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  if (!ok) failures++;
};
const approx = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);
const transitionProcess = (fromId: string, toId: string) => processById.get(`t:${fromId}>${toId}`);

// 1) UnitMass 目录量必须先换成真实质量，再进入统一 g/s 求解。
const expectedMasses: Record<string, number> = {
  [FARM_STATION_TOOLS_MATERIAL_ID]: 5,
  PowerStationTools: 5,
  Booster_Dig1: 25,
  Booster_Construct1: 25,
  Booster_Carry1: 25,
  Booster_Research1: 25,
  Booster_Medicine1: 25,
  Booster_Dig2: 25,
  Booster_Farm1: 25,
  Booster_Ranch1: 25,
  Booster_Cook1: 25,
  Booster_Art1: 25,
  Booster_Research2: 25,
  Booster_Research3: 25,
  Booster_Pilot1: 25,
  Booster_Suits1: 25,
  Booster_Tidy1: 25,
  Booster_Op1: 25,
  Booster_Op2: 25,
  Booster_Mod_Swim: 25,
  FetchDrone: 200,
  BasicBooster: 1,
  IntermediateBooster: 1,
  BasicCure: 1,
  IntermediateCure: 1,
  AdvancedCure: 1,
  Antihistamine: 1,
  BasicRadPill: 1,
  IntermediateRadPill: 1,
  PlasticGasket: 1,
  RubberGasket: 1,
  ResearchDatabank: 1,
  OrbitalResearchDatabank: 1,
  FishFood: 1,
  Electrobank: 20,
  EmptyElectrobank: 20,
  DisposableElectrobank_RawMetal: 20,
  DisposableElectrobank_UraniumOre: 10,
  GarbageElectrobank: 20,
  SelfChargingElectrobank: 20,
  LubricationStick: 80,
  TallowLubricationStick: 80,
  Atmo_Suit: 200,
  Worn_Atmo_Suit: 200,
  Lead_Suit: 200,
  Worn_Lead_Suit: 200,
  Oxygen_Mask: 15,
  Worn_Oxygen_Mask: 15,
  CustomClothing: 7,
  DrySuit: 100,
  Funky_Vest: 4,
  Warm_Vest: 4,
  GoldBellyCrown: 250,
  Jet_Suit: 200,
  Worn_Jet_Suit: 200,
  MissileBasic: 10,
  MissileLongRange: 200,
  RubberBoots: 30,
  DehydratedSalsa: 1,
};
check('已登记物品单件质量与反编译一致', Object.entries(expectedMasses).every(([id, mass]) => countedItemMassKg(id) === mass), COUNTED_ITEM_MASS_KG);
check('蛋壳保持连续 kg 物料，不误登记为 UnitMass 计件', countedItemMassKg('EggShell') == null && flowUnitOf('EggShell') === 'kg');
check('新增 UnitMass 物品统一按个展示', Object.keys(expectedMasses).every((id) => flowUnitOf(id) === 'count'));
check('强化组件/飞寻机目录件数换算为真实物理质量', physicalKgForCatalogAmount('Booster_Dig1', 1) === 25
  && physicalKgForCatalogAmount('FetchDrone', 1) === 200
  && physicalKgForCatalogAmount('PowerStationTools', 8) === 40);
check('1 个复用移动电源/周期 ↔ 20kg/周期', approx(flowToGs('Electrobank', 1), 20_000 / 600)
  && flowDisplayValue('Electrobank', 20_000 / 600) === 1);
check('0.25 支齿轮膏/周期 ↔ 20kg/周期', approx(flowToGs('LubricationStick', 0.25), 20_000 / 600)
  && flowDisplayValue('LubricationStick', 20_000 / 600) === 0.25);
check('食盐保持质量流且按 g/周期展示，不误当计件', countedItemMassKg('TableSalt') == null
  && flowDisplayValue('TableSalt', 0.005 / 0.6) === 5);

const newlyCountedMasses = new Map(Object.entries(expectedMasses).filter(([id]) => (
  id === 'PowerStationTools'
  || id.startsWith('Booster_')
  || [
    'FetchDrone',
    'BasicBooster', 'IntermediateBooster', 'BasicCure', 'IntermediateCure', 'AdvancedCure', 'Antihistamine',
    'BasicRadPill', 'IntermediateRadPill', 'PlasticGasket', 'RubberGasket',
    'ResearchDatabank', 'OrbitalResearchDatabank', 'FishFood',
  ].includes(id)
)));
const affectedRecipes = complexRecipes.filter((recipe) => [...(recipe.ingredients ?? []), ...(recipe.results ?? [])]
  .some((port) => newlyCountedMasses.has(port.materialId)));
const enabledAffectedRecipes = affectedRecipes.filter((recipe) => processById.has(`cr:${recipe.id}`));
check('所有可用 UnitMass 相关配方端口均按件数×单件质量换算', enabledAffectedRecipes.every((recipe) => {
  const process = processById.get(`cr:${recipe.id}`);
  if (!process || !recipe.time_s) return false;
  // Data Miner keeps the same mass per batch; machine temperature changes batch frequency.
  const speed = process.entityId === DATA_MINER_ID ? dataMinerPorts().meta.efficiency : 1;
  const sides = [
    [recipe.ingredients ?? [], process.inputs],
    [recipe.results ?? [], process.outputs],
  ] as const;
  return sides.every(([catalogPorts, processPorts]) => catalogPorts.every((catalogPort: { materialId: string; amountKg: number }) => {
    if (!newlyCountedMasses.has(catalogPort.materialId)) return true;
    const expectedRate = catalogPort.amountKg * (newlyCountedMasses.get(catalogPort.materialId) ?? 1) * 1000 / recipe.time_s * speed;
    return approx(processPorts.find((port) => port.materialId === catalogPort.materialId)?.rate, expectedRate);
  }));
}), enabledAffectedRecipes.map((recipe) => recipe.id));
check('UnitMass 受影响配方覆盖强化组件、飞寻机、药品、密封件、数据磁盘和鱼粮', [
  'Booster_Dig1', 'FetchDrone', 'BasicRadPill', 'PlasticGasket', 'RubberGasket', 'OrbitalResearchDatabank', 'FishFood',
].every((materialId) => enabledAffectedRecipes.some((recipe) => [...(recipe.ingredients ?? []), ...(recipe.results ?? [])]
  .some((port: { materialId: string }) => port.materialId === materialId))));
check('停用的中级辐射药配方不重新进入过程库，但物品仍保留计件语义', affectedRecipes.some((recipe) => recipe.results?.some((port: { materialId: string }) => port.materialId === 'IntermediateRadPill'))
  && !processById.has('cr:AdvancedApothecary_I_Carbon_O_IntermediateRadPill')
  && countedItemMassKg('IntermediateRadPill') === 1);

const bionic = bionicPorts(DEFAULT_BIONIC_CONFIG);
check('仿生人电源端口按 1 块/周期的 20kg 质量流', approx(bionic.inputs.find((p) => p.materialId === 'Electrobank')?.rate, 20_000 / 600));
const bionicWithBalm = bionicPorts({ ...DEFAULT_BIONIC_CONFIG, lubricant: 'LubricationStick' });
check('仿生人齿轮膏端口按 0.25 支/周期的 20kg 质量流', approx(bionicWithBalm.inputs.find((p) => p.materialId === 'LubricationStick')?.rate, 20_000 / 600));
const balmCraft = processById.get('cr:Apothecary_I_LiquidGunk_Water_O_LubricationStick_DirtyWater');
const tallowBalmCraft = processById.get('cr:Apothecary_I_Tallow_Water_O_TallowLubricationStick');
check('药剂桌一批齿轮膏按 80kg 成品进入图', approx(balmCraft?.outputs.find((p) => p.materialId === 'LubricationStick')?.rate, 800));
check('动物油脂齿轮膏一批按 80kg 成品进入图', approx(tallowBalmCraft?.outputs.find((p) => p.materialId === 'TallowLubricationStick')?.rate, 800));

// 2) 固定 PrimaryElement：整件转换，元素副产比例保留，触发温度=相变点±3°C。
const balmHigh = transitionsTo('LubricationStick').find((t) => t.over);
const balmLow = transitionsTo('LubricationStick').find((t) => !t.over);
check('普通齿轮膏主元素为 LiquidGunk，兼有高/低温相变', balmHigh?.primaryElementId === 'LiquidGunk'
  && balmHigh.toId === 'Petroleum' && balmHigh.secondaryId === 'Sulfur'
  && balmLow?.primaryElementId === 'LiquidGunk' && balmLow.toId === 'Gunk');
check('80kg 齿轮膏高温输出 73.6kg 石油 + 6.4kg 硫', approx(transitionProcess('LubricationStick', 'Petroleum')?.outputs.find((p) => p.materialId === 'Petroleum')?.rate, 0.92)
  && approx(transitionProcess('LubricationStick', 'Petroleum')?.outputs.find((p) => p.materialId === 'Sulfur')?.rate, 0.08));
check('齿轮膏触发温度为 450.85°C / -11.15°C', approx(defaultTransitionTemperatureC('t:LubricationStick>Petroleum'), 450.85)
  && approx(defaultTransitionTemperatureC('t:LubricationStick>Gunk'), -11.15));
check('动物油脂齿轮膏 83°C 整件转为生物柴油', transitionThermalMaterialId('t:TallowLubricationStick>RefinedLipid') === 'Tallow'
  && approx(defaultTransitionTemperatureC('t:TallowLubricationStick>RefinedLipid'), 83)
  && transitionProcess('TallowLubricationStick', 'RefinedLipid')?.outputs[0]?.rate === 1);
check('电源固定主元素与目标正确', transitionsTo('Electrobank')[0]?.primaryElementId === 'Katairite'
  && transitionsTo('Electrobank')[0]?.toId === 'MoltenTungsten'
  && transitionsTo('SelfChargingElectrobank')[0]?.primaryElementId === 'EnrichedUranium'
  && transitionsTo('SelfChargingElectrobank')[0]?.toId === 'MoltenUranium');
check('装备/导弹/食盐固定主元素相变已注册', [
  ['Atmo_Suit', 'Sand'], ['Lead_Suit', 'Sand'], ['Oxygen_Mask', 'Sand'],
  ['CustomClothing', 'RefinedCarbon'], ['DrySuit', 'RefinedCarbon'], ['Funky_Vest', 'RefinedCarbon'], ['Warm_Vest', 'RefinedCarbon'],
  ['GoldBellyCrown', 'MoltenGold'], ['Jet_Suit', 'MoltenSteel'],
  ['MissileBasic', 'MoltenIron'], ['MissileLongRange', 'MoltenIron'],
  ['RubberBoots', 'CarbonDioxide'], ['TableSalt', 'MoltenSalt'],
].every(([fromId, toId]) => !!transitionProcess(fromId, toId)));
const atmoInherited = transitionsTo('Atmo_Suit').filter((t) => t.itemCompositionSource === 'recipe-inherited');
const wornAtmoInherited = transitionsTo('Worn_Atmo_Suit');
check('制作气压服按 6 种精炼金属继承相变，裸 prefab 泥土分支保留', atmoInherited.length === 6
  && transitionsTo('Atmo_Suit').some((t) => t.primaryElementId === 'Dirt' && t.toId === 'Sand')
  && new Set(atmoInherited.map((t) => t.primaryElementId)).size === 6);
check('磨损气压服继承完好件的 6 种精炼金属或泥土', wornAtmoInherited.length === 7
  && wornAtmoInherited.every((t) => t.itemCompositionSource === 'state-inherited'));
check('其余三种磨损装备继承完好件主元素', transitionsTo('Worn_Jet_Suit')[0]?.primaryElementId === 'Steel'
  && transitionsTo('Worn_Lead_Suit')[0]?.primaryElementId === 'Dirt'
  && transitionsTo('Worn_Oxygen_Mask')[0]?.primaryElementId === 'Dirt');

// 相变热账使用物品 PrimaryElement 的 SHC；1g/s Tallow 从20°C升到83°C。
const tallowTransition = transitionProcess('TallowLubricationStick', 'RefinedLipid');
const tallowHeat = tallowTransition ? transitionNodePorts(tallowTransition, { fromC: 20, phaseC: 83 }) : undefined;
check('物品相变热账使用 Tallow SHC=2.19', approx(tallowHeat?.meta.heatInputKDTUPerS, (1 / 1000) * 2.19 * 63));

// 3) 制作继承：当前版本工作台成品按实际矿物生成 7+1 条相变，直生 Creature 特例由 UI/报告明示。
const rawInherited = transitionsTo('DisposableElectrobank_RawMetal');
const uraniumInherited = transitionsTo('DisposableElectrobank_UraniumOre');
const expectedInherited = new Map([
  ['ZincOre', 'MoltenZinc'], ['Cuprite', 'MoltenCopper'], ['Cobaltite', 'MoltenCobalt'],
  ['AluminumOre', 'MoltenAluminum'], ['NickelOre', 'MoltenNickel'], ['Cinnabar', 'MercuryGas'], ['IronOre', 'MoltenIron'],
]);
check('金属移动电源有且仅有 7 种制作继承相变', rawInherited.length === expectedInherited.size
  && rawInherited.every((t) => expectedInherited.get(t.primaryElementId ?? '') === t.toId && t.itemCompositionSource === 'recipe-inherited'), rawInherited);
check('铀矿移动电源继承 UraniumOre 并在 135.85°C 触发', uraniumInherited.length === 1
  && uraniumInherited[0]?.primaryElementId === 'UraniumOre'
  && uraniumInherited[0]?.toId === 'MoltenUranium'
  && approx(defaultTransitionTemperatureC('t:DisposableElectrobank_UraniumOre>MoltenUranium'), 135.85));

// 4) 脱水食品：1kg 塑料外壳→1kg 石脑油，同时释放精确存储食物。
const packageOutputs = new Map<string, [string, number]>([
  ['DehydratedSalsa', ['Salsa', 0.227272728]],
  ['DehydratedMushroomWrap', ['MushroomWrap', 0.208333333]],
  ['DehydratedSurfAndTurf', ['SurfAndTurf', 0.166666667]],
  ['DehydratedSpiceBread', ['SpiceBread', 0.25]],
  ['DehydratedQuiche', ['Quiche', 0.15625]],
  ['DehydratedCurry', ['Curry', 0.2]],
  ['DehydratedSpicyTofu', ['SpicyTofu', 0.25]],
  ['DehydratedFoodPackage', ['Burger', 0.166666667]],
  ['DehydratedBerryPie', ['BerryPie', 0.238095243]],
]);
check('9 种脱水食品均为 1kg Polypropylene 外壳', [...packageOutputs].every(([id]) => countedItemMassKg(id) === 1
  && transitionsTo(id)[0]?.primaryElementId === 'Polypropylene'));
check('9 种外壳熔化均输出 1kg 石脑油并释放对应食物', [...packageOutputs].every(([id, [foodId, mass]]) => {
  const process = transitionProcess(id, 'Naphtha');
  return approx(process?.outputs.find((p) => p.materialId === 'Naphtha')?.rate, 1)
    && approx(process?.outputs.find((p) => p.materialId === foodId)?.rate, mass);
}));

// 物品相变不允许伪造“自然方块读档强制”无副产版本。
const itemPhaseProcesses = processes.filter((process) => process.kind === 'transition' && ITEM_PHASE_ITEM_IDS.includes(process.inputs[0]?.materialId));
check('70 种物品主要元素状态生成 68 条真实相变，过滤微肥/裸芯片/鱼子酱的 Creature 自身 no-op',
  ITEM_PRIMARY_ELEMENT_SPECS.length === 70 && itemPhaseProcesses.length === 68,
  { specs: ITEM_PRIMARY_ELEMENT_SPECS.length, processes: itemPhaseProcesses.length });
check('所有物品相变都没有 tf: 强制变体', !processes.some((process) => process.id.startsWith('tf:') && ITEM_PHASE_ITEM_IDS.includes(process.inputs[0]?.materialId)));
check('所有相变过程 ID 唯一', new Set(processes.filter((p) => p.kind === 'transition').map((p) => p.id)).size === processes.filter((p) => p.kind === 'transition').length);

const st = () => useStore.getState();
const pinValueOf = (node: AppNode | undefined): number | undefined => {
  if (node?.data.kind !== 'material') return undefined;
  const port = (node.data as MaterialNodeData).externalPort;
  return port?.mode === 'pin' ? port.value : undefined;
};
check('导出画布使用当前文件版本', JSON.parse(st().exportCanvas()).version === CANVAS_FILE_VERSION);

// 当前版本内的派生配方边会在 solve 前由 Provider 重建，
// 但用户输入的物理固定边界保持原值。
const boosterCanvas = JSON.stringify({
  format: 'oni-canvas', version: CANVAS_FILE_VERSION,
  nodes: [
    { id: 'mat_9201', type: 'material', position: { x: -200, y: 0 }, data: { kind: 'material', materialId: 'PowerStationTools' } },
    { id: 'proc_9202', type: 'process', position: { x: 0, y: 0 }, data: { kind: 'process', processId: 'cr:Booster_I_PowerStationTools_O_Booster_Dig1', recipeIds: ['cr:Booster_I_PowerStationTools_O_Booster_Dig1'], count: 1, pinned: true } },
    { id: 'mat_9203', type: 'material', position: { x: 200, y: 0 }, data: { kind: 'material', materialId: 'Booster_Dig1' } },
    { id: 'mat_9204', type: 'material', position: { x: 200, y: 160 }, data: { kind: 'material', materialId: 'Booster_Dig1', externalPort: { mode: 'pin', value: 1000 / 600 } } },
  ],
  edges: [
    { id: 'edge_9205', source: 'mat_9201', target: 'proc_9202', type: 'rate', data: { rate: 2000 / 60, continuous: true } },
    { id: 'edge_9206', source: 'proc_9202', target: 'mat_9203', type: 'rate', data: { rate: 1000 / 60, continuous: true } },
  ],
  moduleLabels: {},
});
st().importCanvas(boosterCanvas);
const boosterInputEdge = st().edges.find((edge) => edge.id === 'edge_9205');
const boosterOutputEdge = st().edges.find((edge) => edge.id === 'edge_9206');
const boosterPin = st().nodes.find((node) => node.id === 'mat_9204');
check('当前图强化组件派生边按默认S20刷新为基础批次的3倍吞吐',
  approx((boosterInputEdge?.data as { rate?: number } | undefined)?.rate, 30_000 / 60)
  && approx((boosterOutputEdge?.data as { rate?: number } | undefined)?.rate, 75_000 / 60),
  JSON.stringify({ input: boosterInputEdge?.data, output: boosterOutputEdge?.data }));
check('用户固定边界保持物理 g/s，并正确显示为 0.04 个/周期',
  approx(pinValueOf(boosterPin), 1000 / 600)
  && flowDisplayValue('Booster_Dig1', pinValueOf(boosterPin) ?? NaN) === 0.04);

console.log(failures === 0 ? '\n物品相变专项回归 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
