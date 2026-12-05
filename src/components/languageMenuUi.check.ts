import { readFileSync } from 'node:fs';

const menuSource = readFileSync(new URL('./CanvasMenu.tsx', import.meta.url), 'utf8');
const iconSource = readFileSync(new URL('./CanvasMenuIcons.tsx', import.meta.url), 'utf8');
const settingsSource = readFileSync(new URL('./SettingsDialog.tsx', import.meta.url), 'utf8');

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('主菜单提供独立的语言入口，不需要先猜测“设置”', (
  menuSource.includes('data-language-menu-trigger')
  && menuSource.includes("tSettings('language.title')")
));

check('语言入口使用可识别的通用地球图标', (
  menuSource.includes('LanguageIcon')
  && iconSource.includes('export function LanguageIcon')
  && iconSource.includes('<circle cx="8" cy="8" r="5.75" />')
  && iconSource.includes('aria-hidden="true"')
));

check('本地化可见文字承担无障碍名称，装饰图标不重复朗读', (
  menuSource.includes("label={tSettings('language.title')}")
  && iconSource.includes('focusable="false"')
));

check('语言入口就地显示当前实际界面语言', (
  menuSource.includes('data-language-current')
  && menuSource.includes('i18n.resolvedLanguage')
  && menuSource.includes('LOCALE_AUTONYMS.en')
  && menuSource.includes("LOCALE_AUTONYMS['zh-CN']")
));

check('点击语言入口打开现有设置面板，避免出现第二套切换状态', (
  menuSource.includes('onOpenSettings()')
  && /onClick=\{doOpen(?:Language)?Settings\}/.test(menuSource)
  && !menuSource.includes('setLocalePreference(')
));

check('设置面板中的语言选项可定位、可读取当前状态', (
  settingsSource.includes('data-language-menu-option={option.value}')
  && settingsSource.includes('aria-pressed={language === option.value}')
));

check('三个语言选项继续调用已有的持久化切换路径', (
  settingsSource.includes('onClick={() => changeLanguage(option.value)}')
  && settingsSource.includes('void setLocalePreference(preference)')
));

console.log(failures === 0 ? '\n主菜单语言入口检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
