import type { SyntheticEvent } from 'react';

// 详情面板共用样式:玻璃拟态外壳 + maroon 标题栏 + 标题阴影 + 图标加载失败兜底。
// 原先在 5 个面板(Material/Process/Critter/Plant/Duplicant)各复制一份,P0 收口到这里(单一来源)。
export const glass = {
  background: 'var(--color-surface-glass)',
  borderColor: 'var(--color-border)',
  color: 'var(--color-fg)',
  backdropFilter: 'blur(18px) saturate(1.15)',
  WebkitBackdropFilter: 'blur(18px) saturate(1.15)',
  boxShadow: 'var(--shadow-panel)',
} as const;

export const maroonHeader = {
  background: 'var(--accent-header)',
  color: 'var(--color-on-accent)',
  boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--color-on-accent) 18%, transparent), var(--shadow-icon)',
} as const;

export const titleShadow = { textShadow: 'var(--shadow-icon)' } as const;

export const hideOnErr = (e: SyntheticEvent<HTMLImageElement>) => (e.currentTarget.style.visibility = 'hidden');
