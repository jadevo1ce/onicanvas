// 边优先级 1-9 → 颜色 = **直接采样自游戏数字图标**(public/oni-icons/ui/priority/*.png 的鲜艳核心色),
// 这样边线颜色与边上/光标的游戏数字图标**完全一致**(1 最低=冷青 → 5 默认=中灰 → 9 最高=热红)。
const PRIORITY_COLORS = [
  '#717171', // 0 占位(=灰)
  '#69f7ff', // 1 青(最低)
  '#2bc9fc', // 2 青蓝
  '#1f83ff', // 3 蓝
  '#7c1bff', // 4 紫
  '#717171', // 5 灰(默认/中性)
  '#c960ff', // 6 品红紫
  '#fe686a', // 7 珊瑚
  '#fe3e30', // 8 橙红
  '#fb0200', // 9 红(最高)
];

export const priorityColor = (p: number): string => PRIORITY_COLORS[p] ?? '#717171';
export const DEFAULT_PRIORITY = 5;
