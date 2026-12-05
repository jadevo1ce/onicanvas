// Run: node --import tsx src/calculation/providers/electrobankExplosion.check.ts
import {
  ELECTROBANK_EXPLOSION_PROCESS_SPECS,
} from '../../data/electrobankModel';
import { processById } from '../../data/processes';
import { catalogProviderConfig, processIdentity } from './processConfig';
import { electrobankExplosionCalculationProvider } from './electrobankExplosion';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

for (const spec of ELECTROBANK_EXPLOSION_PROCESS_SPECS) {
  const process = processById.get(spec.processId);
  if (!process) throw new Error(`Missing ${spec.processId}`);
  const config = electrobankExplosionCalculationProvider.normalize(catalogProviderConfig(process));
  const bundle = electrobankExplosionCalculationProvider.evaluate({
    identity: processIdentity(process),
    config,
    gameDataVersion: 'builtin',
    activeRecipeIds: [process.id],
  });
  const catalogPorts = [
    ...process.inputs.map((port) => ({ ...port, direction: 'input' as const })),
    ...process.outputs.map((port) => ({ ...port, direction: 'output' as const })),
  ];
  const expectedHeat = spec.entityId === 'SelfChargingElectrobank' ? 120 : 120_000;
  const heatPort = bundle.visiblePorts.find((port) => port.materialId === 'Heat');
  check(`${spec.name}热量独立校验：每周期${expectedHeat}kDTU`,
    heatPort?.solverCoefficient.exact.kind === 'quantity'
    && Math.abs(heatPort.solverCoefficient.exact.value - expectedHeat / 600) <= 1e-9
    && heatPort.playerValue.exact.kind === 'quantity'
    // 玩家热量单位为 MDTU/周期；120000 kDTU = 120 MDTU。
    && Math.abs(heatPort.playerValue.exact.value - expectedHeat / 1000) <= 1e-9);
  check(`${spec.name}端口数量与目录一致`, bundle.visiblePorts.length === catalogPorts.length);
  check(`${spec.name}求解系数与目录一致`, bundle.visiblePorts.every((port) => {
    const expected = catalogPorts.find((candidate) => (
      candidate.direction === port.direction && candidate.materialId === port.materialId
    ))?.rate;
    return expected != null
      && port.solverCoefficient.exact.kind === 'quantity'
      && Math.abs(port.solverCoefficient.exact.value - expected) <= 1e-9;
  }));
  check(`${spec.name}所有端口都有可回放爆炸公式`, bundle.visiblePorts.every((port) => {
    const evidence = bundle.evidence.evidence(port.playerValue.evidenceKey);
    const document = evidence.kind === 'formula' ? bundle.evidence.projectFormula(evidence.key) : undefined;
    return evidence.kind === 'formula'
      && document?.facts.some((fact) => fact.label === '爆炸事件频率')
      && document.steps.some((step) => step.title.endsWith('平均流量'));
  }));
}

const atomic = processById.get('explode:SelfChargingElectrobank');
const fallout = atomic?.outputs.find((port) => port.materialId === 'Fallout');
check('原子能爆炸的核尘埃为 20kg/周期', Math.abs((fallout?.rate ?? 0) * 0.6 - 20) <= 1e-9, fallout);
check('原子能爆炸不输出液态 NuclearWaste', !atomic?.outputs.some((port) => port.materialId === 'NuclearWaste'));

if (failures > 0) process.exit(1);
console.log('\n移动电源爆炸 Provider 检查全部通过 ✅');
