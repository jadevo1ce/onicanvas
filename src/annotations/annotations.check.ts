import { DEFAULT_CRITTER_CONFIG } from '../data/critterModel';
import { ranchLaborStats } from '../data/ranchLaborModel';
import {
  CRITTER_ANNOTATION_BINDINGS,
  CRITTER_GRAPH_COVERAGE,
  critterAnnotations,
} from './critterAnnotations';
import { splitAnnotations } from './types';

let failed = 0;
const check = (name: string, condition: boolean) => {
  if (condition) console.log(`  OK  ${name}`);
  else {
    failed += 1;
    console.error(`  FAIL ${name}`);
  }
};

const annotations = splitAnnotations(critterAnnotations({
  entityId: 'Hatch',
  count: 8,
  config: {
    ...DEFAULT_CRITTER_CONFIG,
    tame: true,
    fed: true,
    happiness: 5,
    foodIds: ['Sand', 'Dirt'],
    happyMods: { groomed: true, condo: true },
  },
}));

check('显示精确幸福度', annotations.statuses.some((item) => item.label === '幸福度：5'));
check('驯化状态使用配置语言', annotations.statuses.some((item) => item.gameTag === 'CREATURES.MODIFIERS.TAME' && item.label === '驯化'));
check('心情使用游戏原词', annotations.statuses.some((item) => item.gameTag === 'CREATURES.MODIFIERS.HAPPY_TAME' && item.label === '心情：快乐'));
check('已喂食不重复显示正向 tag', !annotations.statuses.some((item) => item.label === '喂食'));
check('梳理和公寓效果交给底部设施图标', !annotations.statuses.some((item) => item.label === '打扮' || item.label === '舒适'));
const changingHappiness = splitAnnotations(critterAnnotations({
  entityId: 'Hatch',
  config: {
    ...DEFAULT_CRITTER_CONFIG,
    happinessMode: 'cycle',
    happinessCycle: {
      schemaVersion: 1,
      segments: [
        { id: 'happy', label: '区间1', durationSeconds: 300, happiness: 4 },
        { id: 'glum', label: '区间2', durationSeconds: 300, happiness: -1 },
      ],
    },
  },
}));
check('幸福度变化 tag 只显示繁殖与代谢倍率', changingHappiness.statuses.some((item) => (
  item.id === 'critter.happiness'
  && item.label === '繁殖 ×5.5 · 代谢 ×0.6'
  && !item.label.includes('平均')
)));
check('幸福度变化模式不再额外显示心情状态 tag', !changingHappiness.statuses.some((item) => item.label === '心情：变化'));
check('多食物生成底部顺序', annotations.visuals.some((item) => item.kind === 'order' && item.items.length === 2));
check('设施生成底部图标', annotations.visuals.some((item) => item.kind === 'icon' && item.label === '喂食器'));
check('实际使用梳理站时显示畜牧属性', annotations.statuses.some((item) => item.label === '畜牧属性：20'));
const noRanchWork = splitAnnotations(critterAnnotations({
  entityId: 'Hatch',
  config: { ...DEFAULT_CRITTER_CONFIG, happyMods: {}, shear: false, milked: false },
}));
check('没有梳理剪毛挤奶工作时隐藏畜牧属性', !noRanchWork.statuses.some((item) => item.label.startsWith('畜牧属性：')));
const feedingOff = splitAnnotations(critterAnnotations({
  entityId: 'Hatch',
  config: { ...DEFAULT_CRITTER_CONFIG, fed: false, foodIds: ['Dirt'] },
}));
check('关闭喂食时显示不喂食', feedingOff.statuses.some((item) => item.label === '不喂食'));
const groomingOne = critterAnnotations({
  entityId: 'Hatch',
  count: 50,
  config: { ...DEFAULT_CRITTER_CONFIG, rancherHusbandry: 0 },
}).find((item) => item.kind === 'icon' && item.id === 'critter.facility.RanchStation');
const groomingTwo = critterAnnotations({
  entityId: 'Hatch',
  count: 51,
  config: { ...DEFAULT_CRITTER_CONFIG, rancherHusbandry: 0 },
}).find((item) => item.kind === 'icon' && item.id === 'critter.facility.RanchStation');
const groomingUnknown = critterAnnotations({
  entityId: 'Hatch',
  config: { ...DEFAULT_CRITTER_CONFIG, rancherHusbandry: 0 },
}).find((item) => item.kind === 'icon' && item.id === 'critter.facility.RanchStation');
check('一座梳理站不显示多余乘数', groomingOne?.kind === 'icon' && groomingOne.value == null);
check('两座梳理站在底部设施图标显示×2', groomingTwo?.kind === 'icon' && groomingTwo.value === '×2');
check('数量待求时不伪造站台乘数', groomingUnknown?.kind === 'icon' && groomingUnknown.value == null);
const condoTwo = critterAnnotations({
  entityId: 'Hatch',
  count: 24,
  config: { ...DEFAULT_CRITTER_CONFIG, happyMods: { groomed: false, condo: true } },
}).find((item) => item.kind === 'icon' && item.id === 'critter.facility.CritterCondo');
const feederTwo = critterAnnotations({
  entityId: 'Hatch',
  count: 151,
  config: { ...DEFAULT_CRITTER_CONFIG, feeder: 'milk', happyMods: { groomed: false } },
}).find((item) => item.kind === 'icon' && item.id === 'critter.facility.MilkFeeder');
check('公寓数量显示在设施图标上', condoTwo?.kind === 'icon' && condoTwo.value === '×2');
check('直饮器数量显示在设施图标上', feederTwo?.kind === 'icon' && feederTwo.value === '×2');
const impossibleGroomingSchedule = splitAnnotations(critterAnnotations({
  entityId: 'Hatch',
  count: 1,
  config: {
    ...DEFAULT_CRITTER_CONFIG,
    rancherHusbandry: 0,
    happinessMode: 'cycle',
    happinessCycle: {
      schemaVersion: 1,
      segments: [
        { id: 'short-a', durationSeconds: 6, happiness: 4, allowedUses: { groomed: true } },
        { id: 'short-b', durationSeconds: 6, happiness: 4, allowedUses: { groomed: true } },
        { id: 'closed', durationSeconds: 588, happiness: -1, allowedUses: { groomed: false } },
      ],
    },
  },
}));
check('分段整除后没有区间容纳一次梳理时显示阻断错误 tag', impossibleGroomingSchedule.statuses.some((item) => (
  item.id === 'critter.error.grooming-window-too-short'
  && item.label === '梳理排程错误：允许时段不足 12 秒'
  && item.tone === 'negative'
  && item.blocking === true
)));
const impossibleFacilitySchedule = splitAnnotations(critterAnnotations({
  entityId: 'Hatch',
  count: 1,
  config: {
    ...DEFAULT_CRITTER_CONFIG,
    feeder: 'milk',
    happyMods: { groomed: false, condo: true },
    happinessMode: 'cycle',
    happinessCycle: {
      schemaVersion: 1,
      segments: [
        { id: 'short-a', durationSeconds: 2, happiness: 4, allowedUses: { condo: true, milk: true } },
        { id: 'short-b', durationSeconds: 2, happiness: 4, allowedUses: { condo: true, milk: true } },
        { id: 'closed', durationSeconds: 596, happiness: -1, allowedUses: { condo: false, milk: false } },
      ],
    },
  },
}));
check('公寓短区间显示阻断错误 tag', impossibleFacilitySchedule.statuses.some((item) => (
  item.id === 'critter.error.condo-window-too-short'
  && item.label === '公寓排程错误：允许时段不足 26 秒'
  && item.tone === 'negative'
  && item.blocking === true
)));
check('直饮器短区间显示阻断错误 tag', impossibleFacilitySchedule.statuses.some((item) => (
  item.id === 'critter.error.feeder-window-too-short'
  && item.label === '直饮器排程错误：允许时段不足 4 秒'
  && item.tone === 'negative'
  && item.blocking === true
)));
const glassWrongFood = splitAnnotations(critterAnnotations({
  entityId: 'GlassDeer',
  count: 100,
  config: { ...DEFAULT_CRITTER_CONFIG, shear: true, foodIds: ['PrickleFruit'] },
}));
check('碎晶狐鹿未吃深渊晶石时显示红色停止标签', glassWrongFood.statuses.some((item) => (
  item.id === 'critter.condition.shear-required-food'
  && item.label === '剪毛停止：缺少深渊晶石'
  && item.tone === 'negative'
)));
check('碎晶狐鹿未吃深渊晶石时不显示修剪站', !glassWrongFood.visuals.some((item) => (
  item.kind === 'icon' && item.id === 'critter.facility.ShearingStation'
)));

