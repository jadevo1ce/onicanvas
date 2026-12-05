export const NATIVE_TEXT_SELECTION_SELECTOR = 'input, textarea, [contenteditable="true"], [data-copyable]';

/** 清掉浏览器原生蓝色文本选区；不影响 React Flow 自己的节点选中状态。 */
export function clearNativeTextSelection(): void {
  window.getSelection()?.removeAllRanges();
}

/** 输入/编辑区与显式标记的说明文档仍允许用户选择、复制文字。 */
export function preservesNativeTextSelection(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(NATIVE_TEXT_SELECTION_SELECTOR) !== null;
}
