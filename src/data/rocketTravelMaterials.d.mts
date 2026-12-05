import type { Material } from '../types';
export const ROCKET_TRAVEL_MATERIALS: readonly Readonly<Material & { engineId: string; nameEn: string }>[];
export function rocketTravelMaterialOf(id: unknown): (typeof ROCKET_TRAVEL_MATERIALS)[number] | undefined;
export function rocketTravelMaterialId(engineId: string): string;
export function rocketEngineIdFromTravelMaterialId(id: unknown): string | undefined;
export function isRocketTravelMaterialId(id: unknown): boolean;
