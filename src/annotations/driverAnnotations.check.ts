import type { ProcessNodeData } from '../types';

import { processById, processes, recipeVariantMaterialId } from '../data/processes';
import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { DEFAULT_SAP_TREE_CONFIG, SAP_TREE_ID } from '../data/sapTreeModel';
import {
  BIONIC_ANNOTATION_BINDINGS,
  BIONIC_GRAPH_COVERAGE,
  DEFAULT_STANDARD_DUPLICANT_ANNOTATION_CONFIG,
  DUPLICANT_ANNOTATION_BINDINGS,
  DUPLICANT_BINDING_IDS,
  STANDARD_DUPLICANT_GRAPH_COVERAGE,
  bionicAnnotations,
  standardDuplicantAnnotations,
} from './duplicantAnnotations';
import {
  ALGAE_HABITAT_ANNOTATION_BINDINGS,
  ALGAE_HABITAT_GRAPH_COVERAGE,
  GEYSER_ANNOTATION_BINDINGS,
  GEYSER_GRAPH_COVERAGE,
  HEAT_TRANSFER_ANNOTATION_BINDINGS,
  HEAT_TRANSFER_GRAPH_COVERAGE,
  LIQUID_TEPIDIZER_ANNOTATION_BINDINGS,
  LIQUID_TEPIDIZER_GRAPH_COVERAGE,
  MANUAL_GENERATOR_ANNOTATION_BINDINGS,
  MANUAL_GENERATOR_GRAPH_COVERAGE,
  RADBOLT_ANNOTATION_BINDINGS,
  RADBOLT_GRAPH_COVERAGE,
  STEAM_TURBINE_ANNOTATION_BINDINGS,
  STEAM_TURBINE_GRAPH_COVERAGE,
  algaeHabitatAnnotations,
  geyserAnnotations,
  heatTransferAnnotations,
  liquidTepidizerAnnotations,
  manualGeneratorAnnotations,
  radboltGeneratorAnnotations,
  steamTurbineAnnotations,
} from './operationalAnnotations';
import { recipeOrderAnnotations } from './recipeOrderAnnotations';
import { CRITTER_ANNOTATION_BINDINGS, CRITTER_GRAPH_COVERAGE, critterAnnotations } from './critterAnnotations';
import { SAP_TREE_ANNOTATION_BINDINGS, SAP_TREE_GRAPH_COVERAGE, sapTreeAnnotations } from './sapTreeAnnotations';
import { splitAnnotations, type AnnotationBinding, type GraphFieldBinding } from './types';
import { processAnnotations } from './processAnnotations';
import { powerControlStationProcessId } from '../data/generatorTuneModel';
import {
  GENERATOR_TUNE_ANNOTATION_BINDINGS,
  GENERATOR_TUNE_BINDING_IDS,
  GENERATOR_TUNE_GRAPH_COVERAGE,
  POWER_CONTROL_STATION_ANNOTATION_BINDINGS,
  POWER_CONTROL_STATION_GRAPH_COVERAGE,
  generatorTuneAnnotations,
  powerControlStationAnnotations,
} from './generatorTuneAnnotations';
import {
  MANUAL_WORK_ANNOTATION_IDS,
  MANUAL_WORK_GRAPH_COVERAGE,
  manualRecipeWorkAnnotations,
} from './manualRecipeWorkAnnotations';
import {
  FARM_STATION_ANNOTATION_BINDINGS,
  FARM_STATION_GRAPH_COVERAGE,
  farmStationAnnotations,
} from './farmStationAnnotations';
import { FARM_STATION_PROCESS_ID } from '../data/farmStationModel';

let failed = 0;
const check = (name: string, condition: boolean) => {
  if (condition) console.log(`  OK  ${name}`);
  else {
    failed += 1;
    console.error(`  FAIL ${name}`);
  }
};

const sapTree = splitAnnotations(sapTreeAnnotations({
  entityId: SAP_TREE_ID,
  config: {
    ...DEFAULT_SAP_TREE_CONFIG,
    foodIds: ['Burger', 'BasicPlantFood'],
  },
}));
check('试验体52B不再显示已取消的进食模式徽标', !sapTree.statuses.some((item) => item.label.includes('进食方式')));
check('试验体52B多食物进入底部顺序', sapTree.visuals.some((item) => item.kind === 'order' && item.items.length === 2));

