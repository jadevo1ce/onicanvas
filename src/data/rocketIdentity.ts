/** Process and shared travel-resource identities use the immutable engine type. */
export const ROCKET_PROCESS_PREFIX = 'rocket:';
export const ROCKET_TRAVEL_MATERIAL_PREFIX = 'RocketTravelByEngine:';
export { rocketTravelMaterialId, rocketEngineIdFromTravelMaterialId, isRocketTravelMaterialId } from './rocketTravelMaterials.mjs';

const validIdentityPart = (value: unknown): value is string => (
  typeof value === 'string'
  && value.length > 0
  && value.length <= 128
  && /^[A-Za-z0-9:_-]+$/u.test(value)
);

function identityPart(value: unknown, prefix: string): string | undefined {
  if (typeof value !== 'string' || !value.startsWith(prefix)) return undefined;
  const part = value.slice(prefix.length);
  return validIdentityPart(part) ? part : undefined;
}

export function rocketProcessId(engineId: string): string {
  if (!validIdentityPart(engineId)) throw new Error('Invalid rocket engine identity');
  return `${ROCKET_PROCESS_PREFIX}${engineId}`;
}

export function rocketEngineIdFromProcessId(processId: unknown): string | undefined {
  return identityPart(processId, ROCKET_PROCESS_PREFIX);
}

export function isRocketProcessId(processId: unknown): boolean {
  return rocketEngineIdFromProcessId(processId) !== undefined;
}
