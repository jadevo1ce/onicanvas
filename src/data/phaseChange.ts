export const PHASE_CHANGE_HYSTERESIS_C = 3;
export const PHASE_CHANGE_EPSILON_C = 1e-9;

export type PhaseChangeDirection = 'low' | 'high';

export type PhaseChangeMaterial = {
  lowTemp?: number | null;
  lowTempTransitionTarget?: string | null;
  highTemp?: number | null;
  highTempTransitionTarget?: string | null;
};

/**
 * ONI keeps an element stable for another 3 K past its data-table phase point.
 * The delta is identical in Kelvin and Celsius, so this helper is unit-preserving.
 */
export function phaseChangeTriggerTemperature(
  phasePoint: number,
  over: boolean,
): number {
  return phasePoint + (over ? PHASE_CHANGE_HYSTERESIS_C : -PHASE_CHANGE_HYSTERESIS_C);
}

/** The exact trigger remains stable; a natural phase change happens only after crossing it. */
export function isBeyondPhaseChangeTrigger(
  temperature: number,
  phasePoint: number,
  over: boolean,
): boolean {
  const trigger = phaseChangeTriggerTemperature(phasePoint, over);
  return over
    ? temperature > trigger + PHASE_CHANGE_EPSILON_C
    : temperature < trigger - PHASE_CHANGE_EPSILON_C;
}

export function unstablePhaseChangeDirection(
  material: PhaseChangeMaterial | null | undefined,
  temperature: number,
): PhaseChangeDirection | undefined {
  if (!material || !Number.isFinite(temperature)) return undefined;
  if (
    material.lowTempTransitionTarget
    && Number.isFinite(material.lowTemp)
    && isBeyondPhaseChangeTrigger(temperature, Number(material.lowTemp), false)
  ) return 'low';
  if (
    material.highTempTransitionTarget
    && Number.isFinite(material.highTemp)
    && isBeyondPhaseChangeTrigger(temperature, Number(material.highTemp), true)
  ) return 'high';
  return undefined;
}
