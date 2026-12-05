import type { MaterialNodeData, MaterialSettlement } from '../types';
import { library } from '../data/library';
import { critters } from '../data/database';
import { FARM_STATION_TOOLS_MATERIAL_ID } from '../data/specialMaterials';
import { POWER_STATION_TOOLS_MATERIAL_ID } from '../data/generatorTuneModel';
import {
  SWEETLE_TENDING_ID, GRUBGRUB_TENDING_ID, MIMIKA_TENDING_ID,
  isServiceRequestResource, isVirtualResource,
} from '../data/virtualResources';

const breakpointDefaults = new Set([
  SWEETLE_TENDING_ID, GRUBGRUB_TENDING_ID, MIMIKA_TENDING_ID, FARM_STATION_TOOLS_MATERIAL_ID,
  POWER_STATION_TOOLS_MATERIAL_ID,
]);
// The creature catalog owns egg identities; names, suffixes and units do not.
const eggMaterials = new Set(critters.flatMap((critter) => [
  ...(critter.eggId ? [critter.eggId] : []),
  ...(critter.eggChances ?? []).map((chance: { egg: string }) => chance.egg),
]));

/** Settlement belongs to the resource node, independently of its category or unit.
 * Synthetic solver-only ledgers have no canvas resource and do not gain controls. */
export function supportsMaterialSurplusPolicy(data: MaterialNodeData): boolean {
  return !!data.testMaterial || !!library.materials[data.materialId] || isVirtualResource(data.materialId);
}

export function defaultMaterialSettlement(data: MaterialNodeData): MaterialSettlement {
  if (data.testMaterial || !supportsMaterialSurplusPolicy(data)) return 'normal';
  if (breakpointDefaults.has(data.materialId)) return 'breakpoint';
  return eggMaterials.has(data.materialId) || isServiceRequestResource(data.materialId) ? 'all' : 'normal';
}

/** Also accepts unnormalised legacy solver fixtures without inventing catalog defaults. */
export function materialSettlement(data: MaterialNodeData): MaterialSettlement {
  if (data.settlement) return data.settlement;
  if (data.surplusPolicy === 'all') return 'all';
  return data.externalPort?.mode === 'balance' ? 'breakpoint' : 'normal';
}

/** Retain authored settings and quantities. Ordinary automatic nodes stay
 * unspecified; an explicit cancellation persists normal and never grows back. */
export function withDefaultMaterialSurplusPolicy(data: MaterialNodeData): MaterialNodeData {
  const { surplusPolicy: legacy, ...rest } = data;
  const selected = supportsMaterialSurplusPolicy(data)
    ? data.settlement ?? (legacy === 'all' ? 'all' : data.externalPort?.mode === 'balance'
      ? 'breakpoint' : defaultMaterialSettlement(data))
    : undefined;
  const settlement = selected === 'normal' && data.settlement == null ? undefined : selected;
  const settlementSource = settlement != null && data.settlement == null && legacy == null
    && data.externalPort?.mode !== 'balance' ? 'default' : data.settlementSource;
  if (legacy == null && data.settlement === settlement && data.settlementSource === settlementSource) return data;
  return { ...rest, settlement, ...(settlementSource ? { settlementSource } : {}) };
}