const duplicant = splitAnnotations(standardDuplicantAnnotations({
  entityId: 'Minion',
  config: {
    ...DEFAULT_STANDARD_DUPLICANT_ANNOTATION_CONFIG,
    calorieSetting: 'diet',
    wasteMode: 'flush',
    services: { washMode: 'sink' },
    showerMode: 'shower',
  },
}));
check('复制人显示饥饿难度及倍率', duplicant.statuses.some((item) => item.label === '饥饿难度：节食 ×0.5'));
const saltedDuplicant = splitAnnotations(standardDuplicantAnnotations({
  entityId: 'Minion',
  config: {
    ...DEFAULT_STANDARD_DUPLICANT_ANNOTATION_CONFIG,
    garnish: { kind: 'tableSalt', frequencyMode: 'calculated' },
  },
}));
check('标准复制人食盐佐料以纯图标配合效果 Tag，消耗量交给边', saltedDuplicant.visuals.some((item) => (
  item.kind === 'icon' && item.icon.kind === 'material' && item.icon.id === 'TableSalt'
  && item.value == null
)) && saltedDuplicant.statuses.some((item) => (
  item.gameTag === 'DUPLICANTS.MODIFIERS.MESSTABLESALT' && item.label === '加盐食物'
)));
check('复制人设施统一为底部图标', duplicant.visuals.filter((item) => item.kind === 'icon').length === 3);
check('复制人设施使用游戏建筑实体', duplicant.visuals.some((item) => item.kind === 'icon' && item.icon.kind === 'entity' && item.icon.id === 'FlushToilet'));
const suitedDuplicant = splitAnnotations(standardDuplicantAnnotations({
  entityId: 'Minion',
  config: {
    ...DEFAULT_STANDARD_DUPLICANT_ANNOTATION_CONFIG,
    atmoSuitWearPercent: 50,
    atmoSuitDurabilitySetting: 'default',
    atmoSuitSustainabilityTraining: true,
  },
}));
check('复制人气压服使用纯图标与独立配置 Tag，修复频率交给边',
  suitedDuplicant.visuals.some((item) => (
    item.kind === 'icon'
    && item.icon.kind === 'entity'
    && item.icon.id === 'Atmo_Suit'
    && item.value == null
  )) && suitedDuplicant.statuses.some((item) => item.label === '气压服穿戴：50%')
    && suitedDuplicant.statuses.some((item) => item.label === '耐久度：默认')
    && suitedDuplicant.statuses.some((item) => item.label === '持久性训练'));
const dreamingDuplicant = splitAnnotations(standardDuplicantAnnotations({
  entityId: 'Minion',
  config: {
    ...DEFAULT_STANDARD_DUPLICANT_ANNOTATION_CONFIG,
    pajamaDreaming: { enabled: true, sleepBlocksPerCycle: 21 },
  },
}));
check('复制人睡衣做梦使用梦境日志图标与 21 格配置 Tag',
  dreamingDuplicant.visuals.some((item) => (
    item.kind === 'icon'
    && item.icon.kind === 'material'
    && item.icon.id === 'DreamJournal'
    && item.value == null
  )) && dreamingDuplicant.statuses.some((item) => item.label === '睡衣做梦：21格/周期'));
const wasteFacilityIconIds = (wasteMode: 'none' | 'pee' | 'outhouse' | 'flush' | 'wall') => splitAnnotations(standardDuplicantAnnotations({
  entityId: 'Minion',
  config: { ...DEFAULT_STANDARD_DUPLICANT_ANNOTATION_CONFIG, wasteMode },
})).visuals.flatMap((item) => item.kind === 'icon' && item.icon.kind === 'entity' ? [item.icon.id] : []);
check('抽水马桶与墙排马桶模式显示对应底部设施图标', wasteFacilityIconIds('flush').includes('FlushToilet')
  && wasteFacilityIconIds('wall').includes('WallToilet'));
check('户外厕所模式显示对应底部设施图标', wasteFacilityIconIds('outhouse').includes('Outhouse'));
check('直接排污染水与不建模不虚构厕所设施图标', wasteFacilityIconIds('pee').length === 0
  && wasteFacilityIconIds('none').length === 0);

const recreationDuplicant = splitAnnotations(standardDuplicantAnnotations({
  entityId: 'Minion',
  config: {
    ...DEFAULT_STANDARD_DUPLICANT_ANNOTATION_CONFIG,
    services: {
      drinkMode: 'espresso',
      drinkLit: true,
      saunaMode: 'sauna',
      saunaLit: false,
      hotTubMode: 'hotTub',
      hotTubLit: true,
      hotTubOccupancy: 4,
    },
  },
}));
check('复制人娱乐设施光照具体到设施', recreationDuplicant.statuses.some((item) => item.label === '浓缩咖啡机有光')
  && recreationDuplicant.statuses.some((item) => item.label === '热水浴缸有光'));
check('热水浴缸底部保持纯图标，共用人数进入 Tag', recreationDuplicant.visuals.some((item) => (
  item.kind === 'icon'
  && item.icon.kind === 'entity'
  && item.icon.id === 'HotTub'
  && item.value == null
)) && recreationDuplicant.statuses.some((item) => item.label === '热水浴缸：4人共用'));
const manualFacilityDuplicant = splitAnnotations(standardDuplicantAnnotations({
  entityId: 'Minion',
  config: {
    ...DEFAULT_STANDARD_DUPLICANT_ANNOTATION_CONFIG,
    services: {
      washMode: 'sink',
      facilityUses: { wash: { mode: 'manual', usesPerCycle: 2.5 } },
    },
  },
}));
check('复制人设施底部纯图标，手动频率进入 Tag', manualFacilityDuplicant.visuals.some((item) => (
  item.kind === 'icon'
  && item.icon.kind === 'entity'
  && item.icon.id === 'WashSink'
  && item.value == null
)) && manualFacilityDuplicant.statuses.some((item) => item.label === '洗手池：手动 2.5次/周期'));

