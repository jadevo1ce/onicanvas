import { allowUnusedEggsForUnrelatedSolverCheck } from './fixtures/legacySettlementForCheck';
allowUnusedEggsForUnrelatedSolverCheck();
// 普通交互资源端到端回归：
// node --import tsx src/solver/ordinaryInteractionFlows.check.ts
//
// 补足各专项模型检查之间最容易漏掉的一层：
// 物质能力搜索 → 原子放置 → 共用普通物质节点 → 求解器反推数量。
import {
  clearMaterialCapabilityIndexForChecks,
  materialPlacementIntents,
  type MaterialCapabilityDirection,
  type MaterialPlacementIntent,
} from '../calculation/capabilities/materialCapabilities';
import {
  MIMIKA_TENDING_ID,
  MOSQUITO_BITE_ID,
} from '../data/virtualResources';
import { useStore } from '../store';
import type { MaterialNodeData, ProcessNodeData } from '../types';

const st = () => useStore.getState();
let failures = 0;

function check(label: string, condition: boolean, detail?: unknown) {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}${condition || detail == null ? '' : ` ${JSON.stringify(detail)}`}`);
}

function intentFor(
  materialId: string,
  direction: MaterialCapabilityDirection,
  providerId: string,
  capabilityId: string,
  entityId: string,
): MaterialPlacementIntent {
  const intent = materialPlacementIntents(materialId, direction).find((candidate) => (
    candidate.providerId === providerId
    && candidate.capabilityId === capabilityId
    && candidate.process.entityId === entityId
  ));
  if (!intent) {
    throw new Error(`缺少能力：${materialId}/${direction}/${providerId}/${capabilityId}/${entityId}`);
  }
  return intent;
}

function processData(nodeId: string | undefined): ProcessNodeData | undefined {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'process' ? node.data as ProcessNodeData : undefined;
}

function materialIdOf(nodeId: string): string | undefined {
  const node = st().nodes.find((candidate) => candidate.id === nodeId);
  return node?.data.kind === 'material'
    ? (node.data as MaterialNodeData).materialId
    : undefined;
}

function portEdge(
  processNodeId: string | undefined,
  materialId: string,
  direction: 'input' | 'output',
) {
  return st().edges.find((edge) => (
    direction === 'input'
      ? edge.target === processNodeId && materialIdOf(edge.source) === materialId
      : edge.source === processNodeId && materialIdOf(edge.target) === materialId
  ));
}

function processCount(nodeId: string | undefined): number | undefined {
  return processData(nodeId)?.count;
}

function ordinaryEdge(edge: ReturnType<typeof portEdge>): boolean {
  if (!edge) return false;
  const data = (edge.data ?? {}) as Record<string, unknown>;
  return ![
    'link',
    'pollLink',
    'biteLink',
    'princeLink',
    'dupeFacilityLink',
    'minionFacilityLink',
  ].some((flag) => Object.prototype.hasOwnProperty.call(data, flag))
    && data.pending !== true;
}

function near(actual: number | undefined, expected: number, epsilon = 1e-8): boolean {
  return actual != null && Math.abs(actual - expected) <= epsilon;
}

clearMaterialCapabilityIndexForChecks();

console.log('\n— 拟芽完整生命周期 → 拟蛾照料 → 植物 —');
{
  st().resetCanvas();
  const tendingMaterial = st().addMaterialNode(MIMIKA_TENDING_ID, { x: 0, y: 0 });
  const consumerIntent = intentFor(
    MIMIKA_TENDING_ID,
    'input',
    'plant',
    'mimika-pollination',
    'PrickleFlower',
  );
  const providerIntent = intentFor(
    MIMIKA_TENDING_ID,
    'output',
    'plant',
    'mimika-full-lifecycle',
    'ButterflyPlant',
  );
  const consumer = st().addMaterialPlacementIntent(tendingMaterial, consumerIntent);
  const provider = st().addMaterialPlacementIntent(tendingMaterial, providerIntent);
  if (consumer) st().setProcessCount(consumer, 20);

  const tendingNode = st().nodes.find((node) => node.id === tendingMaterial);
  check('照料能力的输入和输出原子放置复用同一个普通物质节点',
    portEdge(consumer, MIMIKA_TENDING_ID, 'input')?.source === tendingMaterial
    && portEdge(provider, MIMIKA_TENDING_ID, 'output')?.target === tendingMaterial
    && ordinaryEdge(portEdge(consumer, MIMIKA_TENDING_ID, 'input'))
    && ordinaryEdge(portEdge(provider, MIMIKA_TENDING_ID, 'output')));
  check('普通交互物质不暗中附加自动平衡边界',
    tendingNode?.data.kind === 'material'
    && (tendingNode.data as MaterialNodeData).externalPort == null,
    tendingNode?.data);
  check('20 株每周期各需 1 次，按每株拟芽 10 次反推 2 株',
    near(processCount(provider), 2),
    processCount(provider));
  check('20→2整数闭环通过完整验证，不借临时整数钉值发布未验证规模',
    st().solveTrace?.status === 'determined' && st().solveTrace?.verification?.complete === true,
    st().solveTrace);
  check('从照料来源能力放置的拟芽采用完整生命周期且默认开启照料',
    processData(provider)?.plant?.mimikaOutput === 'seed'
    && processData(provider)?.plant?.provideTending === true,
    processData(provider)?.plant);
  check('完整生命周期产拟种，不把同一批拟蛾重复计为活体输出',
    !!portEdge(provider, 'ButterflyPlantSeed', 'output')
    && !portEdge(provider, 'Butterfly', 'output'));
  check('完整照料闭环可求解且不依赖旧联系边',
    st().conflict == null
    && st().edges.every((edge) => ordinaryEdge(edge)
      || materialIdOf(edge.source) !== MIMIKA_TENDING_ID
      && materialIdOf(edge.target) !== MIMIKA_TENDING_ID),
    st().conflict);
}

console.log('\n— 拟芽同时输出拟蛾与照料 → 露饵花 —');
{
  st().resetCanvas();
  const butterflyMaterial = st().addMaterialNode('Butterfly', { x: 0, y: 0 });
  const flyTrapIntent = intentFor(
    'Butterfly',
    'input',
    'plant',
    'carnivore-prey-Butterfly',
    'FlyTrapPlant',
  );
  const mimikaIntent = intentFor(
    'Butterfly',
    'output',
    'plant',
    'mimika-live-output',
    'ButterflyPlant',
  );
  const flyTrap = st().addMaterialPlacementIntent(butterflyMaterial, flyTrapIntent);
  const mimika = st().addMaterialPlacementIntent(butterflyMaterial, mimikaIntent);
  const flyTrapPlant = processData(flyTrap)?.plant;
  if (flyTrap && flyTrapPlant) {
    st().setPlantConfig(flyTrap, { ...flyTrapPlant, pollination: 'mimika' });
  }
  if (flyTrap) st().setProcessCount(flyTrap, 12);
  const tendingMaterial = st().nodes.find((node) =>
    node.data.kind === 'material'
    && (node.data as MaterialNodeData).materialId === MIMIKA_TENDING_ID);

  check('拟蛾的来源与去向能力能原子放置到同一个普通物质节点',
    portEdge(flyTrap, 'Butterfly', 'input')?.source === butterflyMaterial
    && portEdge(mimika, 'Butterfly', 'output')?.target === butterflyMaterial
    && ordinaryEdge(portEdge(flyTrap, 'Butterfly', 'input'))
    && ordinaryEdge(portEdge(mimika, 'Butterfly', 'output')));
  check('露饵花能力写入拟蛾猎物并实际生成琥珀输出',
    processData(flyTrap)?.plant?.prey === 'Butterfly'
    && !!portEdge(flyTrap, 'Amber', 'output'),
    processData(flyTrap)?.plant);
  check('12 株露饵花接受照料后消化加速 25%，按整数株反推 7 株拟芽',
    near(processCount(mimika), 7),
    processCount(mimika));
  check('拟芽输出拟蛾时仍可同时输出拟蛾照料',
    processData(mimika)?.plant?.mimikaOutput === 'live'
    && processData(mimika)?.plant?.provideTending === true
    && portEdge(mimika, MIMIKA_TENDING_ID, 'output')?.target === tendingMaterial?.id
    && !portEdge(mimika, 'ButterflyPlantSeed', 'output'),
    processData(mimika)?.plant);
  check('同一批露饵花可以既吃拟蛾又接受拟蛾照料',
    processData(flyTrap)?.plant?.prey === 'Butterfly'
    && processData(flyTrap)?.plant?.pollination === 'mimika'
    && portEdge(flyTrap, MIMIKA_TENDING_ID, 'input')?.source === tendingMaterial?.id,
    processData(flyTrap)?.plant);
  check('拟蛾捕食与照料组合可求解',
    st().conflict == null
    && st().nodes.find((node) => node.id === butterflyMaterial)?.data.kind === 'material'
    && (st().nodes.find((node) => node.id === butterflyMaterial)?.data as MaterialNodeData).externalPort == null,
    st().conflict);
  const liveWithTending = processData(mimika)?.plant;
  if (mimika && liveWithTending) {
    st().setPlantConfig(mimika, { ...liveWithTending, provideTending: false });
  }
  check('关闭拟蛾照料只移除照料端口，不改变拟蛾输出选择',
    processData(mimika)?.plant?.mimikaOutput === 'live'
    && processData(mimika)?.plant?.provideTending === false
    && !!portEdge(mimika, 'Butterfly', 'output')
    && !portEdge(mimika, MIMIKA_TENDING_ID, 'output'),
    processData(mimika)?.plant);
}

console.log('\n— 蚋虱叮咬 → 小动物 —');
{
  st().resetCanvas();
  const biteMaterial = st().addMaterialNode(MOSQUITO_BITE_ID, { x: 0, y: 0 });
  const mosquitoIntent = intentFor(
    MOSQUITO_BITE_ID,
    'output',
    'critter',
    'provide-mosquito-bites',
    'Mosquito',
  );
  const hatchIntent = intentFor(
    MOSQUITO_BITE_ID,
    'input',
    'critter',
    'receive-mosquito-bites',
    'Hatch',
  );
  const mosquito = st().addMaterialPlacementIntent(biteMaterial, mosquitoIntent);
  const hatch = st().addMaterialPlacementIntent(biteMaterial, hatchIntent);
  if (hatch) st().setProcessCount(hatch, 3);

  check('叮咬供需能力能被搜索并原子放置到同一个普通物质节点',
    portEdge(mosquito, MOSQUITO_BITE_ID, 'output')?.target === biteMaterial
    && portEdge(hatch, MOSQUITO_BITE_ID, 'input')?.source === biteMaterial
    && ordinaryEdge(portEdge(mosquito, MOSQUITO_BITE_ID, 'output'))
    && ordinaryEdge(portEdge(hatch, MOSQUITO_BITE_ID, 'input')));
  check('能力配置分别开启提供和接受叮咬',
    processData(mosquito)?.critter?.provideBites === true
    && processData(hatch)?.critter?.receiveBites === true,
    {
      mosquito: processData(mosquito)?.critter,
      hatch: processData(hatch)?.critter,
    });
  check('3 只目标每周期各需 2 次，按蚋虱每只 1 次反推 6 只',
    near(processCount(mosquito), 6),
    processCount(mosquito));
  check('叮咬闭环不生成 biteLink，也不暗中添加平衡断点',
    !st().edges.some((edge) => (
      (edge.data as { biteLink?: boolean } | undefined)?.biteLink === true
    ))
    && (st().nodes.find((node) => node.id === biteMaterial)?.data as MaterialNodeData | undefined)?.externalPort == null);
  check('叮咬闭环可由普通求解器独立闭合',
    st().conflict == null,
    st().conflict);
}

console.log(failures === 0
  ? '\n普通交互资源端到端检查全部通过 ✅'
  : `\n普通交互资源端到端检查：${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
