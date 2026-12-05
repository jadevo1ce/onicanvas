// 捕草猎物清单回归：node --import tsx src/data/liveCritter.check.ts
import { library } from './library';
import { carnivorePreyByEntity, CRITTERTRAP_PREY, FLYTRAP_PREY } from './liveCritter';
import { DEFAULT_PLANT_CONFIG, plantPorts } from './plantModel';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures++;
};

// release 744825：CritterTrapPlant.IsEntityEdible 接受 Walker/Hoverer、Trappable、占格 < 3。
// 此处独立列出逐类核实的预制体，避免只验证生产名单自己的长度。
const expected = [
  'BeeBaby', 'Chameleon', 'ChameleonBaby',
  'Crab', 'CrabBaby', 'CrabFreshWater', 'CrabFreshWaterBaby', 'CrabWood', 'CrabWoodBaby',
  'DivergentBeetle', 'DivergentBeetleBaby', 'DivergentWorm', 'DivergentWormBaby',
  'Drecko', 'DreckoBaby', 'DreckoPlastic', 'DreckoPlasticBaby',
  'GlassDeer', 'GlassDeerBaby', 'Glom',
  'Hatch', 'HatchBaby', 'HatchHard', 'HatchHardBaby', 'HatchMetal', 'HatchMetalBaby', 'HatchVeggie', 'HatchVeggieBaby',
  'Mole', 'MoleBaby', 'MoleDelicacy', 'MoleDelicacyBaby',
  'Oilfloater', 'OilfloaterBaby', 'OilfloaterDecor', 'OilfloaterDecorBaby', 'OilfloaterHighTemp', 'OilfloaterHighTempBaby',
  'Seal', 'SealBaby', 'Snail', 'SnailBaby', 'SnailIron', 'SnailIronBaby',
  'Squirrel', 'SquirrelBaby', 'SquirrelHug', 'SquirrelHugBaby',
  'Staterpillar', 'StaterpillarBaby', 'StaterpillarGas', 'StaterpillarGasBaby', 'StaterpillarLiquid', 'StaterpillarLiquidBaby',
  'WoodDeer', 'WoodDeerBaby',
].sort();
const actual = CRITTERTRAP_PREY.map((prey) => prey.entityId).sort();
check('捕草猎物精确覆盖反编译核实的 56 个成体/幼体',
  expected.length === 56 && JSON.stringify(actual) === JSON.stringify(expected),
  { missing: expected.filter((id) => !actual.includes(id)), extra: actual.filter((id) => !expected.includes(id)) });
check('猎物实体与活体物质均无重复',
  new Set(actual).size === actual.length
  && new Set(CRITTERTRAP_PREY.map((prey) => prey.liveId)).size === actual.length);

check('新增成体、幼体都能解析到已登记的活体物质', expected.every((entityId) => {
  const prey = carnivorePreyByEntity('crittertrap', entityId);
  return prey?.entityId === entityId
    && prey.liveId === `Live${entityId}`
    && library.materials[prey.liveId]?.unit === 'count';
}));
check('疫病章鱼通过同一选择入口解析，并保留 25 kg/只计件质量',
  carnivorePreyByEntity('crittertrap', 'Glom')?.liveId === 'LiveGlom'
  && carnivorePreyByEntity('crittertrap', 'Glom')?.massKg === 25);

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const invalidPorts = expected.filter((entityId) => {
  const ports = plantPorts('CritterTrapPlant', { ...DEFAULT_PLANT_CONFIG, prey: entityId });
  const input = ports.inputs.find((port) => port.materialId === `Live${entityId}`);
  const meat = ports.outputs.find((port) => port.materialId === 'PlantMeat');
  return !input || !meat || ports.meta.carnivorePrey !== entityId
    || !near(input.rate * 600 / 1000 / carnivorePreyByEntity('crittertrap', entityId)!.massKg, 1 / 30)
    || !near(meat.rate * 600 / 1000, 10 / 30);
});
check('全部猎物都按每 30 周期 1 只、每只 10 kg 植物肉换算', invalidPorts.length === 0, invalidPorts);

const rejected = [
  'Raptor', 'RaptorBaby', 'Stego', 'StegoBaby', 'AlgaeStego', 'AlgaeStegoBaby',
  'IceBelly', 'IceBellyBaby', 'GoldBelly', 'GoldBellyBaby',
  'Bee', 'Butterfly', 'Pacu', 'PacuBaby', 'SeaTurtleBaby', 'MosquitoBaby', 'SweepBot',
];
check('2×2 大型动物及幼崽、非陆地猎物和机器人保持排除',
  rejected.every((entityId) => carnivorePreyByEntity('crittertrap', entityId) == null));
check('露饵花猎物清单保持原有 14 项',
  JSON.stringify(FLYTRAP_PREY.map((prey) => prey.entityId).sort()) === JSON.stringify([
    'Butterfly', 'Bee', 'Mosquito', 'LightBug', 'LightBugPurple', 'LightBugPink', 'LightBugOrange',
    'LightBugCrystal', 'LightBugBlue', 'LightBugBlack', 'Puft', 'PuftBleachstone', 'PuftOxylite', 'PuftAlpha',
  ].sort()));

console.log(failures === 0 ? '\n捕草猎物清单全部通过 ✅' : `\n捕草猎物清单 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
