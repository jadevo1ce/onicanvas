/** Engine identity is shared by all craft of that type, independently of assembly. */
export const ROCKET_TRAVEL_MATERIALS = Object.freeze([
  {
    "engineId": "CO2Engine",
    "id": "RocketTravelByEngine:CO2Engine",
    "name": "二氧化碳火箭航行",
    "nameEn": "Carbon Dioxide Rocket Travel",
    "category": "other",
    "unit": "hex/s"
  },
  {
    "engineId": "SugarEngine",
    "id": "RocketTravelByEngine:SugarEngine",
    "name": "糖素火箭航行",
    "nameEn": "Sugar Rocket Travel",
    "category": "other",
    "unit": "hex/s"
  },
  {
    "engineId": "SteamEngineCluster",
    "id": "RocketTravelByEngine:SteamEngineCluster",
    "name": "蒸汽火箭航行",
    "nameEn": "Steam Rocket Travel",
    "category": "other",
    "unit": "hex/s"
  },
  {
    "engineId": "KeroseneEngineClusterSmall",
    "id": "RocketTravelByEngine:KeroseneEngineClusterSmall",
    "name": "小型石油火箭航行",
    "nameEn": "Small Petroleum Rocket Travel",
    "category": "other",
    "unit": "hex/s"
  },
  {
    "engineId": "KeroseneEngineCluster",
    "id": "RocketTravelByEngine:KeroseneEngineCluster",
    "name": "石油火箭航行",
    "nameEn": "Petroleum Rocket Travel",
    "category": "other",
    "unit": "hex/s"
  },
  {
    "engineId": "BiodieselEngineCluster",
    "id": "RocketTravelByEngine:BiodieselEngineCluster",
    "name": "生物柴油火箭航行",
    "nameEn": "Biodiesel Rocket Travel",
    "category": "other",
    "unit": "hex/s"
  },
  {
    "engineId": "HEPEngine",
    "id": "RocketTravelByEngine:HEPEngine",
    "name": "辐射粒子火箭航行",
    "nameEn": "Radbolt Rocket Travel",
    "category": "other",
    "unit": "hex/s"
  },
  {
    "engineId": "HydrogenEngineCluster",
    "id": "RocketTravelByEngine:HydrogenEngineCluster",
    "name": "液氢火箭航行",
    "nameEn": "Hydrogen Rocket Travel",
    "category": "other",
    "unit": "hex/s"
  }
].map(Object.freeze));
const byId = new Map(ROCKET_TRAVEL_MATERIALS.map((material) => [material.id, material]));
const byEngine = new Map(ROCKET_TRAVEL_MATERIALS.map((material) => [material.engineId, material]));
export const rocketTravelMaterialOf = (id) => byId.get(id);
export function rocketTravelMaterialId(engineId) {
  const material = byEngine.get(engineId);
  if (!material) throw new Error(`Unknown rocket engine: ${engineId}`);
  return material.id;
}
export const rocketEngineIdFromTravelMaterialId = (id) => byId.get(id)?.engineId;
export const isRocketTravelMaterialId = (id) => byId.has(id);
