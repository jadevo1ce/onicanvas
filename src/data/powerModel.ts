import type { AppNodeData, FoldNodeData, ProcessNodeData } from '../types';
import { activeLocale } from '../i18n';
import { runtimeT } from '../i18n/runtime';
import { critterFoodIds, critterShearSpec, isPlugSlug, plugSlugPowerProfile } from './critterModel';
import { heatTransferNodePorts, isThermalConditionerEntityId, liquidTepidizerNodePorts, steamTurbineNodePorts, STEAM_TURBINE, thermalConditionerSpec, THERMO_REGULATOR } from './heatModel';
import { geysers, geyserPorts } from './database';
import { duplicantFacilityUseStats, processById, type Process } from './processes';
import { RADBOLT_GENERATOR_ID, RADBOLT_GENERATOR_MAX_POWER_W, radboltGeneratorPorts } from './radboltModel';
import { SWEEPY_ENERGY_PROCESS_ID, robotEnergyStats } from './robotEnergyModel';
import {
  REEF_GENERATOR_AVERAGE_POWER_W,
  REEF_GENERATOR_PEAK_POWER_W,
  generatorTuneStats,
  isPowerTinkerableGenerator,
  tunedGeneratorPowerW,
} from './generatorTuneModel';
import { manualWorkStats } from './manualFabricatorModel';
import {
  ranchLaborStats,
  SHEARING_STATION_NAMEPLATE_POWER_W,
} from './ranchLaborModel';
import { OIL_WELL_ENTITY_ID } from './oilWellModel';
import {
  MANUAL_GENERATOR_ID,
  MANUAL_GENERATOR_POWER_W,
  manualGeneratorStats,
} from './manualGeneratorModel';

export interface PowerProfile {
  /** 当前展示口径的单位功率：普通设备为运行时功率，长期平均源为平均功率。 */
  consumedW: number;
  generatedW: number;
  /** 设备单个实例的额定/铭牌功率；不乘运行规模，也不受周期占空比稀释。 */
  nameplateConsumedW?: number;
  nameplateGeneratedW?: number;
  /** 若展示的是峰值/瞬时值，这里保存同一单位真正进入周期账本的平均功率。 */
  averageConsumedW?: number;
  averageGeneratedW?: number;
  /** 说明 consumedW/generatedW 的物理口径，避免把峰值或平均值误称为铭牌功率。 */
  basis?: 'active' | 'cycle-average' | 'peak';
  /** 已知的固有工作时长；单位是每个完整配置单位的 秒/周期。 */
  activeSecondsPerCycle?: number;
  detail?: string;
}

export interface PowerSummary extends PowerProfile {
  /** 以下 W 均为当前图已确定部分的等效周期平均功率。 */
  netW: number;
  consumedKJPerCycle: number;
  generatedKJPerCycle: number;
  netKJPerCycle: number;
  unknownCount: number;
}

export interface NodePowerContribution {
  profile: PowerProfile;
  status: 'exact' | 'unknown';
  scale?: number;
  averageConsumedW?: number;
  averageGeneratedW?: number;
  netAverageW?: number;
  consumedKJPerCycle?: number;
  generatedKJPerCycle?: number;
  netKJPerCycle?: number;
  /** 总运行台秒/周期；某些已直接积分成平均功率的来源无法给出单一运行时间。 */
  activeUnitSecondsPerCycle?: number;
}

type NodeLike = {
  id?: string;
  data: AppNodeData;
};

export type PowerScaleState = {
  actualScale?: number;
  determined?: boolean;
  recipes?: readonly { key: string; value: number; determined: boolean }[];
};
export type PowerScaleLookup = Readonly<Record<string, PowerScaleState | undefined>>;

export const POWER_CYCLE_SECONDS = 600;
export const WATTS_TO_KJ_PER_CYCLE = POWER_CYCLE_SECONDS / 1000;
export const UNDERWATER_VENT_DRILL_POWER_W = 960;
export const GEOTUNER_POWER_W = 120;

