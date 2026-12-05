import type { ToolKind } from './store';

export type ShortcutToolKind = Exclude<ToolKind, 'connect'>;

/**
 * Gesture names are semantic tokens, not display copy. HelpDialog resolves
 * them for the active locale while real keyboard legends stay unchanged.
 */
export const SHORTCUT_GESTURE = Object.freeze({
  wheel: 'gesture:wheel',
  drag: 'gesture:drag',
} as const);

export type ShortcutEntry = Readonly<{
  id: string;
  label: string;
  detail?: string;
  combos: readonly (readonly string[])[];
}>;

export const TOOL_SHORTCUT_BY_KEY: Readonly<Record<string, ToolKind>> = {
  h: 'hand',
  v: 'box',
  p: 'priority',
  x: 'cut',
};

type HelpShortcutEvent = Readonly<Pick<KeyboardEvent,
  'key' | 'code' | 'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey'>>;

export function isHelpShortcut(event: HelpShortcutEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  return event.key === '?'
    || event.key === '？'
    || (event.shiftKey && event.code === 'Slash');
}

export const TOOL_SHORTCUT_HINT: Readonly<Record<ShortcutToolKind, string>> = {
  hand: 'H',
  box: 'V',
  priority: 'P',
  cut: 'X / Shift+D',
};

export const CANVAS_PAN_STEP = 64;

/**
 * React Flow 的 viewport x/y 是画布相对屏幕的平移量，因此视角向上/左移动时，
 * 画布内容需要向下/右平移。
 */
export function canvasPanDeltaForKey(key: string, step = CANVAS_PAN_STEP): { x: number; y: number } | null {
  switch (key.toLowerCase()) {
    case 'w': return { x: 0, y: step };
    case 'a': return { x: step, y: 0 };
    case 's': return { x: 0, y: -step };
    case 'd': return { x: -step, y: 0 };
    default: return null;
  }
}

export const TOOL_SHORTCUTS: readonly ShortcutEntry[] = [
  { id: 'hand', label: '拖手', detail: '平移画布并选择节点', combos: [['H']] },
  { id: 'box', label: '框选', detail: '拖出矩形选择多个节点', combos: [['V']] },
  { id: 'priority', label: '优先度', detail: '为边和端口设置求解顺序', combos: [['P']] },
  { id: 'cut', label: '剪刀', detail: '拆分共享的物质关系', combos: [['X'], ['Shift', 'D']] },
];

export const CANVAS_SHORTCUTS: readonly ShortcutEntry[] = [
  { id: 'pan-view', label: '移动画布视角', combos: [['W / A / S / D']] },
  { id: 'add-panel', label: '打开 / 关闭添加面板', combos: [['N']] },
  { id: 'reset-zoom', label: '重置为 100% 缩放', combos: [['F']] },
  { id: 'zoom-wheel', label: '快速缩放画布', combos: [[SHORTCUT_GESTURE.wheel], ['⌘ / Ctrl', SHORTCUT_GESTURE.wheel]] },
  { id: 'zoom-in', label: '放大画布', combos: [['+']] },
  { id: 'zoom-out', label: '缩小画布', combos: [['−']] },
  { id: 'temporary-box', label: '临时框选', detail: '无需切换工具', combos: [['Shift', SHORTCUT_GESTURE.drag]] },
  { id: 'priority-level', label: '选择优先度等级', detail: '优先度工具开启时', combos: [['1–9']] },
  { id: 'duplicate', label: '复制选中的物质节点', combos: [['B']] },
  { id: 'delete', label: '删除选中节点', combos: [['Delete'], ['Backspace']] },
  { id: 'cancel', label: '取消当前操作 / 返回拖手', combos: [['Esc']] },
];

export const DOCUMENT_SHORTCUTS: readonly ShortcutEntry[] = [
  { id: 'undo', label: '撤销', combos: [['⌘ / Ctrl', 'Z']] },
  { id: 'redo', label: '重做', combos: [['⌘ / Ctrl', 'Shift', 'Z'], ['Ctrl', 'Y']] },
  { id: 'open', label: '打开画布', combos: [['⌘ / Ctrl', 'O']] },
  { id: 'save', label: '保存到文件', combos: [['⌘ / Ctrl', 'S']] },
  { id: 'help', label: '打开帮助说明', combos: [['?']] },
];
