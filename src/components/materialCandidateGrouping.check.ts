import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { materialPlacementIntents } from '../calculation/capabilities/materialCapabilities';
import { i18n, initializeI18n } from '../i18n';
import {
  driverTransformsConsuming,
  driverTransformsProducing,
  groupByEntity,
  processes,
  processesConsuming,
  processesProducing,
} from '../data/processes';
import {
  AUTO_OPERATION_GROUP_THRESHOLD,
  DIGGING_ACTION_ICON,
  capabilityCandidateOperation,
  driverTransformCandidateOperation,
  entityInputCandidateOperation,
  groupMaterialCandidatesByOperation,
  isFacilityCapabilityShadowedByCatalogProcess,
  processCandidateOperation,
  splitEntityGroupByCandidateOperation,
  transitionCandidateActionLabel,
  transitionCandidateOperation,
  transitionCandidateTileName,
  type MaterialCandidateOperation,
} from './materialCandidateGrouping';

let failures = 0;
function check(label: string, condition: boolean, detail?: unknown) {
  if (condition) console.log(`✅ ${label}`);
  else {
    failures += 1;
    console.error(`❌ ${label}`, detail ?? '');
  }
}

type TestCandidate = {
  id: string;
  operation?: MaterialCandidateOperation;
};

const operation = Object.freeze({ id: 'test:operation', label: '统一操作' });
const three = Array.from({ length: AUTO_OPERATION_GROUP_THRESHOLD }, (_, index): TestCandidate => ({
  id: `small-${index}`,
  operation,
}));
const four = [...three, { id: 'large-3', operation }];

check(
  '三个候选保持平铺',
  groupMaterialCandidatesByOperation(three).every((entry) => entry.kind === 'candidate'),
);
const groupedFour = groupMaterialCandidatesByOperation(four);
check(
  '超过三个同操作候选自动折叠一次',
  groupedFour.length === 1
  && groupedFour[0].kind === 'operation'
  && groupedFour[0].candidates.length === 4,
  groupedFour,
);

const plainBefore: TestCandidate = { id: 'plain-before' };
const plainAfter: TestCandidate = { id: 'plain-after' };
const ordered = groupMaterialCandidatesByOperation([plainBefore, ...four, plainAfter]);
check(
  '自动折叠保留首次出现位置和未分组候选顺序',
  ordered.length === 3
  && ordered[0].kind === 'candidate'
  && ordered[0].candidate.id === plainBefore.id
  && ordered[1].kind === 'operation'
  && ordered[2].kind === 'candidate'
  && ordered[2].candidate.id === plainAfter.id,
  ordered,
);

const spoilTransforms = driverTransformsProducing('RotPile')
  .filter((transform) => transform.id.startsWith('spoil:'));
const spoilOperations = new Set(spoilTransforms.map((transform) => (
  driverTransformCandidateOperation(transform).id
)));
check(
  '全部食物腐烂驱动共享一个稳定操作身份',
  spoilTransforms.length > AUTO_OPERATION_GROUP_THRESHOLD && spoilOperations.size === 1,
  { transforms: spoilTransforms.length, operations: [...spoilOperations] },
);

const dirtMining = driverTransformsProducing('Dirt')
  .find((transform) => transform.id === 'dig:Dirt');