const cleanW = (value: unknown): number => (
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
);

const powerDetail = (
  key: string,
  fallbackZhCN: string,
  values: Readonly<Record<string, string | number>> = {},
): string => runtimeT('drivers', `runtime.power.${key}`, fallbackZhCN, values);

const joinPowerDetails = (...parts: Array<string | undefined>): string => (
  parts.filter((part): part is string => !!part).join(powerDetail('separator', '；'))
);

export function processPowerProfile(proc: Process, data?: ProcessNodeData): PowerProfile {
  const applyGeneratorTune = (profile: PowerProfile): PowerProfile => {
    const canTune = isPowerTinkerableGenerator(proc.entityId);
    const tuned = canTune && data?.generatorTune?.enabled === true;
    const tune = generatorTuneStats(data?.generatorTune);
    const averageMultiplier = tuned ? tune.powerMultiplier : 1;
    const activeMultiplier = tuned ? tune.activePowerMultiplier : 1;
    const isReefGenerator = proc.entityId === 'ReefGenerator';
    const baseProfile: PowerProfile = isReefGenerator
      ? {
          ...profile,
          generatedW: REEF_GENERATOR_AVERAGE_POWER_W,
          averageGeneratedW: REEF_GENERATOR_AVERAGE_POWER_W,
          nameplateGeneratedW: proc.nameplatePowerGeneratedW ?? REEF_GENERATOR_PEAK_POWER_W,
          basis: 'cycle-average',
          activeSecondsPerCycle: POWER_CYCLE_SECONDS * (REEF_GENERATOR_AVERAGE_POWER_W / REEF_GENERATOR_PEAK_POWER_W),
        }
      : profile;
    const reefAverageW = REEF_GENERATOR_AVERAGE_POWER_W * averageMultiplier;
    const reefPeakW = REEF_GENERATOR_PEAK_POWER_W * activeMultiplier;
    const reefDetail = isReefGenerator
      ? tuned
        ? powerDetail(
            'reefGeneratorTuned',
            '长期平均（喷发 90/120 秒）；Buff 激活时喷发铭牌 {{peakPower}}',
            { peakPower: formatPowerW(reefPeakW) },
          )
        : powerDetail(
            'reefGenerator',
            '长期平均（喷发 90/120 秒）；喷发铭牌 {{peakPower}}',
            { peakPower: formatPowerW(reefPeakW) },
          )
      : undefined;
    const withDetail = reefDetail
      ? { ...baseProfile, detail: joinPowerDetails(baseProfile.detail, reefDetail) }
      : baseProfile;
    if (!tuned) return withDetail;
    return {
      ...withDetail,
      generatedW: tunedGeneratorPowerW(withDetail.generatedW, data.generatorTune),
      ...(withDetail.averageGeneratedW != null
        ? { averageGeneratedW: reefAverageW }
        : {}),
      basis: withDetail.basis === 'active' || withDetail.basis == null
        ? 'cycle-average'
        : withDetail.basis,
      ...(!isReefGenerator && withDetail.activeSecondsPerCycle == null
        ? { activeSecondsPerCycle: POWER_CYCLE_SECONDS }
        : {}),
      detail: joinPowerDetails(
        withDetail.detail,
        powerDetail(
          'generatorTune',
          '工程师的调校：Buff 激活时 +50%，含重装空窗的稳态在线率 {{uptime}}%、长期平均倍率 ×{{multiplier}}',
          {
            uptime: Math.round(tune.buffUptime * 10000) / 100,
            multiplier: Math.round(tune.powerMultiplier * 10000) / 10000,
          },
        ),
      ),
    };
  };
  if (isPlugSlug(proc.entityId) && data?.critter) {
    const slug = plugSlugPowerProfile(data.critter);
    const detail = slug.mode === 'fed'
      ? powerDetail(
          'plugSlugFed',
          '周期平均；成年体夜间峰值 {{peakPower}} × 75秒',
          { peakPower: formatPowerW(slug.nightPeakW) },
        )
      : powerDetail(
          'plugSlugUnfed',
          '生命周期平均；幼体消耗后继承的卡路里可供成年约 {{cycles}} 周期，夜间按卡路里分档',
          { cycles: Math.round((slug.calorieDepleteCycles ?? 0) * 10) / 10 },
        );
    return { consumedW: 0, generatedW: cleanW(slug.averageW), basis: 'cycle-average', detail };
  }
  if (proc.kind === 'critter' && data?.critter) {
    const labor = ranchLaborStats(proc.entityId, data.critter, 1);
    if (labor.shearingAveragePowerW > 0) {
      return {
        consumedW: labor.shearingAveragePowerW,
        generatedW: 0,
        nameplateConsumedW: SHEARING_STATION_NAMEPLATE_POWER_W,
        basis: 'cycle-average',
        activeSecondsPerCycle: labor.shearing.workSecondsPerCycle,
        detail: powerDetail(
          'shearingStation',
          '每座修剪站工作时铭牌 {{power}}W；周期账本只按实际剪毛 {{seconds}} 秒/周期·只折算，不乘向上取整后的站台数',
          {
            power: SHEARING_STATION_NAMEPLATE_POWER_W,
            seconds: Math.round(labor.shearing.workSecondsPerCycle * 100) / 100,
          },
        ),
      };
    }
  }
  const facilityUse = duplicantFacilityUseStats(proc.id, data?.duplicantFacility);
  if (facilityUse) {
    const shared = proc.id === 'b:HotTub#0'
      ? powerDetail(
          'facilityShared',
          '；整栋建筑按平均 {{occupancy}} 人同时使用分摊',
          { occupancy: facilityUse.occupancy },
        )
      : '';
    const timing = facilityUse.lit
      ? powerDetail(
          'facilityTimingLit',
          '{{baseSeconds}}s ÷ 1.15 = {{useSeconds}}s（明亮的工作区）',
          {
            baseSeconds: facilityUse.baseUseSeconds,
            useSeconds: Math.round(facilityUse.useSeconds * 100) / 100,
          },
        )
      : powerDetail('facilityTimingDark', '{{baseSeconds}}s（无光）', {
          baseSeconds: facilityUse.baseUseSeconds,
        });
    return {
      consumedW: cleanW(facilityUse.averagePowerWPerVisit),
      generatedW: 0,
      nameplateConsumedW: facilityUse.peakPowerW ?? proc.nameplatePowerConsumedW,
      basis: 'cycle-average',
      activeSecondsPerCycle: facilityUse.activeSecondsPerVisit,
      detail: powerDetail(
        'facilityUse',
        '每人次服务：{{timing}}{{shared}}；总周期耗电由节点“人次/周期”规模汇总',
        { timing, shared },
      ),
    };
  }
  if (proc.entityId === STEAM_TURBINE.id) {
    const ports = steamTurbineNodePorts(data?.steamTurbine);
    return applyGeneratorTune({
      consumedW: 0,
      generatedW: cleanW(ports.meta.powerOutputW),
      nameplateGeneratedW: proc.nameplatePowerGeneratedW ?? STEAM_TURBINE.maxPowerW,
    });
  }
  if (isThermalConditionerEntityId(proc.entityId)) {
    const spec = thermalConditionerSpec(proc.entityId);
    const ports = heatTransferNodePorts(data?.heatTransfer, proc.entityId);
    const gas = proc.entityId === THERMO_REGULATOR.id;
    const continuous = ports.meta.config.packetMode === 'continuous';
    return {
      consumedW: cleanW(ports.meta.powerW),
      generatedW: 0,
      nameplateConsumedW: proc.nameplatePowerConsumedW ?? spec.powerW,
      basis: 'cycle-average',
      activeSecondsPerCycle: POWER_CYCLE_SECONDS * ports.meta.coolant.activeFraction,
      detail: powerDetail(
        gas ? (continuous ? 'thermoRegulatorContinuous' : 'thermoRegulatorFullPackets') : 'thermoAquatuner',
        gas
          ? continuous
            ? '连续小包供气时，非零流量按持续运行计；设备运行时铭牌 {{nameplatePower}}'
            : '按满包间歇供气折算周期平均功率；设备运行时铭牌 {{nameplatePower}}'
          : '按当前流量折算的周期平均功率；设备运行时铭牌 {{nameplatePower}}',
        { nameplatePower: formatPowerW(spec.powerW) },
      ),
    };
  }
  if (proc.entityId === 'LiquidHeater') {
    const ports = liquidTepidizerNodePorts(data?.liquidTepidizer);
    return {
      consumedW: cleanW(ports.meta.powerW),
      generatedW: 0,
      nameplateConsumedW: proc.nameplatePowerConsumedW ?? cleanW(ports.meta.powerW),
    };
  }
  if (proc.entityId === RADBOLT_GENERATOR_ID) {
    const ports = radboltGeneratorPorts(data?.radboltGenerator);
    return {
      consumedW: cleanW(ports.meta.powerW),
      generatedW: 0,
      nameplateConsumedW: proc.nameplatePowerConsumedW ?? RADBOLT_GENERATOR_MAX_POWER_W,
      basis: 'cycle-average',
      detail: powerDetail(
        'radboltGenerator',
        '仅在采集到辐射时耗电；功率随采样辐射动态变化',
      ),
    };
  }
  if (proc.entityId === MANUAL_GENERATOR_ID) {
    const stats = manualGeneratorStats(data?.manualGenerator);
    return {
      consumedW: 0,
      generatedW: cleanW(stats.averagePowerW),
      nameplateGeneratedW: proc.nameplatePowerGeneratedW ?? MANUAL_GENERATOR_POWER_W,
      averageGeneratedW: cleanW(stats.averagePowerW),
      basis: 'cycle-average',
      activeSecondsPerCycle: stats.laborSecondsPerCycle,
      detail: powerDetail(
        'manualGenerator',
        '运行时固定 {{power}}W；长期运行率 {{utilization}}%，同时占用一名复制人。启动阈值不改变稳态电量',
        {
          power: MANUAL_GENERATOR_POWER_W,
          utilization: Math.round(stats.utilization * 1000) / 10,
        },
      ),
    };
  }
  if (proc.id === SWEEPY_ENERGY_PROCESS_ID) {
    const stats = robotEnergyStats(proc.id, data?.robotEnergy);
    return {
      consumedW: stats.gridPowerW, generatedW: 0,
      nameplateConsumedW: stats.nameplatePowerW,
      averageConsumedW: stats.gridPowerW,
      basis: 'cycle-average', activeSecondsPerCycle: stats.activeSecondsPerCycle,
      detail: powerDetail('sweepyCharging', '标准昼夜估算：平均 {{average}}W、{{energy}}kJ/周期；夜间充电 {{seconds}} 秒，充电峰值 {{power}}W', {
        average: stats.gridPowerW, energy: stats.energyKJPerCycle,
        seconds: stats.activeSecondsPerCycle, power: stats.nameplatePowerW,
      }),
    };
  }
  if (proc.id === 'g:UnderwaterVent') {
    return {
      consumedW: cleanW(proc.powerConsumed),
      generatedW: cleanW(proc.powerGenerated),
      nameplateConsumedW: UNDERWATER_VENT_DRILL_POWER_W,
      basis: 'cycle-average',
      activeSecondsPerCycle: POWER_CYCLE_SECONDS * 100 / 1300,
      detail: powerDetail(
        'oceanDrill',
        '海洋钻机运行时 {{power}}W，每 1300 秒工作 100 秒；此处为周期平均功率',
        { power: UNDERWATER_VENT_DRILL_POWER_W },
      ),
    };
  }
  if (proc.kind === 'geyser') {
    const geyser = geysers.find((item) => `geyser/${item.id}` === proc.entityId);
    const ports = geyser ? geyserPorts(geyser, data?.geyser) : null;
    const tunerCount = ports?.meta.tuners ?? 0;
    const eruptionFraction = ports?.meta.eruptionFraction ?? 0;
    const tunerAverageW = GEOTUNER_POWER_W * tunerCount * eruptionFraction;
    const baseConsumedW = cleanW(proc.powerConsumed);
    const generatedW = cleanW(proc.powerGenerated);
    return {
      consumedW: baseConsumedW + tunerAverageW,
      generatedW,
      ...(tunerCount > 0 ? {
        // 铭牌标签描述每一台调谐仪；总台数已由间歇泉节点下方的调谐仪图标表达。
        nameplateConsumedW: GEOTUNER_POWER_W,
        basis: 'cycle-average' as const,
        detail: powerDetail(
          'geotuner',
          '{{count}} 台地质调谐仪仅在间歇泉喷发时各耗电 {{power}}W；按 {{eruptionPercent}}% 喷发占比折算',
          {
            count: tunerCount,
            power: GEOTUNER_POWER_W,
            eruptionPercent: (eruptionFraction * 100).toFixed(1),
          },
        ),
      } : baseConsumedW > 0 ? {
        nameplateConsumedW: proc.nameplatePowerConsumedW ?? baseConsumedW,
        basis: 'active' as const,
      } : {}),
      ...(generatedW > 0 ? { nameplateGeneratedW: proc.nameplatePowerGeneratedW ?? generatedW } : {}),
    };
  }
  const consumedW = cleanW(proc.powerConsumed);
  const generatedW = cleanW(proc.powerGenerated);
  const manualStats = manualWorkStats(proc, data?.manualWork);
  const manualDuty = manualStats.applicable ? manualStats.activeDuty : 1;
  const dutyLimited = manualStats.applicable && manualDuty < 1 - 1e-9;
  const dutyPercent = Math.round(manualDuty * 1000) / 10;
  const dutyDetail = proc.entityId === 'MetalRefinery'
    ? powerDetail(
        'dutyMetalRefinery',
        '工作时铭牌 {{nameplatePower}}；金属精炼器受 400kg 冷却液 / 10kg/s 排液限制，长期工作占比 {{dutyPercent}}%',
        { nameplatePower: formatPowerW(consumedW), dutyPercent },
      )
    : proc.entityId === OIL_WELL_ENTITY_ID
      ? powerDetail(
          'dutyOilWell',
          '采油时铭牌 {{nameplatePower}}；泄压期间停产停耗电，理想稳态采油占比 {{dutyPercent}}%（不计寻路、排队和满压等待）',
          { nameplatePower: formatPowerW(consumedW), dutyPercent },
        )
      : powerDetail(
          'dutyDefault',
          '工作时铭牌 {{nameplatePower}}；长期工作占比 {{dutyPercent}}%',
          { nameplatePower: formatPowerW(consumedW), dutyPercent },
        );
  return applyGeneratorTune({
    consumedW,
    generatedW,
    ...(dutyLimited ? {
      averageConsumedW: consumedW * manualDuty,
      averageGeneratedW: generatedW * manualDuty,
    } : {}),
    ...((proc.nameplatePowerConsumedW ?? consumedW) > 0
      ? { nameplateConsumedW: proc.nameplatePowerConsumedW ?? consumedW }
      : {}),
    ...((proc.nameplatePowerGeneratedW ?? generatedW) > 0
      ? { nameplateGeneratedW: proc.nameplatePowerGeneratedW ?? generatedW }
      : {}),
    basis: 'active',
    ...(dutyLimited ? {
      activeSecondsPerCycle: POWER_CYCLE_SECONDS * manualDuty,
      detail: dutyDetail,
    } : {}),
  });
}

