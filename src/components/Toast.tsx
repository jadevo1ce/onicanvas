import { useEffect } from 'react';
import { useStore } from '../store';

// 所有瞬时提示统一由 CanvasHint 以纯文字显示；此组件只负责 3 秒后清除状态。
export function Toast() {
  const notice = useStore((s) => s.notice);
  const setNotice = useStore((s) => s.setNotice);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(t);
  }, [notice, setNotice]);
  return null;
}
