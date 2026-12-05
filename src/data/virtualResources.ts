import { SPACE_RACER_TURBO, U60_RECREATION, U60_RECREATION_KINDS } from './u60Recreation';
/**
 * 画布中的“服务”不是游戏内具有质量的物质，但可以像普通物质一样通过
 * 生产者、资源节点和消费者连接。统一登记为按“次”计数的虚拟资源后，
 * 名称、图标、单位和默认边界语义不再散落到各模型的白名单中。
 */
export type VirtualResourceSpec = {
  id: string;
  name: string;
  nameEn: string;
  /** 复用现有游戏实体图标；虚拟资源本身没有独立 Prefab 图标。 */
  iconEntityId: string;
  unitWord: '次';
};

export const SWEETLE_TENDING_ID = 'SweetleTending';
export const GRUBGRUB_TENDING_ID = 'GrubgrubTending';
export const MIMIKA_TENDING_ID = 'MimikaTending';
export const MOSQUITO_BITE_ID = 'MosquitoBite';
export const ATMO_SUIT_REPAIR_ID = 'AtmoSuitRepair';

const serviceResource = (
  id: string,
  name: string,
  nameEn: string,
  iconEntityId: string,
): VirtualResourceSpec => ({
  id,
  name,
  nameEn,
  iconEntityId,
  unitWord: '次',
});

const TENDING_AND_BITE_RESOURCES: readonly VirtualResourceSpec[] = [
  serviceResource(SWEETLE_TENDING_ID, '甜素甲虫照料', 'Sweetle Tending', 'DivergentBeetle'),
  serviceResource(GRUBGRUB_TENDING_ID, '虫果果虫照料', 'Grubgrub Tending', 'DivergentWorm'),
  serviceResource(MIMIKA_TENDING_ID, '拟蛾照料', 'Mimika Tending', 'Butterfly'),
  serviceResource(MOSQUITO_BITE_ID, '蚋虱叮咬', 'Mosquito Bite', 'Mosquito'),
  serviceResource(ATMO_SUIT_REPAIR_ID, '修复气压服', 'Atmo Suit Repair', 'Atmo_Suit'),
] as const;

type FacilityUseDefinition = VirtualResourceSpec & {
  processId: string;
};

/**
 * 同一实体可能有多个配方变体（例如饮水机），因此按规范 processId 显式映射，
 * 不能只由 BuildingId 拼接资源 id。
 */
const FACILITY_USE_DEFINITIONS: readonly FacilityUseDefinition[] = [
  {
    ...serviceResource('OuthouseUse', '户外厕所使用', 'Outhouse Use', 'Outhouse'),
    processId: 'b:Outhouse#0',
  },
  {
    ...serviceResource('FlushToiletUse', '抽水马桶使用', 'Flush Toilet Use', 'FlushToilet'),
    processId: 'b:FlushToilet#0',
  },
  {
    ...serviceResource('WallToiletUse', '墙排马桶使用', 'Wall Toilet Use', 'WallToilet'),
    processId: 'b:WallToilet#0',
  },
  {
    ...serviceResource('WashBasinUse', '洗手盆使用', 'Wash Basin Use', 'WashBasin'),
    processId: 'b:WashBasin#0',
  },
  {
    ...serviceResource('WashSinkUse', '洗手池使用', 'Wash Sink Use', 'WashSink'),
    processId: 'b:WashSink#0',
  },
  {
    ...serviceResource('HandSanitizerUse', '手部消毒站使用', 'Hand Sanitizer Use', 'HandSanitizer'),
    processId: 'b:HandSanitizer#0',
  },
  {
    ...serviceResource('ShowerUse', '淋浴隔间使用', 'Shower Use', 'Shower'),
    processId: 'b:Shower#0',
  },
  {
    ...serviceResource('WaterCoolerWaterUse', '饮水机（水）使用', 'Water Cooler (Water) Use', 'WaterCooler'),
    processId: 'b:WaterCooler#0',
  },
  {
    ...serviceResource('WaterCoolerMilkUse', '饮水机（咸乳）使用', 'Water Cooler (Brackene) Use', 'WaterCooler'),
    processId: 'b:WaterCooler#1',
  },
  {
    ...serviceResource('WaterCoolerInkUse', '饮水机（墨汁）使用', 'Water Cooler (Ink) Use', 'WaterCooler'),
    processId: 'b:WaterCooler#2',
  },
  {
    ...serviceResource('EspressoMachineUse', '浓缩咖啡机使用', 'Espresso Machine Use', 'EspressoMachine'),
    processId: 'b:EspressoMachine#0',
  },
  {
    ...serviceResource('SodaFountainUse', '汽水机使用', 'Soda Fountain Use', 'SodaFountain'),
    processId: 'b:SodaFountain#0',
  },
  {
    ...serviceResource('JuicerUse', '榨汁机使用', 'Juicer Use', 'Juicer'),
    processId: 'b:Juicer#0',
  },
  {
    ...serviceResource('SaunaUse', '桑拿房使用', 'Sauna Use', 'Sauna'),
    processId: 'b:Sauna#0',
  },
  {
    ...serviceResource('HotTubUse', '热水浴缸使用', 'Hot Tub Use', 'HotTub'),
    processId: 'b:HotTub#0',
  },
  ...U60_RECREATION_KINDS.map((kind) => {
    const spec = U60_RECREATION[kind];
    return { ...serviceResource(`${spec.entityId}Use`, `${spec.zh}使用`, `${spec.en} Use`, spec.entityId), processId: spec.processId };
  }),
] as const;

const turboUse = serviceResource(SPACE_RACER_TURBO.materialId, `${SPACE_RACER_TURBO.zh}使用`,
  `${SPACE_RACER_TURBO.en} Use`, U60_RECREATION.spaceRacer.entityId);

export const VIRTUAL_RESOURCE_SPECS: readonly VirtualResourceSpec[] = [
  ...TENDING_AND_BITE_RESOURCES,
  ...FACILITY_USE_DEFINITIONS,
  turboUse,
] as const;

const virtualResourceById = new Map(
  VIRTUAL_RESOURCE_SPECS.map((spec) => [spec.id, spec]),
);
const facilityUseMaterialByProcessId = new Map(
  FACILITY_USE_DEFINITIONS.map((spec) => [spec.processId, spec.id]),
);

export function virtualResourceOf(id: string | undefined): VirtualResourceSpec | undefined {
  return id ? virtualResourceById.get(id) : undefined;
}

export function isVirtualResource(id: string | undefined): boolean {
  return virtualResourceOf(id) != null;
}

/** 未登记的设施过程不会被错误地泛化为一种可互换服务。 */
export function facilityUseMaterialId(processId: string | undefined, spaceRacerTurbo = false): string | undefined {
  if (processId === U60_RECREATION.spaceRacer.processId && spaceRacerTurbo) return turboUse.id;
  return processId ? facilityUseMaterialByProcessId.get(processId) : undefined;
}

/** Tokens emitted by users of a service are obligations to perform it, not
 * spare service capacity. They cannot be discarded as integer surplus. */
export function isServiceRequestResource(id: string): boolean {
  return id === ATMO_SUIT_REPAIR_ID || id === turboUse.id || FACILITY_USE_DEFINITIONS.some((spec) => spec.id === id);
}
