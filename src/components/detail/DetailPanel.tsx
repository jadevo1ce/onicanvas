import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../../store';
import { glass, hideOnErr } from './chrome';

// 详情面板统一外壳:glass 玻璃 aside + 安静浅色标题栏(实体大图标作主角·墨色名·可选徽标·✕)+ 可选提示行 + 滚动体。
// 选中物质/驱动节点的面板都套它。标题栏不再用 maroon 实条+白字,改浅玻璃+发丝下边线,让面板更安静。
// 浮动面板使用克制柔角，与底部分类方键区分层级。面板各自的 body 内容作 children 传入。
export function DetailPanel({ icon, name, badge, hint, watermark, bodyClass = 'p-2.5', onClose, children }: {
  icon?: string;
  name: string;
  badge?: ReactNode;    // 标题栏名字右侧徽标(如「N 配方」);无则省略
  hint?: ReactNode;     // 标题栏下方一行浅色说明(物质/建筑面板有,配置面板无)
  watermark?: ReactNode;
  bodyClass?: string;   // 滚动体统一使用 p-2.5；仅真正需要特殊布局的面板覆盖。
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation('detail');
  const [bodyScrolled, setBodyScrolled] = useState(false);
  const calculating = useStore((state) => state.solveStatus === 'running');

  return (
    <aside className="oni-detail-panel oni-floating-panel absolute bottom-[108px] left-3 top-16 z-20 flex w-[396px] flex-col overflow-hidden border border-border" style={glass}>
      {/* 标题区在顶部保持无边界；正文发生滚动后才用内阴影显示分隔线，不引发布局跳动。 */}
      <div className={`relative z-10 shrink-0 transition-shadow ${bodyScrolled ? 'shadow-[inset_0_-1px_0_var(--color-divider)]' : ''}`}>
        <div className="oni-detail-panel-header flex items-center gap-2.5 bg-surface-subtle px-3 py-2">
          {icon && <img src={icon} alt="" className="oni-icon h-9 w-9 shrink-0 object-contain" onError={hideOnErr} />}
          <span className="text-[15px] font-semibold text-ink">{name}</span>
          {badge}
          {calculating && <span className="ml-1 text-[10px] font-semibold text-info">{t('panel.calculating')}</span>}
          <button type="button" onClick={onClose} title={t('panel.backToBuildMenu')}
            className="oni-desktop-panel-close oni-floating-close ml-auto flex h-6 w-6 items-center justify-center text-ink-soft transition-colors hover:text-codex-maroon">✕</button>
        </div>
        {hint != null && <p className="px-3 pt-1.5 text-[10px] leading-snug text-ink-soft">{hint}</p>}
      </div>
      <div className={`oni-detail-panel-body oni-scroll relative z-10 flex-1 overflow-y-auto ${bodyClass}`}
        onScroll={(event) => {
          const nextScrolled = event.currentTarget.scrollTop > 0;
          setBodyScrolled((current) => current === nextScrolled ? current : nextScrolled);
        }}>
        <fieldset aria-busy={calculating} className="contents">
          {children}
        </fieldset>
      </div>
      {watermark != null && (
        <div className="pointer-events-none absolute bottom-3 right-3 z-0" aria-hidden>
          {watermark}
        </div>
      )}
      <button type="button" onClick={onClose} className="oni-mobile-primary-action oni-mobile-panel-action oni-mobile-only">{t('panel.done')}</button>
    </aside>
  );
}
