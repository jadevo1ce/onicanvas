import {
  eggConversionsOf,
  isEggConversion,
  processes,
  processesConsuming,
  processesProducing,
} from '../../data/processes';
import { isPlantGrowthMaterial } from '../../data/database';
import { canTemperatureChangeMaterial, isTemperatureChangeProcessId } from '../../data/heatModel';
import {
  operationalPlantConfig,
  plantCalculationRecord,
} from '../../data/plantModel';
import {
  builtInCalculationProviders,
  builtInCalculationRuntime,
} from '../providers/registry';
import { catalogProviderConfig, processIdentity } from '../providers/processConfig';
import { materialDiscoveryExclusionReason, materialPlacementIntents } from './materialCapabilities';

type Gap = Readonly<{
  providerId: string;
  processId: string;
  entityId: string;
  direction: 'input' | 'output';
  materialId: string;
  role: string;
  scenarioId: string;
  scenarioLabel: string;
}>;

const candidateEntityCache = new Map<string, ReadonlySet<string>>();

function materialDetailCandidateEntities(
  materialId: string,
  direction: 'input' | 'output',
): ReadonlySet<string> {
  const key = `${direction}:${materialId}`;
  const cached = candidateEntityCache.get(key);
  if (cached) return cached;
  const catalog = direction === 'output'
    ? processesProducing(materialId)
    : [
      ...processesConsuming(materialId).filter((process) => !isEggConversion(process.id)),
      ...eggConversionsOf(materialId),
    ];
  const entities = new Set([
    ...catalog.map((process) => process.entityId),
    ...materialPlacementIntents(materialId, direction).map((intent) => intent.process.entityId),
  ]);
  candidateEntityCache.set(key, entities);
  return entities;
}

function specialCandidateCovers(gap: Gap): boolean {
  if (
    gap.providerId === 'plant'
    && gap.direction === 'output'
    && gap.materialId === gap.entityId
    && isPlantGrowthMaterial(gap.materialId)
  ) {
    const process = processes.find((candidate) => candidate.id === gap.processId);
    if (!process || process.kind !== 'plant') return false;
    const config = {
      ...operationalPlantConfig(process.entityId),
      output: 'growth' as const,
    };
    return plantCalculationRecord(process.entityId, config).ports.outputs
      .some((port) => port.materialId === gap.materialId);
  }
  return isTemperatureChangeProcessId(gap.processId)
    && gap.materialId !== 'Heat'
    && canTemperatureChangeMaterial(gap.materialId);
}

function delegatedReason(gap: Gap): string | undefined {
  if (gap.providerId === 'critter' && gap.scenarioId === 'puft-prince-nearby') {
    return '飞鱼贵族由 prince relation 原子维护，不能退化为单节点配置';
  }
  if (gap.providerId !== 'duplicant') return undefined;
  if (
    (gap.direction === 'input' && (gap.materialId === 'Water' || gap.materialId === 'Dirt'))
    || (gap.direction === 'output' && (gap.materialId === 'DirtyWater' || gap.materialId === 'ToxicSand'))
  ) {
    return '排泄账本由独立厕所设施过程承接';
  }
  return undefined;
}

function hiddenReason(gap: Gap): string | undefined {
  const excluded = materialDiscoveryExclusionReason(gap);
  if (excluded) return excluded;
  if (
    gap.providerId === 'critter'
    && gap.direction === 'input'
    && gap.scenarioId === 'external-egg-loop'
  ) {
    return '外部蛋循环只保留为已落地养殖节点的进阶显示设置，不进入蛋物质候选';
  }
  if (
    gap.providerId === 'critter'
    && gap.direction === 'input'
    && gap.scenarioId === 'tame-miserable-boundary'
  ) {
    return '痛苦边界是手动极端状态；蛋物质默认去向只发布真实的未喂食郁闷养殖';
  }
  if (
    gap.materialId === 'Heat'
    && (gap.providerId === 'thermal-transition' || gap.providerId === 'temperature-change')
  ) {
    return 'Heat 必须依附同一相变/温度配置的物质上下文';
  }
  return undefined;
}

const unclassified = new Map<string, Gap & { scenarios: Set<string> }>();
const delegated = new Map<string, number>();
const hidden = new Map<string, number>();

