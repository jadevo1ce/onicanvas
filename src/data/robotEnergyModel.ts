import type { RobotEnergyConfig } from '../types';
import { ELECTROBANK_CAPACITY_J } from './electrobankModel';
import { physicalKgForCatalogAmount } from './itemUnitModel';

export const FETCH_DRONE_ID = 'FetchDrone';
export const FETCH_DRONE_ENERGY_PROCESS_ID = 'robot:FetchDrone#energy';
export const SWEEPY_DOCK_ID = 'SweepBotStation';
export const SWEEPY_ENERGY_PROCESS_ID = 'b:SweepBotStation#energy';
// Game release 744825: FetchDroneConfig/RobotElectroBankMonitor consume 50 J/s
// even when idle; SweepBotStationConfig draws 240 W while charging is active.
// Ordinary Electrobank variants share 120 kJ. Atomic self-charging banks have
// calendar lifetime and expiry damage, so they are not ordinary bank equivalents.
export const FETCH_DRONE_POWER_W = 50;
export const SWEEPY_CHARGING_POWER_W = 240;
export const ROBOT_ENERGY_CYCLE_SECONDS = 600;
// Standard day/night estimate, release 744825: GameClock.IsNighttime starts
// at 87.5% of a cycle. RobotBatteryMonitor keeps a full bot docked at night;
// SweepBotStation/EnergyConsumer continue drawing 240 W while it is docked.
// Assume all 75 night seconds are spent charging: 18 kJ/cycle, average 30 W.
// This omits return/undocking time and extra daytime charging from cleaning.
export const SWEEPY_NIGHT_FRACTION = 0.125;
export const SWEEPY_NIGHT_SECONDS = ROBOT_ENERGY_CYCLE_SECONDS * SWEEPY_NIGHT_FRACTION;

export const ROBOT_BATTERIES = [
  { id: 'reusable', materialId: 'Electrobank', emptyId: 'EmptyElectrobank' },
  { id: 'metal', materialId: 'DisposableElectrobank_RawMetal', emptyId: null },
  { id: 'uranium', materialId: 'DisposableElectrobank_UraniumOre', emptyId: null },
] as const;

export const DEFAULT_ROBOT_ENERGY_CONFIG: Readonly<Required<RobotEnergyConfig>> = Object.freeze({
  battery: 'reusable', utilization: 1,
});

export const isRobotEnergyProcess = (processId: string): boolean => (
  processId === FETCH_DRONE_ENERGY_PROCESS_ID || processId === SWEEPY_ENERGY_PROCESS_ID
);

export function normalizeRobotEnergyConfig(config?: RobotEnergyConfig, processId?: string): Required<RobotEnergyConfig> {
  // Old canvases may contain an arbitrary dock utilization. Sweepy now always
  // uses the standard night estimate, including when no detail panel is open.
  if (processId === SWEEPY_ENERGY_PROCESS_ID) return { battery: 'reusable', utilization: SWEEPY_NIGHT_FRACTION };
  const utilization = typeof config?.utilization === 'number' && Number.isFinite(config.utilization)
    ? Math.min(1, Math.max(0, config.utilization)) : 1;
  const battery = ROBOT_BATTERIES.find((entry) => entry.id === config?.battery)?.id ?? 'reusable';
  return { battery, utilization };
}

/** Only energy upkeep: Flydo consumes portable banks; Sweepy's dock draws grid power. */
export function robotEnergyStats(processId: string, config?: RobotEnergyConfig) {
  if (!isRobotEnergyProcess(processId)) throw new Error(`Unknown robot energy process: ${processId}`);
  const normalized = normalizeRobotEnergyConfig(config, processId);
  const isFlydo = processId === FETCH_DRONE_ENERGY_PROCESS_ID;
  const battery = ROBOT_BATTERIES.find((entry) => entry.id === normalized.battery)!;
  const nameplatePowerW = isFlydo ? FETCH_DRONE_POWER_W : SWEEPY_CHARGING_POWER_W;
  const activeSecondsPerCycle = ROBOT_ENERGY_CYCLE_SECONDS * normalized.utilization;
  const energyJPerCycle = nameplatePowerW * activeSecondsPerCycle;
  const batteriesPerCycle = isFlydo ? energyJPerCycle / ELECTROBANK_CAPACITY_J : 0;
  const port = (materialId: string) => ({
    materialId,
    rate: physicalKgForCatalogAmount(materialId, batteriesPerCycle) * 1000 / ROBOT_ENERGY_CYCLE_SECONDS,
  });
  return {
    config: normalized, isFlydo, battery, nameplatePowerW, activeSecondsPerCycle,
    averagePowerW: nameplatePowerW * normalized.utilization,
    gridPowerW: isFlydo ? 0 : nameplatePowerW * normalized.utilization,
    energyKJPerCycle: energyJPerCycle / 1000,
    batteriesPerCycle,
    inputs: isFlydo ? [port(battery.materialId)] : [],
    outputs: isFlydo && battery.emptyId ? [port(battery.emptyId)] : [],
  };
}