const lubricated = bionicAnnotations({
  entityId: 'MinionBionic',
  config: { battery: 'reusable', lubricated: true, lubricant: 'CrudeOil', power: 'default' },
});
const dry = bionicAnnotations({
  entityId: 'MinionBionic',
  config: { battery: 'reusable', lubricated: false, lubricant: 'CrudeOil', power: 'default' },
});
const balmLubricated = bionicAnnotations({
  entityId: 'MinionBionic',
  config: { battery: 'reusable', lubricated: true, lubricant: 'LubricationStick', power: 'default' },
});
const programmingChips = bionicAnnotations({
  entityId: 'MinionBionic',
  config: { battery: 'reusable', lubricated: true, lubricant: 'CrudeOil', power: 'default', microchipBedtimeSeconds: 150 },
});
const bionicSharedServices = bionicAnnotations({
  entityId: 'MinionBionic',
  config: {
    battery: 'reusable',
    lubricated: true,
    lubricant: 'CrudeOil',
    power: 'default',
    services: {
      washMode: 'sink',
      drinkMode: 'espresso',
      medicines: { BasicBooster: { enabled: true, mode: 'calculated' } },
    },
  },
});
const bionicCaviar = bionicAnnotations({
  entityId: 'MinionBionic',
  config: {
    battery: 'reusable',
    lubricated: true,
    lubricant: 'CrudeOil',
    power: 'vampire',
    garnish: { kind: 'caviar', frequencyMode: 'calculated' },
  },
});
check('仿生人用配置语言显示润滑启用', lubricated.some((item) => item.kind === 'status' && item.label === '润滑已启用'));
check('仿生人用配置语言显示润滑关闭', dry.some((item) => item.kind === 'status' && item.label === '润滑未启用'));
check('仿生人开启润滑后显示粘渣油提取器设施图标', lubricated.some((item) => item.kind === 'icon'
  && item.icon.kind === 'entity' && item.icon.id === 'GunkEmptier' && item.label === '粘渣油提取器'));
check('仿生人使用液态原油润滑时同时显示润滑站设施图标', lubricated.some((item) => item.kind === 'icon'
  && item.icon.kind === 'entity' && item.icon.id === 'OilChanger' && item.label === '润滑站'));
check('仿生人使用齿轮膏时只需粘渣油提取器，不显示润滑站', balmLubricated.some((item) => item.kind === 'icon'
  && item.icon.kind === 'entity' && item.icon.id === 'GunkEmptier')
  && !balmLubricated.some((item) => item.kind === 'icon' && item.icon.kind === 'entity' && item.icon.id === 'OilChanger'));
check('仿生人关闭润滑时不显示润滑相关设施图标', !dry.some((item) => item.kind === 'icon'
  && item.icon.kind === 'entity' && (item.icon.id === 'GunkEmptier' || item.icon.id === 'OilChanger')));
check('仿生人自产芯片显示碎片整理设置', programmingChips.some((item) => item.kind === 'status'
  && item.gameTag === 'DUPLICANTS.STATUSITEMS.BIONICMICROCHIPGENERATION'
  && item.label === '碎片整理：150秒/周期'));
check('仿生人关闭自产芯片不显示编程状态', !lubricated.some((item) => item.kind === 'status'
  && item.gameTag === 'DUPLICANTS.STATUSITEMS.BIONICMICROCHIPGENERATION'));
check('仿生人共享洗手与娱乐设施显示在节点底部', bionicSharedServices.some((item) => item.kind === 'icon'
  && item.icon.kind === 'entity' && item.icon.id === 'WashSink')
  && bionicSharedServices.some((item) => item.kind === 'icon'
    && item.icon.kind === 'entity' && item.icon.id === 'EspressoMachine'));
check('仿生人启用药品时在节点底部显示药品图标', bionicSharedServices.some((item) => item.kind === 'icon'
  && item.icon.kind === 'material' && item.icon.id === 'BasicBooster'));
check('仿生人鱼子酱以纯图标显示，频率与质量交给边', bionicCaviar.some((item) => (
  item.kind === 'icon' && item.icon.kind === 'material' && item.icon.id === 'Caviar'
  && item.value == null
)) && bionicCaviar.some((item) => (
  item.kind === 'status' && item.gameTag === 'DUPLICANTS.MODIFIERS.MESSCAVIAR'
  && item.label === '吃过鱼子酱' && item.title?.includes('持续 3 周期')
)));