const miningOperation = dirtMining ? driverTransformCandidateOperation(dirtMining) : undefined;
check(
  '挖掘候选统一使用存在于资源目录的游戏铲子动作图标',
  miningOperation?.id === 'driver:dig:挖掘'
  && miningOperation.label === '挖掘'
  && miningOperation.icon === DIGGING_ACTION_ICON
  && existsSync(join(process.cwd(), 'public', DIGGING_ACTION_ICON.replace(/^\//, ''))),
  miningOperation,
);

const mutationIntents = materialPlacementIntents('RotPile', 'output');
const mutationOperations = new Set(mutationIntents.map((intent) => (
  capabilityCandidateOperation(intent).id
)));
check(
  '全部旺盛变异意图共享一个稳定操作身份',
  mutationIntents.length > AUTO_OPERATION_GROUP_THRESHOLD && mutationOperations.size === 1,
  { intents: mutationIntents.length, operations: [...mutationOperations] },
);

const showerUseDestProcesses = processesConsuming('ShowerUse');
const showerUseCapability = materialPlacementIntents('ShowerUse', 'input')
  .find((intent) => intent.process.id === 'b:Shower#0');
check(
  '设施使用去向的 Provider 能力被同一普通过程卡遮蔽以避免重复',
  showerUseCapability != null
  && isFacilityCapabilityShadowedByCatalogProcess(showerUseCapability, showerUseDestProcesses),
  { showerUseCapability, showerUseDestProcesses: showerUseDestProcesses.map((process) => process.id) },
);
check(
  '动态植物能力不会被设施专用去重规则误删',
  mutationIntents.length > 0
  && mutationIntents.every((intent) => (
    !isFacilityCapabilityShadowedByCatalogProcess(intent, processesProducing('RotPile'))
  )),
);

const merpipCull = 'cull:SquirrelAquaticEgg';
const merpipNatural = 'deact:SquirrelAquaticEgg';
const eggSourceCases = [
  { materialId: 'Meat', expected: 29, grouped: true },
  { materialId: 'FishMeat', expected: 6, additional: merpipCull, grouped: true },
  { materialId: 'ShellfishMeat', expected: 4, grouped: true },
  { materialId: 'PrehistoricPacuFillet', expected: 1, grouped: false },
  { materialId: 'SquidMeat', expected: 1, grouped: false },
];
for (const testCase of eggSourceCases) {
  const eggProcesses = processesProducing(testCase.materialId)
    .filter((process) => process.calculation.providerId === 'egg-transform');
  const original = eggProcesses.filter((process) => process.id !== testCase.additional);
  const added = eggProcesses.filter((process) => process.id === testCase.additional);
  const entries = groupMaterialCandidatesByOperation(eggProcesses.map((process) => ({
    id: process.id,
    operation: processCandidateOperation(process),
  })));
  check(
    `${testCase.materialId} 的孵化屠宰蛋来源按统一阈值展示`,
    original.length === testCase.expected && added.length === (testCase.additional ? 1 : 0)
    && (testCase.grouped
      ? entries.length === 1
        && entries[0].kind === 'operation'
        && entries[0].operation.label === '孵化屠宰'
        && entries[0].candidates.length === eggProcesses.length
      : entries.every((entry) => entry.kind === 'candidate')),
    { processes: eggProcesses.map((process) => process.id), entries },
  );
}

const eggShellProcesses = processesProducing('EggShell')
  .filter((process) => process.calculation.providerId === 'egg-transform');
const eggShellEntityGroups = groupByEntity(eggShellProcesses);
const eggShellCandidates = eggShellEntityGroups
  .flatMap(splitEntityGroupByCandidateOperation)
  .map((group) => ({
    id: group.candidateKey,
    operation: group.operation,
    recipeIds: group.recipes.map((recipe) => recipe.id),
  }));
const groupedEggShellCandidates = groupMaterialCandidatesByOperation(eggShellCandidates);
const eggShellOperationGroups = groupedEggShellCandidates.filter((entry) => entry.kind === 'operation');
const eggShellOperationCounts = new Map(
  eggShellOperationGroups.map((entry) => [entry.operation.label, entry.candidates.length]),
);
check(
  '蛋壳生产路径在实体聚合后仍保留两种蛋转换操作',
  eggShellProcesses.filter((process) => process.id !== merpipNatural && process.id !== merpipCull).length === 94
  && eggShellProcesses.length === 96
  && eggShellEntityGroups.length === 48
  && eggShellEntityGroups.every((group) => group.recipes.length === 2)
  && eggShellCandidates.length === 96
  && groupedEggShellCandidates.length === 2
  && eggShellOperationCounts.get('自然失活') === 48
  && eggShellOperationCounts.get('孵化屠宰') === 48
  && eggShellEntityGroups.some((group) => group.entityId === 'SquirrelAquaticEgg'
    && group.recipes.some((recipe) => recipe.id === merpipNatural)
    && group.recipes.some((recipe) => recipe.id === merpipCull))
  && eggShellOperationGroups.some((entry) => entry.operation.label === '自然失活'
    && entry.candidates.some((candidate) => candidate.recipeIds.includes(merpipNatural)))
  && eggShellOperationGroups.some((entry) => entry.operation.label === '孵化屠宰'
    && entry.candidates.some((candidate) => candidate.recipeIds.includes(merpipCull))),
  {
    processes: eggShellProcesses.length,
    entityGroups: eggShellEntityGroups.length,
    candidates: eggShellCandidates.length,
    entries: groupedEggShellCandidates.map((entry) => (
      entry.kind === 'operation'
        ? { kind: entry.kind, label: entry.operation.label, candidates: entry.candidates.length }
        : { kind: entry.kind, id: entry.candidate.id }
    )),
  },
);

const transitionMaterials = new Set(
  processes
    .filter((process) => process.kind === 'transition')
    .flatMap((process) => [...process.inputs, ...process.outputs])
    .map((port) => port.materialId),
);
const foldableTransitionMaterialSides: Array<{
  materialId: string;
  side: 'source' | 'dest';
  operationId: string;
  candidates: number;
}> = [];
for (const materialId of transitionMaterials) {
  for (const side of ['source', 'dest'] as const) {
    const transitions = (side === 'source'
      ? processesProducing(materialId)
      : processesConsuming(materialId))
      .filter((process) => process.kind === 'transition');
    const counts = new Map<string, number>();
    for (const process of transitions) {
      const operationId = transitionCandidateOperation(process).id;
      counts.set(operationId, (counts.get(operationId) ?? 0) + 1);
    }
    for (const [operationId, candidates] of counts) {
      if (candidates > AUTO_OPERATION_GROUP_THRESHOLD) {
        foldableTransitionMaterialSides.push({ materialId, side, operationId, candidates });
      }
    }
  }
}
check(
  '至少二十个物质相变候选集超过阈值并可自动折叠',
  foldableTransitionMaterialSides.length >= 20,
  foldableTransitionMaterialSides,
);

const transitionFamilyCases = [
  {
    process: processes.find((candidate) => candidate.id === 't:Water>Steam'),
    expectedId: 'process:thermal-transition:material-phase',
    expectedLabel: '物质相变',
  },
  {
    process: processes.find((candidate) => candidate.id === 't:OxyRock>Oxygen'),
    expectedId: 'process:thermal-transition:sublimation',
    expectedLabel: '升华',
  },
  {
    process: processes.find((candidate) => candidate.kind === 'transition'
      && candidate.id.startsWith('t:')
      && candidate.inputs[0]?.itemMaterial),
    expectedId: 'process:thermal-transition:item-melting',
    expectedLabel: '物品熔化',
  },
  {
    process: processes.find((candidate) => candidate.kind === 'transition'
      && candidate.id.startsWith('tf:')),
    expectedId: 'process:thermal-transition:forced-load',
    expectedLabel: '强制相变',
  },
];
check(
  '普通相变、升华、物品熔化、强制相变使用互不混合的操作身份',
  transitionFamilyCases.every(({ process, expectedId, expectedLabel }) => (
    process != null
    && transitionCandidateOperation(process).id === expectedId
    && transitionCandidateOperation(process).label === expectedLabel
  ))
  && new Set(transitionFamilyCases.map(({ process }) => (
    process ? transitionCandidateOperation(process).id : undefined
  ))).size === 4,
  transitionFamilyCases.map(({ process, expectedId }) => ({
    processId: process?.id,
    expectedId,
    operation: process ? transitionCandidateOperation(process) : undefined,
  })),
);
const oxyliteSublimation = processes.find((candidate) => candidate.id === 't:OxyRock>Oxygen');
check(
  '氧石候选卡片动作名保持为升华',
  !!oxyliteSublimation && transitionCandidateActionLabel(oxyliteSublimation) === '升华',
  oxyliteSublimation && transitionCandidateActionLabel(oxyliteSublimation),
);

const consumedMaterialIds = new Set(
  processes.flatMap((process) => process.inputs.map((port) => port.materialId)),
);
const foldableCritterFoods: Array<{ materialId: string; candidates: number }> = [];
for (const materialId of consumedMaterialIds) {
  const groups = groupByEntity(
    processesConsuming(materialId).filter((process) => process.kind === 'critter'),
  );
  const candidates = groups.map((group) => ({
    entityId: group.entityId,
    operation: entityInputCandidateOperation(group, 'dest'),
  }));
  const entries = groupMaterialCandidatesByOperation(candidates);
  if (groups.length > AUTO_OPERATION_GROUP_THRESHOLD
    && entries.length === 1
    && entries[0].kind === 'operation'
    && entries[0].operation.label === '小动物饲喂') {
    foldableCritterFoods.push({ materialId, candidates: groups.length });
  }
}
check(
  '二十六种多小动物食物在去处侧统一折叠为小动物饲喂',
  foldableCritterFoods.length === 26,
  foldableCritterFoods,
);

const critterSourceGroups = [...new Set(
  processes.flatMap((process) => process.outputs.map((port) => port.materialId)),
)].flatMap((materialId) => (
  groupByEntity(processesProducing(materialId).filter((process) => process.kind === 'critter'))
));
check(
  '小动物来源侧不赋饲喂操作，避免把产物食谱粗暴合并',
  critterSourceGroups.length > 0
  && critterSourceGroups.every((group) => entityInputCandidateOperation(group, 'source') == null),
  { groups: critterSourceGroups.length },
);

const plantInputCases = ['Dirt', 'DirtyWater', 'Sulfur'];
for (const materialId of plantInputCases) {
  const groups = groupByEntity(
    processesConsuming(materialId).filter((process) => process.kind === 'plant'),
  );
  const entries = groupMaterialCandidatesByOperation(groups.map((group) => ({
    entityId: group.entityId,
    operation: entityInputCandidateOperation(group, 'dest'),
  })));
  check(
    `${materialId} 的多植物去处折叠为植物培育`,
    groups.length > AUTO_OPERATION_GROUP_THRESHOLD
    && entries.length === 1
    && entries[0].kind === 'operation'
    && entries[0].operation.label === '植物培育',
    { groups: groups.length, entries },
  );
}
check(
  '植物来源侧不赋培育操作',
  processes
    .filter((process) => process.kind === 'plant')
    .every((process) => entityInputCandidateOperation({
      kind: process.kind,
    }, 'source') == null),
);

const hatchToAdult = driverTransformsConsuming('HatchEgg')
  .find((transform) => transform.id === 'hatch:adult:HatchEgg');
const waterToSteam = processes.find((process) => process.id === 't:Water>Steam');
const forcedTransition = processes.find((process) => (
  process.kind === 'transition' && process.id.startsWith('tf:')
));
check('中文孵化与相变候选保持现有名称和语序',
  hatchToAdult != null
  && driverTransformCandidateOperation(hatchToAdult).label === '孵化成体'
  && waterToSteam != null
  && transitionCandidateTileName(waterToSteam, 'source', '水') === '水相变'
  && transitionCandidateTileName(waterToSteam, 'dest', '蒸汽') === '相变为蒸汽');

await initializeI18n();
await i18n.changeLanguage('en');
check('英文孵化成年动作使用 Hatch to Adult',
  hatchToAdult != null
  && driverTransformCandidateOperation(hatchToAdult).label === 'Hatch to Adult');
check('英文相变动作和来源/去处卡名使用自然语序',
  waterToSteam != null
  && transitionCandidateActionLabel(waterToSteam) === 'Phase Transition'
  && transitionCandidateTileName(waterToSteam, 'source', 'Water') === 'Water Phase Transition'
  && transitionCandidateTileName(waterToSteam, 'dest', 'Steam') === 'Phase Transition to Steam'
  && forcedTransition != null
  && transitionCandidateActionLabel(forcedTransition) === 'Forced Phase Transition');
check('未知变换文案不猜译', driverTransformCandidateOperation({
  id: 'hatch:adult:user-defined', short: 'Custom Hatch Text', icon: undefined,
}).label === 'Custom Hatch Text');
await i18n.changeLanguage('zh-CN');
check('切回中文后相变动作恢复原文',
  waterToSteam != null
  && transitionCandidateActionLabel(waterToSteam) === '相变');

if (failures > 0) process.exitCode = 1;
else console.log('\n物质候选统一操作自动分组全部通过 ✅');
