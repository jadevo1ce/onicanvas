// 人物共享医疗/设施普通资源回归：node --import tsx src/solver/minionServices.check.ts
import { materialPlacementIntents } from '../calculation/capabilities/materialCapabilities';
import { physicalKgForCatalogAmount } from '../data/itemUnitModel';
import {
  DEFAULT_BIONIC_CONFIG,
  bionicPorts,
} from '../data/processes';
import {
  minionMedicineUseSetting,
  minionServicesFromBionic,
  normalizeMinionServicesConfig,
} from '../data/minionServicesModel';
import { MOSQUITO_BITE_ID } from '../data/virtualResources';
import { useStore } from '../store';
import type { BionicConfig, ProcessNodeData } from '../types';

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

const preventive = normalizeMinionServicesConfig({
  receiveBites: true,
  medicines: {
    BasicBooster: { enabled: true, mode: 'calculated' },
    IntermediateBooster: { enabled: true, mode: 'calculated' },
    BasicRadPill: { enabled: true, mode: 'calculated' },
  },
}, 'bionic');
check('预防药按效果持续时间计算为 1、0.5、1 次/周期',
  near(minionMedicineUseSetting('BasicBooster', preventive).usesPerCycle, 1)
  && near(minionMedicineUseSetting('IntermediateBooster', preventive).usesPerCycle, 0.5)
  && near(minionMedicineUseSetting('BasicRadPill', preventive).usesPerCycle, 1));
check('人物共享服务归一化保留“接受蚋虱叮咬”开关',
  preventive.receiveBites === true,
  preventive);
const eventMedicine = normalizeMinionServicesConfig({
  medicines: { BasicCure: { enabled: true, mode: 'manual', usesPerCycle: 0.2 } },
}, 'standard');
check('事件型治疗药支持玩家手动填写发病率',
  near(minionMedicineUseSetting('BasicCure', eventMedicine).usesPerCycle, 0.2));

st().resetCanvas();
const bionic = st().addProcessNode('d:bionic', { x: 0, y: 0 });
st().setProcessCount(bionic, 6);
const config: BionicConfig = {
  ...DEFAULT_BIONIC_CONFIG,
  services: {
    washMode: 'sink',
    drinkMode: 'espresso',
    hotTubMode: 'hotTub',
    receiveBites: true,
    medicines: { BasicBooster: { enabled: true, mode: 'calculated' } },
  },
};
st().setBionicConfig(bionic, config);

const stored = processData(bionic)?.bionic;
const services = minionServicesFromBionic(stored);
check('仿生人拒绝热水浴缸但保留可用的共享服务配置',
  services.hotTubMode === 'none'
  && services.washMode === 'sink'
  && services.drinkMode === 'espresso'
  && services.receiveBites === true,
  services);
check('仿生人设施选择只生成普通 WashSinkUse 与 EspressoMachineUse 输出',
  near(perProcessAmount(bionic, 'WashSinkUse', 'out'), 1 / 3)
  && near(perProcessAmount(bionic, 'EspressoMachineUse', 'out'), 1 / 3)
  && portEdge(bionic, 'HotTubUse', 'out') == null, {
  wash: perProcessAmount(bionic, 'WashSinkUse', 'out'),
  drink: perProcessAmount(bionic, 'EspressoMachineUse', 'out'),
});
check('蚋虱叮咬作为普通资源按 1 次/周期·人输入',
  near(perProcessAmount(bionic, MOSQUITO_BITE_ID, 'in'), 1),
  perProcessAmount(bionic, MOSQUITO_BITE_ID, 'in'));
check('人物服务选择不会自动生成任何设施过程',
  !processIds().some((processId) => (
    processId === 'b:WashSink#0'
    || processId === 'b:EspressoMachine#0'
    || processId === 'b:HotTub#0'
  )),
  processIds());

