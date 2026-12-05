import { useTranslation } from 'react-i18next';
import { RecipeFlow, type IOPort } from './RecipeFlow';
import { formatPowerW } from '../../data/powerModel';

export type RecipeCardAction = {
  label: string;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
};

export type RecipeCardProps = {
  title: string;
  power?: number;
  powerGenerated?: number;
  powerBasis?: 'active' | 'cycle-average' | 'peak';
  active?: boolean;
  clickable?: boolean;
  entityIcon: string;
  entitySubLabel?: string;
  entitySubClass?: string;
  inputs: IOPort[];
  outputs: IOPort[];
  badge?: string;
  highlightMaterialId?: string;
  orderIndex?: number;
  actions?: RecipeCardAction[];
  onClick?: () => void;
  clickLabel?: string;
};

export function RecipeCard({
  title,
  power,
  powerGenerated,
  powerBasis,
  active = false,
  clickable = true,
  entityIcon,
  entitySubLabel,
  entitySubClass,
  inputs,
  outputs,
  badge,
  highlightMaterialId,
  orderIndex,
  actions = [],
  onClick,
  clickLabel,
}: RecipeCardProps) {
  const { t } = useTranslation('interaction');
  const orderText = orderIndex == null ? null : String(orderIndex).padStart(2, '0');
  const consumedPowerLabel = powerBasis === 'cycle-average'
    ? t('recipeCard.averageConsumption')
    : powerBasis === 'peak' ? t('recipeCard.peakConsumption') : t('recipeCard.powerConsumption');
  const generatedPowerLabel = powerBasis === 'cycle-average'
    ? t('recipeCard.averageGeneration')
    : powerBasis === 'peak' ? t('recipeCard.peakGeneration') : t('recipeCard.powerGeneration');
  const interactive = clickable && !!onClick;
  const actionCls = 'flex min-h-7 items-center px-1.5 text-[11px] font-semibold text-ink-soft/70 transition hover:text-accent focus-visible:outline-none focus-visible:underline disabled:pointer-events-none disabled:text-ink-soft/25';
  return (
    <article
      className={`group/recipe-card relative overflow-hidden border transition ${
        active
          ? 'border-border bg-accent-surface'
          : interactive
            ? 'cursor-pointer border-border bg-surface-subtle hover:border-accent/40 hover:bg-surface-hover'
            : 'border-border bg-surface-subtle'
      }`}
    >
      {interactive && (
        <button
          type="button"
          onClick={onClick}
          aria-label={clickLabel ?? t('recipeCard.select', { title })}
          className="absolute inset-0 z-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring/40"
        />
      )}
      <div className="pointer-events-none relative z-[1] flex items-center gap-1.5 px-2.5 pb-0.5 pt-1.5">
        <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
          {orderText && <span className="shrink-0 font-mono text-[10px] font-semibold text-accent/75">{orderText}</span>}
          {orderText && <span className="shrink-0 text-[10px] text-ink-soft/40">·</span>}
          <span className={`min-w-0 truncate text-[12px] font-bold ${active ? 'text-accent' : 'text-ink'}`}>{title}</span>
          {badge && (
            <>
              <span className="shrink-0 text-[10px] text-ink-soft/40">·</span>
              <span className="shrink-0 text-[11px] font-bold text-accent">{badge}</span>
            </>
          )}
          {power ? <span className="shrink-0 text-[10px] font-normal text-ink-soft">{consumedPowerLabel} {formatPowerW(power)}</span> : null}
          {powerGenerated ? <span className="shrink-0 text-[10px] font-normal text-success">{generatedPowerLabel} {formatPowerW(powerGenerated)}</span> : null}
        </div>
        {actions.length > 0 && (
          <div className="pointer-events-auto ml-auto flex shrink-0 items-center gap-0.5">
            {actions.map((action, index) => (
              <button
                key={`${action.label}-${index}`}
                type="button"
                onClick={action.onClick}
                disabled={action.disabled}
                title={action.title}
                aria-label={t('recipeCard.action', { action: action.title ?? action.label, title })}
                className={actionCls}
              >
                {action.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div
        className="pointer-events-auto relative z-[1]"
        onClick={interactive ? onClick : undefined}
      >
        <RecipeFlow
          entityIcon={entityIcon}
          entitySubLabel={entitySubLabel}
          entitySubClass={entitySubClass}
          inputs={inputs}
          outputs={outputs}
          active={active}
          highlightMaterialId={highlightMaterialId}
        />
      </div>
    </article>
  );
}
