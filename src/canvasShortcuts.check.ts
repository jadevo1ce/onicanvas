import { CANVAS_SHORTCUTS, SHORTCUT_GESTURE, canvasPanDeltaForKey, isHelpShortcut } from './canvasShortcuts';

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

const event = (overrides: Partial<Parameters<typeof isHelpShortcut>[0]> = {}) => ({
  key: '',
  code: '',
  shiftKey: false,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  ...overrides,
});

check('标准问号字符打开帮助', isHelpShortcut(event({ key: '?', code: 'Slash', shiftKey: true })));
check('中文全角问号打开帮助', isHelpShortcut(event({ key: '？' })));
check('输入法 Process 键仍按实体 Shift+Slash 识别', isHelpShortcut(event({ key: 'Process', code: 'Slash', shiftKey: true })));
check('未按 Shift 的斜杠不会误开帮助', !isHelpShortcut(event({ key: '/', code: 'Slash' })));
check('系统组合键不会误开帮助', !isHelpShortcut(event({ key: '?', code: 'Slash', shiftKey: true, metaKey: true })));
check('WASD 分别向上、左、下、右移动视角',
  canvasPanDeltaForKey('w')?.y === 64
  && canvasPanDeltaForKey('a')?.x === 64
  && canvasPanDeltaForKey('s')?.y === -64
  && canvasPanDeltaForKey('d')?.x === -64);
check('帮助说明包含 WASD 移动视角', CANVAS_SHORTCUTS.some((shortcut) => (
  shortcut.id === 'pan-view'
  && shortcut.combos.some((combo) => combo.includes('W / A / S / D'))
)));
check('添加面板改用 N，且不再占用 A', CANVAS_SHORTCUTS.some((shortcut) => (
  shortcut.id === 'add-panel'
  && shortcut.combos.some((combo) => combo.length === 1 && combo[0] === 'N')
  && shortcut.combos.every((combo) => !combo.includes('A'))
)));
check('F 快捷键说明与 100% 重置行为一致', CANVAS_SHORTCUTS.some((shortcut) => (
  shortcut.id === 'reset-zoom'
  && shortcut.label === '重置为 100% 缩放'
  && shortcut.combos.some((combo) => combo.length === 1 && combo[0] === 'F')
)));
check('帮助说明包含直接滚轮缩放，并保留 Cmd/Ctrl + 滚轮', CANVAS_SHORTCUTS.some((shortcut) => (
  shortcut.id === 'zoom-wheel'
  && shortcut.combos.some((combo) => combo.length === 1 && combo[0] === SHORTCUT_GESTURE.wheel)
  && shortcut.combos.some((combo) => combo.includes('⌘ / Ctrl') && combo.includes(SHORTCUT_GESTURE.wheel))
)));
check('帮助说明以稳定手势 token 表达 Shift + 拖动临时框选', CANVAS_SHORTCUTS.some((shortcut) => (
  shortcut.id === 'temporary-box'
  && shortcut.combos.some((combo) => combo.includes('Shift') && combo.includes(SHORTCUT_GESTURE.drag))
)));

console.log(failures === 0 ? '\n帮助快捷键兼容性 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
