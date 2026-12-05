// 复制人卫生设施普通资源回归：node --import tsx src/solver/duplicantSanitation.check.ts
// 人物统一输出专属“XX 使用”事件，厕所、洗手与淋浴设施消费事件并执行每人次账本。
import { materialPlacementIntents } from '../calculation/capabilities/materialCapabilities';
import {
  DEFAULT_DUPLICANT_CONFIG,
  PEE_KG_PER_CYCLE,
  duplicantPorts,
  processById,
} from '../data/processes';
import { useStore } from '../store';
import type { ProcessNodeData } from '../types';

const st = () => useStore.getState();
const KG_CYCLE_TO_GS = 1000 / 600;
let failures = 0;
const check = (label: string, condition: boolean, detail?: unknown) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
};
const near = (left: number | undefined, right: number, epsilon = 1e-9) => (
  left != null && Math.abs(left - right) <= epsilon
);
const processData = (nodeId?: string): ProcessNodeData | undefined => {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'process' ? node.data as ProcessNodeData : undefined;
};
const processCount = (nodeId?: string) => processData(nodeId)?.count ?? 0;
const processIds = () => st().nodes.flatMap((node) => (
  node.data.kind === 'process' ? [(node.data as ProcessNodeData).processId] : []
));
const portEdge = (nodeId: string | undefined, materialId: string, direction: 'in' | 'out') => (
  st().edges.find((edge) => {
    const processEnd = direction === 'in' ? edge.target : edge.source;
    const materialEnd = direction === 'in' ? edge.source : edge.target;
    const material = st().nodes.find((node) => node.id === materialEnd);
    return processEnd === nodeId
      && material?.data.kind === 'material'
      && (material.data as { materialId: string }).materialId === materialId;
  })
);
const perProcessAmount = (nodeId: string | undefined, materialId: string, direction: 'in' | 'out') => (
  ((portEdge(nodeId, materialId, direction)?.data as { rate?: number } | undefined)?.rate ?? 0)
  / KG_CYCLE_TO_GS
);
const totalAmount = (nodeId: string | undefined, materialId: string, direction: 'in' | 'out') => (
  perProcessAmount(nodeId, materialId, direction) * processCount(nodeId)
);
const placeFacilityFromUse = (personId: string, useMaterialId: string, processId: string) => {
  const materialNodeId = portEdge(personId, useMaterialId, 'out')?.target;
  const intent = materialPlacementIntents(useMaterialId, 'input')
    .find((candidate) => candidate.process.id === processId);
  return materialNodeId && intent
    ? st().addMaterialPlacementIntent(materialNodeId, intent)
    : undefined;
};

{
  const process = processById.get('d:standard')!;
  check('标准复制人静态输出不含污染水',
    !process.outputs.some((port) => port.materialId === 'DirtyWater'));
  check('默认复制人端口不含污染水',
    !duplicantPorts(process, DEFAULT_DUPLICANT_CONFIG).outputs
      .some((port) => port.materialId === 'DirtyWater'));
  const pee = duplicantPorts(process, { wasteMode: 'pee' });
  check('直接排污水为 6.7kg/周期·人',
    near(
      (pee.outputs.find((port) => port.materialId === 'DirtyWater')?.rate ?? 0) / KG_CYCLE_TO_GS,
      PEE_KG_PER_CYCLE,
    ));
  const flush = duplicantPorts(process, { wasteMode: 'flush' });
  check('抽水马桶选择输出 1 次/周期·人的普通使用事件',
    near((flush.outputs.find((port) => port.materialId === 'FlushToiletUse')?.rate ?? 0) / KG_CYCLE_TO_GS, 1)
    && !flush.inputs.some((port) => port.materialId === 'Water')
    && !flush.outputs.some((port) => port.materialId === 'DirtyWater'));
  const wall = duplicantPorts(process, { wasteMode: 'wall' });
  check('墙排马桶选择输出 1 次/周期·人的普通使用事件',
    near((wall.outputs.find((port) => port.materialId === 'WallToiletUse')?.rate ?? 0) / KG_CYCLE_TO_GS, 1));
  const outhouse = duplicantPorts(process, { wasteMode: 'outhouse' });
  check('户外厕所选择输出 1 次/周期·人的普通使用事件',
    near((outhouse.outputs.find((port) => port.materialId === 'OuthouseUse')?.rate ?? 0) / KG_CYCLE_TO_GS, 1));
}

