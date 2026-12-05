import { localizedProcessTitle, officialGameName, officialGameNameEntry } from './game';

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('污染氧使用官方英文名', officialGameName('ContaminatedOxygen', {
  domain: 'materials', locale: 'en',
}) === 'Polluted Oxygen');
check('液温调节器使用官方建筑名', officialGameName('LiquidConditioner', {
  domain: 'recipes', locale: 'en',
}) === 'Thermo Aquatuner');
check('冰霜汉堡不回退为内部 ID', officialGameName('Burger', {
  domain: 'foods', locale: 'en',
}) === 'Frost Burger');
check('稳定物品 ID 使用官方羽毛纤维名', officialGameName('FeatherFabric', {
  domain: 'items', locale: 'en',
}) === 'Feather Fiber');
check('小动物蛋 ID 使用官方变种蛋名', officialGameName('HatchVeggieEgg', {
  domain: 'items', locale: 'en',
}) === 'Sage Hatch Egg');
check('植物产物 ID 使用官方英文名', officialGameName('DewDrip', {
  domain: 'items', locale: 'en',
}) === 'Dewdrip');
check('小动物目录使用官方单数名', officialGameName('Puft', {
  domain: 'critters', locale: 'en',
}) === 'Puft');
check('未知实体不伪装成官方翻译', officialGameName('UnknownInternalId', {
  locale: 'en',
}) === null);
check('目录保留官方 localization key 作为来源证据', (
  officialGameNameEntry('LiquidConditioner', 'recipes')?.key
  === 'STRINGS.BUILDINGS.PREFABS.LIQUIDCONDITIONER.NAME'
));
const sageHatchRanching = {
  kind: 'critter', entityId: 'HatchVeggie', entityName: '草质哈奇养殖',
};
check('中文模式保留合成养殖标题', localizedProcessTitle(
  sageHatchRanching,
  sageHatchRanching.entityName,
  { locale: 'zh-CN' },
) === '草质哈奇养殖');
check('英文模式仅转换官方小动物养殖标题', localizedProcessTitle(
  sageHatchRanching,
  sageHatchRanching.entityName,
  { locale: 'en' },
) === 'Sage Hatch Ranching');
check('霸王鹦养殖使用官方 Rhex 名称', localizedProcessTitle({
  kind: 'critter', entityId: 'Raptor', entityName: '霸王鹦养殖',
}, undefined, { locale: 'en' }) === 'Rhex Ranching');
check('官方实体中文精确匹配时使用官方英文', localizedProcessTitle({
  kind: 'building', entityId: 'LiquidConditioner', entityName: '液温调节器',
}, undefined, { locale: 'en' }) === 'Thermo Aquatuner');
check('飞寻机能源节点使用物品目录中的官方英文名', localizedProcessTitle({
  kind: 'building', entityId: 'FetchDrone', entityName: '飞寻机',
}, undefined, { locale: 'en' }) === 'Flydo');
check('非白名单合成标题保持原样', localizedProcessTitle(
  sageHatchRanching,
  '草质哈奇养殖场',
  { locale: 'en' },
) === '草质哈奇养殖场');
check('测试或用户标题即使撞上官方格式也保持原样', localizedProcessTitle(
  sageHatchRanching,
  sageHatchRanching.entityName,
  { locale: 'en', userAuthored: true },
) === '草质哈奇养殖');

console.log(failures === 0 ? '\n官方游戏术语 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
