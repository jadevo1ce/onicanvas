import {
  type SourceRational, quantities as model, checkedQuantities as exact, decimalSource,
} from 'rattle-flow-engine';
import { GEYSER_BOOST_PER_TUNER, materials, replayGeyserPeakInput, type GeyserDerived, type GeyserPorts } from '../../../data/database';
import { unstablePhaseChangeDirection } from '../../../data/phaseChange';

type FixedPort = { materialId?: string; element?: string; rate: number };
type Geyser = {
  element: string; tempC: number; tuneTempC?: number; tuneMat?: string; tuneQtyKg?: number;
  inputs?: FixedPort[]; outputs?: FixedPort[];
};
type Ports = Pick<GeyserPorts, 'inputs' | 'outputs'> & Partial<Pick<GeyserPorts, 'meta'>>;
type Resolve = (materialId: string) => string | undefined;
type Exact = SourceRational | undefined;
type Rate = { materialId: string; value: Exact };

function arithmetic(solving: boolean) {
  const math = solving ? exact : model;
  const decimal = (n: number) => decimalSource(n, solving);
  const product = (a: Exact, b: Exact) => a && b && math.multiplyRational(a, b);
  const ratio = (a: number, b: number) => {
    const top = decimal(a), bottom = decimal(b);
    return top && bottom && math.divideRational(top, bottom);
  };
  return { solving, math, decimal, product, ratio };
}
type Arithmetic = ReturnType<typeof arithmetic>;

// Use the effective inputs chosen by deriveGeyserStats, including its period
// floors. A game-mode percentage is a quotient of two declared durations.
function timing(s: GeyserDerived, ops: Arithmetic, fixed: boolean) {
  const { decimal, product, ratio } = ops;
  const quick = s.mode === 'quick';
  const year = quick ? decimal(s.yearPct) : ratio(s.activeDurationCycles, s.activePeriodCycles);
  const eruption = quick ? decimal(s.eruptionPct) : ratio(s.eruptionDurationSec, s.eruptionPeriodSec);
  const fraction = product(year, eruption);
  if (fixed) return { average: undefined, fraction };
  const declared = quick ? s.config.activeAvgGs
    : s.rateInputMode === 'average' ? s.config.gameAverageRateGs : s.config.gamePeakRateGs;
  // Normalization retained the original peak. If its replay fails,
  // the rounded display number cannot certify the same recipe.
  const input = !quick && s.rateInputMode === 'peak' && s.config.gamePeakInput
    ? replayGeyserPeakInput(s.config, ops.solving)?.rate
    : declared == null ? undefined : decimal(declared);
  const average = quick ? product(input, year)
    : s.rateInputMode === 'average' ? input : product(input, fraction);
  return { average, fraction };
}

// Follow the same phase thresholds as geyserPorts. The ore share comes from
// the source material at each transition, even for a zero-flow eruption.
function phaseOutputs(g: Geyser, tuners: number, total: Exact, ops: Arithmetic): Rate[] | undefined {
  const { decimal, product, math } = ops;
  const temperature = (g.tempC + 273.15) + (g.tuneTempC ?? 0) * tuners;
  let materialId = g.element;
  const ores: Rate[] = [];
  const seen = new Set<string>();
  while (tuners && !seen.has(materialId)) {
    seen.add(materialId);
    const material = materials.find(m => m.id === materialId);
    if (unstablePhaseChangeDirection(material, temperature) !== 'high') break;
    const ore = material.highTempTransitionOreId;
    const share = ore ? material.highTempTransitionOreMassConversion ?? 0 : 0;
    if (!(share >= 0 && share <= 1)) return;
    if (share > 0) {
      const value = product(total, decimal(share));
      if (!value || !total) return;
      ores.push({ materialId: ore, value });
      total = math.subtractRational(total, value);
    }
    materialId = material.highTempTransitionTarget;
  }
  return [{ materialId, value: total }, ...ores];
}

/** Replay the numeric ports before attaching their signed coefficients to
 * canvas pools. Missing evidence leaves the original numeric recipe intact. */
export function geyserExactRates(
  g: Geyser | undefined, ports: Ports, nodeForIn: Resolve, nodeForOut: Resolve, solving = false,
): Record<string, SourceRational> | undefined {
  if (!g || !ports.meta) return;
  const { stats, tuners } = ports.meta;
  const ops = arithmetic(solving);
  const { math, decimal, product, ratio } = ops;
  const { average, fraction } = timing(stats, ops, !!g.outputs?.length);
  const count = decimal(tuners), one = decimal(1);
  const extra = product(decimal(GEYSER_BOOST_PER_TUNER), count);
  const boost = one && extra && math.addRational(one, extra);
  const fixed = (port: FixedPort): Rate => ({
    materialId: port.materialId ?? port.element ?? '',
    value: decimal(Math.max(0, port.rate)),
  });
  const inputs = g.outputs?.length ? (g.inputs ?? []).map(fixed) : [];
  if (tuners > 0 && g.tuneMat) {
    const active = product(decimal(g.tuneQtyKg ?? 0), count);
    inputs.push({ materialId: g.tuneMat, value: product(product(active, fraction), ratio(1000, 600)) });
  }
  const outputs = g.outputs?.length
    ? g.outputs.map(fixed).map(({ materialId, value }) => ({ materialId, value: product(value, boost) }))
    : phaseOutputs(g, tuners, product(average, boost), ops);
  if (!outputs) return;

  const rates = new Map<string, SourceRational>();
  function append(source: Rate[], actual: Ports['inputs'], resolve: Resolve, input: boolean) {
    if (source.length !== actual.length) return false;
    for (const [i, { materialId, value }] of source.entries()) {
      const port = actual[i], approx = value && model.rationalApproximation(value);
      if (!value || approx == null || port.materialId !== materialId || !Number.isFinite(port.rate)
        || Math.abs(approx - port.rate) > 32 * Number.EPSILON * Math.max(1, Math.abs(port.rate))) return false;
      const node = resolve(materialId);
      if (!node) continue;
      const previous = rates.get(node), signed = input ? math.negateRational(value) : value;
      const next = previous && signed ? math.addRational(previous, signed) : signed;
      if (!next) return false;
      rates.set(node, next);
    }
    return true;
  }
  if (append(inputs, ports.inputs, nodeForIn, true) && append(outputs, ports.outputs, nodeForOut, false)) {
    return Object.fromEntries(rates);
  }
}