check('蒸汽涡轮5口全开仍显示配置', steamTurbineAnnotations({ entityId: 'SteamTurbine2', config: { openInlets: 5 } })
  .some((item) => item.kind === 'status' && item.label === '开放入口：5/5'));
check('蒸汽涡轮按开放口数显示', steamTurbineAnnotations({ entityId: 'SteamTurbine2', config: { openInlets: 3 } })
  .some((item) => item.kind === 'status' && item.label === '开放入口：3/5'));
const coldTurbineStatus = steamTurbineAnnotations({ entityId: 'SteamTurbine2', config: { steamTempC: 124, openInlets: 5 } });
check('蒸汽涡轮低温使用游戏原生状态tag', coldTurbineStatus.some((item) => item.kind === 'status'
  && item.gameTag === 'BUILDING.STATUSITEMS.TURBINE_INSUFFICIENT_TEMPERATURE'));
check('蒸汽涡轮低温显示当前温度并阻断运行', coldTurbineStatus.some((item) => item.kind === 'status'
  && item.label === '蒸汽温度：124°C' && item.tone === 'negative' && item.blocking === true));

const geyser = splitAnnotations(geyserAnnotations({ entityId: 'geyser/steam', config: { tuners: 3 } }));
check('间歇泉显示平均产量、活跃时间、预设与调谐', geyser.statuses.some((item) => item.label.startsWith('平均产量：'))
  && geyser.statuses.some((item) => item.label.startsWith('活跃时间：'))
  && geyser.statuses.some((item) => item.label === '估算预设：平均')
  && geyser.statuses.some((item) => item.label === '地质调谐'));
check('调谐仪合并为单图标和数量', geyser.visuals.some((item) => item.kind === 'icon' && item.value === '×3'));

const radbolt = radboltGeneratorAnnotations({ entityId: 'HighEnergyParticleSpawner', config: { radiationRadsPerCycle: 218 } });
check('辐射发生器产量交给输出边', !radbolt.some((item) => item.kind === 'status' && item.label.includes('聚集辐射粒子')));
check('辐射发生器显示环境辐射设置', radbolt.some((item) => item.kind === 'status' && item.label === '环境辐射：218 rads/周期'));

const manualGenerator = manualGeneratorAnnotations({ entityId: 'ManualGenerator', config: { utilization: 0.4 }, count: 2 });
check('人力发电机只显示长期运行率', manualGenerator.some((item) => item.kind === 'status'
  && item.label === '长期运行：40%'));

const cooling = heatTransferAnnotations({ entityId: 'LiquidConditioner', config: { coolantId: 'Water', flowKgS: 7.5, heatMode: 'ignore' } });
check('液温调节器分别显示冷却液、流量与热量模式',
  cooling.some((item) => item.kind === 'status' && item.label === '冷却液：水')
  && cooling.some((item) => item.kind === 'status' && item.label === '流量：7.5 kg/秒')
  && cooling.some((item) => item.kind === 'status' && item.label === '忽略热量'));
check('液温调节器在底部显示冷却液图标', cooling.some((item) => item.kind === 'icon'
  && item.group === 'material' && item.icon.kind === 'material' && item.icon.id === 'Water'));

const regulating = heatTransferAnnotations({
  entityId: 'AirConditioner',
  config: { coolantId: 'Hydrogen', flowKgS: 0.5, inputTemperatureC: 20, packetMode: 'continuous' },
});
check('温度调节器显示工作气体、入口温度与连续小包模式',
  regulating.some((item) => item.kind === 'status' && item.label === '工作气体：氢气')
  && regulating.some((item) => item.kind === 'status' && item.label === '入口温度：20°C')
  && regulating.some((item) => item.kind === 'status' && item.label === '连续小包'));
check('温度调节器在底部显示工作气体图标', regulating.some((item) => item.kind === 'icon'
  && item.group === 'material' && item.icon.kind === 'material' && item.icon.id === 'Hydrogen'));
const condensingRegulator = heatTransferAnnotations({
  entityId: 'AirConditioner',
  config: { coolantId: 'Oxygen', inputTemperatureC: -175 },
});
check('温度调节器出口低于冷凝触发温度时显示警告', condensingRegulator.some((item) => item.kind === 'status'
  && item.label === '入口温度：-175°C'
  && item.tone === 'warning'
  && item.title?.includes('可能在管道中冷凝并造成损坏')));

const tepidizer = liquidTepidizerAnnotations({ entityId: 'LiquidHeater', config: { mode: 'turbo' } });
check('液体加热器只显示高功率模式', tepidizer.some((item) => item.kind === 'status'
  && item.label === '高功率模式'));

const algaeHabitat = algaeHabitatAnnotations({ entityId: 'AlgaeHabitat', config: { lit: true, ambientCO2: true } });
check('藻类箱显示光照设置', algaeHabitat.some((item) => item.kind === 'status' && item.label === '有光'));
check('藻类箱显示环境二氧化碳设置', algaeHabitat.some((item) => item.kind === 'status' && item.label === '吸收环境二氧化碳'));

