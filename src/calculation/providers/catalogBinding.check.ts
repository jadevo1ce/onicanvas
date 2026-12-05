import { processById, processes } from '../../data/processes';
import { CALCULATION_PROVIDER_ID_SET } from './ids';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

const registered = [...processById.values()];
const unknown = registered.filter((process) => !CALCULATION_PROVIDER_ID_SET.has(process.calculation.providerId));
const missingVariant = registered.filter((process) => !process.calculation.variantId?.trim());
const duplicateIds = registered.length - new Set(registered.map((process) => process.id)).size;
const distribution = Object.fromEntries([...new Set(registered.map((process) => process.calculation.providerId))]
  .sort()
  .map((providerId) => [providerId, registered.filter((process) => process.calculation.providerId === providerId).length]));

check('过程目录中的每个过程都显式绑定已知 Provider', registered.length > 0 && unknown.length === 0, unknown.map((item) => item.id));
check('每个过程保存稳定 Provider variant', missingVariant.length === 0, missingVariant.map((item) => item.id));
check('目录去重后没有重复 process id', duplicateIds === 0, duplicateIds);
check('公开过程与 processById 使用同一 Provider 绑定目录', processes.every((process) => !!process.calculation.providerId)
  && registered.length >= processes.length);
check('小动物过程统一绑定 critter Provider', registered.filter((process) => process.kind === 'critter')
  .every((process) => process.calculation.providerId === 'critter'));
check('植物、间歇泉和相变已绑定各自目标 Provider',
  registered.filter((process) => process.kind === 'plant' && process.id !== 'p:SapTree').every((process) => process.calculation.providerId === 'plant')
  && registered.filter((process) => process.kind === 'geyser').every((process) => process.calculation.providerId === 'geyser')
  && registered.filter((process) => process.kind === 'transition').every((process) => process.calculation.providerId === 'thermal-transition'));
check('糖心树使用独立动态 Provider', processById.get('p:SapTree')?.calculation.providerId === 'sap-tree');
check('人力发电机使用独立动态 Provider', processById.get('b:ManualGenerator#power')?.calculation.providerId === 'manual-generator');
check('目录基线覆盖超过一千五百个过程', registered.length >= 1500, { total: registered.length, distribution });

console.log(`\nProvider 绑定基线：${registered.length} 个过程`);
console.log(JSON.stringify(distribution, null, 2));
if (failures > 0) process.exit(1);
console.log('\n过程目录 Provider 绑定检查全部通过 ✅');
