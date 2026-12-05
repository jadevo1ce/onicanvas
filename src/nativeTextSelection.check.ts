// 画布框选与浏览器原生文本选择隔离的静态回归：node --import tsx src/nativeTextSelection.check.ts
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('./App.tsx', import.meta.url), 'utf8');
const canvas = readFileSync(new URL('./components/Canvas.tsx', import.meta.url), 'utf8');
const balanceBar = readFileSync(new URL('./components/BalanceBar.tsx', import.meta.url), 'utf8');
const inspector = readFileSync(new URL('./components/detail/EdgeInspectorPanel.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8');

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('应用根节点启用原生选择隔离', /oni-app-shell/.test(app));
check('非复制区按下时清除旧选区', /onPointerDownCapture=\{onAppPointerDownCapture\}/.test(app));
check('Esc 会清除旧选区', /clearNativeTextSelection\(\);/.test(app));
check('React Flow 开始框选时清除旧选区', /onSelectionStart=\{clearNativeTextSelection\}/.test(canvas));
check('框选工具激活时顶部净流栏不拦截指针', /tool === 'box' \? 'pointer-events-none'/.test(balanceBar));
check('计算原理正文仍可复制', /<article data-copyable/.test(inspector));
check('应用界面默认禁止原生文本选择', /\.oni-app-shell \{[\s\S]*user-select: none;/.test(css));
check('显式复制区恢复文本选择', /\.oni-app-shell \[data-copyable\][\s\S]*user-select: text;/.test(css));
check('图片不触发浏览器原生拖拽', /-webkit-user-drag: none;/.test(css));

console.log(failures === 0 ? '\n原生选择隔离 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
