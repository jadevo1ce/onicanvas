import { processById, type Process } from '../../data/processes';
import type { ProcessNodeData } from '../../types';
import {
  CalculationProviderRegistry,
  CalculationRuntime,
  type ProcessCalculationBundle,
  type ProcessCalculationContext,
} from '../runtime';
import { critterCalculationProvider } from './critter';
import { geyserCalculationProvider } from './geyser';
import { catalogProviderConfig, processIdentity } from './processConfig';
import { staticRecipeCalculationProvider } from './staticRecipe';
import { plantCalculationProvider } from './plant';
import { thermalTransitionCalculationProvider } from './thermalTransition';
import { manualWorkCalculationProvider } from './manualWork';
import { manualGeneratorCalculationProvider } from './manualGenerator';
import { robotEnergyCalculationProvider } from './robotEnergy';
import { farmStationCalculationProvider } from './farmStation';
import { powerControlStationCalculationProvider } from './powerControlStation';
import { radboltGeneratorCalculationProvider } from './radboltGenerator';
import { algaeHabitatCalculationProvider } from './algaeHabitat';
import { dataMinerCalculationProvider } from './dataMiner';
import { iceMachineCalculationProvider } from './iceMachine';
import { fluidPumpCalculationProvider } from './fluidPump';
import { eggTransformCalculationProvider } from './eggTransform';
import { duplicantCalculationProvider } from './duplicant';
import { duplicantFacilityCalculationProvider } from './duplicantFacility';
import { sapTreeCalculationProvider } from './sapTree';
import { bionicCalculationProvider } from './bionic';
import { electrobankCalculationProvider } from './electrobank';
import { electrobankExplosionCalculationProvider } from './electrobankExplosion';
import { liquidTepidizerCalculationProvider } from './liquidTepidizer';
import { heatTransferCalculationProvider } from './heatTransfer';
import { temperatureChangeCalculationProvider } from './temperatureChange';
import { steamTurbineCalculationProvider } from './steamTurbine';
import { researchReactorCalculationProvider } from './researchReactor';
import { geothermalHeatPumpCalculationProvider } from './geothermalHeatPump';
import { rocketCalculationProviders } from './rocket';

export function createBuiltInCalculationProviderRegistry(): CalculationProviderRegistry {
  const registry = new CalculationProviderRegistry();
  registry.register(staticRecipeCalculationProvider);
  registry.register(electrobankCalculationProvider);
  registry.register(electrobankExplosionCalculationProvider);
  registry.register(liquidTepidizerCalculationProvider);
  registry.register(heatTransferCalculationProvider);
  registry.register(temperatureChangeCalculationProvider);
  registry.register(steamTurbineCalculationProvider);
  registry.register(researchReactorCalculationProvider);
  registry.register(geothermalHeatPumpCalculationProvider);
  for (const provider of rocketCalculationProviders) registry.register(provider);
  registry.register(critterCalculationProvider);
  registry.register(plantCalculationProvider);
  registry.register(geyserCalculationProvider);
  registry.register(thermalTransitionCalculationProvider);
  registry.register(manualWorkCalculationProvider);
  registry.register(manualGeneratorCalculationProvider);
  registry.register(robotEnergyCalculationProvider);
  registry.register(farmStationCalculationProvider);
  registry.register(powerControlStationCalculationProvider);
  registry.register(radboltGeneratorCalculationProvider);
  registry.register(algaeHabitatCalculationProvider);
  registry.register(iceMachineCalculationProvider);
  registry.register(dataMinerCalculationProvider);
  registry.register(fluidPumpCalculationProvider);
  registry.register(eggTransformCalculationProvider);
  registry.register(duplicantCalculationProvider);
  registry.register(duplicantFacilityCalculationProvider);
  registry.register(sapTreeCalculationProvider);
  registry.register(bionicCalculationProvider);
  return registry;
}

export const builtInCalculationProviders = createBuiltInCalculationProviderRegistry();
export const builtInCalculationRuntime = new CalculationRuntime(builtInCalculationProviders);

/** Generic dispatch: Provider ID comes from the catalog; no business matcher chain is used. */
export function evaluateProcessCalculation(
  process: Process,
  nodeData: Partial<ProcessNodeData> = {},
  gameDataVersion = 'builtin',
): ProcessCalculationBundle {
  const rawConfig = catalogProviderConfig(process, nodeData);
  const context: ProcessCalculationContext<unknown> = Object.freeze({
    identity: processIdentity(process),
    config: rawConfig,
    gameDataVersion,
    activeRecipeIds: rawConfig.nodeData.recipeIds ?? [process.id],
  });
  return builtInCalculationRuntime.evaluate(process.calculation.providerId, context);
}

export type EvaluatedProcessCalculation = Readonly<{
  process: Process;
  bundle: ProcessCalculationBundle;
}>;

const ACTIVE_DOMAIN_CONFIG_KEYS: readonly (keyof ProcessNodeData)[] = Object.freeze([
  'critter',
  'plant',
  'geyser',
  'foodId',
  'foodIds',
  'calorieSetting',
  'duplicant',
  'duplicantFacility',
  'bionic',
  'sapTree',
  'radboltGenerator',
  'algaeHabitat',
  'iceMachine',
  'dataMiner',
  'steamTurbine',
  'researchReactor',
  'geothermalHeatPump',
  'generatorTune',
  'powerControlStation',
  'farmStation',
  'manualWork',
  'manualGenerator',
  'robotEnergy',
  'liquidTepidizer',
  'heatTransfer',
  'temperatureChange',
  'transition',
  'rocket',
]);

/**
 * Evaluates every active recipe represented by one canvas process node.
 * Dynamic Providers may return the same semantic ports for several recipe ids;
 * callers must deduplicate by provider/version/portKey rather than array index.
 */
export function evaluateProcessNodeCalculations(
  nodeData: ProcessNodeData,
  gameDataVersion = 'builtin',
): readonly EvaluatedProcessCalculation[] {
  const configuredDynamicProcess = ACTIVE_DOMAIN_CONFIG_KEYS.some((key) => nodeData[key] != null);
  const activeIds = nodeData.recipeIds == null || (nodeData.recipeIds.length === 0 && configuredDynamicProcess)
    ? [nodeData.processId]
    : nodeData.recipeIds;
  const processIds = [...new Set(activeIds)];
  const evaluated: EvaluatedProcessCalculation[] = [];
  for (const processId of processIds) {
    const process = processById.get(processId);
    if (!process) continue;
    evaluated.push(Object.freeze({
      process,
      bundle: evaluateProcessCalculation(process, nodeData, gameDataVersion),
    }));
  }
  return Object.freeze(evaluated);
}