export function processPowerIsActive(proc: Process, data: ProcessNodeData): boolean {
  if ((data.recipeIds?.length ?? 0) > 0) return true;
  if (proc.kind === 'critter' && !!data.critter) return true;
  if (proc.entityId === STEAM_TURBINE.id || proc.entityId === 'LiquidHeater' || isThermalConditionerEntityId(proc.entityId) || proc.entityId === RADBOLT_GENERATOR_ID || proc.entityId === MANUAL_GENERATOR_ID) return true;
  if (proc.kind === 'geyser' || proc.kind === 'duplicant' || proc.kind === 'plant') return true;
  return false;
}

export function scalePowerProfile(profile: PowerProfile, count: number): PowerProfile {
  const safeCount = Number.isFinite(count) && count > 0 ? count : 0;
  return {
    ...profile,
    consumedW: profile.consumedW * safeCount,
    generatedW: profile.generatedW * safeCount,
    ...(profile.averageConsumedW != null ? { averageConsumedW: profile.averageConsumedW * safeCount } : {}),
    ...(profile.averageGeneratedW != null ? { averageGeneratedW: profile.averageGeneratedW * safeCount } : {}),
    ...(profile.activeSecondsPerCycle != null ? { activeSecondsPerCycle: profile.activeSecondsPerCycle * safeCount } : {}),
  };
}

