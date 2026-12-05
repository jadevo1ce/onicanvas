// 画布明暗主题静态与 palette 回归：node --import tsx src/components/canvasThemeUi.check.ts
import { readFileSync } from 'node:fs';
import { CANVAS_THEME_PALETTES, LIGHT_CANVAS_EXPORT_TOKENS, canvasPriorityColor } from '../theme/canvasPalette';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const canvas = read('./Canvas.tsx');
const edge = read('./edges/RateEdge.tsx');
const menu = read('./CanvasMenu.tsx');
const foldPanel = read('./detail/FoldPanel.tsx');
const nodeSources = [
  read('./nodes/ProcessNode.tsx'),
  read('./nodes/MaterialNode.tsx'),
  read('./nodes/FoldNode.tsx'),
];

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

function channel(hex: string, offset: number) {
  return Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
}

function luminance(hex: string) {
  const linear = [1, 3, 5].map((offset) => {
    const value = channel(hex, offset);
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrast(foreground: string, background: string) {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

check('主画布与折叠预览都把 resolved theme 交给 React Flow',
  (canvas.match(/colorMode=\{resolvedTheme\}/g) ?? []).length === 2
  && (canvas.match(/style=\{canvasFlowThemeStyle\(resolvedTheme\)\}/g) ?? []).length === 2
  && canvas.includes("from '../theme/themePreference'"));

check('暗色边、选中线与框选线具有可辨识对比度',
  contrast(CANVAS_THEME_PALETTES.dark.edge, CANVAS_THEME_PALETTES.dark.canvas) >= 3
  && contrast(CANVAS_THEME_PALETTES.dark.edgeSelected, CANVAS_THEME_PALETTES.dark.canvas) >= 3
  && contrast(CANVAS_THEME_PALETTES.dark.selectionBorder, CANVAS_THEME_PALETTES.dark.canvas) >= 3);

check('RateEdge 的显式 SVG 颜色与 marker 统一来自主题 palette',
  edge.includes('const canvasPalette = canvasPaletteFor(resolvedTheme)')
  && edge.includes('pending ? canvasPalette.danger')
  && edge.includes('selected ? canvasPalette.edgeSelected : canvasPalette.edge')
  && edge.includes('data-oni-edge-tone=')
  && !edge.includes("selected ? '#803d5f'")
  && !edge.includes(": '#b9b7af'"));

check('暗色优先级线保留原色身份并提升低明度颜色',
  canvasPriorityColor('light', '#7c1bff') === '#7c1bff'
  && canvasPriorityColor('dark', '#7c1bff') !== '#7c1bff'
  && contrast(canvasPriorityColor('dark', '#7c1bff'), CANVAS_THEME_PALETTES.dark.canvas) >= 3);

check('节点冲突、欠定与阻塞状态使用语义色，不再绘制浅红浅黄白斑',
  nodeSources.every((source) => !/#dc2626|#d97706|rgba\(254,\s*242,\s*242|rgba\(255,\s*251,\s*235/.test(source))
  && nodeSources.every((source) => source.includes('canvasColor'))
  && nodeSources[0].includes('canvasColor.dangerSurface')
  && nodeSources[1].includes('canvasColor.warningSurface'));

check('游戏 PNG 保留原色并使用统一温和阴影，未使用反相滤镜',
  nodeSources.every((source) => !/invert\(/.test(source))
  && nodeSources.every((source) => source.includes('oni-mat-icon'))
  && edge.includes('oni-mat-icon h-7 w-7')
  && !Object.values(CANVAS_THEME_PALETTES).some((palette) => palette.gameIconFilter.includes('invert(')));

check('折叠详情与菜单已移除浅色专属白底、黑边 utility',
  !/bg-white|border-black|bg-black/.test(foldPanel)
  && !/bg-white|border-black|bg-black/.test(menu)
  && foldPanel.includes('fill="var(--color-surface-raised)"')
  && menu.includes('bg-surface-glass'));

check('PNG 离屏宿主明确强制浅色主题和完整浅色 token',
  menu.includes("stage.dataset.theme = 'light'")
  && menu.includes("host.dataset.theme = 'light'")
  && menu.includes("host.style.colorScheme = 'light'")
  && menu.includes('Object.entries(LIGHT_CANVAS_EXPORT_TOKENS)')
  && LIGHT_CANVAS_EXPORT_TOKENS['--color-paper'] === CANVAS_THEME_PALETTES.light.canvas
  && LIGHT_CANVAS_EXPORT_TOKENS['--color-fg'] !== LIGHT_CANVAS_EXPORT_TOKENS['--color-paper']);

check('PNG 边与游戏图标不复用暗色页面的已计算颜色',
  menu.includes("tone === 'priority'")
  && menu.includes("tone === 'selected'")
  && menu.includes('image.dataset.oniExportFilter')
  && menu.includes("image.classList.contains('oni-mat-icon') ? CANVAS_THEME_PALETTES.light.gameIconFilter"));

console.log(failures === 0 ? '\n画布主题检查全部通过 ✅' : `\n画布主题检查 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