const generatorTune = splitAnnotations(generatorTuneAnnotations({
  entityId: 'Generator',
  config: { enabled: true, tunerMachinery: 20, installerLit: true },
}));
check('发电机调校显示游戏原生 Buff tag', generatorTune.statuses.some((item) => (
  item.label === '工程师的调校'
  && item.tone === 'positive'
  && item.gameTag === 'DUPLICANTS.MODIFIERS.POWERTINKER'
)));
check('发电机调校 tag 提示安装空窗后的在线率与长期平均倍率', generatorTune.statuses.some((item) => (
  item.title?.includes('在线率 99.65%')
  && item.title.includes('长期平均发电倍率 ×1.4982')
  && item.title.includes('安装 9.52 秒')
)));
check('发电机调校在节点底部显示电控站设施图标', generatorTune.visuals.some((item) => (
  item.kind === 'icon'
  && item.group === 'facility'
  && item.icon.kind === 'entity'
  && item.icon.id === 'PowerControlStation'
)));
check('关闭调校不显示 Buff 与电控站图标', generatorTuneAnnotations({
  entityId: 'Generator', config: { enabled: false },
}).length === 0);
check('人力和太阳能发电机不提供工程师调校', (
  generatorTuneAnnotations({ entityId: 'ManualGenerator', config: { enabled: true } }).length === 0
  && generatorTuneAnnotations({ entityId: 'SolarPanel', config: { enabled: true } }).length === 0
));

const powerControlStation = powerControlStationAnnotations({
  entityId: 'PowerControlStation',
  config: { materialId: 'Copper', makerMachinery: 20, makerLit: true },
});
check('电控站节点只显示机械属性与明亮工作区', powerControlStation.some((item) => (
  item.kind === 'status'
  && item.label === '机械属性：20'
  && item.section === 'setting'
)) && powerControlStation.some((item) => item.kind === 'status' && item.label === '明亮的工作区'));
check('非电控站不显示制片配置', powerControlStationAnnotations({
  entityId: 'Generator', config: { materialId: 'Copper' },
}).length === 0);
const aluminumStationProcessId = powerControlStationProcessId('Aluminum');
const aluminumStationProcess = processById.get(aluminumStationProcessId);
check('未落专属配置时材料由边表达，Tag 显示默认机械属性', !!aluminumStationProcess && processAnnotations({
  kind: 'process', processId: aluminumStationProcessId,
}, aluminumStationProcess).statuses.some((item) => item.label === '机械属性：20'));

const farmStationProcess = processById.get(FARM_STATION_PROCESS_ID);
const farmStation = farmStationAnnotations({
  entityId: 'FarmStation',
  config: { makerMachinery: 10, makerLit: true },
});
check('农业站节点显示机械属性，微肥吞吐交给边', farmStation.some((item) => (
  item.kind === 'status'
  && item.label === '机械属性：10'
  && item.title?.includes('6.98 秒')
)));
check('农业站有光显示游戏原生明亮工作区 Buff tag', farmStation.some((item) => (
  item.kind === 'status'
  && item.gameTag === 'DUPLICANTS.STATUSITEMS.LIGHTWORKEFFICIENCYBONUS'
  && item.label === '明亮的工作区'
)));
check('非农业站不显示制肥配置', farmStationAnnotations({
  entityId: 'FertilizerMaker',
  config: { makerMachinery: 10, makerLit: true },
}).length === 0);
check('农业站专属配置已接入统一过程标注', !!farmStationProcess && processAnnotations({
  kind: 'process',
  processId: FARM_STATION_PROCESS_ID,
  recipeIds: [FARM_STATION_PROCESS_ID],
  farmStation: { makerMachinery: 10, makerLit: true },
}, farmStationProcess).statuses.some((item) => item.label === '机械属性：10'));

const rockCrusher = processById.get('cr:RockCrusher_I_IronOre_O_Iron_Sand');
const orbitalResearch = processById.get('cr:OrbitalResearchCenter_I_Polypropylene_O_OrbitalResearchDatabank');
const researchStation = processById.get('b:ResearchCenter#0');
const nuclearResearchStation = processById.get('b:NuclearResearchCenter#0');
const chemicalRefinery = processById.get('cr:ChemicalRefinery_I_Water_Salt_O_SaltWater');
const fossilDig = processes.find((entry) => entry.entityId === 'FossilDig' && entry.id.startsWith('cr:'));
const smoker = processes.find((entry) => entry.entityId === 'Smoker');
if (rockCrusher) {
  const boosted = manualRecipeWorkAnnotations({
    kind: 'process', processId: rockCrusher.id, recipeIds: [rockCrusher.id],
    manualWork: { attributeLevel: 10, lit: true },
  }, rockCrusher);
check('人工配方节点只显示操作者属性，派生速度留在说明', boosted.some((item) => (
    item.kind === 'status'
    && item.id === MANUAL_WORK_ANNOTATION_IDS.speed
    && item.label === '机械属性：10'
    && item.section === 'setting'
  )));
  check('人工配方有光显示灯图标', boosted.some((item) => (
    item.kind === 'icon' && item.id === MANUAL_WORK_ANNOTATION_IDS.lit
    && item.icon.kind === 'entity' && item.icon.id === 'FloorLamp'
    && item.label.includes('+15%')
  )));
  const dark = manualRecipeWorkAnnotations({
    kind: 'process', processId: rockCrusher.id, recipeIds: [rockCrusher.id],
    manualWork: { attributeLevel: 10, lit: false },
  }, rockCrusher);
  check('人工配方无光不显示明亮工作区 Buff', !dark.some((item) => (
    item.kind === 'icon' && item.id === MANUAL_WORK_ANNOTATION_IDS.lit
    && item.icon.kind === 'entity' && item.icon.id === 'FloorLamp'
  )));
} else check('找到碎石机人工配方用于节点标注检查', false);

