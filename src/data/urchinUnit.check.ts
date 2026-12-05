// 针胆 UnitMass 链路回归：node --import tsx src/data/urchinUnit.check.ts
//
// 游戏数据里 ComplexRecipe.amount=1 表示 1 个针胆，而针胆的 UnitMass=100kg/个。
// 本测试从植物模型、画布搭图/求解、隐式自然掉落、流量展示和数据库卡片跨层验证该单位。

import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';
import {
  consumerCards,
  flowDisplayValue,
  flowLabel,
  flowToGs,
  flowUnitOf,
  flowUnitWord,
  producerCards,
} from './database';
import { library } from './library';
import { DEFAULT_PLANT_CONFIG, naturalDropRatio, plantPorts } from './plantModel';
import { DRIVER_TRANSFORMS, processById } from './processes';

const URCHIN_MASS_KG = 100;
const CYCLE_SECONDS = 600;
const ROCK_CRUSHER_ID = 'cr:RockCrusher_I_Urchin_O_Diamond';
const SUSHI_BAR_ID = 'cr:SushiBar_I_Urchin_O_UrchinMeat';
const URCHIN_PLANT_ID = 'p:UrchinPlant';

let failures = 0;
const near = (actual: number | undefined, expected: number, tolerance = 1e-6): boolean =>
  actual != null && Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance;
const check = (label: string, condition: boolean, actual?: unknown): void => {
  console.log(`   ${condition ? '✅' : '❌'} ${label}${condition ? '' : `  得到 ${JSON.stringify(actual)}`}`);
  if (!condition) failures++;
};

const st = () => useStore.getState();
const reset = () => useStore.setState({ nodes: [], edges: [], balance: [], conflict: null, undetermined: [] });
const materialNodes = (materialId: string) => st().nodes.filter(
  (node) => node.data.kind === 'material' && (node.data as MaterialNodeData).materialId === materialId,
);
const processNode = (processId: string) => st().nodes.find(
  (node) => node.data.kind === 'process' && (node.data as ProcessNodeData).processId === processId,
);
const processCount = (processId: string): number | undefined =>
  (processNode(processId)?.data as ProcessNodeData | undefined)?.count;
const balanceFlow = (materialId: string): number | undefined =>
  st().balance.find((entry) => entry.materialId === materialId)?.flow;

function addHarvestedUrchinSource(urchinMaterialNodeId: string): void {
  st().addSourceProcess(urchinMaterialNodeId, URCHIN_PLANT_ID);
  const plant = processNode(URCHIN_PLANT_ID);
  if (!plant) return;
  st().setPlantConfig(plant.id, { ...DEFAULT_PLANT_CONFIG, output: 'crop' });
}

console.log('\n— 针胆模型与单位语义 —');
const plant = plantPorts('UrchinPlant', { ...DEFAULT_PLANT_CONFIG, output: 'crop' });
const plantUrchinRate = plant.outputs.find((port) => port.materialId === 'Urchin')?.rate;
check('针胆在 library 中是计件物质', library.materials.Urchin?.unit === 'count', library.materials.Urchin);
check('针胆流量单位是个，不是kg', flowUnitOf('Urchin') === 'count' && flowUnitWord('Urchin') === '个', {
  unit: flowUnitOf('Urchin'),
  word: flowUnitWord('Urchin'),
});
check('单株收割速率=0.0625个/周期', near(flowDisplayValue('Urchin', plantUrchinRate ?? NaN), 0.0625), {
  rateGs: plantUrchinRate,
  display: flowDisplayValue('Urchin', plantUrchinRate ?? NaN),
});
check('16株=1个/周期', near((plantUrchinRate ?? NaN) * 16, flowToGs('Urchin', 1)), {
  sixteenPlantsGs: (plantUrchinRate ?? NaN) * 16,
  oneItemGs: flowToGs('Urchin', 1),
});
check('1个/周期内部为100kg/周期', near(flowToGs('Urchin', 1), (URCHIN_MASS_KG * 1000) / CYCLE_SECONDS), flowToGs('Urchin', 1));
check('流量标签保留针胆的明确四位真值', flowLabel('Urchin', plantUrchinRate ?? NaN) === '0.0625 个/周期', flowLabel('Urchin', plantUrchinRate ?? NaN));

console.log('\n— 画布链路：16株针胆团 → 1个针胆/周期 → 碎石机 → 100kg钻石/周期 —');
reset();
const diamond = st().addMaterialNode('Diamond', { x: 800, y: 0 });
st().addSourceProcess(diamond, ROCK_CRUSHER_ID);
const crusherUrchin = materialNodes('Urchin')[0];
if (crusherUrchin) addHarvestedUrchinSource(crusherUrchin.id);
st().setExternalPort(diamond, { mode: 'pin', value: flowToGs('Diamond', 100) });
st().solve();
check('钻石100kg/周期在默认S20下需碎石机1/45台', near(processCount(ROCK_CRUSHER_ID), 1 / 45, 1e-5), processCount(ROCK_CRUSHER_ID));
check('钻石链消耗1个针胆/周期', near(balanceFlow('Urchin'), flowToGs('Urchin', 1), 1e-3), balanceFlow('Urchin'));
check('钻石链需要16株针胆团', near(processCount(URCHIN_PLANT_ID), 16, 1e-4), processCount(URCHIN_PLANT_ID));

