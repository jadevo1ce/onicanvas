// 物质温度模式存储回归：pnpm exec tsx src/solver/materialTemperatureModes.store.check.ts
import { useStore } from '../store';
import type { MaterialNodeData } from '../types';

let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};

const st = () => useStore.getState();
st().resetCanvas();
const waterId = st().addMaterialNode('Water', { x: 0, y: 0 });
st().setMaterialTemperature(waterId, { mode: 'fixed', valueC: 200 });
const water = st().nodes.find((node) => node.id === waterId)?.data as MaterialNodeData | undefined;

check('200°C 水按用户输入原样保存，不钳制到沸点',
  water?.materialId === 'Water'
  && water.temperature?.mode === 'fixed'
  && water.temperature.valueC === 200,
  water?.temperature);
check('设置越稳定区温度不会静默改变物质身份', water?.materialId === 'Water', water);

if (failures) process.exit(1);
console.log('\n物质温度模式存储回归全部通过 ✅');