if (orbitalResearch) {
  const laboratory = manualRecipeWorkAnnotations({
    kind: 'process', processId: orbitalResearch.id, recipeIds: [orbitalResearch.id],
    manualWork: { attributeLevel: 10, lit: true, inLaboratory: true },
  }, orbitalResearch);
  check('轨道仪显示实验室图标', laboratory.some((item) => (
    item.kind === 'icon' && item.id === MANUAL_WORK_ANNOTATION_IDS.laboratory
    && item.icon.kind === 'entity' && item.icon.id === 'AdvancedResearchCenter'
    && item.label.includes('+10%')
  )));
} else check('找到轨道数据收集实验仪用于节点标注检查', false);

if (researchStation) {
  const boosted = manualRecipeWorkAnnotations({
    kind: 'process', processId: researchStation.id, recipeIds: [researchStation.id],
    manualWork: { attributeLevel: 10, lit: true, inLaboratory: true },
  }, researchStation);
  check('研究站画布只显示科学属性，固有倍率留在说明', boosted.some((item) => (
    item.kind === 'status'
    && item.id === MANUAL_WORK_ANNOTATION_IDS.speed
    && item.label === '科学属性：10'
    && item.title?.includes('设施固有研究速度 +200%')
  )));
  check('研究站同时显示明亮工作区与实验室图标', boosted.some((item) => (
    item.kind === 'icon' && item.id === MANUAL_WORK_ANNOTATION_IDS.lit
    && item.icon.kind === 'entity' && item.icon.id === 'FloorLamp'
  )) && boosted.some((item) => (
    item.kind === 'icon' && item.id === MANUAL_WORK_ANNOTATION_IDS.laboratory
    && item.icon.kind === 'entity' && item.icon.id === 'AdvancedResearchCenter'
  )));
} else check('找到研究站用于节点标注检查', false);

if (nuclearResearchStation) {
  const boosted = manualRecipeWorkAnnotations({
    kind: 'process', processId: nuclearResearchStation.id, recipeIds: [nuclearResearchStation.id],
    manualWork: { attributeLevel: 10, lit: true, inLaboratory: true },
  }, nuclearResearchStation);
  check('材料研究终端画布只显示科学属性', boosted.some((item) => (
    item.kind === 'status'
    && item.label === '科学属性：10'
    && !item.title?.includes('设施固有研究速度')
  )));
} else check('找到材料研究终端用于节点标注检查', false);

if (chemicalRefinery) {
  const laboratory = manualRecipeWorkAnnotations({
    kind: 'process', processId: chemicalRefinery.id, recipeIds: [chemicalRefinery.id],
    manualWork: { attributeLevel: 10, lit: true, inLaboratory: true },
  }, chemicalRefinery);
  check('化学精炼器不误显示实验室 Buff', !laboratory.some((item) => (
    item.kind === 'icon' && item.id === MANUAL_WORK_ANNOTATION_IDS.laboratory
    && item.icon.kind === 'entity' && item.icon.id === 'AdvancedResearchCenter'
  )));
} else check('找到化学精炼器用于节点标注检查', false);

if (fossilDig) {
  const fossil = manualRecipeWorkAnnotations({
    kind: 'process', processId: fossilDig.id, recipeIds: [fossilDig.id],
    manualWork: { attributeLevel: 0, lit: false },
  }, fossilDig);
  check('化石发掘点无论配置都显示固定明亮工作区', fossil.some((item) => (
    item.kind === 'icon' && item.id === MANUAL_WORK_ANNOTATION_IDS.lit
    && item.icon.kind === 'entity' && item.icon.id === 'FloorLamp'
    && item.label.includes('+15%')
  )));
} else check('找到化石发掘点用于节点标注检查', false);

