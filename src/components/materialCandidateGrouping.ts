import type { MaterialPlacementIntent } from '../calculation/capabilities/materialCapabilities';
import { nameOf } from '../data/database';
import type { DriverTransform, EntityGroup, Process } from '../data/processes';
import { transitionForProcessId } from '../data/heatModel';
import { activeLocale } from '../i18n';
import type { SupportedLocale } from '../i18n';
import { localizedProcessTitle, officialGameName } from '../i18n/game';
import { virtualResourceOf } from '../data/virtualResources';

export const AUTO_OPERATION_GROUP_THRESHOLD = 3;
/** 游戏 ToolMenu 为挖掘命令注册的官方 Sprite：icon_action_dig。 */
export const DIGGING_ACTION_ICON = '/oni-icons/action/dig.png';

const localized = (
  zhCN: string,
  en: string,
  locale: SupportedLocale = activeLocale(),
): string => locale === 'en' ? en : zhCN;

const HAN_TEXT = /[\u3400-\u9fff\uf900-\ufaff]/;
const MATERIAL_PRESENTATION_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  RotPile: 'Rot Pile',
  SeaFairy: 'Kelpole',
  TemperatureChange: 'Temperature Change',
  TemperatureHeating: 'Heating',
  TemperatureCooling: 'Cooling',
});

const officialLiveCritterName = (id: string, locale: SupportedLocale): string | undefined => {
  if (!id.startsWith('Live')) return undefined;
  const critterId = id.slice('Live'.length);
  const direct = officialGameName(critterId, { locale });
  if (direct) return direct;
  if (!critterId.endsWith('Baby')) return undefined;
  const adult = officialGameName(critterId.slice(0, -'Baby'.length), { locale });
  return adult ? `${adult} Baby` : undefined;
};

const PROCESS_KIND_FALLBACK: Readonly<Record<string, string>> = Object.freeze({
  building: 'Building',
  critter: 'Critter',
  plant: 'Plant',
  geyser: 'Geyser',
  duplicant: 'Duplicant',
  transition: 'Phase Transition',
});

/**
 * Resolve catalog-backed MaterialDetail text from stable IDs. English must
 * never reuse the Chinese dataset value. Unknown entries use a neutral noun;
 * internal stable IDs remain lookup keys and are not exposed as UI copy.
 */
