// 植物种子单位回归：pnpm exec tsx src/data/seedUnit.check.ts
import { plants } from './database';
import { library } from './library';
import { flowDisplayValue, flowLabel, flowToGs, flowUnitLabel } from './database';

let fails = 0;
const check = (label: string, cond: boolean, got?: unknown) => {
  console.log(`   ${cond ? '✅' : '❌'} ${label}${cond ? '' : `  得到 ${JSON.stringify(got)}`}`);
  if (!cond) fails++;
};

const seedIds = [...new Set(plants.map((p) => p.seedId).filter(Boolean) as string[])].sort();
console.log(`\n— 植物种子单位（${seedIds.length} 种）—`);

const missing = seedIds.filter((id) => !library.materials[id]);
const nonCount = seedIds.filter((id) => library.materials[id]?.unit !== 'count');
check('所有植物 seedId 都注册到 library.materials', missing.length === 0, missing);
check('所有植物种子 material.unit 都是 count', nonCount.length === 0, nonCount.map((id) => ({ id, unit: library.materials[id]?.unit })));
check('海梳蕨种子单位标签 = 个/周期', flowUnitLabel('KelpPlantSeed') === '个/周期', flowUnitLabel('KelpPlantSeed'));

const oneSeedPerCycleGs = flowToGs('KelpPlantSeed', 1);
check('1 个/周期 ↔ display roundtrip', flowDisplayValue('KelpPlantSeed', oneSeedPerCycleGs) === 1, flowDisplayValue('KelpPlantSeed', oneSeedPerCycleGs));
check('flowLabel 使用个/周期而非 kg/周期', flowLabel('KelpPlantSeed', oneSeedPerCycleGs) === '1 个/周期', flowLabel('KelpPlantSeed', oneSeedPerCycleGs));

if (fails) {
  console.error(`\n❌ ${fails} 项失败`);
  process.exit(1);
}
console.log('\n🎉 全部通过');
