import { TemperatureNumberInput } from '../../units/TemperatureNumberInput';
import { useTranslation } from 'react-i18next';
import { dataMinerPorts, DATA_MINER_MIN_TEMPERATURE_C } from '../../data/dataMinerModel';
import { flowLabel } from '../../units/flowPresentation';
import type { DataMinerNodeConfig } from '../../types';
import type { DriverCtx } from './driverRegistry';
import { CalculationDisclosure, DraftNumberInput, MetricRows, OneCardSettingRow } from './primitives';

export function DataMinerControl({ ctx }: { ctx: DriverCtx<DataMinerNodeConfig> }) {
  const { t } = useTranslation('detail');
  const { inputs, outputs, meta } = dataMinerPorts(ctx.cfg);
  const rounded = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
  return (
    <section className="flex flex-col gap-2">
      <OneCardSettingRow label={t('dataMiner.temperature')} labelClassName="text-xs font-bold text-ink">
        <div className="flex items-center gap-1.5">
          <TemperatureNumberInput value={meta.config.temperatureC} min={DATA_MINER_MIN_TEMPERATURE_C} step={0.1}
            aria-label={t('dataMiner.temperature')} className="min-w-0 flex-1"
            onCommit={(raw) => {
              const temperatureC = Number(raw);
              if (Number.isFinite(temperatureC)) ctx.update({ temperatureC });
            }} />
        </div>
      </OneCardSettingRow>
      <CalculationDisclosure summary={t('dataMiner.summary', {
        rate: flowLabel(outputs[0].materialId, outputs[0].rate), efficiency: rounded(meta.efficiency, 3),
      })}>
        <MetricRows rows={[
          { label: t('dataMiner.batchTime'), value: t('dataMiner.seconds', { seconds: rounded(meta.secondsPerBank) }) },
          { label: t('dataMiner.plastic'), value: flowLabel(inputs[0].materialId, inputs[0].rate) },
          { label: t('dataMiner.activePower'), value: '1000 W' },
        ]} />
      </CalculationDisclosure>
    </section>
  );
}