const glassBranchCount = 1_000;
const glassMultiConfig = {
  ...DEFAULT_CRITTER_CONFIG,
  shear: true,
  foodIds: ['Katairite', 'PrickleFruit'],
};
const glassMulti = splitAnnotations(critterAnnotations({
  entityId: 'GlassDeer',
  count: 5_000,
  config: glassMultiConfig,
  recipeScales: [
    { key: 'glass:critter:Katairite', value: glassBranchCount, determined: true },
    { key: 'glass:critter:PrickleFruit', value: 4_000, determined: true },
  ],
}));
const glassStations = ranchLaborStats('GlassDeer', glassMultiConfig, glassBranchCount).shearing.stationCount;
check('碎晶狐鹿多食物时修剪站乘数跟随深渊晶石分支', glassMulti.visuals.some((item) => (
  item.kind === 'icon'
  && item.id === 'critter.facility.ShearingStation'
  && item.value === `×${glassStations}`
)));
check('默认补充方式也常驻', annotations.statuses.some((item) => item.label === '补充：成年'));
check('空处死周期不显示', !annotations.statuses.some((item) => item.id === 'critter.setting.cull'));

const summarizedHappiness = splitAnnotations(critterAnnotations({
  entityId: 'Hatch',
  config: {
    ...DEFAULT_CRITTER_CONFIG,
    happiness: 4,
    happyMods: { ...DEFAULT_CRITTER_CONFIG.happyMods, tempDeadly: true, manual: 2 },
  },
}));
check('致命体温不作为稳定养殖 tag', !summarizedHappiness.statuses.some((item) => item.label.includes('致命')));
check('手动修正只汇总进幸福度', !summarizedHappiness.statuses.some((item) => item.label.startsWith('其它')));