for (const process of processes) {
  if (process.canvasMode === 'driver') continue;
  const provider = builtInCalculationProviders.get(process.calculation.providerId);
  const identity = processIdentity(process);
  const scenarios = provider.scenarios(identity, catalogProviderConfig(process));
  for (const scenario of scenarios) {
    const bundle = builtInCalculationRuntime.evaluate(process.calculation.providerId, {
      identity,
      config: scenario.config,
      gameDataVersion: 'builtin',
      activeRecipeIds: scenario.activeRecipeIds ?? [process.id],
      ...(scenario.graphContext ? { graphContext: scenario.graphContext } : {}),
    });
    for (const port of bundle.visiblePorts) {
      const gap: Gap = {
        providerId: process.calculation.providerId,
        processId: process.id,
        entityId: process.entityId,
        direction: port.direction,
        materialId: port.materialId,
        role: port.role,
        scenarioId: scenario.scenarioId,
        scenarioLabel: scenario.label,
      };
      if (materialDetailCandidateEntities(port.materialId, port.direction).has(process.entityId)) continue;
      if (specialCandidateCovers(gap)) continue;
      const delegatedBy = delegatedReason(gap);
      if (delegatedBy) {
        delegated.set(delegatedBy, (delegated.get(delegatedBy) ?? 0) + 1);
        continue;
      }
      const hiddenBy = hiddenReason(gap);
      if (hiddenBy) {
        hidden.set(hiddenBy, (hidden.get(hiddenBy) ?? 0) + 1);
        continue;
      }
      const key = [
        gap.providerId,
        gap.entityId,
        gap.direction,
        gap.materialId,
        gap.role,
      ].join('|');
      const existing = unclassified.get(key) ?? { ...gap, scenarios: new Set<string>() };
      existing.scenarios.add(`${scenario.scenarioId}:${scenario.label}`);
      unclassified.set(key, existing);
    }
  }
}

const details = [...unclassified.values()].slice(0, 30).map((gap) => ({
  providerId: gap.providerId,
  processId: gap.processId,
  entityId: gap.entityId,
  direction: gap.direction,
  materialId: gap.materialId,
  role: gap.role,
  scenarios: [...gap.scenarios],
}));

const gardenFoodPlant = processes.find((process) => process.id === 'p:GardenFoodPlant');
const gardenGrowthConfig = gardenFoodPlant
  ? {
      ...operationalPlantConfig(gardenFoodPlant.entityId),
      output: 'growth' as const,
    }
  : undefined;
const gardenGrowthPorts = gardenFoodPlant && gardenGrowthConfig
  ? plantCalculationRecord(gardenFoodPlant.entityId, gardenGrowthConfig).ports.outputs
  : [];
const gardenGrowthCandidateOk = (
  gardenFoodPlant?.kind === 'plant'
  && gardenGrowthConfig?.pollination === 'mimika'
  && gardenGrowthPorts.some((port) => port.materialId === 'GardenFoodPlant')
);
console.log(`${gardenGrowthCandidateOk ? '✅' : '❌'} 汗甜玉米生长度入口复用可运行授粉配置并真实输出目标植物`);
if (!gardenGrowthCandidateOk) {
  console.log(JSON.stringify({
    config: gardenGrowthConfig,
    outputs: gardenGrowthPorts.map((port) => ({
      materialId: port.materialId,
      rate: port.rate,
    })),
  }, null, 2));
}

const ok = unclassified.size === 0 && gardenGrowthCandidateOk;
console.log(`${ok ? '✅' : '❌'} Provider 动态端口全部归入 capability / special / delegated / hidden`);
console.log(`   delegated=${[...delegated.values()].reduce((sum, value) => sum + value, 0)}, hidden=${[...hidden.values()].reduce((sum, value) => sum + value, 0)}, unclassified=${unclassified.size}`);
if (!ok) console.log(JSON.stringify(details, null, 2));
console.log(ok
  ? '\n物质发现覆盖门禁：全部通过 ✅'
  : `\n物质发现覆盖门禁：${unclassified.size} 个未分类实体端口，生长度入口=${gardenGrowthCandidateOk ? '通过' : '失败'} ❌`);
process.exit(ok ? 0 : 1);