export function powerNetW(profile: PowerProfile): number {
  return profile.generatedW - profile.consumedW;
}

/** 把 W（J/s）换算成一个 600 秒周期内的 kJ。 */
export function wattsToKJPerCycle(valueW: number): number {
  return (Number.isFinite(valueW) ? valueW : 0) * WATTS_TO_KJ_PER_CYCLE;
}

/**
 * 单个完整配置单位真正进入周期账本的平均功率。
 * 普通设备的实际占用率已经包含在 solver actualScale 中；自带固定时序的来源
 * 使用 average* 明确覆盖周期账本值。
 */
export function cycleAveragePowerProfile(profile: PowerProfile): PowerProfile {
  return {
    ...profile,
    consumedW: cleanW(profile.averageConsumedW ?? profile.consumedW),
    generatedW: cleanW(profile.averageGeneratedW ?? profile.generatedW),
    basis: 'cycle-average',
  };
}

function knownPowerScale(
  data: ProcessNodeData,
  solved: PowerScaleState | undefined,
): number | undefined {
  const configuredCount = typeof data.count === 'number' && Number.isFinite(data.count) && data.count >= 0
    ? data.count
    : undefined;
  const solvedScale = typeof solved?.actualScale === 'number'
    && Number.isFinite(solved.actualScale)
    && solved.actualScale >= 0
    ? solved.actualScale
    : undefined;
  // 固定台数是输入约束，不等于本轮已成功求解。只有 solver 发布 actualScale 后，
  // 才能把用户配置的精确值计入电力账本；配方拆分欠定不影响固定总台数本身。
  if (data.pinned === true && configuredCount != null) {
    return solvedScale != null ? configuredCount : undefined;
  }
  // 非固定节点采用求解器明确确定的实际运行规模。
  return solved?.determined === true ? solvedScale : undefined;
}

