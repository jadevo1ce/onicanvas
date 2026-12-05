import { ROCKET_CALCULATION_PROVIDER_IDS } from '../../data/rocketEngineModels';
import type { RocketConfig } from '../../data/rocketModel';
import type {
  DataMinerNodeConfig,
  BionicConfig,
  CritterConfig,
  DuplicantConfig,
  DuplicantFacilityRuntimeConfig,
  GeyserConfig,
  GeneratorTuneConfig,
  IceMachineNodeConfig,
  PlantConfig,
  ResearchReactorNodeConfig,
  RobotEnergyConfig,
  SapTreeConfig,
  SteamTurbineNodeConfig,
} from '../../types';
import type { MaterialPlacementIntent } from './materialCapabilities';

export type MaterialPlacementAdapterApi = Readonly<{
  setRocketConfig: (nodeId: string, config: Partial<RocketConfig>) => void;
  setCritterConfig: (nodeId: string, config: CritterConfig) => void;
  setPlantConfig: (nodeId: string, config: PlantConfig) => void;
  setSapTreeConfig: (nodeId: string, config: SapTreeConfig) => void;
  setBionicConfig: (nodeId: string, config: BionicConfig) => void;
  setRobotEnergyConfig: (nodeId: string, config: RobotEnergyConfig) => void;
  setProcessFoods: (nodeId: string, foodIds: string[]) => void;
  setDuplicantConfig: (nodeId: string, config: DuplicantConfig) => void;
  setProcessCount: (nodeId: string, count: number | undefined) => void;
  setDuplicantFacilityConfig: (nodeId: string, config: DuplicantFacilityRuntimeConfig) => void;
  setGeyserConfig: (nodeId: string, config: Partial<GeyserConfig>) => void;
  setDataMinerConfig: (nodeId: string, config: DataMinerNodeConfig) => void;
  setIceMachineConfig: (nodeId: string, config: IceMachineNodeConfig) => void;
  setResearchReactorConfig: (nodeId: string, config: ResearchReactorNodeConfig) => void;
  setGeneratorTuneConfig: (nodeId: string, config: GeneratorTuneConfig) => void;
  setSteamTurbineConfig: (nodeId: string, config: SteamTurbineNodeConfig) => void;
}>;

export type MaterialPlacementAdapterResult =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; reason: string }>;

type ConfigRecord = Readonly<Record<string, unknown>>;
type ProviderPlacementAdapter = (
  api: MaterialPlacementAdapterApi,
  nodeId: string,
  config: ConfigRecord,
) => MaterialPlacementAdapterResult;