if (smoker) {
  const smokerWork = manualRecipeWorkAnnotations({
    kind: 'process', processId: smoker.id, recipeIds: [smoker.id],
    manualWork: { attributeLevel: 20, lit: true, inLaboratory: true },
  }, smoker);
  check('熏炉节点显示清空操作者的烹饪属性', smokerWork.some((item) => (
    item.kind === 'status'
    && item.id === MANUAL_WORK_ANNOTATION_IDS.speed
    && item.label === '烹饪属性：20'
  )));
  check('熏炉清空工作显示明亮工作区，但不误用实验室加成', smokerWork.some((item) => (
    item.kind === 'icon' && item.id === MANUAL_WORK_ANNOTATION_IDS.lit
    && item.icon.kind === 'entity' && item.icon.id === 'FloorLamp'
  )) && !smokerWork.some((item) => (
    item.kind === 'icon' && item.id === MANUAL_WORK_ANNOTATION_IDS.laboratory
    && item.icon.kind === 'entity' && item.icon.id === 'AdvancedResearchCenter'
  )));
} else check('找到熏炉用于节点标注检查', false);

const chameleon = critterAnnotations({
  entityId: 'Chameleon',
  config: { ...DEFAULT_CRITTER_CONFIG, chameleonChlorineEnabled: false },
});
check('逸蜥关闭排氯在节点显示过压状态', chameleon.some((item) => item.kind === 'status'
  && item.label === '排氯：过压停止' && item.tone === 'negative'));
const pacuCleaner = critterAnnotations({
  entityId: 'PacuCleaner',
  config: { ...DEFAULT_CRITTER_CONFIG, pacuCleanerPurificationEnabled: true },
});
check('大嘴鱼开启净化在节点显示状态', pacuCleaner.some((item) => item.kind === 'status'
  && item.label === '污水净化：开启' && item.tone === 'positive'));
const bittenHatch = critterAnnotations({
  entityId: 'Hatch',
  config: { ...DEFAULT_CRITTER_CONFIG, receiveBites: true },
});
const bitingMosquito = critterAnnotations({
  entityId: 'Mosquito',
  config: { ...DEFAULT_CRITTER_CONFIG, provideBites: true },
});
check('被叮咬节点显示固定幸福惩罚',
  bittenHatch.some((item) => item.id === 'critter.effect.mosquito-bite' && item.kind === 'status' && item.label === '被叮咬：幸福度 −1'));
check('提供叮咬只由输出边表达而不重复显示 tag',
  !bitingMosquito.some((item) => item.id === 'critter.effect.mosquito-fed'));
const legacyBiteAnnotations = critterAnnotations({
  entityId: 'Mosquito',
  config: { ...DEFAULT_CRITTER_CONFIG, biteBreedBoost: 0.5, biteHappyDelta: -0.5 },
});
check('旧叮咬部分覆盖字段不再生成运行时标注',
  !legacyBiteAnnotations.some((item) => item.id === 'critter.effect.mosquito-bite' || item.id === 'critter.effect.mosquito-fed'));

const grouped = new Map<string, typeof processes>();
for (const process of processes) {
  const list = grouped.get(process.entityId) ?? [];
  list.push(process);
  grouped.set(process.entityId, list);
}
const recipeGroup = [...grouped.values()].find((group) => group.length >= 2 && group.slice(0, 2).every((recipe) => (
  !!recipeVariantMaterialId(recipe, group)
)));
if (recipeGroup) {
  const selected = recipeGroup.slice(0, 2);
  const order = recipeOrderAnnotations({
    kind: 'process',
    processId: selected[0].id,
    recipeIds: selected.map((item) => item.id),
    recipeOrder: selected.map((item) => item.id).reverse(),
  }, processById.get(selected[0].id)!);
  check('普通建筑配方顺序也进入统一系统', order.some((item) => item.kind === 'order' && item.items[0]?.id === selected[1].id));
} else {
  check('找到可测试的多配方建筑', false);
}

function coverageIsValid<C>(bindings: readonly AnnotationBinding<C>[], coverage: Record<string, GraphFieldBinding>) {
  const ids = new Set(bindings.map((binding) => binding.id));
  return Object.values(coverage).every((entry) => entry.kind !== 'pending'
    && (entry.kind !== 'bindings' || entry.ids.every((id) => ids.has(id))));
}

