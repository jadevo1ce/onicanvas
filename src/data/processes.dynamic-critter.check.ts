// 小动物动态端口的物质候选回归：pnpm exec tsx src/data/processes.dynamic-critter.check.ts
import {
  defaultCritterPortsForProcess,
  processes,
  processesConsuming,
  processesProducing,
  type Process,
} from './processes';

let failures = 0;
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || !detail ? '' : `：${detail}`}`);
  if (!ok) failures++;
};

const critterProcesses = processes.filter((process) => process.kind === 'critter');
const ids = (items: Process[]) => items.map((process) => process.id).sort();
const sameIds = (actual: Process[], expected: Process[]) => (
  JSON.stringify(ids(actual)) === JSON.stringify(ids(expected))
);
const effectiveMatches = (materialId: string, side: 'inputs' | 'outputs') => (
  critterProcesses.filter((process) => (
    defaultCritterPortsForProcess(process)?.[side]
      .some((port) => port.materialId === materialId)
  ))
);

const outputMaterials = new Set(critterProcesses.flatMap((process) => (
  defaultCritterPortsForProcess(process)?.outputs.map((port) => port.materialId) ?? []
)));
const inputMaterials = new Set(critterProcesses.flatMap((process) => (
  defaultCritterPortsForProcess(process)?.inputs.map((port) => port.materialId) ?? []
)));

const outputFailures: string[] = [];
for (const materialId of outputMaterials) {
  const actual = processesProducing(materialId).filter((process) => process.kind === 'critter');
  const expected = effectiveMatches(materialId, 'outputs');
  if (!sameIds(actual, expected)) {
    outputFailures.push(`${materialId}: actual=${ids(actual).join(',')} expected=${ids(expected).join(',')}`);
  }
}
check(
  `全部 ${outputMaterials.size} 种默认养殖输出都能反查来源`,
  outputFailures.length === 0,
  outputFailures.slice(0, 10).join('\n'),
);

const inputFailures: string[] = [];
for (const materialId of inputMaterials) {
  const actual = processesConsuming(materialId).filter((process) => process.kind === 'critter');
  const expected = effectiveMatches(materialId, 'inputs');
  if (!sameIds(actual, expected)) {
    inputFailures.push(`${materialId}: actual=${ids(actual).join(',')} expected=${ids(expected).join(',')}`);
  }
}
check(
  `全部 ${inputMaterials.size} 种默认养殖输入都能反查去处`,
  inputFailures.length === 0,
  inputFailures.slice(0, 10).join('\n'),
);

for (const [materialId, expectedEntities] of [
  ['FishMeat', ['PufferFish', 'Pacu', 'ParrotFish', 'SeaHorse', 'PacuCleaner', 'PacuTropical']],
  ['Meat', ['Hatch', 'Drecko']],
  ['EggShell', ['Hatch', 'Squirrel']],
] as const) {
  const entities = new Set(
    processesProducing(materialId)
      .filter((process) => process.kind === 'critter')
      .map((process) => process.entityId),
  );
  const missing = expectedEntities.filter((entityId) => !entities.has(entityId));
  check(
    `${materialId} 显示代表性养殖来源`,
    missing.length === 0,
    `missing=${missing.join(',')}`,
  );
}

console.log(failures === 0
  ? '\n小动物动态物质候选：全部通过 ✅'
  : `\n小动物动态物质候选：${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
