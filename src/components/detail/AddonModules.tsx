import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { hideOnErr } from './chrome';
import { SquareCardGrid, SquareOptionCard } from './SquareOptionCard';
import { DisabledSettings } from './primitives';

export type AddonModuleDescriptor = {
  id: string;
  label: string;
  icon: string;
  configured: boolean;
  disabled?: boolean;
  disabledReason?: string;
  summary: ReactNode;
  editor: ReactNode;
  onEnable: () => void;
  onDisable: () => void;
};

/**
 * 节点扩展配置的行内展开菜单。
 *
 * 已启用与未启用入口分组显示；点击卡片只展开，不改变业务状态。模块状态由配置
 * 面板右上角的开关控制，配置面板始终插在该卡片所在行的下方。
 */
export function AddonModules({ modules, title }: {
  modules: AddonModuleDescriptor[];
  title?: string;
}) {
  const { t } = useTranslation('detail');
  const shownTitle = title ?? t('addon.title');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const cardButtonRefs = useRef(new Map<string, HTMLButtonElement>());

  const toggleExpanded = (id: string) => {
    setExpandedId((current) => current === id ? null : id);
  };
  const enabled = modules.filter((module) => module.configured);
  const disabled = modules.filter((module) => !module.configured);
  const rowsOf = (items: AddonModuleDescriptor[]) => Array.from(
    { length: Math.ceil(items.length / 3) },
    (_, index) => items.slice(index * 3, index * 3 + 3),
  );
  const restoreCardFocus = (id: string) => {
    // 开关会让卡片在“已启用/未启用”自然分区间移动；等待新位置提交后恢复焦点。
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const card = cardButtonRefs.current.get(id);
      card?.focus({ preventScroll: true });
      card?.scrollIntoView({ block: 'nearest' });
    }));
  };

  const renderEditor = (module: AddonModuleDescriptor) => (
    <div className="px-1 py-2" data-addon-editor={module.id}>
      <div className="mb-2.5 flex items-center gap-2">
        <img src={module.icon} alt="" className="oni-icon h-8 w-8 shrink-0 object-contain" onError={hideOnErr} />
        <div className={`min-w-0 flex-1 text-[13px] font-bold ${module.configured ? 'text-accent' : 'text-ink-soft'}`}>
          {module.label}
        </div>
        <button type="button" onClick={() => setExpandedId(null)}
          className="flex h-7 w-7 items-center justify-center text-ink-soft transition hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/30"
          aria-label={t('addon.collapseConfig', { label: module.label })}>
          <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" aria-hidden="true">
            <path d="m3.5 10 4.5-4.5 4.5 4.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" role="switch" aria-checked={module.configured}
          disabled={module.disabled}
          aria-label={t('addon.toggleAria', { action: t(module.configured ? 'addon.disable' : 'addon.enable'), label: module.label })}
          title={module.disabled ? module.disabledReason : t(module.configured ? 'addon.disable' : 'addon.enable')}
          data-addon-switch={module.id}
          onClick={() => {
            if (module.configured) module.onDisable();
            else module.onEnable();
            restoreCardFocus(module.id);
          }}
          className={`relative h-6 w-10 shrink-0 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/30 disabled:cursor-not-allowed disabled:opacity-40 ${module.configured ? 'border-accent-fill bg-accent-fill' : 'border-border bg-surface-subtle'}`}>
          <span aria-hidden="true"
            className={`absolute left-[3px] top-[3px] h-4 w-4 rounded-full bg-on-accent shadow-[var(--shadow-icon)] transition-transform ${module.configured ? 'translate-x-4' : 'translate-x-0'}`} />
        </button>
      </div>
      <DisabledSettings disabled={!module.configured || module.disabled === true} ariaLabel={t('addon.configAria', { label: module.label })}
        className="flex flex-col gap-2.5">
        {module.editor}
      </DisabledSettings>
    </div>
  );

  const renderGroup = (label: 'enabled' | 'disabled', items: AddonModuleDescriptor[]) => (
    <section className="flex flex-col gap-2" data-addon-group={label} aria-label={t(label === 'enabled' ? 'addon.enabledGroup' : 'addon.disabledGroup')}>
      {rowsOf(items).map((row) => {
          const expanded = row.find((module) => module.id === expandedId);
          return (
            <div key={row[0]?.id} className="flex flex-col gap-2">
              <SquareCardGrid className="grid grid-cols-3 gap-2">
                {row.map((module) => (
                  <div key={module.id} data-addon-card={module.id}>
                    {/* SquareOptionCard 内部主按钮等价于 onClick={() => toggleExpanded(module.id)}。 */}
                    <SquareOptionCard
                      iconSrc={module.icon}
                      title={module.label}
                      detail={module.configured && (
                      <span className="oni-addon-module-status line-clamp-2 w-full text-[9px] leading-tight text-ink-soft">
                        {module.summary}
                      </span>
                      )}
                      expanded={expandedId === module.id}
                      muted={!module.configured}
                      onActivate={() => toggleExpanded(module.id)}
                      actionLabel={t('addon.cardAction', {
                        label: module.label,
                        status: t(module.configured ? 'addon.enabled' : 'addon.disabled'),
                        action: t(expandedId === module.id ? 'addon.collapse' : 'addon.expand'),
                      })}
                      buttonRef={(element) => {
                        if (element) cardButtonRefs.current.set(module.id, element);
                        else cardButtonRefs.current.delete(module.id);
                      }}
                      iconClassName="h-10 w-10"
                      titleClassName={module.configured ? 'text-accent' : 'text-ink-soft'}
                      className={`oni-plan-tile oni-addon-module-tile aspect-square ${module.configured ? '' : 'is-unconfigured'} ${expandedId === module.id ? 'is-expanded' : ''}`}
                    />
                  </div>
                ))}
              </SquareCardGrid>
              {expanded && renderEditor(expanded)}
            </div>
          );
        })}
    </section>
  );

  return (
    <section className="py-0.5" data-addon-modules>
      <div className="mb-2.5 text-xs font-bold text-ink">{shownTitle}</div>
      <div className="flex flex-col">
        {enabled.length > 0 && renderGroup('enabled', enabled)}
        {enabled.length > 0 && disabled.length > 0 && (
          <div className="h-4" data-addon-separator aria-hidden="true" />
        )}
        {disabled.length > 0 && renderGroup('disabled', disabled)}
      </div>
    </section>
  );
}