st().resetCanvas();
const duplicant = st().addProcessNode('d:standard', { x: 0, y: 0 });
st().setProcessCount(duplicant, 8);
st().setDuplicantConfig(duplicant, {
  wasteMode: 'flush',
  showerMode: 'shower',
  services: { washMode: 'sink' },
});

check('人物端不再内建抽水马桶物理账本而是输出使用事件',
  near(perProcessAmount(duplicant, 'FlushToiletUse', 'out'), 1)
  && near(totalAmount(duplicant, 'Water', 'in'), 0)
  && near(totalAmount(duplicant, 'DirtyWater', 'out'), 0), {
  use: perProcessAmount(duplicant, 'FlushToiletUse', 'out'),
  water: totalAmount(duplicant, 'Water', 'in'),
  dirtyWater: totalAmount(duplicant, 'DirtyWater', 'out'),
});
check('洗手与淋浴在人物端表现为两个普通使用事件输出',
  near(perProcessAmount(duplicant, 'WashSinkUse', 'out'), 1)
  && near(perProcessAmount(duplicant, 'ShowerUse', 'out'), 1), {
  wash: perProcessAmount(duplicant, 'WashSinkUse', 'out'),
  shower: perProcessAmount(duplicant, 'ShowerUse', 'out'),
});
check('人物卫生选择不会自动生成洗手池、淋浴或厕所过程',
  !processIds().some((processId) => (
    processId === 'b:WashSink#0'
    || processId === 'b:Shower#0'
    || processId === 'b:FlushToilet#0'
  )),
  processIds());

const washIntent = materialPlacementIntents('WashSinkUse', 'input')
  .find((intent) => intent.process.id === 'b:WashSink#0');
const showerIntent = materialPlacementIntents('ShowerUse', 'input')
  .find((intent) => intent.process.id === 'b:Shower#0');
const flushIntent = materialPlacementIntents('FlushToiletUse', 'input')
  .find((intent) => intent.process.id === 'b:FlushToilet#0');
check('厕所、洗手和淋浴事件都能扫描到对应普通设施去向能力',
  flushIntent?.providerId === 'duplicant-facility'
  && washIntent?.providerId === 'duplicant-facility'
  && showerIntent?.providerId === 'duplicant-facility',
  { flushIntent, washIntent, showerIntent });

const flushToilet = placeFacilityFromUse(duplicant, 'FlushToiletUse', 'b:FlushToilet#0');
const washSink = placeFacilityFromUse(duplicant, 'WashSinkUse', 'b:WashSink#0');
const shower = placeFacilityFromUse(duplicant, 'ShowerUse', 'b:Shower#0');
check('放置厕所及其它设施去向后按 8 总人次连续求解',
  near(processCount(flushToilet), 8)
  && near(processCount(washSink), 8)
  && near(processCount(shower), 8), {
  toilet: processCount(flushToilet),
  wash: processCount(washSink),
  shower: processCount(shower),
});
check('抽水马桶按普通事件输入端口执行 5kg 水到 11.7kg 污染水账本',
  near(totalAmount(flushToilet, 'Water', 'in'), 40)
  && near(totalAmount(flushToilet, 'DirtyWater', 'out'), 93.6)
  && near(perProcessAmount(flushToilet, 'FlushToiletUse', 'in'), 1));
check('洗手池按普通事件输入端口消耗与产出 5kg/人次',
  near(totalAmount(washSink, 'Water', 'in'), 40)
  && near(totalAmount(washSink, 'DirtyWater', 'out'), 40)
  && near(perProcessAmount(washSink, 'WashSinkUse', 'in'), 1));
check('淋浴按普通事件输入端口消耗与产出 15kg/人次',
  near(totalAmount(shower, 'Water', 'in'), 120)
  && near(totalAmount(shower, 'DirtyWater', 'out'), 120)
  && near(perProcessAmount(shower, 'ShowerUse', 'in'), 1));