const crowded = critterAnnotations({
  entityId: 'Hatch',
  config: { ...DEFAULT_CRITTER_CONFIG, happiness: 2, happyMods: { crowdedOver: 2 } },
});
check('拥挤 tag 在静态图保留超额数量', crowded.some((item) => item.kind === 'status' && item.label === '拥挤：超额 2只'));

const mooWithSpace = critterAnnotations({ entityId: 'Moo', config: { ...DEFAULT_CRITTER_CONFIG, spaceAccess: true } });
const mooWithoutSpace = critterAnnotations({ entityId: 'Moo', config: { ...DEFAULT_CRITTER_CONFIG, spaceAccess: false } });
check('海牛有太空视野显示配置事实', mooWithSpace.some((item) => item.kind === 'status' && item.label === '太空视野：有'));
check('海牛无太空视野显示配置事实', mooWithoutSpace.some((item) => item.kind === 'status' && item.label === '太空视野：无'));

const wetSnail = critterAnnotations({ entityId: 'Snail', config: { ...DEFAULT_CRITTER_CONFIG, habitat: 'liquid' } });
const drySnail = critterAnnotations({ entityId: 'Snail', config: { ...DEFAULT_CRITTER_CONFIG, habitat: 'dryland' } });
check('缓螺泡液显示栖息配置', wetSnail.some((item) => item.kind === 'status' && item.label === '栖息：泡液'));
check('缓螺干地显示栖息配置', drySnail.some((item) => item.kind === 'status' && item.label === '栖息：干地'));

const oakshellMoltCell = critterAnnotations({ entityId: 'CrabWood', config: { ...DEFAULT_CRITTER_CONFIG, crabWoodMoltCell: 'nonEthanol' } });
const oakshellEthanolCell = critterAnnotations({ entityId: 'CrabWood', config: { ...DEFAULT_CRITTER_CONFIG, crabWoodMoltCell: 'ethanol' } });
check('木壳蟹非乙醇格显示可脱壳条件', oakshellMoltCell.some((item) => item.kind === 'status' && item.label === '脱壳格：非乙醇'));
check('木壳蟹乙醇格显示停止脱壳', oakshellEthanolCell.some((item) => item.kind === 'status' && item.label === '脱壳格：乙醇（停产）'));

