// 线上画布不应因 IEEE 尾差拒绝发布一个数值上可行的整数方案。
// node --import tsx src/solver/critterTrapHydrogen.store.check.ts
import { useStore } from '../store';
import { DEFAULT_PLANT_CONFIG } from '../data/plantModel';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const state = () => useStore.getState();
let failures = 0;

function check(label: string, condition: boolean, detail?: unknown): void {
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

function processNode(processId: string) {
  return state().nodes.find((node) => (
    node.data.kind === 'process' && (node.data as ProcessNodeData).processId === processId
  ));
}

function materialNode(materialId: string, excludedId?: string) {
  return state().nodes.find((node) => (
    node.id !== excludedId
    && node.data.kind === 'material'
    && (node.data as MaterialNodeData).materialId === materialId
  ));
}

state().resetCanvas();
const hydrogenId = state().addMaterialNode('Hydrogen', { x: 500, y: 0 });
state().addSourceProcess(hydrogenId, 'p:CritterTrapPlant');
state().addDestProcess(hydrogenId, 'b:HydrogenGenerator#0');

const trap = processNode('p:CritterTrapPlant');
if (trap?.data.kind === 'process') {
  state().setPlantConfig(trap.id, { ...DEFAULT_PLANT_CONFIG, ...trap.data.plant, prey: 'BeeBaby' });
}
const generatedHydrogen = materialNode('Hydrogen', hydrogenId);
if (generatedHydrogen) state().mergeMaterialNodes(hydrogenId, generatedHydrogen.id);

const generator = processNode('b:HydrogenGenerator#0');
if (generator) state().setProcessCount(generator.id, 5);
state().calculateNow({ maxIntegerSearchNodes: 512 });

const trapData = processNode('p:CritterTrapPlant')?.data as ProcessNodeData | undefined;
const generatorData = processNode('b:HydrogenGenerator#0')?.data as ProcessNodeData | undefined;
check('5 台氢气发电机反推 12 株土星动物捕草', trapData?.count === 12, trapData);
check('用户固定的 5 台氢气发电机保持不变', generatorData?.count === 5, generatorData);
check('线上数值求解直接发布结果，不因精确证书尾差保持待求',
  state().solveTrace?.status === 'determined'
    && state().solveTrace?.verification?.complete === true
    && state().conflict == null,
  state().solveTrace);
check('氢气内部账本数值平衡',
  Math.abs(state().balance.find((entry) => entry.nodeId === hydrogenId)?.net ?? Infinity) < 1e-7,
  state().balance.find((entry) => entry.nodeId === hydrogenId));

console.log(failures === 0
  ? '\n土星动物捕草氢气线上求解回归全部通过 ✅'
  : `\n土星动物捕草氢气线上求解回归：${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