function knownPowerScaleForProcess(
  proc: Process,
  data: ProcessNodeData,
  solved: PowerScaleState | undefined,
): number | undefined {
  if (proc.kind === 'critter' && data.critter) {
    const shear = critterShearSpec(proc.entityId);
    const selectedFoods = critterFoodIds(data.critter);
    if (shear?.requiredFood && selectedFoods.length > 1) {
      const requiredRecipe = solved?.recipes?.find((row) => (
        row.key.endsWith(`:critter:${shear.requiredFood}`)
      ));
      return requiredRecipe?.determined === true
        && Number.isFinite(requiredRecipe.value)
        && requiredRecipe.value >= 0
        ? requiredRecipe.value
        : undefined;
    }
  }
  return knownPowerScale(data, solved);
}

export function powerContributionForProcessNode(
  proc: Process,
  data: ProcessNodeData,
  solved: PowerScaleState | undefined,
): NodePowerContribution | null {
  if (!processPowerIsActive(proc, data)) return null;
  const profile = processPowerProfile(proc, data);
  const averagePerUnit = cycleAveragePowerProfile(profile);
  if (averagePerUnit.consumedW <= 0 && averagePerUnit.generatedW <= 0) return null;
  const scale = knownPowerScaleForProcess(proc, data, solved);
  if (scale == null) return { profile, status: 'unknown' };

  const averageConsumedW = averagePerUnit.consumedW * scale;
  const averageGeneratedW = averagePerUnit.generatedW * scale;
  const netAverageW = averageGeneratedW - averageConsumedW;
  const consumedKJPerCycle = wattsToKJPerCycle(averageConsumedW);
  const generatedKJPerCycle = wattsToKJPerCycle(averageGeneratedW);
  const intrinsicSeconds = profile.activeSecondsPerCycle;
  const activeUnitSecondsPerCycle = intrinsicSeconds != null
    ? intrinsicSeconds * scale
    : (profile.basis ?? 'active') === 'active'
      ? POWER_CYCLE_SECONDS * scale
      : undefined;
  return {
    profile,
    status: 'exact',
    scale,
    averageConsumedW,
    averageGeneratedW,
    netAverageW,
    consumedKJPerCycle,
    generatedKJPerCycle,
    netKJPerCycle: generatedKJPerCycle - consumedKJPerCycle,
    ...(activeUnitSecondsPerCycle != null ? { activeUnitSecondsPerCycle } : {}),
  };
}