const optimalMole = critterAnnotations({ entityId: 'MoleDelicacy', config: { ...DEFAULT_CRITTER_CONFIG, fed: true, shearGrowth: 'optimal' } });
const stuntedMole = critterAnnotations({ entityId: 'MoleDelicacy', config: { ...DEFAULT_CRITTER_CONFIG, fed: true, shearGrowth: 'stunted' } });
check('珍馐田鼠适温显示正常刺毛生长', optimalMole.some((item) => item.kind === 'status' && item.label === '刺毛生长：正常'));
check('珍馐田鼠非适温显示缓慢刺毛生长', stuntedMole.some((item) => item.kind === 'status' && item.label === '刺毛生长：缓慢'));

const advanced = splitAnnotations(critterAnnotations({
  entityId: 'Hatch',
  count: 8,
  config: {
    ...DEFAULT_CRITTER_CONFIG,
    replenish: 'baby',
    fractional: false,
    considerMorphs: true,
    deathProduct: 'live',
    eggSelfLoop: false,
    cullAtCycles: 12,
  },
}));
const advancedLabels = new Set(advanced.statuses.map((item) => item.label));
check('补充幼崽显示', advancedLabels.has('补充：幼崽'));
check('取整不重复显示 tag', ![...advancedLabels].some((label) => label.startsWith('取整：')));
check('变异不重复显示 tag', ![...advancedLabels].some((label) => label.startsWith('变异：')));
check('死亡产物不重复显示 tag', ![...advancedLabels].some((label) => label.startsWith('死亡产物：')));
check('蛋自循环不重复显示 tag', ![...advancedLabels].some((label) => label.startsWith('蛋自循环：')));
check('提前处死显示周期', advancedLabels.has('提前处死：12周期'));

const eggSupply = splitAnnotations(critterAnnotations({
  entityId: 'Hatch',
  count: 8,
  config: { ...DEFAULT_CRITTER_CONFIG, replenish: 'egg', incubator: true },
}));
const eggSupplyLabels = new Set(eggSupply.statuses.map((item) => item.label));
const incubatorIcon = eggSupply.visuals.find((item) => item.kind === 'icon' && item.id === 'critter.facility.EggIncubator');
check('补充蛋显示', eggSupplyLabels.has('补充：蛋'));
check('孵化方式使用简洁文案', eggSupplyLabels.has('孵化：孵化器'));
check('补充蛋不再显示派生种群长标签', ![...eggSupplyLabels].some((label) => label.startsWith('种群：')));
check('单台孵化器不显示冗余数量', incubatorIcon?.kind === 'icon' && incubatorIcon.value == null);

const largerEggSupply = splitAnnotations(critterAnnotations({
  entityId: 'Hatch',
  count: 50,
  config: { ...DEFAULT_CRITTER_CONFIG, replenish: 'egg', incubator: true },
}));
const multipleIncubatorIcon = largerEggSupply.visuals.find((item) => item.kind === 'icon' && item.id === 'critter.facility.EggIncubator');
check('多台孵化器继续显示数量', multipleIncubatorIcon?.kind === 'icon' && multipleIncubatorIcon.value === '×2');

const freshAir = splitAnnotations(critterAnnotations({
  entityId: 'ParrotFish',
  config: { ...DEFAULT_CRITTER_CONFIG, happyMods: { freshAir: true } },
}));
check('灯喙鱼保留呼吸新鲜空气 tag', freshAir.statuses.some((item) => item.label === '呼吸新鲜空气'));
check('灯喙鱼新鲜空气在底部显示氧气图标', freshAir.visuals.some((item) => item.kind === 'icon' && item.id === 'critter.environment.fresh-air' && item.label === '呼吸新鲜空气'));
const cycleFreshAir = splitAnnotations(critterAnnotations({
  entityId: 'ParrotFish',
  config: {
    ...DEFAULT_CRITTER_CONFIG,
    happinessMode: 'cycle',
    happinessCycle: { schemaVersion: 1, segments: [{ id: 'air', durationSeconds: 600, happiness: 1 }] },
    happyMods: { freshAir: true },
  },
}));
check('变化幸福度全局开启新鲜空气时仍显示氧气环境图标',
  cycleFreshAir.visuals.some((item) => item.kind === 'icon' && item.id === 'critter.environment.fresh-air'));
