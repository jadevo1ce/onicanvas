import { readFileSync } from 'node:fs';

const settingsSource = readFileSync(new URL('../components/SettingsDialog.tsx', import.meta.url), 'utf8');
const menuSource = readFileSync(new URL('../components/CanvasMenu.tsx', import.meta.url), 'utf8');
const mainSource = readFileSync(new URL('../main.tsx', import.meta.url), 'utf8');
const htmlSource = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const en = JSON.parse(readFileSync(new URL('../i18n/locales/en/settings.json', import.meta.url), 'utf8')) as {
  theme?: Record<string, string>;
};
const zhCN = JSON.parse(readFileSync(new URL('../i18n/locales/zh-CN/settings.json', import.meta.url), 'utf8')) as {
  theme?: Record<string, string>;
};

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('主题设置位于语言设置之前并提供三种偏好', (
  settingsSource.indexOf('settings-theme-title') < settingsSource.indexOf("t('language.title')")
  && settingsSource.includes("{ value: 'system', labelKey: 'theme.system' }")
  && settingsSource.includes("{ value: 'light', labelKey: 'theme.light' }")
  && settingsSource.includes("{ value: 'dark', labelKey: 'theme.dark' }")
));
check('主题控件使用原生单选语义与共享名称，支持键盘操作', (
  settingsSource.includes('role="radiogroup"')
  && settingsSource.includes('aria-labelledby="settings-theme-title"')
  && settingsSource.includes('type="radio"')
  && settingsSource.includes('name="oni-theme-preference"')
  && settingsSource.includes('checked={selected}')
));
check('主题选项复用运行时 API 且图标继承当前文字颜色', (
  settingsSource.includes('useThemePreference,')
  && settingsSource.includes('onChange={() => setThemePreference(option.value)}')
  && settingsSource.includes('stroke="currentColor"')
  && settingsSource.includes('aria-hidden')
));
check('设置窗口与主题、语言选项统一使用明暗主题语义色', (
  settingsSource.includes('border border-border bg-surface')
  && settingsSource.includes('border-b border-divider')
  && settingsSource.includes('border-accent/45 bg-accent-surface text-accent')
  && settingsSource.includes('border-border bg-control text-fg-muted')
  && settingsSource.includes('ring-focus-ring')
  && !settingsSource.includes('border-cyan-')
  && !settingsSource.includes('bg-white/')
  && !settingsSource.includes('border-black/')
));
check('中英资源都覆盖主题标题、说明与三个选项', (
  [en.theme, zhCN.theme].every((theme) => (
    !!theme?.title
    && !!theme.description
    && !!theme.system
    && !!theme.light
    && !!theme.dark
  ))
));
check('主菜单像语言入口一样显示当前主题并打开现有设置面板', (
  menuSource.includes('data-theme-menu-trigger')
  && menuSource.includes('data-theme-current')
  && menuSource.includes('useThemePreference')
  && menuSource.includes("label={tSettings('theme.title')}")
  && menuSource.includes('themeCurrent={currentTheme}')
  && menuSource.includes('icon={<ThemeMenuIcon preference={themePreference} />}')
  && menuSource.includes('onClick={doOpenSettings}')
  && !menuSource.includes('setThemePreference(')
));
check('首帧脚本在应用入口前同步主题、color-scheme 与 theme-color', (
  htmlSource.includes("const storageKey = 'oni-canvas-theme'")
  && htmlSource.includes("window.matchMedia('(prefers-color-scheme: dark)')")
  && htmlSource.includes("root.setAttribute('data-theme', theme)")
  && htmlSource.includes('root.style.colorScheme = theme')
  && htmlSource.includes('meta[name="theme-color"]')
  && htmlSource.indexOf("const storageKey = 'oni-canvas-theme'") < htmlSource.indexOf('src="/src/main.tsx"')
));
const externalFontStylesheets = (htmlSource.match(/<link\b[^>]*>/gi) ?? [])
  .filter((tag) => tag.includes('fonts.googleapis.com') && tag.includes('rel="stylesheet"'));
check('首屏不等待外部字体样式，加载成功后启用字体', externalFontStylesheets.every((tag) =>
  tag.includes('media="print"') && tag.includes("this.media='all'")));
check('React 渲染前初始化长期运行的主题同步', (
  mainSource.includes("import { initializeTheme } from './theme'")
  && mainSource.indexOf('initializeTheme();') < mainSource.indexOf('createRoot(')
));

console.log(failures === 0 ? '\n主题设置 UI 检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
