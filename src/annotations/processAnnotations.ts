import { DATA_MINER_ID, dataMinerPorts } from '../data/dataMinerModel';
import { robotEnergyAnnotations } from './robotEnergyAnnotations';
import { fixedDuplicantPopulation } from '../data/duplicantTraitsModel';
import { runtimeT } from '../i18n/runtime';
import { statusAnnotation } from './helpers';
import { rocketAnnotations } from './rocketAnnotations';
import type { ProcessNodeData } from '../types';
import type { Process } from '../data/processes';
import type { PowerScaleState } from '../data/powerModel';
import { critterAnnotations } from './critterAnnotations';
import { plantAnnotations } from './plantAnnotations';
import { DEFAULT_BIONIC_CONFIG, DEFAULT_DUPLICANT_CONFIG, DEFAULT_DUPLICANT_FOOD_ID } from '../data/processes';
import { DEFAULT_SAP_TREE_CONFIG, SAP_TREE_ID } from '../data/sapTreeModel';
import { bionicAnnotations, standardDuplicantAnnotations } from './duplicantAnnotations';
import { sapTreeAnnotations } from './sapTreeAnnotations';
import { algaeHabitatAnnotations, geyserAnnotations, heatTransferAnnotations, liquidTepidizerAnnotations, manualGeneratorAnnotations, radboltGeneratorAnnotations, steamTurbineAnnotations } from './operationalAnnotations';
import { recipeOrderAnnotations } from './recipeOrderAnnotations';
import { splitAnnotations, type NodeAnnotationSet } from './types';
import { RADBOLT_GENERATOR_ID } from '../data/radboltModel';
import { STEAM_TURBINE } from '../data/heatModel';
import { ALGAE_HABITAT_ID } from '../data/algaeHabitatModel';
import { generatorTuneAnnotations, powerControlStationAnnotations } from './generatorTuneAnnotations';
import { POWER_CONTROL_STATION_ENTITY_ID, isPowerTinkerableGenerator } from '../data/generatorTuneModel';
import { powerAverageAnnotations, powerNameplateAnnotations } from './powerAnnotations';
import { manualRecipeWorkAnnotations } from './manualRecipeWorkAnnotations';
import { farmStationAnnotations } from './farmStationAnnotations';
import { FARM_STATION_ENTITY_ID } from '../data/farmStationModel';
import { MANUAL_GENERATOR_ID } from '../data/manualGeneratorModel';
import { electrobankAnnotations } from './electrobankAnnotations';
import { geothermalAnnotations } from './geothermalAnnotations';
import { GEOTHERMAL_HEAT_PUMP_ID } from '../data/geothermalHeatPumpModel';
import { RESEARCH_REACTOR_ID } from '../data/researchReactorModel';
import { isTemperatureChangeProcessId } from '../data/heatModel';
import { duplicantFacilityByProcessId } from '../data/processes';
import {
  duplicantFacilityAnnotations,
  genericHeatModeAnnotations,
  researchReactorAnnotations,
  temperatureChangeAnnotations,
  transitionAnnotations,
} from './specialNodeAnnotations';

const EMPTY: NodeAnnotationSet = { statuses: [], visuals: [] };