console.log('\n— 画布链路：16株针胆团 → 1个针胆/周期 → 寿司台 → 7200kcal针胆黄/周期 —');
reset();
const meat = st().addMaterialNode('UrchinMeat', { x: 800, y: 0 });
st().addSourceProcess(meat, SUSHI_BAR_ID);
const sushiUrchin = materialNodes('Urchin')[0];
if (sushiUrchin) addHarvestedUrchinSource(sushiUrchin.id);
st().setExternalPort(meat, { mode: 'pin', value: flowToGs('UrchinMeat', 7200) });
st().solve();
check('7200kcal/周期在默认C20下需寿司台1/24台', near(processCount(SUSHI_BAR_ID), 1 / 24, 1e-5), processCount(SUSHI_BAR_ID));
check('寿司链消耗1个针胆/周期', near(balanceFlow('Urchin'), flowToGs('Urchin', 1), 1e-3), balanceFlow('Urchin'));
check('寿司链需要16株针胆团', near(processCount(URCHIN_PLANT_ID), 16, 1e-4), processCount(URCHIN_PLANT_ID));

console.log('\n— 画布链路：20株针胆团 → 自然掉落 → 1个针胆/周期 —');
reset();
const plantNodeId = st().addProcessNode(URCHIN_PLANT_ID, { x: 0, y: 0 });
st().setPlantConfig(plantNodeId, { ...DEFAULT_PLANT_CONFIG, output: 'growth' });
st().setProcessCount(plantNodeId, 20);
const growth = materialNodes('UrchinPlant')[0];
const drop = DRIVER_TRANSFORMS.find((transform) => transform.id === 'drop:UrchinPlant');
if (growth && drop) st().addDriverEdge(growth.id, drop);
st().solve();
check('针胆自然掉落转换比=5kg针胆/1kg生长度', near(naturalDropRatio('UrchinPlant', { ...DEFAULT_PLANT_CONFIG, output: 'growth' }), 5), naturalDropRatio('UrchinPlant', { ...DEFAULT_PLANT_CONFIG, output: 'growth' }));
check('自然掉落20株=1个针胆/周期', near(balanceFlow('Urchin'), flowToGs('Urchin', 1), 1e-3), balanceFlow('Urchin'));
check('自然掉落链仍保持针胆团20株', near(processCount(URCHIN_PLANT_ID), 20), processCount(URCHIN_PLANT_ID));

console.log('\n— 流程速率与数据库卡片 —');
const crusher = processById.get(ROCK_CRUSHER_ID);
const sushi = processById.get(SUSHI_BAR_ID);
const rate = (proc: typeof crusher, side: 'inputs' | 'outputs', materialId: string): number | undefined =>
  proc?.[side].find((port) => port.materialId === materialId)?.rate;
check('碎石机：1个/40s 针胆=2500g/s物理质量流', near(rate(crusher, 'inputs', 'Urchin'), 2500), rate(crusher, 'inputs', 'Urchin'));
check('碎石机：100kg/40s 钻石=2500g/s', near(rate(crusher, 'outputs', 'Diamond'), 2500), rate(crusher, 'outputs', 'Diamond'));
check('寿司台：1个/50s 针胆=2000g/s物理质量流', near(rate(sushi, 'inputs', 'Urchin'), 2000), rate(sushi, 'inputs', 'Urchin'));
check('寿司台：1kg/50s 针胆黄=20g/s', near(rate(sushi, 'outputs', 'UrchinMeat'), 20), rate(sushi, 'outputs', 'UrchinMeat'));

const diamondCrusherCards = producerCards('Diamond').filter((card) => card.id === 'RockCrusher');
const urchinConsumerCards = consumerCards('Urchin').filter((card) => card.id === 'RockCrusher' || card.id === 'SushiBar');
const urchinPlantCards = producerCards('Urchin').filter((card) => card.kind === 'plant' && card.id === 'UrchinPlant');
const mealwoodPlantCards = producerCards('BasicPlantFood').filter((card) => card.kind === 'plant' && card.id === 'BasicSingleHarvestPlant');
check('针胆植物来源卡精确显示“0.0625 个/周期”',
  urchinPlantCards.length === 1
    && urchinPlantCards[0].outputs.some((output) => output.id === 'Urchin' && output.text === '0.0625 个/周期'),
  urchinPlantCards,
);
check('普通植物来源卡保持原有作物数量格式',
  mealwoodPlantCards.length === 1
    && mealwoodPlantCards[0].outputs.some((output) => output.id === 'BasicPlantFood' && output.text === '×0.33/周期'),
  mealwoodPlantCards,
);
check('钻石生产卡的针胆输入显示“1个”', diamondCrusherCards.some((card) => card.inputs.some((input) => input.id === 'Urchin' && input.text === '1个')), diamondCrusherCards);
check('针胆应用卡覆盖碎石机和寿司台，且均显示“1个”',
  urchinConsumerCards.length === 2
    && urchinConsumerCards.every((card) => card.inputs.some((input) => input.id === 'Urchin' && input.text === '1个')),
  urchinConsumerCards,
);
check('数据库卡片不再把针胆标成kg',
  [...diamondCrusherCards, ...urchinConsumerCards].every((card) =>
    card.inputs.filter((input) => input.id === 'Urchin').every((input) => !/kg|千克/.test(input.text)),
  ),
  [...diamondCrusherCards, ...urchinConsumerCards],
);

if (failures > 0) {
  console.error(`\n❌ ${failures} 项针胆 UnitMass 链路回归失败`);
  process.exit(1);
}
console.log('\n🎉 针胆 UnitMass 链路回归全部通过');
