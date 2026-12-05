// 仿生人自产微芯片 store/求解回归：node --import tsx src/solver/bionicMicrochip.store.check.ts
import { DEFAULT_BIONIC_CONFIG } from '../data/processes';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const state = () => useStore.getState();
let fails = 0;
const check = (name: string, condition: boolean, detail = '') => {
  if (!condition) fails++;
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` ${detail}` : ''}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-6) => (
  typeof actual === 'number' && Math.abs(actual - expected) <= tolerance
);
const materialIdOf = (nodeId: string): string | undefined => {
  const node = state().nodes.find((item) => item.id === nodeId);
  return node?.data.kind === 'material' ? (node.data as MaterialNodeData).materialId : undefined;
};
const chipEdgeFor = (processNodeId: string) => state().edges.find((edge) => (
  edge.source === processNodeId && materialIdOf(edge.target) === 'PowerStationTools'
));
const chipBalance = () => state().balance.find((entry) => entry.materialId === 'PowerStationTools');

state().resetCanvas();
const processNodeId = state().addProcessNode('d:bionic', { x: 0, y: 0 });
state().setProcessCount(processNodeId, 2);
check('仿生人默认关闭自产芯片，画布无芯片边', !!processNodeId && chipEdgeFor(processNodeId) == null);

state().setBionicConfig(processNodeId, { ...DEFAULT_BIONIC_CONFIG, microchipBedtimeSeconds: 150 });
const oneChipEdge = chipEdgeFor(processNodeId);
check('开启 150 秒后新增 PowerStationTools 输出边', !!oneChipEdge);
check('视觉边保存单人 8.3333g/s 端口率', near((oneChipEdge?.data as { rate?: number })?.rate, 5000 / 600));
check('求解按 2 人得到 16.6667g/s 芯片产量',
  near(chipBalance()?.flow, 2 * 5000 / 600) && near(chipBalance()?.net, 2 * 5000 / 600));

state().setBionicConfig(processNodeId, {
  battery: 'uranium',
  power: 'vampire',
  lubricated: false,
  lubricant: 'TallowLubricationStick',
  microchipBedtimeSeconds: 600,
});
const fourChipEdge = chipEdgeFor(processNodeId);
check('切换其他仿生配置并改为 600 秒仍复用同一芯片边', fourChipEdge?.id === oneChipEdge?.id);
check('600 秒端口更新为单人 33.3333g/s', near((fourChipEdge?.data as { rate?: number })?.rate, 20_000 / 600));
check('求解按 2 人得到 66.6667g/s 芯片产量',
  near(chipBalance()?.flow, 2 * 20_000 / 600) && near(chipBalance()?.net, 2 * 20_000 / 600));
const processData = state().nodes.find((node) => node.id === processNodeId)?.data as ProcessNodeData | undefined;
check('配置已持久保存于 ProcessNodeData', processData?.bionic?.microchipBedtimeSeconds === 600);

state().setBionicConfig(processNodeId, { ...DEFAULT_BIONIC_CONFIG, microchipBedtimeSeconds: 0 });
check('关闭后原子移除芯片输出边', chipEdgeFor(processNodeId) == null);
check('关闭后求解不再报告芯片流量', chipBalance() == null);
check('关闭后清理孤立芯片物质节点', !state().nodes.some((node) =>
  node.data.kind === 'material' && (node.data as MaterialNodeData).materialId === 'PowerStationTools'));

console.log(fails === 0 ? '\n仿生人自产微芯片 store/求解全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