export function processAnnotations(
  data: ProcessNodeData,
  proc: Process,
  solved?: PowerScaleState,
): NodeAnnotationSet {
  if (proc.kind === 'rocket') return splitAnnotations(rocketAnnotations({ config: data.rocket, entityId: proc.entityId, count: 1 }));
  const items = proc.entityId === SAP_TREE_ID ? [] : recipeOrderAnnotations(data, proc);
  items.push(...powerNameplateAnnotations(data, proc));
  items.push(...powerAverageAnnotations(data, proc, solved));
  items.push(...manualRecipeWorkAnnotations(data, proc));
  items.push(...electrobankAnnotations(proc));
  items.push(...robotEnergyAnnotations(data));
  items.push(...genericHeatModeAnnotations(data, proc));
  if (proc.entityId === DATA_MINER_ID) {
    const model = dataMinerPorts(data.dataMiner);
    items.push(statusAnnotation({
      id: 'data-miner.temperature',
      label: runtimeT('annotations', 'dataMiner.temperature', '机器温度：{{temperature}}°C · 工作倍率 ×{{efficiency}}', {
        temperature: model.meta.config.temperatureC, efficiency: Math.round(model.meta.efficiency * 1000) / 1000,
      }),
      title: runtimeT('annotations', 'dataMiner.temperatureTitle', '生产速度由机器自身温度决定，与塑料温度和复制人属性无关。运行时耗电固定 1000 W，按需运行时按实际工作时间折算。'),
      order: 5,
    }));
  }
  if (proc.entityId === RESEARCH_REACTOR_ID) {
    items.push(...researchReactorAnnotations(data.researchReactor));
  }
  if (duplicantFacilityByProcessId.has(proc.id)) {
    items.push(...duplicantFacilityAnnotations(proc.id, data.duplicantFacility));
  }
  if (isTemperatureChangeProcessId(proc.id)) {
    items.push(...temperatureChangeAnnotations(data.temperatureChange));
  } else if (proc.kind === 'transition') {
    items.push(...transitionAnnotations(proc.id, data.transition));
  }
  if (proc.kind === 'critter' && data.critter) {
    items.push(...critterAnnotations({
      config: data.critter,
      entityId: proc.entityId,
      count: data.count,
      recipeScales: solved?.recipes,
    }));
  }
  else if (proc.kind === 'plant' && data.plant) {
    items.push(...plantAnnotations({
      config: data.plant,
      entityId: proc.entityId,
      count: data.count,
    }));
  }
  else if (proc.entityId === SAP_TREE_ID) {
    items.push(...sapTreeAnnotations({
      config: { ...DEFAULT_SAP_TREE_CONFIG, ...data.sapTree },
      entityId: proc.entityId,
      count: 1,
    }));
  }
  else if (proc.kind === 'duplicant' && proc.id === 'd:bionic') {
    items.push(...bionicAnnotations({
      config: { ...DEFAULT_BIONIC_CONFIG, ...data.bionic },
      entityId: proc.entityId,
      count: data.count,
    }));
  }
  else if (proc.kind === 'duplicant') {
    items.push(...standardDuplicantAnnotations({
      config: {
        ...DEFAULT_DUPLICANT_CONFIG,
        ...data.duplicant,
        fixedPopulation: fixedDuplicantPopulation(data),
        calorieSetting: data.calorieSetting ?? 'default',
        foodIds: Array.isArray(data.foodIds) && data.foodIds.length > 0
          ? data.foodIds
          : data.foodId ? [data.foodId] : [DEFAULT_DUPLICANT_FOOD_ID],
      },
      entityId: proc.entityId,
      count: data.count,
    }));
  }
  else if (proc.kind === 'geyser') {
    items.push(...geyserAnnotations({ config: data.geyser ?? {}, entityId: proc.entityId, count: data.count }));
  }
  else if (proc.entityId === ALGAE_HABITAT_ID) {
    items.push(...algaeHabitatAnnotations({ config: data.algaeHabitat ?? {}, entityId: proc.entityId, count: data.count }));
  }
  else if (proc.entityId === RADBOLT_GENERATOR_ID) {
    items.push(...radboltGeneratorAnnotations({ config: data.radboltGenerator ?? {}, entityId: proc.entityId, count: data.count }));
  }
  else if (proc.entityId === MANUAL_GENERATOR_ID) {
    items.push(...manualGeneratorAnnotations({ config: data.manualGenerator ?? {}, entityId: proc.entityId, count: data.count }));
  }
  else if (proc.entityId === STEAM_TURBINE.id) {
    items.push(...steamTurbineAnnotations({ config: data.steamTurbine ?? {}, entityId: proc.entityId, count: data.count }));
  }
  else if (proc.entityId === GEOTHERMAL_HEAT_PUMP_ID) {
    items.push(...geothermalAnnotations({ config: data.geothermalHeatPump ?? {}, entityId: proc.entityId, count: data.count }));
  }
  else if (proc.entityId === 'LiquidHeater') {
    items.push(...liquidTepidizerAnnotations({ config: data.liquidTepidizer ?? {}, entityId: proc.entityId, count: data.count }));
  }
  else if (proc.entityId === 'LiquidConditioner' || proc.entityId === 'AirConditioner') {
    items.push(...heatTransferAnnotations({ config: data.heatTransfer ?? {}, entityId: proc.entityId, count: data.count }));
  }
  if (isPowerTinkerableGenerator(proc.entityId)) {
    items.push(...generatorTuneAnnotations({
      config: data.generatorTune ?? {},
      entityId: proc.entityId,
      count: data.count,
    }));
  }
  if (proc.entityId === POWER_CONTROL_STATION_ENTITY_ID) {
    items.push(...powerControlStationAnnotations({
      config: data.powerControlStation ?? { materialId: proc.inputs[0]?.materialId },
      entityId: proc.entityId,
      count: data.count,
    }));
  }
  if (proc.entityId === FARM_STATION_ENTITY_ID) {
    items.push(...farmStationAnnotations({
      config: data.farmStation ?? {},
      entityId: proc.entityId,
      count: data.count,
    }));
  }
  return items.length ? splitAnnotations(items) : EMPTY;
}
