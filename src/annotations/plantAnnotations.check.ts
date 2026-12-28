import { DEFAULT_PLANT_CONFIG } from '../data/plantModel';
import { PLANT_ANNOTATION_BINDINGS, PLANT_GRAPH_COVERAGE, plantAnnotations } from './plantAnnotations';
import { splitAnnotations } from './types';

let failed = 0;
const check = (name: string, condition: boolean) => {
  if (condition) console.log(`  OK  ${name}`);
  else {
    failed += 1;
    console.error(`  FAIL ${name}`);
  }
};

const basic = splitAnnotations(plantAnnotations({
  entityId: 'PrickleFlower',
  count: 8,
  config: { ...DEFAULT_PLANT_CONFIG },
}));
check('人工培育常驻显示', basic.statuses.some((item) => item.label === '人工培育'));
check('默认未变异状态不占用 tag', !basic.statuses.some((item) => item.id === 'plant.mutation'));
check('普通植物显示人工收割方式', basic.statuses.some((item) => item.label === '收获：人工收割'));
check('灌溉与施肥只由边和底部图标表达', !basic.statuses.some((item) => /(灌溉|施肥)/.test(item.label)));

const wildBasic = splitAnnotations(plantAnnotations({
  entityId: 'PrickleFlower',
  config: { ...DEFAULT_PLANT_CONFIG, wild: true },
}));
check('野生 tag 不重复显示倍率', wildBasic.statuses.some((item) => item.label === '野生' && item.title?.includes('25%')));

const naturalBasic = splitAnnotations(plantAnnotations({
  entityId: 'PrickleFlower',
  config: { ...DEFAULT_PLANT_CONFIG, harvestMode: 'natural', considerSeeds: true, farmingLevel: 12 },
}));
check('普通植物显示自然掉落方式', naturalBasic.statuses.some((item) => item.label === '收获：自然掉落'));
check('自然掉落不显示收获者农业属性', !naturalBasic.statuses.some((item) => item.id === 'plant.farming-level'));

const configured = splitAnnotations(plantAnnotations({
  entityId: 'PrickleFlower',
  count: 8,
  config: {
    ...DEFAULT_PLANT_CONFIG,
    mutation: 'loadedWithFruit',
    farmStation: true,
    farmStationFarmingLevel: 10,
    pollination: 'grubgrub',
    pollinationCoverage: 0.5,
    irrigationEls: ['Water', 'DirtyWater'],
    considerSeeds: true,
    farmingLevel: 10,
    considerShell: true,
  },
}));
check('变异使用紧凑配置文案', configured.statuses.some((item) => item.label === '变异：富饶'));
check('农业站使用游戏原词“农民的呵护”', configured.statuses.some((item) => item.label === '农民的呵护'));
check('变异株不产种子时不显示收获者农业属性', !configured.statuses.some((item) => item.id === 'plant.farming-level'));
check('旧覆盖率字段不影响完整授粉注解', configured.statuses.some((item) => (
  item.label === '授粉：虫果果虫'
  && item.title?.includes('完整授粉增速')
  && !item.label.includes('%')
)));
check('农业站生成底部设施图标', configured.visuals.some((item) => item.kind === 'icon' && item.label.startsWith('农业站')));
check('农业站设施图标按施加者属性显示微肥件数', configured.visuals.some((item) => item.kind === 'icon' && item.label.includes('微肥 0.5个/周期·株')));
check('虫果果虫授粉生成底部生物图标', configured.visuals.some((item) => (
  item.kind === 'icon'
  && item.id === 'plant.facility.pollinator.grubgrub'
  && item.icon.kind === 'entity'
  && item.icon.id === 'GrubgrubTending'
  && item.label === '虫果果虫授粉 +50% 生长速度'
)));
check('种子不重复显示 tag', !configured.statuses.some((item) => item.label.includes('种子')));
check('外壳不重复显示 tag', !configured.statuses.some((item) => item.label.includes('外壳')));

const seededHarvest = splitAnnotations(plantAnnotations({
  entityId: 'PrickleFlower',
  config: { ...DEFAULT_PLANT_CONFIG, considerSeeds: true, farmingLevel: 10 },
}));
check('收获者农业属性只在实际参与种子计算时显示', seededHarvest.statuses.some((item) =>
  item.id === 'plant.farming-level' && item.label === '收获者农业属性：10' && item.title?.includes('种子掉落概率')));