export function powerSummaryForNodes(nodes: NodeLike[], solvedProcesses: PowerScaleLookup): PowerSummary {
  let consumedW = 0;
  let generatedW = 0;
  let unknownCount = 0;

  const visit = (items: NodeLike[]) => {
    for (const node of items) {
      if (node.data.kind === 'group') {
        visit((node.data as FoldNodeData).subgraph.nodes as NodeLike[]);
        continue;
      }
      if (node.data.kind !== 'process') continue;
      const data = node.data as ProcessNodeData;
      const proc = processById.get(data.processId);
      if (!proc) continue;
      const contribution = powerContributionForProcessNode(
        proc,
        data,
        node.id ? solvedProcesses[node.id] : undefined,
      );
      if (!contribution) continue;
      if (contribution.status !== 'exact') {
        unknownCount += 1;
        continue;
      }
      consumedW += contribution.averageConsumedW ?? 0;
      generatedW += contribution.averageGeneratedW ?? 0;
    }
  };

  visit(nodes);
  const netW = generatedW - consumedW;
  const consumedKJPerCycle = wattsToKJPerCycle(consumedW);
  const generatedKJPerCycle = wattsToKJPerCycle(generatedW);
  return {
    consumedW,
    generatedW,
    netW,
    consumedKJPerCycle,
    generatedKJPerCycle,
    netKJPerCycle: generatedKJPerCycle - consumedKJPerCycle,
    unknownCount,
    basis: 'cycle-average',
  };
}

export function formatPowerW(value: number): string {
  const abs = Math.abs(value);
  const rounded = (n: number) => Math.round(n * 10) / 10;
  if (abs >= 1000) return `${rounded(value / 1000)} kW`;
  return `${rounded(value)} W`;
}

export function formatEnergyKJPerCycle(value: number): string {
  const abs = Math.abs(value);
  const rounded = (n: number) => Math.round(n * 100) / 100;
  const cycle = activeLocale() === 'en' ? 'cycle' : '周期';
  if (abs >= 1000) return `${rounded(value / 1000)} MJ/${cycle}`;
  return `${rounded(value)} kJ/${cycle}`;
}
