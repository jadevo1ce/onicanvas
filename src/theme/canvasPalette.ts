import type { CSSProperties } from 'react';
import type { ResolvedTheme } from './themePreference';

/**
 * SVG strokes need resolved colors because Safari and html-to-image can lose
 * CSS variable scope inside marker/foreignObject trees. Regular DOM content
 * should continue to use the semantic tokens below so export can re-scope it.
 */
export const CANVAS_THEME_PALETTES = {
  light: {
    canvas: '#fcfcfa',
    foreground: '#2b2b29',
    edge: '#b9b7af',
    edgeSelected: '#803d5f',
    danger: '#be123c',
    selectionBorder: '#9f5278',
    selectionFill: 'rgba(128, 61, 95, 0.1)',
    gameIconFilter: 'drop-shadow(0 0 1px rgba(255, 255, 255, 0.58)) drop-shadow(0 1px 1px rgba(0, 0, 0, 0.22))',
    logisticsIconFilter: 'saturate(0.55) brightness(1.04) drop-shadow(0 1px 1px rgba(0, 0, 0, 0.18))',
    priorityIconFilter: 'drop-shadow(0 0 1px #fcfcfa) drop-shadow(0 1px 1px rgba(0, 0, 0, 0.3))',
  },
  dark: {
    canvas: '#202124',
    foreground: '#f1f1ee',
    edge: '#aeb0b8',
    edgeSelected: '#dfa0c0',
    danger: '#ff9ca2',
    selectionBorder: '#dfa0c0',
    selectionFill: 'rgba(223, 160, 192, 0.14)',
    // Preserve the PNG's original colors; a fine light outline separates dark
    // sprites while the black shadow still works for bright sprites.
    gameIconFilter: 'drop-shadow(0 0 1px rgba(241, 241, 238, 0.62)) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.82))',
    logisticsIconFilter: 'saturate(0.68) brightness(1.08) drop-shadow(0 0 1px rgba(241, 241, 238, 0.54)) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.82))',
    priorityIconFilter: 'drop-shadow(0 0 1px #202124) drop-shadow(0 1px 2px rgba(0, 0, 0, 0.72))',
  },
} as const;

export type CanvasThemePalette = (typeof CANVAS_THEME_PALETTES)[ResolvedTheme];

export const canvasPaletteFor = (theme: ResolvedTheme): CanvasThemePalette =>
  CANVAS_THEME_PALETTES[theme];

export const CANVAS_COLOR_TOKENS = {
  line: 'var(--color-canvas-line)',
  selected: 'var(--color-accent)',
  danger: 'var(--color-danger)',
  dangerSurface: 'var(--color-danger-surface)',
  warning: 'var(--color-warning)',
  warningSurface: 'var(--color-warning-surface)',
} as const;

/** Theme-aware presentation for a persisted logistics channel color. */
export const canvasChannelTextColor = (channelColor: string): string =>
  `color-mix(in srgb, ${channelColor} 58%, var(--color-fg) 42%)`;

function lightenHex(color: string, amount: number): string {
  const hex = color.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (!hex) return color;
  const channels = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
  return `#${channels.map((channel) => Math.round(channel + (255 - channel) * amount).toString(16).padStart(2, '0')).join('')}`;
}

/** Keep the game priority hue, but lift dark purple/red strokes off the canvas. */
export const canvasPriorityColor = (
  theme: ResolvedTheme,
  color: string,
): string => theme === 'dark' ? lightenHex(color, 0.24) : color;

export function canvasFlowThemeStyle(theme: ResolvedTheme): CSSProperties {
  const palette = canvasPaletteFor(theme);
  return {
    '--xy-background-color': palette.canvas,
    '--xy-edge-stroke': palette.edge,
    '--xy-edge-stroke-selected': palette.edgeSelected,
    '--xy-connectionline-stroke': palette.edge,
    '--xy-selection-background-color': palette.selectionFill,
    '--xy-selection-border': `1px dotted ${palette.selectionBorder}`,
    '--xy-node-color': palette.foreground,
    '--xy-node-background-color': 'transparent',
    '--xy-node-border': 'none',
    '--xy-handle-background-color': palette.edge,
    '--xy-handle-border-color': palette.canvas,
    '--xy-edge-label-background-color': palette.canvas,
    '--xy-edge-label-color': palette.foreground,
  } as CSSProperties;
}

/**
 * PNG is deliberately a stable light document in v1. The export host receives
 * concrete values because the live document's html[data-theme] selector cannot
 * be overridden by a nested data-theme attribute alone.
 */
export const LIGHT_CANVAS_EXPORT_TOKENS: Readonly<Record<`--${string}`, string>> = {
  '--color-canvas': '#fcfcfa',
  '--color-paper': '#fcfcfa',
  '--color-surface': '#ffffff',
  '--color-surface-raised': '#ffffff',
  '--color-surface-subtle': '#f6f5f2',
  '--color-surface-hover': '#f1efeb',
  '--color-surface-glass': 'rgba(255, 255, 255, 0.55)',
  '--color-control': '#ffffff',
  '--color-fg': '#2b2b29',
  '--color-ink': '#2b2b29',
  '--color-fg-muted': '#6f6f69',
  '--color-ink-soft': '#8a8a84',
  '--color-fg-subtle': '#8a8a84',
  '--color-fg-inverse': '#fcfcfa',
  '--color-border': '#d9d7d0',
  '--color-border-strong': '#b9b7af',
  '--color-divider': '#e4e2dc',
  '--color-focus-ring': '#9f5278',
  '--color-accent': '#803d5f',
  '--color-accent-hover': '#6e2f50',
  '--color-accent-surface': '#f7eef3',
  '--color-accent-fill': '#803d5f',
  '--color-on-accent': '#ffffff',
  '--color-danger': '#be123c',
  '--color-danger-surface': '#fff1f2',
  '--color-danger-border': '#fda4af',
  '--color-warning': '#92400e',
  '--color-warning-surface': '#fffbeb',
  '--color-warning-border': '#fcd34d',
  '--color-success': '#047857',
  '--color-success-surface': '#ecfdf5',
  '--color-success-border': '#6ee7b7',
  '--color-info': '#1d4ed8',
  '--color-info-surface': '#eff6ff',
  '--color-info-border': '#93c5fd',
  '--color-canvas-grid': '#e6e4dc',
  '--color-grid': '#e6e4dc',
  '--color-canvas-line': '#b9b7af',
  '--color-line': '#b9b7af',
  '--color-overlay': 'rgba(24, 24, 27, 0.45)',
  '--color-shadow': 'rgba(43, 43, 41, 0.18)',
  '--color-codex-maroon': '#803d5f',
  '--color-codex-hot': '#e63e41',
  '--color-codex-cool': '#1f86ff',
  '--shadow-panel': 'inset 0 1px 0 rgba(255, 255, 255, 0.7), 0 16px 48px rgba(0, 0, 0, 0.18)',
  '--shadow-dialog': '0 24px 70px rgba(43, 43, 41, 0.22)',
  '--shadow-control': '0 2px 7px rgba(43, 43, 41, 0.13)',
  '--shadow-icon': '0 1px 2px rgba(43, 43, 41, 0.28)',
};
