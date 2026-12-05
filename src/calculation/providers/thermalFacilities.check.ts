// Run: node --import tsx src/calculation/providers/thermalFacilities.check.ts
import { heatTransferNodePorts, liquidTepidizerNodePorts, THERMO_REGULATOR } from '../../data/heatModel';
import { processById } from '../../data/processes';
import { heatTransferCalculationProvider } from './heatTransfer';
import { liquidTepidizerCalculationProvider } from './liquidTepidizer';
import { catalogProviderConfig, processIdentity } from './processConfig';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

const heaterProcess = processById.get('b:LiquidHeater#heat');
if (!heaterProcess) throw new Error('Missing LiquidHeater process');
for (const mode of ['normal', 'turbo'] as const) {
  const raw = catalogProviderConfig(heaterProcess, { liquidTepidizer: { mode } });
  const bundle = liquidTepidizerCalculationProvider.evaluate({
    identity: processIdentity(heaterProcess),
    config: liquidTepidizerCalculationProvider.normalize(raw),
    gameDataVersion: 'builtin',
    activeRecipeIds: [heaterProcess.id],
  });
  const expected = liquidTepidizerNodePorts({ mode }).outputs[0]?.rate;
  const port = bundle.visiblePorts[0];
  check(`液体加热器 ${mode} 模式精确对账`, port?.solverCoefficient.exact.kind === 'quantity'
    && port.solverCoefficient.exact.value === expected);
  const evidence = port && bundle.evidence.evidence(port.playerValue.evidenceKey);
  const document = evidence?.kind === 'formula' ? bundle.evidence.projectFormula(evidence.key) : undefined;
  check(`液体加热器 ${mode} 模式展示客观热量账`, document?.steps.some((step) => step.title === '总产热量') === true
    && document.facts.some((fact) => fact.label === '液体获得热量')
    && document.facts.some((fact) => fact.label === '建筑自身发热'));
}

const transferProcess = processById.get('b:LiquidConditioner#heatTransfer');
if (!transferProcess) throw new Error('Missing LiquidConditioner process');
for (const config of [
  { coolantId: 'Water', flowKgS: 10 },
  { coolantId: 'SuperCoolant', flowKgS: 5 },
  { coolantId: 'Ethanol', flowKgS: 0 },
]) {
  const raw = catalogProviderConfig(transferProcess, { heatTransfer: config });
  const bundle = heatTransferCalculationProvider.evaluate({
    identity: processIdentity(transferProcess),
    config: heatTransferCalculationProvider.normalize(raw),
    gameDataVersion: 'builtin',
    activeRecipeIds: [transferProcess.id],
  });
  const expected = heatTransferNodePorts(config).meta.heatMovedKDTUPerS;
  check(`${config.coolantId}/${config.flowKgS} 两侧热量守恒且精确对账`, bundle.visiblePorts.length === 2
    && bundle.visiblePorts.every((port) => port.solverCoefficient.exact.kind === 'quantity'
      && Math.abs(port.solverCoefficient.exact.value - expected) <= 1e-9));
  check(`${config.coolantId}/${config.flowKgS} 没有兼容债务`, bundle.evidence.allEvidence().every((item) => item.kind !== 'unexplained'));
}

const regulatorProcess = processById.get('b:AirConditioner#heatTransfer');
if (!regulatorProcess) throw new Error('Missing AirConditioner process');
for (const config of [
  { coolantId: 'Oxygen', flowKgS: 1, inputTemperatureC: 20, packetMode: 'full' as const },
  { coolantId: 'Hydrogen', flowKgS: 0.5, inputTemperatureC: 20, packetMode: 'continuous' as const },
  { coolantId: 'Hydrogen', flowKgS: 1, inputTemperatureC: -270, packetMode: 'full' as const },
]) {
  const raw = catalogProviderConfig(regulatorProcess, { heatTransfer: config });
  const bundle = heatTransferCalculationProvider.evaluate({
    identity: processIdentity(regulatorProcess),
    config: heatTransferCalculationProvider.normalize(raw),
    gameDataVersion: 'builtin',
    activeRecipeIds: [regulatorProcess.id],
  });
  const expected = heatTransferNodePorts(config, THERMO_REGULATOR.id).meta;
  check(`温度调节器 ${config.coolantId}/${config.flowKgS}kg/s 精确对账`, bundle.visiblePorts.length === 2
    && bundle.visiblePorts.every((port) => port.solverCoefficient.exact.kind === 'quantity'
      && Math.abs(port.solverCoefficient.exact.value - expected.heatMovedKDTUPerS) <= 1e-9));
  const powerEvidence = bundle.evidence.evidence('heat-transfer.power');
  check(`温度调节器 ${config.packetMode} 供气功率证据正确`, powerEvidence.kind === 'formula'
    && powerEvidence.trace.result.kind === 'quantity'
    && Math.abs(powerEvidence.trace.result.value - expected.powerW) <= 1e-9, powerEvidence);
  check(`温度调节器 ${config.coolantId}/${config.flowKgS} 没有兼容债务`, bundle.evidence.allEvidence().every((item) => item.kind !== 'unexplained'));
}

if (failures > 0) process.exit(1);
console.log('\n热工设施 Provider 检查全部通过 ✅');
