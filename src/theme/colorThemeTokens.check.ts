import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const persistenceGate = readFileSync(new URL('../components/PersistenceGate.tsx', import.meta.url), 'utf8');
const errorBoundary = readFileSync(new URL('../components/AppErrorBoundary.tsx', import.meta.url), 'utf8');
const chrome = readFileSync(new URL('../components/detail/chrome.ts', import.meta.url), 'utf8');
const database = readFileSync(new URL('../components/database/Database.tsx', import.meta.url), 'utf8');
const balanceBar = readFileSync(new URL('../components/BalanceBar.tsx', import.meta.url), 'utf8');

const themeBlock = (theme: 'light' | 'dark') => (
  css.match(new RegExp(`html\\[data-theme='${theme}'\\]\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1] ?? ''
);
const light = themeBlock('light');
const dark = themeBlock('dark');
const themeRegistration = css.slice(css.indexOf('@theme'), css.indexOf(':root'));

const colorTokens = [
  'canvas',
  'paper',
  'surface',
  'surface-raised',
  'surface-subtle',
  'surface-hover',
  'surface-glass',
  'control',
  'fg',
  'ink',
  'fg-muted',
  'ink-soft',
  'fg-subtle',
  'fg-inverse',
  'border',
  'border-strong',
  'divider',
  'focus-ring',
  'accent',
  'accent-hover',
  'accent-surface',
  'accent-fill',
  'on-accent',
  'switch-on',
  'switch-on-border',
  'switch-thumb',
  'danger',
  'danger-surface',
  'danger-border',
  'warning',
  'warning-surface',
  'warning-border',
  'success',
  'success-surface',
  'success-border',
  'info',
  'info-surface',
  'info-border',
  'canvas-grid',
  'grid',
  'canvas-line',
  'line',
  'overlay',
  'shadow',
] as const;
const shadowTokens = ['panel', 'dialog', 'control', 'icon'] as const;

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};
const defines = (source: string, name: string) => source.includes(`--color-${name}:`);

check('浅色与深色选择器都有完整语义色', (
  light.length > 0
  && dark.length > 0
  && colorTokens.every((token) => defines(light, token) && defines(dark, token))
));
check('语义色已注册为 Tailwind 工具类', (
  colorTokens.every((token) => defines(themeRegistration, token))
));
check('面板、对话框、控件和图标阴影均按主题定义', (
  shadowTokens.every((token) => (
    light.includes(`--shadow-${token}:`)
    && dark.includes(`--shadow-${token}:`)
  ))
));
check('开关开启态使用独立主题语义色且深色值更明亮', (
  dark.includes('--color-switch-on: #bc6f98')
  && dark.includes('--color-switch-on-border: #e0a1c2')
  && dark.includes('--color-switch-thumb: #fff8fb')
  && css.includes('fill: var(--color-switch-on)')
  && css.includes('background: var(--color-switch-on)')
  && css.includes('color: var(--color-accent)')
  && !css.includes('.oni-auto-solve-text.is-on .oni-auto-solve-track {\n  fill: var(--color-codex-maroon)')
));
check('移动端当前工具与主操作不再回退到浅色主题固定酒红', (
  css.includes('.oni-mobile-selection-action.primary {\n    color: var(--color-accent)')
  && css.includes('.oni-mobile-selection-auto-solve.is-on {\n    color: var(--color-accent)')
  && css.includes('.oni-mobile-tool-button.on > span {\n    color: var(--color-accent)')
  && !/color:\s*var\(--color-codex-maroon(?:-dark)?\)/.test(css)
));
check('画布旧 token 保持语义别名', (
  [light, dark].every((block) => (
    block.includes('--color-paper: var(--color-canvas)')
    && block.includes('--color-ink: var(--color-fg)')
    && block.includes('--color-grid: var(--color-canvas-grid)')
    && block.includes('--color-line: var(--color-canvas-line)')
  ))
));
check('深色画布使用非纯黑深灰且与浅色值不同', (
  dark.includes('--color-canvas: #202124')
  && light.includes('--color-canvas: #fcfcfa')
  && !/--color-canvas:\s*(?:#0{3,8}|black)\s*;/i.test(dark)
));
check('没有全局重定义 Tailwind white / black', (
  !/--color-(?:white|black)\s*:/.test(css)
));
check('旧 white / black-alpha 兼容仅作用于深色应用外壳', (
  css.includes("html[data-theme='dark'] .oni-app-shell :where(")
  && css.includes("[class~='bg-white']")
  && css.includes("[class~='bg-black/10']")
));
check('应用根外壳使用 canvas / fg 语义色', (
  app.includes('oni-app-shell relative h-screen w-screen overflow-hidden bg-canvas text-fg')
  && !app.includes('oni-app-shell relative h-screen w-screen overflow-hidden bg-white')
));
check('恢复页和错误边界共用语义系统外壳', (
  [persistenceGate, errorBoundary].every((source) => (
    source.includes('oni-system-page')
    && source.includes('oni-system-card')
    && source.includes('oni-system-button')
    && !source.includes('bg-[#fcfcfa]')
    && !source.includes('bg-white')
  ))
));
check('共享玻璃 chrome 没有硬编码白底和阴影', (
  chrome.includes("background: 'var(--color-surface-glass)'")
  && chrome.includes("borderColor: 'var(--color-border)'")
  && chrome.includes("boxShadow: 'var(--shadow-panel)'")
  && !chrome.includes("background: 'rgba(255")
));
check('数据库与统计弹窗已移除浅色专用外壳', (
  database.includes('bg-surface text-fg')
  && balanceBar.includes('oni-system-card oni-floating-window')
  && !/(?:bg-white|border-black|text-slate|border-slate)/.test(database)
  && !/(?:bg-white|border-black)/.test(balanceBar)
));

console.log(failures === 0 ? '\n颜色主题 token 检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