check('试验体52B字段覆盖完整', coverageIsValid(SAP_TREE_ANNOTATION_BINDINGS, SAP_TREE_GRAPH_COVERAGE));
check('复制人字段覆盖完整', coverageIsValid(DUPLICANT_ANNOTATION_BINDINGS, STANDARD_DUPLICANT_GRAPH_COVERAGE));
check('复制人娱乐设施光照与浴缸人数字段全部绑定到节点标注', [
  'drinkLit', 'saunaLit', 'hotTubLit', 'hotTubOccupancy', 'facilityUses',
].every((field) => {
  const entry = STANDARD_DUPLICANT_GRAPH_COVERAGE[field as keyof typeof STANDARD_DUPLICANT_GRAPH_COVERAGE];
  return entry?.kind === 'bindings' && entry.ids.includes(DUPLICANT_BINDING_IDS.facilities);
}));
check('仿生人字段覆盖完整', coverageIsValid(BIONIC_ANNOTATION_BINDINGS, BIONIC_GRAPH_COVERAGE));
check('蒸汽涡轮字段覆盖完整', coverageIsValid(STEAM_TURBINE_ANNOTATION_BINDINGS, STEAM_TURBINE_GRAPH_COVERAGE));
check('间歇泉字段覆盖完整', coverageIsValid(GEYSER_ANNOTATION_BINDINGS, GEYSER_GRAPH_COVERAGE));
check('辐射发生器字段覆盖完整', coverageIsValid(RADBOLT_ANNOTATION_BINDINGS, RADBOLT_GRAPH_COVERAGE));
check('人力发电机字段覆盖完整', coverageIsValid(MANUAL_GENERATOR_ANNOTATION_BINDINGS, MANUAL_GENERATOR_GRAPH_COVERAGE));
check('热量搬运设施字段覆盖完整', coverageIsValid(HEAT_TRANSFER_ANNOTATION_BINDINGS, HEAT_TRANSFER_GRAPH_COVERAGE));
check('液体加热器字段覆盖完整', coverageIsValid(LIQUID_TEPIDIZER_ANNOTATION_BINDINGS, LIQUID_TEPIDIZER_GRAPH_COVERAGE));
check('藻类箱字段覆盖完整', coverageIsValid(ALGAE_HABITAT_ANNOTATION_BINDINGS, ALGAE_HABITAT_GRAPH_COVERAGE));
check('发电机调校字段覆盖完整', coverageIsValid(GENERATOR_TUNE_ANNOTATION_BINDINGS, GENERATOR_TUNE_GRAPH_COVERAGE));
check('发电机安装区光照字段绑定到调校状态', (
  GENERATOR_TUNE_GRAPH_COVERAGE.installerLit.kind === 'bindings'
  && GENERATOR_TUNE_GRAPH_COVERAGE.installerLit.ids.includes(GENERATOR_TUNE_BINDING_IDS.status)
));
check('电控站制片字段覆盖完整', coverageIsValid(POWER_CONTROL_STATION_ANNOTATION_BINDINGS, POWER_CONTROL_STATION_GRAPH_COVERAGE));
check('农业站制肥字段覆盖完整', coverageIsValid(FARM_STATION_ANNOTATION_BINDINGS, FARM_STATION_GRAPH_COVERAGE));
check('人工配方工作字段覆盖完整', Object.values(MANUAL_WORK_GRAPH_COVERAGE).every((entry) => (
  entry.kind !== 'pending'
)));
check('小动物字段覆盖完整', coverageIsValid(CRITTER_ANNOTATION_BINDINGS, CRITTER_GRAPH_COVERAGE));

const expectedSupportIcons = [
  ['CookingStation', 'KitchenTools'],
  ['RockCrusher', 'WorkshopTools'],
  ['GlassForge', 'ForgeTools'],
] as const;
for (const [entityId, iconId] of expectedSupportIcons) {
  const recipe = processes.find((entry) => entry.entityId === entityId && entry.id.startsWith('cr:'));
  check(`${entityId} 只在启用时展示实际支援图标，没有重复条件状态`, !!recipe && (() => {
    const node: ProcessNodeData = { kind: 'process', processId: recipe.id, recipeIds: [recipe.id] };
    const active = processAnnotations({ ...node, manualWork: { lit: true, fabricatorSupport: true } }, recipe);
    const inactive = processAnnotations({ ...node, manualWork: { lit: true, fabricatorSupport: false } }, recipe);
    const bonusIcons = active.visuals
      .filter(item => item.kind === 'icon' && item.icon.kind === 'entity')
      .map(item => item.kind === 'icon' && item.icon.kind === 'entity' ? item.icon.id : '');
    return bonusIcons.join(',') === `FloorLamp,${iconId}`
      && !active.statuses.some(item => item.id === MANUAL_WORK_ANNOTATION_IDS.lit || item.id === MANUAL_WORK_ANNOTATION_IDS.support)
      && !inactive.visuals.some(item => item.id === MANUAL_WORK_ANNOTATION_IDS.support);
  })());
}
if (researchStation) {
  const node: ProcessNodeData = { kind: 'process', processId: researchStation.id };
  const active = processAnnotations({ ...node, manualWork: { lit: true, inLaboratory: true, studyToolsCount: 2 } }, researchStation);
  check('研究设施底部加成图标顺序稳定，应用两个研究工具', active.visuals.map(item => item.id).join(',')
    === [MANUAL_WORK_ANNOTATION_IDS.lit, MANUAL_WORK_ANNOTATION_IDS.laboratory, MANUAL_WORK_ANNOTATION_IDS.studyTools].join(',')
    && active.visuals.at(-1)?.label.includes('×2') === true);
}
if (failed) process.exit(1);