const irrigation = splitAnnotations(plantAnnotations({
  entityId: 'TubeWorm',
  config: { ...DEFAULT_PLANT_CONFIG, irrigationEls: ['MurkyBrine', 'Brine'], farmStation: true },
}));
check('多灌溉生成底部顺序', irrigation.visuals.some((item) => item.kind === 'order' && item.items.map((entry) => entry.id).join(',') === 'MurkyBrine,Brine'));
const irrigationOrder = irrigation.visuals.find((item) => item.kind === 'order');
const farmStationIcon = configured.visuals.find((item) => item.kind === 'icon' && item.label.startsWith('农业站'));
check('底部顺序的排序权重排在农业站之前',
  irrigationOrder !== undefined
    && farmStationIcon !== undefined
    && irrigationOrder.order < farmStationIcon.order);

const missingPollination = plantAnnotations({ entityId: 'GardenFoodPlant', config: { ...DEFAULT_PLANT_CONFIG } });
check('汗甜玉米缺失授粉显示停产 tag', missingPollination.some((item) => item.kind === 'status' && item.label === '未授粉：停产'));
check('停产原因使用红色负面语义', missingPollination.some((item) => item.kind === 'status' && item.label === '未授粉：停产' && item.tone === 'negative'));

const optionalPollination = plantAnnotations({ entityId: 'PrickleFlower', config: { ...DEFAULT_PLANT_CONFIG } });
check('普通植物缺失可选授粉不显示 tag', !optionalPollination.some((item) => item.kind === 'status' && item.label.includes('授粉')));
check('未启用授粉时不生成底部授粉者图标', !optionalPollination.some((item) => item.kind === 'icon' && item.id.startsWith('plant.facility.pollinator.')));

const sweetlePollination = splitAnnotations(plantAnnotations({
  entityId: 'PrickleFlower',
  config: { ...DEFAULT_PLANT_CONFIG, pollination: 'sweetle' },
}));
check('甜素甲虫授粉生成底部生物图标', sweetlePollination.visuals.some((item) => (
  item.kind === 'icon'
  && item.icon.kind === 'entity'
  && item.icon.id === 'SweetleTending'
  && item.label === '甜素甲虫授粉 +5% 生长速度'
)));

const waitingPrey = plantAnnotations({ entityId: 'FlyTrapPlant', config: { ...DEFAULT_PLANT_CONFIG } });
check('食肉植物未选猎物显示停产原因', waitingPrey.some((item) => item.kind === 'status' && item.label === '未选择猎物：停产'));
const selectedPrey = plantAnnotations({ entityId: 'FlyTrapPlant', config: { ...DEFAULT_PLANT_CONFIG, prey: 'Mosquito' } });
check('已选猎物由输入边表达，不重复生成 tag', !selectedPrey.some((item) => item.kind === 'status' && item.label.includes('猎物')));

const missingTending = plantAnnotations({ entityId: 'SuperWormPlant', config: { ...DEFAULT_PLANT_CONFIG } });
check('虫果芽缺少照料显示停产原因', missingTending.some((item) => item.kind === 'status' && item.label === '缺少虫类照料：停产'));

const litOxyCoral = plantAnnotations({ entityId: 'OxyCoral', config: { ...DEFAULT_PLANT_CONFIG, oxyCoralLit: true } });
check('烟囱珊瑚使用精简的光照充足文案', litOxyCoral.some((item) => item.kind === 'status' && item.label === '光照充足'));
const partialLightOxyCoral = plantAnnotations({ entityId: 'OxyCoral', config: { ...DEFAULT_PLANT_CONFIG, oxyCoralLit: true, oxyCoralLitFraction: 0.4 } });
check('烟囱珊瑚显示周期内的平均光照充足占比',
  partialLightOxyCoral.some((item) => item.kind === 'status' && item.label === '光照充足：40% 周期'));

const spaceTree = plantAnnotations({
  entityId: 'SpaceTree',
  config: { ...DEFAULT_PLANT_CONFIG, spaceTreeBranches: 3, spaceTreeLux: 5000 },
});
check('糖心树显示有效枝杈与上限', spaceTree.some((item) => item.kind === 'status' && item.label === '有效枝杈：3/5'));
check('糖心树不显示派生生产力 tag', !spaceTree.some((item) => item.kind === 'status' && item.id === 'plant.space-productivity'));
check('糖心树单独保留精确 lux', spaceTree.some((item) => item.kind === 'status' && item.label === '光照：5000 lux'));

