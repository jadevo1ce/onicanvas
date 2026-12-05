import {
  normalizeLocale,
  resolveLocalePreference,
  SUPPORTED_LOCALES,
} from './locale';

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('简体中文区域码归一化', normalizeLocale('zh-Hans-CN') === 'zh-CN');
check('繁体中文仍回退到当前唯一中文资源', normalizeLocale('zh-TW') === 'zh-CN');
check('英文区域码归一化', normalizeLocale('en-US') === 'en');
check('下划线区域码归一化', normalizeLocale('en_GB') === 'en');
check('未知语言不伪装成已支持语言', normalizeLocale('ja-JP') === null);
check('显式语言偏好不受系统语言影响', (
  resolveLocalePreference('zh-CN') === 'zh-CN'
  && resolveLocalePreference('en') === 'en'
));
check('支持语言清单保持中文与英文', (
  SUPPORTED_LOCALES.length === 2
  && SUPPORTED_LOCALES.includes('zh-CN')
  && SUPPORTED_LOCALES.includes('en')
));

console.log(failures === 0 ? '\n语言归一化 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
