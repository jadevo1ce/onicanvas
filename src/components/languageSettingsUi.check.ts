import { readFileSync } from 'node:fs';
import { LOCALE_AUTONYMS } from '../i18n/locale';

const settingsSource = readFileSync(new URL('./SettingsDialog.tsx', import.meta.url), 'utf8');
const en = JSON.parse(readFileSync(new URL('../i18n/locales/en/settings.json', import.meta.url), 'utf8')) as {
  language?: Record<string, string>;
};
const zhCN = JSON.parse(readFileSync(new URL('../i18n/locales/zh-CN/settings.json', import.meta.url), 'utf8')) as {
  language?: Record<string, string>;
};

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('设置中保留跟随系统、简体中文和英文三种偏好', (
  settingsSource.includes("{ value: 'system', labelKey: 'language.system' }")
  && settingsSource.includes("{ value: 'zh-CN', label: LOCALE_AUTONYMS['zh-CN'] }")
  && settingsSource.includes("{ value: 'en', label: LOCALE_AUTONYMS.en }")
));

check('语言选项组具有本地化名称与当前选中状态', (
  settingsSource.includes('role="group" aria-label={t(\'language.title\')}')
  && settingsSource.includes('aria-pressed={language === option.value}')
));

check('设置语言切换复用唯一的持久化入口', (
  settingsSource.includes('setLocalePreference,')
  && settingsSource.includes('void setLocalePreference(preference)')
));

check('中英语言资源都提供本地化标题和跟随系统名称', (
  [en.language, zhCN.language].every((language) => (
    !!language?.title
    && !!language.system
  ))
));

check('具体语言使用不随界面语言变化的语言自称', (
  LOCALE_AUTONYMS['zh-CN'] === '简体中文'
  && LOCALE_AUTONYMS.en === 'English'
  && settingsSource.includes("'label' in option ? option.label : t(option.labelKey)")
));

console.log(failures === 0 ? '\n设置语言控件检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