const mutatedSpaceTree = plantAnnotations({
  entityId: 'SpaceTree',
  config: { ...DEFAULT_PLANT_CONFIG, mutation: 'loadedWithFruit', spaceTreeMode: 'wood', spaceTreeLux: 499 },
});
check('糖心树显示合法变异，且富饶枝杈使用500lux门槛',
  mutatedSpaceTree.some((item) => item.kind === 'status' && item.label === '变异：富饶')
    && mutatedSpaceTree.some((item) => item.kind === 'status' && item.label === '光照不足：停产' && item.tone === 'negative'));

const staleMimikaMutation = plantAnnotations({
  entityId: 'ButterflyPlant',
  config: { ...DEFAULT_PLANT_CONFIG, mutation: 'loadedWithFruit' },
});
check('拟芽忽略旧画布残留变异，不显示变异状态',
  !staleMimikaMutation.some((item) => item.kind === 'status' && item.id === 'plant.mutation'));

const woodTreeAtThreshold = plantAnnotations({
  entityId: 'SpaceTree',
  config: { ...DEFAULT_PLANT_CONFIG, spaceTreeMode: 'wood', spaceTreeLux: 300 },
});
check('糖心树木材达标时不显示派生生产力', !woodTreeAtThreshold.some((item) => item.kind === 'status' && item.id === 'plant.space-productivity'));

const darkNectarTree = plantAnnotations({
  entityId: 'SpaceTree',
  config: { ...DEFAULT_PLANT_CONFIG, spaceTreeMode: 'nectar', spaceTreeLux: 299 },
});
check('糖心树低光花蜜模式显示统一停产原因', darkNectarTree.some((item) => item.kind === 'status' && item.label === '光照不足：停产' && item.tone === 'negative'));
check('糖心树停产时不重复显示0%生产力', !darkNectarTree.some((item) => item.kind === 'status' && item.id === 'plant.space-productivity'));

const darkWoodTree = plantAnnotations({
  entityId: 'SpaceTree',
  config: { ...DEFAULT_PLANT_CONFIG, spaceTreeMode: 'wood', spaceTreeLux: 299 },
});
check('糖心树低光木材模式显示统一停产原因', darkWoodTree.some((item) => item.kind === 'status' && item.label === '光照不足：停产' && item.tone === 'negative'));
check('木材模式不误用花蜜中断词条', !darkWoodTree.some((item) => item.kind === 'status' && item.label.includes('花蜜')));

const seaTreeFarm = splitAnnotations(plantAnnotations({
  entityId: 'SeaTree',
  config: { ...DEFAULT_PLANT_CONFIG, farmStation: true, farmStationFarmingLevel: 0, seaTreeBranches: 8 },
}));
check('塔藻农业站设施图标按8枝显示8个微肥', seaTreeFarm.visuals.some((item) => item.kind === 'icon' && item.label.includes('微肥 8个/周期·株，8枝')));

const forestTreeFarm = splitAnnotations(plantAnnotations({
  entityId: 'ForestTree',
  config: { ...DEFAULT_PLANT_CONFIG, farmStation: true, forestTreeBranches: 3 },
}));
check('乔木树农业站按有效分枝显示微肥', forestTreeFarm.visuals.some((item) => item.kind === 'icon' && item.label.includes('微肥 3个/周期·株，3枝')));
const forestTreePollination = splitAnnotations(plantAnnotations({
  entityId: 'ForestTree',
  config: { ...DEFAULT_PLANT_CONFIG, forestTreeBranches: 4, pollination: 'mimika', pollinationCoverage: 0.5 },
}));
check('乔木树授粉注解忽略旧覆盖率并明确分枝目标',
  forestTreePollination.statuses.some((item) => item.label === '授粉：拟蛾'
    && item.title?.includes('4 根有效分枝')
    && item.title.includes('完整授粉增速')));
check('拟蛾授粉生成底部生物图标', forestTreePollination.visuals.some((item) => (
  item.kind === 'icon'
  && item.icon.kind === 'entity'
  && item.icon.id === 'MimikaTending'
  && item.label === '拟蛾授粉 +25% 生长速度'
)));

const vineMother = splitAnnotations(plantAnnotations({
  entityId: 'VineMother',
  config: {
    ...DEFAULT_PLANT_CONFIG,
    vineBranches: 12,
    vineMode: 'drop',
    farmStation: true,
    pollination: 'mimika',
  },
}));
check('漫殖藤显示藤蔓数与自然掉落模式',
  vineMother.statuses.some((item) => item.label === '有效藤蔓：12/24')
    && vineMother.statuses.some((item) => item.label === '收获：自然掉落'));
