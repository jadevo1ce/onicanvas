import { i18n, initializeI18n } from './index';
import { localizedProcessUnit } from './processUnit';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  console.log(`${condition ? '✅' : '❌'} ${label}`, condition ? '' : detail ?? '');
  if (!condition) failures += 1;
};

await initializeI18n();
await i18n.changeLanguage('en');
check('建筑数量单位使用 building/buildings',
  localizedProcessUnit('台', 1) === 'building'
  && localizedProcessUnit('台', 2) === 'buildings');
check('小动物、植物、复制人与每周期人次均英文化',
  localizedProcessUnit('只', 2) === 'critters'
  && localizedProcessUnit('株', 2) === 'plants'
  && localizedProcessUnit('人', 2) === 'Duplicants'
  && localizedProcessUnit('人次/周期', 2) === 'visits/cycle');
check('火箭数量在英文模式使用 rocket/rockets',
  localizedProcessUnit('艘', 1) === 'rocket' && localizedProcessUnit('艘', 2) === 'rockets');

await i18n.changeLanguage('zh-CN');
check('中文模式保留模型计数单位',
  localizedProcessUnit('台', 2) === '台'
  && localizedProcessUnit('艘', 1) === '艘'
  && localizedProcessUnit('人次/周期', 2) === '人次/周期');

if (failures > 0) process.exitCode = 1;
else console.log('\n过程展示单位本地化检查全部通过 ✅');
