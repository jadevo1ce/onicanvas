// U59 植物通用自然掉落拓扑回归：pnpm exec tsx src/data/plantNaturalDrops.check.ts
import { DRIVER_TRANSFORMS } from './processes';
import { naturalDropRatio, plantSupportsNaturalCropDrop } from './plantModel';

let fails = 0;
const check = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`);
};
const near = (actual: number | undefined, expected: number, epsilon = 1e-9) =>
  actual !== undefined && Math.abs(actual - expected) <= epsilon;

const drops = DRIVER_TRANSFORMS.filter((transform) => transform.id.startsWith('drop:'));
const dropById = new Map(drops.map((transform) => [transform.id, transform]));
const falseDropIds = ['drop:CritterTrapPlant', 'drop:Clam', 'drop:SpaceTree'];

for (const id of falseDropIds) {
  check(`${id} 不生成通用自然老化掉落`, !dropById.has(id));
}
for (const plantId of ['CritterTrapPlant', 'Clam', 'SpaceTree']) {
  check(`${plantId} 运行时比例也固定为 0`, !plantSupportsNaturalCropDrop(plantId) && naturalDropRatio(plantId, { wild: false }) === 0);
}

// 修复前共有 34 条；只排除 U59 shouldGrowOld=false 的三条，剩余 31 条合法路线必须完整保留。
const expectedLegalIds = [
  'drop:FlyTrapPlant',
  'drop:FilterPlant',
  'drop:Dinofern',
  'drop:DewDripperPlant',
  'drop:ColdWheat',
  'drop:DewPalm',
  'drop:KelpPlant',
  'drop:HardSkinBerryPlant',
  'drop:ForestTree',
  'drop:GasGrass',
  'drop:GardenFoodPlant',
  'drop:CarrotPlant',
  'drop:ButterflyPlant',
  'drop:SeaTree',
  'drop:BlueGrass',
  'drop:BeanPlant',
  'drop:BasicSingleHarvestPlant',
  'drop:BasicFabricPlant',
  'drop:MushroomPlant',
  'drop:SaltySticksPlant',
  'drop:SpiceVine',
  'drop:SeaLettuce',
  'drop:PrickleFlower',
  'drop:PlanktonCoral',
  'drop:SuperWormPlant',
  'drop:WormPlant',
  'drop:SaltPlant',
  'drop:UrchinPlant',
  'drop:TubeWorm',
  'drop:SwampLily',
  'drop:SwampHarvestPlant',
];
const actualIds = drops.map((transform) => transform.id).sort();
check('合法自然掉落仍为精确 31 条', drops.length === 31, `got ${drops.length}`);
check(
  '31 条合法自然掉落集合未受影响',
  JSON.stringify(actualIds) === JSON.stringify([...expectedLegalIds].sort()),
  `got ${actualIds.join(',')}`,
);

const expectedRatios = [
  ['drop:BasicFabricPlant', 1 / 6],
  ['drop:DewPalm', 700 * 600 / (6000 + 12000)],
  ['drop:ForestTree', 300 * 600 / (2700 + 12000)],
  ['drop:ButterflyPlant', 0.2],
  ['drop:UrchinPlant', 5],
] as const;
for (const [id, expected] of expectedRatios) {
  const transform = dropById.get(id);
  check(`${id} 合法路线及已校正比例保留`, near(transform?.ratio, expected), `got ${transform?.ratio}`);
}

console.log(fails === 0 ? '\n植物自然掉落拓扑 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