export function materialCandidateCatalogName(
  id: string,
  currentName: string,
  locale: SupportedLocale = activeLocale(),
): string {
  const virtual = virtualResourceOf(id);
  if (virtual) return locale === 'en' ? virtual.nameEn : virtual.name;
  if (locale !== 'en') return currentName;
  const internalLooking = currentName === id || /[:#_]/.test(currentName);
  return officialGameName(id, { locale })
    ?? officialLiveCritterName(id, locale)
    ?? MATERIAL_PRESENTATION_ALIASES[id]
    ?? (HAN_TEXT.test(currentName) || internalLooking ? 'Material' : currentName);
}

/** Entity tile/title resolver shared by visible text and aria/title text. */
export function materialCandidateEntityTitle(
  process: Pick<Process, 'kind' | 'entityId' | 'entityName'>,
  locale: SupportedLocale = activeLocale(),
): string {
  if (locale !== 'en') return process.entityName;
  const stableAlias = MATERIAL_PRESENTATION_ALIASES[process.entityId];
  if (stableAlias) return stableAlias;
  const resolved = localizedProcessTitle(process, process.entityName, { locale });
  if (!HAN_TEXT.test(resolved)) return resolved;
  return officialGameName(process.entityId.replace(/^geyser\//, ''), { locale })
    ?? PROCESS_KIND_FALLBACK[process.kind]
    ?? 'Process';
}

/**
 * Recipe cards need a distinct, language-safe title even when the underlying
 * recipe name is a Chinese composite. The stable input/output material IDs
 * preserve that distinction without parsing or translating the composite.
 */
export function materialCandidateRecipeTitle(
  process: Pick<Process, 'kind' | 'entityId' | 'entityName' | 'name' | 'inputs' | 'outputs'>,
  locale: SupportedLocale = activeLocale(),
): string {
  if (locale !== 'en') return process.name;
  const entity = materialCandidateEntityTitle(process, locale);
  const list = (ports: Pick<Process['inputs'][number], 'materialId'>[]) => [...new Set(
    ports.map((port) => materialCandidateCatalogName(port.materialId, port.materialId, locale)),
  )].join(' + ');
  const input = list(process.inputs);
  const output = list(process.outputs);
  if (input && output) return `${entity} · ${input} → ${output}`;
  if (input) return `${entity} · ${input}`;
  if (output) return `${entity} · ${output}`;
  return entity;
}

type MaterialCapabilityLabelSource = Pick<
  MaterialPlacementIntent,
  'providerId' | 'capabilityId' | 'label'
>;

/** Stable capability families become action labels; unknown families stay generic. */
export function materialCapabilityActionLabel(
  intent: MaterialCapabilityLabelSource,
  locale: SupportedLocale = activeLocale(),
): string {
  if (locale !== 'en') return intent.label;
  const { capabilityId } = intent;
  if (intent.providerId === 'robot-energy' && capabilityId.startsWith('battery:')) return 'Power Bank';
  if (intent.providerId.startsWith('rocket-') && capabilityId === 'travel') return 'Crewed Starter Assembly';
  if (/^food:/.test(capabilityId)) return 'Duplicant Food';
  if (capabilityId === 'breathing:polluted-oxygen') return 'Breathe Polluted Oxygen';
  if (capabilityId === 'trait:Flatulence') return 'Flatulence (1 Duplicant)';
  if (capabilityId === 'facility-use-input:turbo' || /^facility:.*:turbo$/.test(capabilityId)) return 'Turbo Space Racer Use';
  if (/^facility:/.test(capabilityId) || capabilityId === 'facility-use-input') return 'Facility Use';
  if (/^geotuner-/.test(capabilityId)) return 'Geotuning';
  if (/^garnish:/.test(capabilityId)) return 'Dining Garnish';
  if (capabilityId === 'milking') return 'Milking';
  if (/^feeder:/.test(capabilityId)) return 'Critter Feeder';
  if (/^lubricant:/.test(capabilityId)) return 'Lubrication';
  if (capabilityId === 'water-coolant') return 'Water Coolant';
  if (capabilityId.includes('farm-station')) return "Farmer's Touch";
  if (/pollination|plant-tending/.test(capabilityId)) return 'Plant Tending';
  if (/mosquito-bite/.test(capabilityId)) return 'Mosquito Bites';
  if (capabilityId === 'atmo-suit-repair') return 'Atmo Suit Repair';
  if (capabilityId.includes('wood-production')) return 'Wood Production';
  return 'Configuration';
}

const DRIVER_ACTIONS: Readonly<Record<string, readonly [string, string]>> = Object.freeze({
  repair: ['修复消耗', 'Repair'],
  autocook: ['自动煎蛋', 'Auto-Cook'],
  decay: ['自然分解', 'Natural Decay'],
  death: ['死亡', 'Death Drop'],
  volatile: ['充分挥发', 'Full Volatilization'],
  explode: ['爆炸', 'Explosion'],
  dig: ['挖掘', 'Dig'],
  drop: ['自然掉落', 'Natural Drop'],
  spoil: ['食物腐烂', 'Food Spoilage'],
  butcher: ['屠宰', 'Butcher'],
});

export function driverTransformActionLabel(
  transform: Pick<DriverTransform, 'id' | 'short'>,
  locale: SupportedLocale = activeLocale(),
): string {
  if (transform.id.startsWith('hatch:adult:') && ['孵化成年', '孵化成体'].includes(transform.short)) {
    return localized('孵化成体', 'Hatch to Adult', locale);
  }
  if (transform.id.startsWith('hatch:baby:') && transform.short === '孵化幼体') {
    return localized('孵化幼体', 'Hatch to Juvenile', locale);
  }
  const family = transform.id.split(':', 1)[0];
  const action = DRIVER_ACTIONS[family];
  if (action) return localized(action[0], action[1], locale);
  return locale === 'en' && HAN_TEXT.test(transform.short) ? 'Transformation' : transform.short;
}

/** Driver card text is reconstructed from its stable family and material ID. */
export function driverTransformCandidateTitle(
  transform: Pick<DriverTransform, 'id' | 'source' | 'name' | 'short'>,
  locale: SupportedLocale = activeLocale(),
): string {
  if (locale !== 'en') return transform.name;
  const source = materialCandidateCatalogName(transform.source, nameOf(transform.source), locale);
  const action = driverTransformActionLabel(transform, locale);
  if (transform.id.startsWith('volatile:')) {
    const form = transform.id.split(':')[1];
    const qualifier = form === 'debris'
      ? 'Debris'
      : form === 'cell'
        ? 'Natural Tile'
        : 'Liquid Tile / Bottled';
    return `${source} · ${action} (${qualifier})`;
  }
  return `${source} · ${action}`;
}

export function driverTransformWarningLabel(
  transform: Pick<DriverTransform, 'id' | 'warningLabel'>,
  locale: SupportedLocale = activeLocale(),
): string | undefined {
  if (!transform.warningLabel || locale !== 'en') return transform.warningLabel;
  if (transform.id.startsWith('volatile:') && transform.warningLabel === '碎片极慢') {
    return 'Very Slow from Debris';
  }
  return HAN_TEXT.test(transform.warningLabel) ? 'Warning' : transform.warningLabel;
}

export type MaterialCandidateOperation = Readonly<{
  id: string;
  label: string;
  icon?: string;
}>;

export type MaterialCandidateDisplayEntry<Candidate extends { operation?: MaterialCandidateOperation }> =
  | Readonly<{ kind: 'candidate'; candidate: Candidate }>
  | Readonly<{
    kind: 'operation';
    operation: MaterialCandidateOperation;
    candidates: readonly Candidate[];
  }>;

export type MaterialCandidateEntityGroup = EntityGroup & Readonly<{
  candidateKey: string;
  operation?: MaterialCandidateOperation;
}>;

/**
 * 人物设施的静态目录过程已经带有完整的“每人次”端口；Provider capability
 * 只是让自动扫描也能发现同一个过程。物质详情同时枚举两条来源时会得到两张
 * 语义和落子结果相同的卡片，因此显示层应让普通过程卡胜出。
 *
 * 这里只折叠 duplicant-facility 的同 processId 重复项，避免误删植物变异等
 * 必须依靠 capability 配置才能暴露的动态端口。
 */
export function isFacilityCapabilityShadowedByCatalogProcess(
  intent: Pick<MaterialPlacementIntent, 'providerId' | 'process'>,
  catalogProcesses: readonly Pick<Process, 'id'>[],
): boolean {
  return intent.providerId === 'duplicant-facility'
    && catalogProcesses.some((process) => process.id === intent.process.id);
}

/**
 * Capability IDs already describe one configured action shared by many
 * entities. Provider ID keeps independently owned capabilities from colliding.
 */
export function capabilityCandidateOperation(
  intent: MaterialCapabilityLabelSource,
): MaterialCandidateOperation {
  return Object.freeze({
    id: `capability:${intent.providerId}:${intent.capabilityId}`,
    label: materialCapabilityActionLabel(intent),
  });
}

/**
 * Driver transforms encode their action family before the first colon. Keep
 * the player-facing short label in the identity as some families (for example
 * hatch) contain more than one distinct operation.
 */
export function driverTransformCandidateOperation(
  transform: Pick<DriverTransform, 'id' | 'short' | 'icon'>,
): MaterialCandidateOperation {
  const separator = transform.id.indexOf(':');
  const family = separator < 0 ? transform.id : transform.id.slice(0, separator);
  const actionIcon = family === 'dig' ? DIGGING_ACTION_ICON : transform.icon;
  const label = driverTransformActionLabel(transform);
  return Object.freeze({
    id: `driver:${family}:${transform.short}`,
    label,
    ...(actionIcon ? { icon: actionIcon } : {}),
  });
}

/**
 * Egg conversion processes are ordinary catalog processes in material
 * discovery, but share one player action across many egg entities.
 */
export function processCandidateOperation(
  process: Pick<Process, 'id' | 'calculation'>,
): MaterialCandidateOperation | undefined {
  if (process.calculation.providerId !== 'egg-transform') return undefined;
  const separator = process.id.indexOf(':');
  const family = separator < 0 ? process.id : process.id.slice(0, separator);
  const label = family === 'cull'
    ? localized('孵化屠宰', 'Hatch & Cull')
    : family === 'deact'
      ? localized('自然失活', 'Natural Deactivation')
      : undefined;
  if (!label) return undefined;
  return Object.freeze({
    id: `process:egg-transform:${family}`,
    label,
  });
}

/**
 * Thermal transitions share the same placement interaction, but their
 * physical meaning is not interchangeable:
 *
 * - ordinary element phase changes preserve the selected material flow;
 * - UnitMass item melting destroys the item according to its PrimaryElement;
 * - forced-on-load variants deliberately omit the ordinary by-product.
 *
 * Give each family a separate identity so a busy material page can fold
 * equivalent actions without hiding those differences in one mixed picker.
 */
export function transitionCandidateOperation(
  process: Pick<Process, 'id'>,
): MaterialCandidateOperation {
  if (process.id.startsWith('tf:')) {
    return Object.freeze({
      id: 'process:thermal-transition:forced-load',
      label: localized('强制相变', 'Forced Phase Transition'),
    });
  }
  if (transitionForProcessId(process.id)?.itemSource) {
    return Object.freeze({
      id: 'process:thermal-transition:item-melting',
      label: localized('物品熔化', 'Item Melting'),
    });
  }
  if (transitionForProcessId(process.id)?.kind === 'sublimate') {
    return Object.freeze({
      id: 'process:thermal-transition:sublimation',
      label: localized('升华', 'Sublimation'),
    });
  }
  return Object.freeze({
    id: 'process:thermal-transition:material-phase',
    label: localized('物质相变', 'Phase Transition'),
  });
}

/** MaterialDetail 卡片使用游戏动作名；升华不能被泛化显示成“相变”。 */
export function transitionCandidateActionLabel(
  process: Pick<Process, 'id'>,
  locale: SupportedLocale = activeLocale(),
): string {
  if (process.id.startsWith('tf:')) return localized('强制相变', 'Forced Phase Transition', locale);
  return transitionForProcessId(process.id)?.kind === 'sublimate'
    ? localized('升华', 'Sublimation', locale)
    : localized('相变', 'Phase Transition', locale);
}

/** Build a transition tile title without applying English grammar to unknown material text. */
export function transitionCandidateTileName(
  process: Pick<Process, 'id'>,
  side: 'source' | 'dest',
  materialName: string,
  locale: SupportedLocale = activeLocale(),
): string {
  const action = transitionCandidateActionLabel(process, locale);
  if (locale === 'en') {
    return side === 'source' ? `${materialName} ${action}` : `${action} to ${materialName}`;
  }
  return side === 'source' ? `${materialName}${action}` : `${action}为${materialName}`;
}

/**
 * Ordinary catalog entities gain an operation identity only when the selected
 * material is an input to them. A critter producing meat/eggs can own hundreds
 * of recipes, so assigning "feeding" on the source side would collapse
 * unrelated output mechanisms. Plants follow the same direction boundary.
 *
 * This is intentionally based on the entity kind rather than Calculation
 * Provider ID: other processes owned by a broad provider remain independent.
 */
export function entityInputCandidateOperation(
  group: Pick<EntityGroup, 'kind'>,
  side: 'source' | 'dest',
): MaterialCandidateOperation | undefined {
  if (side !== 'dest') return undefined;
  if (group.kind === 'critter') {
    return Object.freeze({
      id: 'catalog:critter:feeding',
      label: localized('小动物饲喂', 'Critter Feeding'),
    });
  }
  if (group.kind === 'plant') {
    return Object.freeze({
      id: 'catalog:plant:cultivation',
      label: localized('植物培育', 'Plant Cultivation'),
    });
  }
  return undefined;
}

/**
 * `groupByEntity` intentionally folds an entity's recipes into one picker.
 * That is normally desirable, but an egg entity owns both a natural
 * deactivation recipe and a hatch/cull recipe. Folding those two recipes into
 * one candidate would erase both operation identities before presentation
 * grouping gets a chance to see them.
 *
 * Keep the entity-level grouping, then split only where its recipes declare
 * different operation identities. Ordinary multi-recipe entities (whose
 * recipes have no operation) remain one candidate.
 */
export function splitEntityGroupByCandidateOperation(
  group: EntityGroup,
): readonly MaterialCandidateEntityGroup[] {
  const buckets = new Map<string, {
    operation?: MaterialCandidateOperation;
    recipes: Process[];
  }>();
  for (const recipe of group.recipes) {
    const operation = processCandidateOperation(recipe);
    const bucketKey = operation?.id ?? 'none';
    const bucket = buckets.get(bucketKey) ?? {
      ...(operation ? { operation } : {}),
      recipes: [],
    };
    bucket.recipes.push(recipe);
    buckets.set(bucketKey, bucket);
  }

  const split = buckets.size > 1;
  return Object.freeze([...buckets.entries()].map(([bucketKey, bucket]) => Object.freeze({
    ...group,
    candidateKey: split ? `${group.entityId}::${bucketKey}` : group.entityId,
    ...(bucket.operation ? { operation: bucket.operation } : {}),
    recipes: [...bucket.recipes],
  })));
}

/**
 * Grouping is deliberately presentation-only. Small sets remain one click
 * away; only more than three candidates sharing the same operation gain a
 * second-level option. The first occurrence fixes the group's display order.
 */
export function groupMaterialCandidatesByOperation<
  Candidate extends { operation?: MaterialCandidateOperation },
>(
  candidates: readonly Candidate[],
  threshold = AUTO_OPERATION_GROUP_THRESHOLD,
): readonly MaterialCandidateDisplayEntry<Candidate>[] {
  const buckets = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    if (!candidate.operation) continue;
    const bucket = buckets.get(candidate.operation.id) ?? [];
    bucket.push(candidate);
    buckets.set(candidate.operation.id, bucket);
  }

  const emitted = new Set<string>();
  const entries: MaterialCandidateDisplayEntry<Candidate>[] = [];
  for (const candidate of candidates) {
    const operation = candidate.operation;
    const bucket = operation ? buckets.get(operation.id) : undefined;
    if (!operation || !bucket || bucket.length <= threshold) {
      entries.push(Object.freeze({ kind: 'candidate', candidate }));
      continue;
    }
    if (emitted.has(operation.id)) continue;
    emitted.add(operation.id);
    entries.push(Object.freeze({
      kind: 'operation',
      operation,
      candidates: Object.freeze([...bucket]),
    }));
  }
  return Object.freeze(entries);
}