const irrelevantFreshAir = splitAnnotations(critterAnnotations({
  entityId: 'Hatch',
  config: { ...DEFAULT_CRITTER_CONFIG, happyMods: { freshAir: true } },
}));
check('不适用物种不误显示氧气图标', !irrelevantFreshAir.visuals.some((item) => item.kind === 'icon' && item.id === 'critter.environment.fresh-air'));

const drecko = splitAnnotations(critterAnnotations({
  entityId: 'Drecko',
  config: { ...DEFAULT_CRITTER_CONFIG, shear: true },
}));
check('鳞片生长显示氢气环境 tag', drecko.statuses.some((item) => item.label === '鳞片环境：氢气'));
check('鳞片生长在底部显示氢气图标', drecko.visuals.some((item) => item.kind === 'icon' && item.id === 'critter.environment.shear-atmosphere'));

const puftWithPrince = splitAnnotations(critterAnnotations({
  entityId: 'Puft',
  config: { ...DEFAULT_CRITTER_CONFIG, princeNearby: true },
}));
const puftWithoutPrince = splitAnnotations(critterAnnotations({
  entityId: 'Puft',
  config: { ...DEFAULT_CRITTER_CONFIG, princeNearby: false },
}));
check('飞鱼显示贵族邻近配置', puftWithPrince.statuses.some((item) => item.label === '贵族邻近：有')
  && puftWithoutPrince.statuses.some((item) => item.label === '贵族邻近：无'));
check('邻近贵族时底部显示贵族飞鱼图标', puftWithPrince.visuals.some((item) => item.kind === 'icon' && item.id === 'critter.condition.puft-prince-icon')
  && !puftWithoutPrince.visuals.some((item) => item.kind === 'icon' && item.id === 'critter.condition.puft-prince-icon'));

const beeHive = splitAnnotations(critterAnnotations({
  entityId: 'BeeHive',
  config: { ...DEFAULT_CRITTER_CONFIG, beeHiveMode: 'live', beeHiveOutput: 'adult' },
}));
check('辐射蜂巢只显示专用模式 tag', beeHive.statuses.length === 1 && beeHive.statuses[0]?.label === '蜂巢模式：输出辐射蜂');
const glom = splitAnnotations(critterAnnotations({ entityId: 'Glom', config: DEFAULT_CRITTER_CONFIG }));
check('疫病章鱼仅保留固有状态且不重复输出流量', glom.statuses.map((item) => item.label).join('|') === '不可驯化|无繁殖'
  && !glom.statuses.some((item) => item.label.includes('kg')));

const zeroCull = critterAnnotations({
  entityId: 'Hatch',
  config: { ...DEFAULT_CRITTER_CONFIG, cullAtCycles: 0 },
});
check('无效处死周期不显示', !zeroCull.some((item) => item.id === 'critter.setting.cull'));

const bindingIds = new Set(CRITTER_ANNOTATION_BINDINGS.map((binding) => binding.id));
const boundIds = Object.values(CRITTER_GRAPH_COVERAGE).flatMap((coverage) => coverage.kind === 'bindings' ? coverage.ids : []);
check('覆盖声明只引用已注册 binding', boundIds.every((id) => bindingIds.has(id)));
check('畜牧属性绑定到底部设施图标', CRITTER_GRAPH_COVERAGE.rancherHusbandry.kind === 'bindings'
  && CRITTER_GRAPH_COVERAGE.rancherHusbandry.ids.includes('critter.facilities'));
check('图中已直观表达的设置标记为 implicit', [
  CRITTER_GRAPH_COVERAGE.fractional,
  CRITTER_GRAPH_COVERAGE.considerMorphs,
  CRITTER_GRAPH_COVERAGE.deathProduct,
  CRITTER_GRAPH_COVERAGE.eggSelfLoop,
].every((coverage) => coverage.kind === 'implicit'));
check('小动物配置覆盖清单不再有 pending', !Object.values(CRITTER_GRAPH_COVERAGE).some((coverage) => coverage.kind === 'pending'));

if (failed) process.exit(1);
