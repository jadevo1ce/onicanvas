import rawMaterials from './oni/materials.json';
import { isPublicMaterialId } from './materialAvailability';

export type FluidPumpKind = 'gas' | 'liquid';

export type FluidPumpBuildingSpec = Readonly<{
  entityId: 'GasPump' | 'GasMiniPump' | 'LiquidPump' | 'LiquidMiniPump';
  kind: FluidPumpKind;
  throughputGs: number;
  powerW: number;
}>;

export type FluidPumpProcessSpec = FluidPumpBuildingSpec & Readonly<{
  processId: string;
  materialId: string;
}>;

export const FLUID_PUMP_BUILDINGS: readonly FluidPumpBuildingSpec[] = Object.freeze([
  Object.freeze({ entityId: 'GasPump', kind: 'gas', throughputGs: 500, powerW: 240 }),
  Object.freeze({ entityId: 'GasMiniPump', kind: 'gas', throughputGs: 50, powerW: 60 }),
  Object.freeze({ entityId: 'LiquidPump', kind: 'liquid', throughputGs: 10_000, powerW: 240 }),
  Object.freeze({ entityId: 'LiquidMiniPump', kind: 'liquid', throughputGs: 1_000, powerW: 60 }),
]);

type RawMaterial = Readonly<{
  id: string;
  category?: string;
}>;

const materials = rawMaterials as RawMaterial[];

export const PUMPABLE_GAS_IDS: readonly string[] = Object.freeze(
  materials
    .filter((material) => material.category === 'gas' && isPublicMaterialId(material.id))
    .map((material) => material.id),
);

export const PUMPABLE_LIQUID_IDS: readonly string[] = Object.freeze(
  materials
    .filter((material) => material.category === 'liquid' && isPublicMaterialId(material.id))
    .map((material) => material.id),
);

export function fluidPumpProcessId(entityId: FluidPumpBuildingSpec['entityId'], materialId: string): string {
  return `b:${entityId}:flow:${materialId}`;
}

export const FLUID_PUMP_PROCESS_SPECS: readonly FluidPumpProcessSpec[] = Object.freeze(
  FLUID_PUMP_BUILDINGS.flatMap((building) => (
    (building.kind === 'gas' ? PUMPABLE_GAS_IDS : PUMPABLE_LIQUID_IDS).map((materialId) => Object.freeze({
      ...building,
      processId: fluidPumpProcessId(building.entityId, materialId),
      materialId,
    }))
  )),
);

const specByProcessId = new Map(FLUID_PUMP_PROCESS_SPECS.map((spec) => [spec.processId, spec]));

export function fluidPumpSpecForProcessId(processId: string): FluidPumpProcessSpec | undefined {
  return specByProcessId.get(processId);
}
