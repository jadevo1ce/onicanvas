/** Audited release 744825 constants. Sources: docs/research/rocketry/{engines-and-flight,modules-and-logistics}.md. */
export const ROCKET_GAME_BUILD = 744825;
export type RocketModuleCategory = 'propellant' | 'command' | 'cargo' | 'mission' | 'power';
export type RocketStorageKind = 'fuel' | 'solid-oxidizer' | 'liquid-oxidizer' | 'solid' | 'liquid' | 'gas' | 'databank' | 'diamond' | 'critter' | 'artifact' | 'battery' | 'none';
export type RocketEngine = Readonly<{ id:string; name:string; nameEn:string; width:number; height:number; burden:number; power:number; maxHeight:number; fuelId:string; fuelPerHex:number; fuelPerInternalDistance:number; fuelCapacity:number; fuelUnit:'kg'|'radbolt'; requiresOxidizer:boolean; generationW:number; source:string }>;
export type RocketModule = Readonly<{ id:string; name:string; nameEn:string; width:number; height:number; burden:number; category:RocketModuleCategory; storageKind:RocketStorageKind; capacity:number; generationW?:number; topOnly:boolean; command:boolean; robot:boolean; requiredDlc:readonly string[]; source:string }>;
export type RocketOxidizerId = 'Fertilizer' | 'OxyRock' | 'LiquidOxygen';
export const ROCKET_OXIDIZER_EFFICIENCIES: Readonly<Record<RocketOxidizerId,number>> = Object.freeze({Fertilizer:1,OxyRock:2,LiquidOxygen:4});
export const ROCKET_ENGINES: readonly RocketEngine[] = Object.freeze(
[
  {
    "id": "CO2Engine",
    "name": "二氧化碳引擎",
    "nameEn": "Carbon Dioxide Engine",
    "width": 3,
    "height": 2,
    "burden": 3,
    "power": 23,
    "maxHeight": 10,
    "fuelId": "CarbonDioxide",
    "fuelPerHex": 16.666666666666664,
    "fuelPerInternalDistance": 0.027777777777777776,
    "fuelCapacity": 100,
    "fuelUnit": "kg",
    "requiresOxidizer": false,
    "generationW": 0,
    "source": "CO2EngineConfig.cs"
  },
  {
    "id": "SugarEngine",
    "name": "糖素引擎",
    "nameEn": "Sugar Engine",
    "width": 3,
    "height": 3,
    "burden": 1,
    "power": 16,
    "maxHeight": 16,
    "fuelId": "Sucrose",
    "fuelPerHex": 75,
    "fuelPerInternalDistance": 0.125,
    "fuelCapacity": 450,
    "fuelUnit": "kg",
    "requiresOxidizer": true,
    "generationW": 60,
    "source": "SugarEngineConfig.cs"
  },
  {
    "id": "SteamEngineCluster",
    "name": "蒸汽引擎",
    "nameEn": "Steam Engine",
    "width": 7,
    "height": 5,
    "burden": 15,
    "power": 27,
    "maxHeight": 25,
    "fuelId": "Steam",
    "fuelPerHex": 15,
    "fuelPerInternalDistance": 0.025,
    "fuelCapacity": 150,
    "fuelUnit": "kg",
    "requiresOxidizer": false,
    "generationW": 600,
    "source": "SteamEngineClusterConfig.cs"
  },
  {
    "id": "KeroseneEngineClusterSmall",
    "name": "小型石油引擎",
    "nameEn": "Small Petroleum Engine",
    "width": 3,
    "height": 4,
    "burden": 5,
    "power": 31,
    "maxHeight": 20,
    "fuelId": "Petroleum",
    "fuelPerHex": 45,
    "fuelPerInternalDistance": 0.075,
    "fuelCapacity": 450,
    "fuelUnit": "kg",
    "requiresOxidizer": true,
    "generationW": 240,
    "source": "KeroseneEngineClusterSmallConfig.cs"
  },
  {
    "id": "KeroseneEngineCluster",
    "name": "石油引擎",
    "nameEn": "Petroleum Engine",
    "width": 7,
    "height": 5,
    "burden": 6,
    "power": 48,
    "maxHeight": 35,
    "fuelId": "Petroleum",
    "fuelPerHex": 90,
    "fuelPerInternalDistance": 0.15,
    "fuelCapacity": 0,
    "fuelUnit": "kg",
    "requiresOxidizer": true,
    "generationW": 480,
    "source": "KeroseneEngineClusterConfig.cs"
  },
  {
    "id": "BiodieselEngineCluster",
    "name": "生物柴油引擎",
    "nameEn": "Biodiesel Engine",
    "width": 7,
    "height": 5,
    "burden": 7,
    "power": 31,
    "maxHeight": 35,
    "fuelId": "RefinedLipid",
    "fuelPerHex": 69.23076923076924,
    "fuelPerInternalDistance": 0.11538461538461539,
    "fuelCapacity": 0,
    "fuelUnit": "kg",
    "requiresOxidizer": true,
    "generationW": 640,
    "source": "BiodieselEngineClusterConfig.cs"
  },
  {
    "id": "HEPEngine",
    "name": "辐射粒子引擎",
    "nameEn": "Radbolt Engine",
    "width": 5,
    "height": 5,
    "burden": 5,
    "power": 34,
    "maxHeight": 20,
    "fuelId": "HighEnergyParticle",
    "fuelPerHex": 200,
    "fuelPerInternalDistance": 0.3333333333333333,
    "fuelCapacity": 4000,
    "fuelUnit": "radbolt",
    "requiresOxidizer": false,
    "generationW": 0,
    "source": "HEPEngineConfig.cs"
  },
  {
    "id": "HydrogenEngineCluster",
    "name": "液氢引擎",
    "nameEn": "Hydrogen Engine",
    "width": 7,
    "height": 5,
    "burden": 7,
    "power": 55,
    "maxHeight": 35,
    "fuelId": "LiquidHydrogen",
    "fuelPerHex": 56.25,
    "fuelPerInternalDistance": 0.09375,
    "fuelCapacity": 0,
    "fuelUnit": "kg",
    "requiresOxidizer": true,
    "generationW": 600,
    "source": "HydrogenEngineClusterConfig.cs"
  }
].map((row) => Object.freeze(row)) as RocketEngine[]);
export const ROCKET_MODULES: readonly RocketModule[] = Object.freeze(
[
  {
    "id": "LiquidFuelTankCluster",
    "name": "大型液缸燃料舱",
    "nameEn": "Large Liquid Fuel Tank",
    "width": 5,
    "height": 5,
    "burden": 5,
    "category": "propellant",
    "storageKind": "fuel",
    "capacity": 900,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "LiquidFuelTankClusterConfig.cs"
  },
  {
    "id": "SmallOxidizerTank",
    "name": "小型固体氧化剂舱",
    "nameEn": "Small Solid Oxidizer Tank",
    "width": 3,
    "height": 2,
    "burden": 2,
    "category": "propellant",
    "storageKind": "solid-oxidizer",
    "capacity": 450,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "SmallOxidizerTankConfig.cs"
  },
  {
    "id": "OxidizerTankCluster",
    "name": "大型固体氧化剂舱",
    "nameEn": "Large Solid Oxidizer Tank",
    "width": 5,
    "height": 5,
    "burden": 5,
    "category": "propellant",
    "storageKind": "solid-oxidizer",
    "capacity": 900,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "OxidizerTankClusterConfig.cs"
  },
  {
    "id": "OxidizerTankLiquidCluster",
    "name": "液体氧化剂舱",
    "nameEn": "Liquid Oxidizer Tank",
    "width": 5,
    "height": 2,
    "burden": 5,
    "category": "propellant",
    "storageKind": "liquid-oxidizer",
    "capacity": 450,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "OxidizerTankLiquidClusterConfig.cs"
  },
  {
    "id": "HabitatModuleSmall",
    "name": "单太空员前锥",
    "nameEn": "Solo Spacefarer Nosecone",
    "width": 3,
    "height": 3,
    "burden": 3,
    "category": "command",
    "storageKind": "none",
    "capacity": 0,
    "topOnly": true,
    "command": true,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "HabitatModuleSmallConfig.cs"
  },
  {
    "id": "HabitatModuleMedium",
    "name": "太空员舱",
    "nameEn": "Spacefarer Module",
    "width": 5,
    "height": 4,
    "burden": 6,
    "category": "command",
    "storageKind": "none",
    "capacity": 0,
    "topOnly": false,
    "command": true,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "HabitatModuleMediumConfig.cs"
  },
  {
    "id": "NoseconeBasic",
    "name": "基础前锥",
    "nameEn": "Basic Nosecone",
    "width": 5,
    "height": 2,
    "burden": 2,
    "category": "command",
    "storageKind": "none",
    "capacity": 0,
    "topOnly": true,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "NoseconeBasicConfig.cs"
  },
  {
    "id": "RoboPilotModule",
    "name": "机器驾驶舱",
    "nameEn": "Robo-Pilot Module",
    "width": 3,
    "height": 4,
    "burden": 4,
    "category": "command",
    "storageKind": "databank",
    "capacity": 100,
    "topOnly": false,
    "command": false,
    "robot": true,
    "requiredDlc": [
      "EXPANSION1_ID",
      "DLC3_ID"
    ],
    "source": "RoboPilotModuleConfig.cs"
  },
  {
    "id": "NoseconeHarvest",
    "name": "钻头前锥",
    "nameEn": "Drillcone",
    "width": 5,
    "height": 4,
    "burden": 2,
    "category": "mission",
    "storageKind": "diamond",
    "capacity": 1000,
    "topOnly": true,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "NoseconeHarvestConfig.cs"
  },
  {
    "id": "ResearchClusterModule",
    "name": "研究舱",
    "nameEn": "Research Module",
    "width": 3,
    "height": 2,
    "burden": 3,
    "category": "mission",
    "storageKind": "databank",
    "capacity": 50,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "ResearchClusterModuleConfig.cs"
  },
  {
    "id": "ScannerModule",
    "name": "制图舱",
    "nameEn": "Cartographic Module",
    "width": 5,
    "height": 5,
    "burden": 3,
    "category": "mission",
    "storageKind": "none",
    "capacity": 0,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "ScannerModuleConfig.cs"
  },
  {
    "id": "ScoutModule",
    "name": "侦察舱",
    "nameEn": "Rover's Module",
    "width": 3,
    "height": 3,
    "burden": 4,
    "category": "mission",
    "storageKind": "none",
    "capacity": 0,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "ScoutModuleConfig.cs"
  },
  {
    "id": "PioneerModule",
    "name": "先锋舱",
    "nameEn": "Trailblazer Module",
    "width": 3,
    "height": 3,
    "burden": 4,
    "category": "mission",
    "storageKind": "none",
    "capacity": 0,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "PioneerModuleConfig.cs"
  },
  {
    "id": "OrbitalCargoModule",
    "name": "环轨货舱",
    "nameEn": "Orbital Cargo Module",
    "width": 3,
    "height": 2,
    "burden": 4,
    "category": "mission",
    "storageKind": "solid",
    "capacity": 6000,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "OrbitalCargoModuleConfig.cs"
  },
  {
    "id": "BatteryModule",
    "name": "蓄电池舱",
    "nameEn": "Battery Module",
    "width": 3,
    "height": 2,
    "burden": 2,
    "category": "power",
    "storageKind": "battery",
    "capacity": 100000,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "BatteryModuleConfig.cs"
  },
  {
    "id": "SolarPanelModule",
    "name": "太阳能舱",
    "nameEn": "Solar Panel Module",
    "width": 3,
    "height": 1,
    "burden": 1,
    "category": "power",
    "storageKind": "none",
    "capacity": 0,
    "generationW": 60,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "SolarPanelModuleConfig.cs"
  },
  {
    "id": "SolidCargoBaySmall",
    "name": "货舱",
    "nameEn": "Cargo Bay",
    "width": 3,
    "height": 3,
    "burden": 4,
    "category": "cargo",
    "storageKind": "solid",
    "capacity": 12000,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "SolidCargoBaySmallConfig.cs"
  },
  {
    "id": "CargoBayCluster",
    "name": "大型货舱",
    "nameEn": "Large Cargo Bay",
    "width": 5,
    "height": 5,
    "burden": 6,
    "category": "cargo",
    "storageKind": "solid",
    "capacity": 27000,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "SolidCargoBayClusterConfig.cs"
  },
  {
    "id": "LiquidCargoBaySmall",
    "name": "液缸货舱",
    "nameEn": "Liquid Cargo Tank",
    "width": 3,
    "height": 3,
    "burden": 3,
    "category": "cargo",
    "storageKind": "liquid",
    "capacity": 9000,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "LiquidCargoBaySmallConfig.cs"
  },
  {
    "id": "LiquidCargoBayCluster",
    "name": "大型液缸货舱",
    "nameEn": "Large Liquid Cargo Tank",
    "width": 5,
    "height": 5,
    "burden": 5,
    "category": "cargo",
    "storageKind": "liquid",
    "capacity": 27000,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "LiquidCargoBayClusterConfig.cs"
  },
  {
    "id": "GasCargoBaySmall",
    "name": "气罐货舱",
    "nameEn": "Gas Cargo Canister",
    "width": 3,
    "height": 3,
    "burden": 2,
    "category": "cargo",
    "storageKind": "gas",
    "capacity": 3600,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "GasCargoBaySmallConfig.cs"
  },
  {
    "id": "GasCargoBayCluster",
    "name": "大型气罐货舱",
    "nameEn": "Large Gas Cargo Canister",
    "width": 5,
    "height": 5,
    "burden": 4,
    "category": "cargo",
    "storageKind": "gas",
    "capacity": 11000,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "GasCargoBayClusterConfig.cs"
  },
  {
    "id": "ArtifactCargoBay",
    "name": "工艺品运输舱",
    "nameEn": "Artifact Transport Module",
    "width": 3,
    "height": 1,
    "burden": 3,
    "category": "cargo",
    "storageKind": "artifact",
    "capacity": 1,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "ArtifactCargoBayConfig.cs"
  },
  {
    "id": "SpecialCargoBayCluster",
    "name": "小动物货舱",
    "nameEn": "Critter Cargo Bay",
    "width": 3,
    "height": 1,
    "burden": 1,
    "category": "cargo",
    "storageKind": "critter",
    "capacity": 1,
    "topOnly": false,
    "command": false,
    "robot": false,
    "requiredDlc": [
      "EXPANSION1_ID"
    ],
    "source": "SpecialCargoBayClusterConfig.cs"
  }
].map((row) => Object.freeze(row)) as RocketModule[]);
export const rocketEngineById = new Map(ROCKET_ENGINES.map((engine) => [engine.id, engine]));
export const rocketModuleById = new Map(ROCKET_MODULES.map((module) => [module.id, module]));
