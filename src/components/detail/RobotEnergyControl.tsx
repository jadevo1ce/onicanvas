import { useTranslation } from 'react-i18next';
import { ROBOT_BATTERIES, robotEnergyStats } from '../../data/robotEnergyModel';
import { iconUrl } from '../../data/database';
import { flowLabel } from '../../units/flowPresentation';
import { officialGameName } from '../../i18n/game';
import { formatPowerW } from '../../data/powerModel';
import type { RobotEnergyConfig } from '../../types';
import type { DriverCtx } from './driverRegistry';
import { CalculationDisclosure, DraftNumberInput, MetricRows, OneCardSettingRow } from './primitives';
import { SquareCardGrid, SquareOptionCard } from './SquareOptionCard';

export function RobotEnergyControl({ ctx }: { ctx: DriverCtx<RobotEnergyConfig> }) {
  const { t } = useTranslation('detail');
  const stats = robotEnergyStats(ctx.proc.id, ctx.cfg);
  const count = Number.isFinite(ctx.count) ? Math.max(0, ctx.count) : 0;
  const percentageLabel = t('robotEnergy.poweredFraction');
  const rounded = (value: number) => Math.round(value * 10000) / 10000;
  if (!stats.isFlydo) return (
    <section className="flex flex-col gap-2">
      <div className="text-xs font-bold text-ink">{t('robotEnergy.standardDayNight')}</div>
      <MetricRows rows={[
        { label: t('robotEnergy.estimatedAveragePower'), value: formatPowerW(stats.gridPowerW * count) },
        { label: t('robotEnergy.energy'), value: t('robotEnergy.energyValue', { energy: rounded(stats.energyKJPerCycle * count) }) },
        { label: t('robotEnergy.chargingPeak'), value: formatPowerW(stats.nameplatePowerW) },
        { label: t('robotEnergy.chargingSeconds'), value: t('robotEnergy.secondsValue', { seconds: stats.activeSecondsPerCycle }) },
      ]} />
      <p className="text-[11px] leading-relaxed text-ink-soft">{t('robotEnergy.sweepyNote')}</p>
    </section>
  );
  return (
    <section className="flex flex-col gap-2">
      {stats.isFlydo && <div className="flex flex-col gap-1.5">
        <div className="text-xs font-bold text-ink">{t('robotEnergy.battery')}</div>
        <SquareCardGrid role="group" aria-label={t('robotEnergy.battery')}>
          {ROBOT_BATTERIES.map((battery) => <SquareOptionCard key={battery.id}
            title={officialGameName(battery.materialId) ?? battery.materialId}
            iconSrc={iconUrl(battery.materialId)}
            selected={stats.config.battery === battery.id}
            detail={t(battery.emptyId ? 'robotEnergy.reusable' : 'robotEnergy.disposable')}
            onActivate={() => ctx.update({ battery: battery.id })} />)}
        </SquareCardGrid>
      </div>}
      <OneCardSettingRow label={percentageLabel} labelClassName="text-xs font-bold text-ink">
        <div className="flex items-center gap-1.5">
          <DraftNumberInput min={0} max={100} step={1} value={rounded(stats.config.utilization * 100)}
            aria-label={percentageLabel} className="min-w-0 flex-1"
            onCommit={(raw) => {
              const percentage = Number(raw);
              if (Number.isFinite(percentage)) ctx.update({ utilization: Math.min(100, Math.max(0, percentage)) / 100 });
            }} />
          <span className="shrink-0 text-[12px] text-ink-soft">%</span>
        </div>
      </OneCardSettingRow>
      <CalculationDisclosure summary={t('robotEnergy.bankSummary', { count: rounded(stats.batteriesPerCycle * count) })}>
        <MetricRows rows={[
          { label: t('robotEnergy.energy'), value: t('robotEnergy.energyValue', { energy: rounded(stats.energyKJPerCycle * count) }) },
          { label: t('robotEnergy.poweredSeconds'), value: t('robotEnergy.secondsValue', { seconds: rounded(stats.activeSecondsPerCycle) }) },
          ...stats.outputs.map((port) => ({ label: t('robotEnergy.emptyOutput'), value: flowLabel(port.materialId, port.rate * count), tone: 'positive' as const })),
        ]} />
        <p className="mt-2">{t('robotEnergy.flydoNote')}</p>
      </CalculationDisclosure>
    </section>
  );
}