function isRecord(value: unknown): value is ConfigRecord {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function nestedConfig<T extends object>(
  config: ConfigRecord,
  key: string,
  label: string,
): T | MaterialPlacementAdapterResult {
  const value = config[key];
  return isRecord(value)
    ? value as T
    : Object.freeze({ ok: false as const, reason: `${label}候选缺少配置` });
}

function clonedMinionConfig<T extends BionicConfig | DuplicantConfig>(config: T): T {
  const services = config.services;
  return {
    ...config,
    ...(services ? {
      services: {
        ...services,
        ...(services.facilityUses ? { facilityUses: { ...services.facilityUses } } : {}),
        ...(services.medicines ? { medicines: { ...services.medicines } } : {}),
      },
    } : {}),
  };
}

const PROVIDER_PLACEMENT_ADAPTERS: Readonly<Record<string, ProviderPlacementAdapter>> = Object.freeze({
  'robot-energy'(api, nodeId, raw) {
    const config = nestedConfig<RobotEnergyConfig>(raw, 'robotEnergy', '机器人能源');
    if ('ok' in config) return config;
    api.setRobotEnergyConfig(nodeId, { ...config });
    return Object.freeze({ ok: true });
  },
  ...Object.fromEntries(ROCKET_CALCULATION_PROVIDER_IDS.map((id) => [id,
    ((api, nodeId, raw) => {
      const config = nestedConfig<RocketConfig>(raw, 'rocket', '火箭');
      if ('ok' in config) return config;
      api.setRocketConfig(nodeId, { ...config, modules: config.modules.map((module, index) => ({
        ...module, instanceId: `${nodeId}-module-${index}`,
      })) });
      return Object.freeze({ ok: true });
    }) satisfies ProviderPlacementAdapter,
  ])),
  critter(api, nodeId, raw) {
    const config = nestedConfig<CritterConfig>(raw, 'critter', '小动物');
    if ('ok' in config) return config;
    api.setCritterConfig(nodeId, {
      ...config,
      ...(config.foodIds ? { foodIds: [...config.foodIds] } : {}),
    });
    return Object.freeze({ ok: true });
  },
  plant(api, nodeId, raw) {
    const config = nestedConfig<PlantConfig>(raw, 'plant', '植物');
    if ('ok' in config) return config;
    api.setPlantConfig(nodeId, {
      ...config,
      ...(config.irrigationEls ? { irrigationEls: [...config.irrigationEls] } : {}),
    });
    return Object.freeze({ ok: true });
  },
  'sap-tree'(api, nodeId, raw) {
    const config = nestedConfig<SapTreeConfig>(raw, 'sapTree', '试验体52B');
    if ('ok' in config) return config;
    api.setSapTreeConfig(nodeId, {
      ...(config.foodIds ? { foodIds: [...config.foodIds] } : {}),
    });
    return Object.freeze({ ok: true });
  },
  bionic(api, nodeId, raw) {
    const config = nestedConfig<BionicConfig>(raw, 'bionic', '仿生人');
    if ('ok' in config) return config;
    api.setBionicConfig(nodeId, clonedMinionConfig(config));
    return Object.freeze({ ok: true });
  },
  duplicant(api, nodeId, raw) {
    const config = nestedConfig<DuplicantConfig>(raw, 'duplicant', '复制人');
    if ('ok' in config) return config;
    // Trait counts are meaningful only against an explicit fixed population.
    // Apply the capability's population before its trait settings, otherwise
    // the store correctly discards inactive trait edits on automatic nodes.
    if (raw.fixedPopulation !== undefined) {
      if (typeof raw.fixedPopulation !== 'number' || !Number.isSafeInteger(raw.fixedPopulation) || raw.fixedPopulation <= 0) {
        return Object.freeze({ ok: false, reason: '复制人候选需要正整数固定人数' });
      }
      api.setProcessCount(nodeId, raw.fixedPopulation);
    }
    const foodIds = Array.isArray(raw.foodIds)
      ? raw.foodIds.filter((foodId): foodId is string => typeof foodId === 'string')
      : typeof raw.foodId === 'string' ? [raw.foodId] : [];
    if (foodIds.length > 0) api.setProcessFoods(nodeId, foodIds);
    api.setDuplicantConfig(nodeId, {
      ...clonedMinionConfig(config),
      ...(config.traitCounts ? { traitCounts: { ...config.traitCounts } } : {}),
    });
    return Object.freeze({ ok: true });
  },
  'duplicant-facility'(api, nodeId, raw) {
    const config = nestedConfig<DuplicantFacilityRuntimeConfig>(raw, 'facility', '人物设施');
    if ('ok' in config) return config;
    api.setDuplicantFacilityConfig(nodeId, { ...config });
    return Object.freeze({ ok: true });
  },
  geyser(api, nodeId, raw) {
    const config = nestedConfig<GeyserConfig>(raw, 'geyser', '间歇泉');
    if ('ok' in config) return config;
    api.setGeyserConfig(nodeId, { ...config });
    return Object.freeze({ ok: true });
  },
  'data-miner'(api, nodeId, raw) {
    const config = nestedConfig<DataMinerNodeConfig>(raw, 'dataMiner', '数据挖掘仪');
    if ('ok' in config) return config;
    api.setDataMinerConfig(nodeId, { ...config });
    return Object.freeze({ ok: true });
  },
  'ice-machine'(api, nodeId, raw) {
    const config = nestedConfig<IceMachineNodeConfig>(raw, 'iceMachine', '制冰机');
    if ('ok' in config) return config;
    api.setIceMachineConfig(nodeId, { ...config });
    return Object.freeze({ ok: true });
  },
  'research-reactor'(api, nodeId, raw) {
    const config = nestedConfig<ResearchReactorNodeConfig>(raw, 'researchReactor', '研究性反应堆');
    if ('ok' in config) return config;
    api.setResearchReactorConfig(nodeId, { ...config });
    return Object.freeze({ ok: true });
  },
  'static-recipe'(api, nodeId, raw) {
    const nodeData = isRecord(raw.nodeData) ? raw.nodeData : undefined;
    const generatorTune = nodeData && isRecord(nodeData.generatorTune)
      ? nodeData.generatorTune as GeneratorTuneConfig
      : undefined;
    if (!generatorTune) return Object.freeze({ ok: false, reason: '固定配方能力缺少发电机调校配置' });
    api.setGeneratorTuneConfig(nodeId, { ...generatorTune });
    return Object.freeze({ ok: true });
  },
  'steam-turbine'(api, nodeId, raw) {
    const steamTurbine = isRecord(raw.steamTurbine)
      ? raw.steamTurbine as SteamTurbineNodeConfig
      : undefined;
    const generatorTune = isRecord(raw.generatorTune)
      ? raw.generatorTune as GeneratorTuneConfig
      : undefined;
    if (!steamTurbine || !generatorTune) {
      return Object.freeze({ ok: false, reason: '蒸汽涡轮能力缺少热力或调校配置' });
    }
    api.setSteamTurbineConfig(nodeId, { ...steamTurbine });
    api.setGeneratorTuneConfig(nodeId, { ...generatorTune });
    return Object.freeze({ ok: true });
  },
});

/**
 * The provider owns the witness configuration; this registry owns the single
 * store mutation needed to make that witness real on a newly placed node.
 */
export function applyMaterialPlacementProviderConfig(
  api: MaterialPlacementAdapterApi,
  nodeId: string,
  intent: Pick<MaterialPlacementIntent, 'providerId' | 'providerConfig'>,
): MaterialPlacementAdapterResult {
  const adapter = PROVIDER_PLACEMENT_ADAPTERS[intent.providerId];
  if (!adapter) {
    return Object.freeze({
      ok: false,
      reason: `Provider ${intent.providerId} 尚未注册放置适配器`,
    });
  }
  if (!isRecord(intent.providerConfig)) {
    return Object.freeze({
      ok: false,
      reason: `Provider ${intent.providerId} 候选配置无效`,
    });
  }
  return adapter(api, nodeId, intent.providerConfig);
}

export function registeredMaterialPlacementProviderIds(): readonly string[] {
  return Object.freeze(Object.keys(PROVIDER_PLACEMENT_ADAPTERS));
}