const authoritative = bionicPorts(stored ?? DEFAULT_BIONIC_CONFIG);
const vitaminPort = authoritative.inputs.find((port) => port.materialId === 'BasicBooster');
check('启用药品仍是仿生人本体普通输入端口',
  near(
    vitaminPort?.rate,
    physicalKgForCatalogAmount('BasicBooster', 1) * KG_CYCLE_TO_GS,
  )
  && near(
    (portEdge(bionic, 'BasicBooster', 'in')?.data as { rate?: number } | undefined)?.rate,
    vitaminPort?.rate ?? 0,
  ),
  vitaminPort);

const washProducers = materialPlacementIntents('WashSinkUse', 'output');
const espressoProducers = materialPlacementIntents('EspressoMachineUse', 'output');
check('使用事件的来源能力同时覆盖标准复制人与仿生人',
  ['d:standard', 'd:bionic'].every((processId) => (
    washProducers.some((intent) => intent.process.id === processId)
    && espressoProducers.some((intent) => intent.process.id === processId)
  )), {
  wash: washProducers.map((intent) => intent.process.id),
  espresso: espressoProducers.map((intent) => intent.process.id),
});

const washSink = placeFacilityFromUse(bionic, 'WashSinkUse', 'b:WashSink#0');
const espresso = placeFacilityFromUse(bionic, 'EspressoMachineUse', 'b:EspressoMachine#0');
check('6 个仿生人每三周期使用一次，普通设施去向各求解为 2 人次/周期',
  near(processCount(washSink), 2)
  && near(processCount(espresso), 2), {
  wash: processCount(washSink),
  espresso: processCount(espresso),
});
check('洗手池按 2 总人次计算水与污染水，同时输入 1 次使用/人次',
  near(totalAmount(washSink, 'Water', 'in'), 10)
  && near(totalAmount(washSink, 'DirtyWater', 'out'), 10)
  && near(perProcessAmount(washSink, 'WashSinkUse', 'in'), 1));
check('咖啡机按 2 总人次计算水与火椒粒，同时输入 1 次使用/人次',
  near(totalAmount(espresso, 'Water', 'in'), 2)
  && near(totalAmount(espresso, 'SpiceNut', 'in'), 2)
  && near(perProcessAmount(espresso, 'EspressoMachineUse', 'in'), 1));

const darkEspressoInputs = [
  perProcessAmount(espresso, 'Water', 'in'),
  perProcessAmount(espresso, 'SpiceNut', 'in'),
];
if (espresso) st().setDuplicantFacilityConfig(espresso, { lit: true });
const litEspressoInputs = [
  perProcessAmount(espresso, 'Water', 'in'),
  perProcessAmount(espresso, 'SpiceNut', 'in'),
];
check('设施光照 runtime 由设施节点自己保存，固定物理账本不变',
  processData(espresso)?.duplicantFacility?.lit === true
  && processData(espresso)?.duplicantFacility?.serviceScaleVersion === 2
  && litEspressoInputs.every((amount, index) => near(amount, darkEspressoInputs[index] ?? 0)), {
  runtime: processData(espresso)?.duplicantFacility,
  darkEspressoInputs,
  litEspressoInputs,
});

st().setBionicConfig(bionic, {
  ...DEFAULT_BIONIC_CONFIG,
  services: {
    washMode: 'none',
    drinkMode: 'none',
    receiveBites: false,
  },
});
check('关闭人物服务只移除人物端普通使用事件输出',
  portEdge(bionic, 'WashSinkUse', 'out') == null
  && portEdge(bionic, 'EspressoMachineUse', 'out') == null
  && portEdge(bionic, MOSQUITO_BITE_ID, 'in') == null
  && portEdge(bionic, 'BasicBooster', 'in') == null);
check('关闭人物服务不会删除独立存在的设施去向',
  processIds().includes('b:WashSink#0')
  && processIds().includes('b:EspressoMachine#0'),
  processIds());

console.log(failures === 0 ? '\n人物共享医疗/设施普通资源检查全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
