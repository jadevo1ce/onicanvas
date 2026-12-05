/** Installed U60 764025 prefab configs and MinionModifiers; per completed visit. */
export const U60_RECREATION = {
  spaceRacer: { entityId: 'AstronautTrainingCenter', processId: 'b:AstronautTrainingCenter#0', en: 'Space Racer', zh: '太空过山车', seconds: 30, effectCycles: 7.95, morale: 5, power: 1200, acceptsLight: false },
  sandpit: { entityId: 'SandboxBuilding', processId: 'b:SandboxBuilding#0', en: 'Sandpit', zh: '沙坑', seconds: 30, effectCycles: 1.95, morale: 2, digging: 1, power: 0, acceptsLight: true },
  trampoline: { entityId: 'Trampoline', processId: 'b:Trampoline#0', en: 'Trampoline', zh: '蹦床', seconds: 30, effectCycles: 1.95, morale: 2, power: 0, acceptsLight: false },
} as const;
export type U60RecreationKind = keyof typeof U60_RECREATION;
export const U60_RECREATION_KINDS = Object.keys(U60_RECREATION) as U60RecreationKind[];
export const u60RecreationByProcessId = (id: string) => Object.values(U60_RECREATION).find((spec) => spec.processId === id);
export const SPACE_RACER_KINDS = ['spaceRacer', 'spaceRacerTurbo'] as const;
export type SpaceRacerKind = typeof SPACE_RACER_KINDS[number];
export const SPACE_RACER_NORMAL_USE_ID = 'AstronautTrainingCenterUse';
export const SPACE_RACER_TURBO = {
  materialId: 'AstronautTrainingCenterTurboUse',
  en: 'Turbo Space Racer', zh: '涡轮太空过山车', morale: 8, power: 2400, vomitKg: 0.9,
  vomitMaterial: { standard: 'DirtyWater', bionic: 'LiquidGunk' },
} as const;
export const TRAMPOLINE_RUBBER_KG_PER_USE = 1;
export const TRAMPOLINE_RUBBER_STORAGE_KG = 20;
