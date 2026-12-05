// Run: node --import tsx src/calculation/integration/providerProjection.check.ts
import { processById } from '../../data/processes';
import type { ProcessNodeData } from '../../types';
import { projectDesiredPortRatesFromProvider, projectProcessNodeProviderPorts } from './providerProjection';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : `：${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

const oxygenProcess = processById.get('b:Electrolyzer#0');
if (!oxygenProcess) throw new Error('Missing Electrolyzer');
const oxygenData: ProcessNodeData = {
  kind: 'process',
  processId: oxygenProcess.id,
  recipeIds: [oxygenProcess.id],
};
const oxygenPorts = projectProcessNodeProviderPorts(oxygenData);
check('固定配方可从 Bundle 投影精确端口', oxygenPorts.some((item) => (
  item.port.materialId === 'Oxygen' && item.port.direction === 'output' && item.rate === 888
)));

const wrongDesired = new Map([
  ['Oxygen|out', { materialId: 'Oxygen', dir: 'out' as const, rate: -999 }],
]);
const corrected = projectDesiredPortRatesFromProvider(wrongDesired, oxygenData);
check('画布旧端口数值会被同语义 Provider 系数替换', corrected.get('Oxygen|out')?.rate === 888);

const heaterData: ProcessNodeData = {
  kind: 'process',
  processId: 'b:LiquidHeater#heat',
  recipeIds: [],
  liquidTepidizer: { mode: 'turbo' },
};
const heater = projectProcessNodeProviderPorts(heaterData);
check('动态配置直接投影当前公式结果', heater.length === 1
  && heater[0].port.materialId === 'Heat'
  && heater[0].rate === 4064);

if (failures > 0) process.exit(1);
console.log('\nProvider 端口投影检查全部通过 ✅');
