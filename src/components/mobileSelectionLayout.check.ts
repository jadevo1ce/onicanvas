import { readFileSync } from 'node:fs';

const autoSolveToggle = readFileSync(new URL('./AutoSolveToggle.tsx', import.meta.url), 'utf8');
const canvas = readFileSync(new URL('./Canvas.tsx', import.meta.url), 'utf8');
const categoryBar = readFileSync(new URL('./CategoryBar.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

const dangerRule = css.match(/\.oni-mobile-selection-action\.danger\s*\{([^}]*)\}/)?.[1] ?? '';

check('画布与移动选择栏复用同一个自动计算开关',
  canvas.includes('<AutoSolveToggle />')
    && categoryBar.includes('<AutoSolveToggle className="oni-mobile-selection-auto-solve" />'));
check('设置隐藏自动计算时共享开关不会占据布局空间',
  autoSolveToggle.includes('if (!showAutoSolveControl) return null;'));
check('移动选择栏按左右动作组组织',
  categoryBar.includes('oni-mobile-selection-leading-actions')
    && categoryBar.includes('oni-mobile-selection-trailing-actions'));
check('删除固定在左侧动作流首位，自动计算紧随其后',
  categoryBar.indexOf('className="oni-mobile-selection-action danger"')
    < categoryBar.indexOf('<AutoSolveToggle className="oni-mobile-selection-auto-solve" />'));
check('删除操作不再依赖固定坐标',
  !dangerRule.includes('position:') && !dangerRule.includes('left:'));
check('选中节点时由选择栏承载自动计算开关',
  css.includes('.oni-mobile-selection-active .oni-main-zoom')
    && css.includes('display: none !important;'));
check('窄屏隐藏自动计算文字但保留可访问开关',
  css.includes('@media (max-width: 399px)')
    && css.includes('.oni-mobile-selection-auto-solve > span'));

console.log(failures === 0 ? '\n移动端选择操作布局检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
