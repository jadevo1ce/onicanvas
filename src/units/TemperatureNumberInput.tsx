import { DraftNumberInput, type DraftNumberInputProps } from '../components/detail/primitives';
import { temperatureDeltaFromC, temperatureInputValue, temperatureInputCommit, temperatureSymbol } from './temperature';
import { useUnitPreferences } from './useUnitPreferences';

/** Receives and commits Celsius while the native number field uses the selected unit. */
export function TemperatureNumberInput({ value, min, max, step, onCommit, ...props }: DraftNumberInputProps) {
  const { temperature } = useUnitPreferences();
  const show = (valueC: number) => Number(temperatureInputValue(valueC, temperature));
  return <>
    <DraftNumberInput {...props} key={temperature} value={temperatureInputValue(value, temperature)}
      min={min == null ? undefined : show(min)} max={max == null ? undefined : show(max)}
      step={step == null ? undefined : temperatureDeltaFromC(step, temperature)}
      onCommit={raw => onCommit(temperatureInputCommit(raw, value, temperature))} />
    <span className="shrink-0 text-[12px] text-ink-soft">{temperatureSymbol(temperature)}</span>
  </>;
}