check('漫殖藤授粉明确按12根藤蔓作为独立目标',
  vineMother.statuses.some((item) => item.label === '授粉：拟蛾'
    && item.title?.includes('12 根有效藤蔓')));
check('漫殖藤农业站设施按12枝计算微肥',
  vineMother.visuals.some((item) => item.kind === 'icon'
    && item.label.includes('微肥 12个/周期·株，12枝')));
check('漫殖藤不显示植物变异状态',
  !vineMother.statuses.some((item) => item.label.includes('变异') || item.label === '原始植株'));

const spaceTreeWoodFarm = splitAnnotations(plantAnnotations({
  entityId: 'SpaceTree',
  config: { ...DEFAULT_PLANT_CONFIG, spaceTreeMode: 'wood', farmStation: true, spaceTreeBranches: 4 },
}));
check('糖心树木材模式显示农业站', spaceTreeWoodFarm.statuses.some((item) => item.label === '农民的呵护')
  && spaceTreeWoodFarm.visuals.some((item) => item.kind === 'icon' && item.label.includes('微肥 4个/周期·株，4枝')));
const spaceTreeNectarFarm = plantAnnotations({
  entityId: 'SpaceTree',
  config: { ...DEFAULT_PLANT_CONFIG, spaceTreeMode: 'nectar', farmStation: true },
});
check('糖心树花蜜模式忽略旧农业站标记', !spaceTreeNectarFarm.some((item) => item.label === '农民的呵护'));

const canonicalVineHarvest = splitAnnotations(plantAnnotations({
  entityId: 'VineMother',
  config: { ...DEFAULT_PLANT_CONFIG, harvestMode: 'natural', vineMode: 'harvest' },
}));
check('漫殖藤标签优先读取统一收获方式字段',
  canonicalVineHarvest.statuses.some((item) => item.label === '收获：自然掉落')
    && !canonicalVineHarvest.statuses.some((item) => item.label === '收获：人工收割'));

const canonicalSeaHarvest = splitAnnotations(plantAnnotations({
  entityId: 'SeaTree',
  config: { ...DEFAULT_PLANT_CONFIG, harvestMode: 'natural', seaTreeMode: 'harvest', seaTreeBranches: 6 },
}));
check('塔藻标签优先读取统一收获方式字段',
  canonicalSeaHarvest.statuses.some((item) => item.label === '收获：自然释放')
    && canonicalSeaHarvest.statuses.some((item) => item.label === '有效枝杈：6/8'));

const wheezewort = splitAnnotations(plantAnnotations({
  entityId: 'ColdBreather',
  config: { ...DEFAULT_PLANT_CONFIG, wheezewortGasId: 'Hydrogen' },
}));
check('冰息萝卜显示冷却气体 tag', wheezewort.statuses.some((item) => item.label === '冷却气体：氢气'));
check('冰息萝卜底部显示冷却气体图标', wheezewort.visuals.some((item) => (
  item.kind === 'icon'
    && item.id === 'plant.material.wheezewort-gas'
    && item.icon.kind === 'entity'
    && item.icon.id === 'Hydrogen'
)));
const vacuumWheezewort = splitAnnotations(plantAnnotations({
  entityId: 'ColdBreather',
  config: { ...DEFAULT_PLANT_CONFIG, wheezewortGasId: 'Vacuum' },
}));
check('真空冰息萝卜只显示环境 tag，不在底部显示图标',
  vacuumWheezewort.statuses.some((item) => item.label === '环境：真空')
    && !vacuumWheezewort.visuals.some((item) => item.kind === 'icon'
      && item.id === 'plant.material.wheezewort-gas'));

const bindingIds = new Set(PLANT_ANNOTATION_BINDINGS.map((binding) => binding.id));
const boundIds = Object.values(PLANT_GRAPH_COVERAGE).flatMap((coverage) => coverage.kind === 'bindings' ? coverage.ids : []);
check('植物覆盖声明只引用已注册 binding', boundIds.every((id) => bindingIds.has(id)));
check('植物配置覆盖清单没有 pending', !Object.values(PLANT_GRAPH_COVERAGE).some((coverage) => coverage.kind === 'pending'));

if (failed) process.exit(1);
