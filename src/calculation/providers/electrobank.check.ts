// Run: node --import tsx src/calculation/providers/electrobank.check.ts
import {
  ELECTROBANK_PROCESS_SPECS,
  electrobankProcessOutputs,
} from '../../data/electrobankModel';
import { processById } from '../../data/processes';
import { catalogProviderConfig, processIdentity } from './processConfig';
import { electrobankCalculationProvider } from './electrobank';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);

for (const spec of ELECTROBANK_PROCESS_SPECS) {
  const process = processById.get(spec.processId);
  if (!process) throw new Error(`Missing ${spec.processId}`);
  const config = electrobankCalculationProvider.normalize(catalogProviderConfig(process));
  const bundle = electrobankCalculationProvider.evaluate({
    identity: processIdentity(process),
    config,
    gameDataVersion: 'builtin',
    activeRecipeIds: [process.id],
  });
  const expectedRows = [
    { direction: 'input', materialId: spec.inputMaterialId, rate: spec.inputRateGs },
    ...electrobankProcessOutputs(spec).map((output) => ({
      direction: 'output', materialId: output.materialId, rate: output.rate,
    })),
  ];
  check(`${spec.name}具有完整输入输出端口`, bundle.visiblePorts.length === expectedRows.length);
  check(`${spec.name}求解系数与目录逐端口一致`, bundle.visiblePorts.every((port) => {
    const expected = expectedRows.find((row) => (
      row.direction === port.direction && row.materialId === port.materialId
    ));
    return !!expected && port.solverCoefficient.exact.kind === 'quantity'
      && near(port.solverCoefficient.exact.value, expected.rate);
  }));
  check(`${spec.name}每条边均由公开事件频率公式导出`, bundle.visiblePorts.every((port) => {
    const evidence = bundle.evidence.evidence(port.playerValue.evidenceKey);
    const document = evidence.kind === 'formula' ? bundle.evidence.projectFormula(evidence.key) : undefined;
    const expectedFrequency = 'batteryKind' in spec && spec.batteryKind === 'atomic'
      ? '原子能移动电源更换频率'
      : '移动电源充放电频率';
    return evidence.kind === 'formula'
      && document?.steps.some((step) => step.title === expectedFrequency)
      && !document.steps.some((step) => step.title.includes('未解释'));
  }));
  check(`${spec.name}热端口使用热量角色且不混入物质比例`, bundle.visiblePorts.every((port) => (
    port.materialId === 'Heat' ? port.role === 'heat' && port.display.mode === 'coefficient' : port.role === 'material'
  )));
}

const largeAtomicSpec = ELECTROBANK_PROCESS_SPECS.find((spec) => (
  'batteryKind' in spec && spec.entityId === 'LargeElectrobankDischarger' && spec.batteryKind === 'atomic'
));
if (!largeAtomicSpec || !('atomic' in largeAtomicSpec) || !largeAtomicSpec.atomic) {
  check('大型放电器原子能规格存在', false);
} else {
  const process = processById.get(largeAtomicSpec.processId)!;
  const bundle = electrobankCalculationProvider.evaluate({
    identity: processIdentity(process),
    config: electrobankCalculationProvider.normalize(catalogProviderConfig(process)),
    gameDataVersion: 'builtin',
    activeRecipeIds: [process.id],
  });
  const metric = (key: string) => bundle.metrics[key]?.exact;
  const value = (key: string) => {
    const exact = metric(key);
    return exact?.kind === 'quantity' ? exact.value : undefined;
  };
  check('大型原子能放电公开 420W 净放电与约 285.714 秒突发公式',
    near(value('electrobank.atomic.burst-net-draw'), 420)
    && near(value('electrobank.atomic.burst-duration'), 120_000 / 420));
  check('大型原子能放电公开 5.52MJ 与 61.333W 生命周期指标',
    near(value('electrobank.atomic.lifetime-energy'), 5_520_000)
    && near(value('electrobank.atomic.lifetime-average-power'), 5_520_000 / 90_000));
  check('大型原子能放电求解只采用 60W 稳态而铭牌保留 480W',
    process.powerGenerated === 60 && process.nameplatePowerGeneratedW === 480);
}

if (failures > 0) process.exit(1);
console.log('\n移动电源 Provider 检查全部通过 ✅');
