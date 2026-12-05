import { readFileSync } from 'node:fs';
import { expandStaticTranslations } from '../i18n/staticSourceCheck';

const canvas = expandStaticTranslations(
  expandStaticTranslations(
    readFileSync(new URL('./Canvas.tsx', import.meta.url), 'utf8'),
    'canvas',
    ['t'],
  ),
  'interaction',
  ['t'],
);
const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');

let failures = 0;
const check = (name: string, ok: boolean) => {
  if (ok) console.log(`✅ ${name}`);
  else { failures += 1; console.error(`❌ ${name}`); }
};

check('画中画整体下移并避开页面顶部反馈入口',
  (canvas.match(/top-\[112px\]/g) ?? []).length === 2
    && !canvas.includes('top-16 z-30'));
check('放大与折叠模式使用同一右侧基线',
  (canvas.match(/right-3 top-\[112px\]/g) ?? []).length === 2
    && !canvas.includes('right-[72px]'));
check('画中画不再渲染占满宽度的独立顶栏',
  !canvas.includes('border-b border-black/10 bg-white/75')
    && canvas.includes('oni-fold-preview-canvas relative'));
check('名称、返回、缩放和关闭保留为画布悬浮操作',
  canvas.includes('oni-fold-preview-title nodrag nopan')
    && canvas.includes('oni-fold-preview-actions nodrag nopan')
    && canvas.includes('aria-label="返回上一级折叠图"')
    && canvas.includes("aria-label={expanded ? '缩小画中画' : '放大画中画'}")
    && canvas.includes('aria-label="关闭画中画"'));
check('悬浮操作具备清晰焦点反馈且移动端尊重安全区',
  css.includes('.oni-fold-preview-control:focus-visible')
    && css.includes('top: calc(8px + env(safe-area-inset-top, 0px))')
    && css.includes('.oni-fold-preview-expand'));
check('画中画缩放条固定在自身右下角',
  css.includes('.oni-fold-preview .oni-zoom')
    && css.includes('bottom: 12px'));

if (failures > 0) process.exit(1);
console.log('画中画无顶栏布局检查全部通过 ✅');
