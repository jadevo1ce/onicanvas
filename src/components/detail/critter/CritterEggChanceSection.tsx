import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { critters, nameOf } from '../../../data/database';
import { defaultCritterEggChances, resolveCritterEggChances, supportsCritterEggChances } from '../../../data/critterEggChances';
import type { CritterConfig } from '../../../types';
import type { DriverCtx } from '../driverRegistry';
import { Callout, NumberField, OneCardSettingRow, Seg, TwoCardSettingRow } from '../primitives';

const percent = (weight: number): string => String(Number((weight * 100).toFixed(6)));

export function CritterMorphSettings({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const { t } = useTranslation('drivers');
  const enabled = ctx.cfg.considerMorphs === true;
  return (
    <section className="flex flex-col gap-2" aria-label={t('text.t065')} data-critter-morph-settings>
      <TwoCardSettingRow label={t('text.t065')}>
        <Seg value={enabled} ariaLabel={t('text.t065')} onChange={(considerMorphs) => ctx.update({ considerMorphs })}
          options={[{ v: false, label: t('text.t445') }, { v: true, label: t('text.t446') }]} />
      </TwoCardSettingRow>
      {enabled && ctx.cfg.tame && supportsCritterEggChances(ctx.entityId) && (
        <div className="ml-3 border-l-2 border-divider py-1 pl-3" data-critter-morph-options>
          <CritterEggChanceSection ctx={ctx} />
        </div>
      )}
    </section>
  );
}

export function CritterEggChanceSection({ ctx }: { ctx: DriverCtx<CritterConfig> }) {
  const { t } = useTranslation('detail');
  const inputId = useId();
  const selfEgg = critters.find((critter) => critter.id === ctx.entityId)!.eggId;
  const defaults = defaultCritterEggChances(ctx.entityId, ctx.cfg);
  const current = resolveCritterEggChances(ctx.entityId, ctx.cfg);
  const variants = current.filter((row) => row.egg !== selfEgg);
  const signature = JSON.stringify(variants);
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(variants.map((row) => [row.egg, percent(row.weight)])));
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setDraft(Object.fromEntries(variants.map((row) => [row.egg, percent(row.weight)])));
  }, [signature]); // Probability changes, including graph-derived defaults, refresh inactive inputs.
  const parsed = variants.map((row) => draft[row.egg]?.trim() ? Number(draft[row.egg]) : NaN);
  const inRange = parsed.every((value) => Number.isFinite(value) && value >= 0 && value <= 100);
  const total = parsed.reduce((sum, value) => sum + value, 0);
  const valid = inRange && total <= 100 + 1e-8;
  const defaultOf = (egg: string) => defaults.find((row) => row.egg === egg)?.weight ?? 0;
  const changed = Object.keys(ctx.cfg.eggChanceOverrides ?? {}).length > 0
    || variants.some((row, index) => !Number.isFinite(parsed[index]) || Math.abs(parsed[index] / 100 - defaultOf(row.egg)) > 1e-10);
  const reset = () => {
    editing.current = false;
    setDraft(Object.fromEntries(variants.map((row) => [row.egg, percent(defaultOf(row.egg))])));
    ctx.update({ eggChanceOverrides: {} });
  };
  const commit = () => {
    editing.current = false;
    if (!valid) return;
    const overrides: Record<string, number> = {};
    variants.forEach((row, index) => {
      const value = parsed[index] / 100;
      if (Math.abs(value - defaultOf(row.egg)) > 1e-10) overrides[row.egg] = value;
    });
    ctx.update({ eggChanceOverrides: overrides });
  };
  const selfNet = ctx.ports.meta?.netEggsPerCycle ?? 0;
  return (
    <section className="flex flex-col gap-2" data-critter-egg-chances>
      <div className="flex min-h-8 items-center justify-between gap-2">
        <span className="text-xs font-bold text-ink">{t('critterEggChances.title')}</span>
        <button type="button" onClick={reset} disabled={!changed} aria-hidden={!changed}
          className={`min-h-8 border-0 bg-transparent px-1 text-xs text-accent underline-offset-2 hover:underline ${changed ? '' : 'invisible'}`}>
          {t('critterEggChances.reset')}
        </button>
      </div>
      {variants.map((row) => (
        <div key={row.egg}>
          <OneCardSettingRow label={nameOf(row.egg)}>
            <div className="flex min-w-0 items-center gap-1.5">
              <NumberField id={`${inputId}-${row.egg}`} value={draft[row.egg] ?? ''} min={0} max={100} step="any"
                aria-label={t('critterEggChances.percentLabel', { egg: nameOf(row.egg) })} aria-invalid={!valid}
                className="w-full min-w-0" inputMode="decimal"
                onFocus={() => { editing.current = true; }}
                onChange={(event) => { const value = event.currentTarget.value; setDraft((previous) => ({ ...previous, [row.egg]: value })); }}
                onBlur={commit} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
              <span className="text-xs text-ink-soft">%</span>
            </div>
          </OneCardSettingRow>
          <div className="mt-1 text-right text-[11px] text-ink-soft">{t('critterEggChances.default', { value: percent(defaultOf(row.egg)) })}</div>
        </div>
      ))}
      <OneCardSettingRow label={nameOf(selfEgg)}>
        <span className="block text-right text-xs tabular-nums text-ink">{valid ? `${percent(Math.max(0, 1 - total / 100))}%` : '—'}</span>
      </OneCardSettingRow>
      <p className="text-[11px] leading-relaxed text-ink-soft">{t('critterEggChances.remainder')}</p>
      {!valid && <p role="alert" className="text-xs text-danger">{t(inRange ? 'critterEggChances.invalidTotal' : 'critterEggChances.invalidValue')}</p>}
      {ctx.cfg.sweetleTendingGrubfruit && <p className="text-[11px] leading-relaxed text-ink-soft">{t('critterEggChances.sweetleEstimate')}</p>}
      {selfNet < -1e-9 && <Callout tone="warn">{t('critterEggChances.needsReplacement')}</Callout>}
    </section>
  );
}