st().setDuplicantConfig(duplicant, {
  wasteMode: 'outhouse',
  showerMode: 'none',
  services: { washMode: 'none' },
});
check('切换户外厕所后移除旧事件并输出新的普通厕所使用事件',
  portEdge(duplicant, 'WashSinkUse', 'out') == null
  && portEdge(duplicant, 'ShowerUse', 'out') == null
  && portEdge(duplicant, 'FlushToiletUse', 'out') == null
  && near(perProcessAmount(duplicant, 'OuthouseUse', 'out'), 1)
  && near(totalAmount(duplicant, 'Dirt', 'in'), 0)
  && near(totalAmount(duplicant, 'ToxicSand', 'out'), 0));
check('人物配置变化不会删除已独立放置的卫生设施',
  processIds().includes('b:WashSink#0')
  && processIds().includes('b:Shower#0'),
  processIds());
const outhouse = placeFacilityFromUse(duplicant, 'OuthouseUse', 'b:Outhouse#0');
check('户外厕所设施消费事件并执行泥土与污染土账本',
  near(processCount(outhouse), 8)
  && near(totalAmount(outhouse, 'Dirt', 'in'), 104)
  && near(totalAmount(outhouse, 'ToxicSand', 'out'), 157.6)
  && near(perProcessAmount(outhouse, 'OuthouseUse', 'in'), 1));

st().setDuplicantConfig(duplicant, {
  wasteMode: 'none',
  showerMode: 'decontamination' as never,
  services: { washMode: 'none' },
});
check('未知淋浴模式安全归一为 none',
  processData(duplicant)?.duplicant?.showerMode === 'none',
  processData(duplicant)?.duplicant);
const decontamination = st().addProcessNode('b:DecontaminationShower#0', { x: 760, y: 0 });
st().setProcessCount(decontamination, 8);
check('除污淋浴仍是独立普通人次过程',
  processById.get('b:DecontaminationShower#0')?.unitLabel === '人次'
  && processData(decontamination)?.recipeIds?.includes('b:DecontaminationShower#0') === true
  && near(totalAmount(decontamination, 'Water', 'in'), 800)
  && near(totalAmount(decontamination, 'DirtyWater', 'out'), 800),
  processData(decontamination));

st().setDuplicantConfig(duplicant, {
  wasteMode: 'pee',
  showerMode: 'none',
  services: { washMode: 'sanitizer' },
});
check('直接排污与手部消毒使用事件可以并存为本体输出',
  near(totalAmount(duplicant, 'DirtyWater', 'out'), PEE_KG_PER_CYCLE * 8)
  && near(perProcessAmount(duplicant, 'HandSanitizerUse', 'out'), 1));
const sanitizer = placeFacilityFromUse(duplicant, 'HandSanitizerUse', 'b:HandSanitizer#0');
check('手部消毒站普通去向按使用事件求解漂白石账本',
  near(processCount(sanitizer), 8)
  && near(totalAmount(sanitizer, 'BleachStone', 'in'), 0.56)
  && near(perProcessAmount(sanitizer, 'HandSanitizerUse', 'in'), 1), {
  count: processCount(sanitizer),
  bleachStone: totalAmount(sanitizer, 'BleachStone', 'in'),
});

st().resetCanvas();
const fractionalDuplicant = st().addProcessNode('d:standard', { x: 0, y: 0 });
st().setProcessCount(fractionalDuplicant, 8.4);
st().setDuplicantConfig(fractionalDuplicant, {
  wasteMode: 'flush',
  services: { washMode: 'sink' },
});
check('厕所与其它设施使用事件都按小数人物规模连续缩放',
  near(
    perProcessAmount(fractionalDuplicant, 'FlushToiletUse', 'out') * processCount(fractionalDuplicant),
    8.4,
  )
  && near(
    perProcessAmount(fractionalDuplicant, 'WashSinkUse', 'out') * processCount(fractionalDuplicant),
    8.4,
  )
  && near(totalAmount(fractionalDuplicant, 'Water', 'in'), 0));
check('小数人物规模仍不会隐式放置洗手池',
  !processIds().includes('b:WashSink#0'),
  processIds());

console.log(failures === 0 ? '\n复制人卫生设施普通资源检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
