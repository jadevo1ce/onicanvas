// 研究设施纯模型回归：node --import tsx src/data/researchModel.check.ts
import { readFileSync } from 'node:fs';
import {
  ADVANCED_RESEARCH_CENTER_ENTITY_ID,
  ADVANCED_RESEARCH_POINT_ID,
  APPLIED_SCIENCE_RESEARCH_POINT_ID,
  BASIC_RESEARCH_POINT_ID,
  DATA_ANALYSIS_RESEARCH_POINT_ID,
  NUCLEAR_RESEARCH_CENTER_ENTITY_ID,
  RESEARCH_FACILITIES,
  RESEARCH_FACILITY_ENTITY_IDS,
  RESEARCH_POINT_IDS,
  RESEARCH_POINT_MATERIALS,
  RESEARCH_CENTER_ENTITY_ID,
  VIRTUAL_PLANETARIUM_ENTITY_ID,
  isResearchFacilityEntityId,
  normalizeResearchWorkConfig,
  researchAttributeWorkMultiplier,
  researchFacilitySpecOf,
  researchFacilityStats,
  researchPointMaterialOf,
  researchWorkSpeed,
  type ResearchFacilityEntityId,
} from './researchModel';

let failures = 0;
const check = (label: string, condition: boolean, detail: unknown = '') => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}${detail === '' ? '' : ` ${String(detail)}`}`);
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-9): boolean => (
  typeof actual === 'number'
  && Number.isFinite(actual)
  && Math.abs(actual - expected) <= tolerance
);

const expectedPointIds = [
  'ResearchPointAlpha',
  'ResearchPointBeta',
  'ResearchPointDelta',
  'ResearchPointOrbital',
];
check('四种虚拟研究点 ID 稳定且唯一',
  JSON.stringify(RESEARCH_POINT_IDS) === JSON.stringify(expectedPointIds)
  && new Set(RESEARCH_POINT_IDS).size === 4,
  RESEARCH_POINT_IDS.join(','));
check('四种研究点元数据都为 other/count，使用“点”单位',
  RESEARCH_POINT_MATERIALS.length === 4
  && RESEARCH_POINT_MATERIALS.every((material) => (
    material.category === 'other'
    && material.unit === 'count'
    && material.unitWord === '点'
    && material.name.length > 0
    && material.nameEn.length > 0
    && material.iconAssetId === material.id
  )));
const researchPointIcons = RESEARCH_POINT_IDS.map((id) => (
  readFileSync(new URL(`../../public/oni-icons/${id}.png`, import.meta.url))
));
check('四种研究点各自使用不同的游戏原生 PNG 图标',
  researchPointIcons.every((icon) => (
    icon.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ))
  && new Set(researchPointIcons.map((icon) => icon.toString('base64'))).size === RESEARCH_POINT_IDS.length);
check('四种研究点的中文名称与科技等级一致',
  researchPointMaterialOf(BASIC_RESEARCH_POINT_ID)?.name === '基础研究点'
  && researchPointMaterialOf(ADVANCED_RESEARCH_POINT_ID)?.name === '高级研究点'
  && researchPointMaterialOf(APPLIED_SCIENCE_RESEARCH_POINT_ID)?.name === '应用科学研究点'
  && researchPointMaterialOf(DATA_ANALYSIS_RESEARCH_POINT_ID)?.name === '数据分析研究点'
  && researchPointMaterialOf('not-a-research-point') == null);

const expectedFacilities: Record<ResearchFacilityEntityId, {
  processId: string;
  pointId: string;
  inputId: string;
  inputUnit: 'kg' | 'count';
  inputPerPoint: number;
  seconds: number;
  powerW: number;
  flatBonus: number;
}> = {
  ResearchCenter: {
    processId: 'b:ResearchCenter#0',
    pointId: BASIC_RESEARCH_POINT_ID,
    inputId: 'Dirt',
    inputUnit: 'kg',
    inputPerPoint: 50,
    seconds: 45,
    powerW: 60,
    flatBonus: 2,
  },
  AdvancedResearchCenter: {
    processId: 'b:AdvancedResearchCenter#0',
    pointId: ADVANCED_RESEARCH_POINT_ID,
    inputId: 'Water',
    inputUnit: 'kg',
    inputPerPoint: 50,
    seconds: 60,
    powerW: 120,
    flatBonus: 2,
  },
  DLC1CosmicResearchCenter: {
    processId: 'b:DLC1CosmicResearchCenter#0',
    pointId: DATA_ANALYSIS_RESEARCH_POINT_ID,
    inputId: 'OrbitalResearchDatabank',
    inputUnit: 'count',
    inputPerPoint: 1,
    seconds: 50,
    powerW: 120,
    flatBonus: 2,
  },
  NuclearResearchCenter: {
    processId: 'b:NuclearResearchCenter#0',
    pointId: APPLIED_SCIENCE_RESEARCH_POINT_ID,
    inputId: 'HighEnergyParticle',
    inputUnit: 'count',
    inputPerPoint: 10,
    seconds: 100,
    powerW: 120,
    flatBonus: 0,
  },
};

check('四类研究设施 ID 稳定且唯一',
  RESEARCH_FACILITIES.length === 4
  && new Set(RESEARCH_FACILITY_ENTITY_IDS).size === 4
  && Object.keys(expectedFacilities).every((entityId) => isResearchFacilityEntityId(entityId)));
for (const entityId of RESEARCH_FACILITY_ENTITY_IDS) {
  const actual = researchFacilitySpecOf(entityId);
  const expected = expectedFacilities[entityId];
  check(`${actual?.name ?? entityId} 设施元数据/单点成本正确`,
    actual?.processId === expected.processId
    && actual.outputPointId === expected.pointId
    && actual.inputMaterialId === expected.inputId
    && actual.inputUnit === expected.inputUnit
    && actual.inputAmountPerPoint === expected.inputPerPoint
    && actual.baseSecondsPerPoint === expected.seconds
    && actual.powerW === expected.powerW
    && actual.flatEfficiencyBonus === expected.flatBonus);
}
check('未知实体不会被误归为研究设施',
  !isResearchFacilityEntityId('OrbitalResearchCenter')
  && researchFacilitySpecOf('OrbitalResearchCenter') == null
  && researchWorkSpeed('OrbitalResearchCenter') == null);

check('属性基础项公式 = max(0.5, 1 + 0.4S + 0.15L + 0.10R)',
  near(researchAttributeWorkMultiplier({ attributeLevel: 0 }), 1)
  && near(researchAttributeWorkMultiplier({ attributeLevel: 10, lit: true, inLaboratory: true }), 5.25)
  && near(researchAttributeWorkMultiplier({ attributeLevel: -20 }), 0.5));
check('非有限属性回退 S0，布尔值仅接受 true', (() => {
  const normalized = normalizeResearchWorkConfig({
    attributeLevel: Number.NaN,
    lit: true,
    inLaboratory: false,
  });
  return normalized.attributeLevel === 0 && normalized.lit && !normalized.inLaboratory;
})());
check('前三类研究设施加固有 +200%，材料研究终端不加',
  near(researchWorkSpeed(RESEARCH_CENTER_ENTITY_ID, { attributeLevel: 0 }), 3)
  && near(researchWorkSpeed(ADVANCED_RESEARCH_CENTER_ENTITY_ID, { attributeLevel: 0 }), 3)
  && near(researchWorkSpeed(VIRTUAL_PLANETARIUM_ENTITY_ID, { attributeLevel: 0 }), 3)
  && near(researchWorkSpeed(NUCLEAR_RESEARCH_CENTER_ENTITY_ID, { attributeLevel: 0 }), 1)
  && near(researchWorkSpeed(RESEARCH_CENTER_ENTITY_ID, { attributeLevel: -20 }), 2.5)
  && near(researchWorkSpeed(NUCLEAR_RESEARCH_CENTER_ENTITY_ID, { attributeLevel: -20 }), 0.5));

const defaultExpected: Record<ResearchFacilityEntityId, {
  multiplier: number;
  points: number;
  input: number;
  energy: number;
}> = {
  ResearchCenter: { multiplier: 3, points: 40, input: 2000, energy: 36 },
  AdvancedResearchCenter: { multiplier: 3, points: 30, input: 1500, energy: 72 },
  DLC1CosmicResearchCenter: { multiplier: 3, points: 36, input: 36, energy: 72 },
  NuclearResearchCenter: { multiplier: 1, points: 6, input: 60, energy: 72 },
};

for (const entityId of RESEARCH_FACILITY_ENTITY_IDS) {
  const stats = researchFacilityStats(entityId, { attributeLevel: 0 });
  const expected = defaultExpected[entityId];
  check(`${researchFacilitySpecOf(entityId)?.name} S0 暗处无实验室的每周期摘要`,
    near(stats.workSpeed, expected.multiplier)
    && near(stats.secondsPerPoint, stats.baseSecondsPerPoint / expected.multiplier)
    && near(stats.pointsPerCycle, expected.points)
    && near(stats.inputAmountPerCycle, expected.input)
    && near(stats.energyKJPerCycle, expected.energy),
    JSON.stringify(stats));
  check(`${researchFacilitySpecOf(entityId)?.name} 满足固定单点输入比`,
    near(stats.inputAmountPerCycle / stats.pointsPerCycle, stats.inputAmountPerPoint));
}

const maxExpected: Record<ResearchFacilityEntityId, {
  multiplier: number;
  points: number;
  input: number;
}> = {
  ResearchCenter: { multiplier: 7.25, points: 96.66666666666667, input: 4833.333333333334 },
  AdvancedResearchCenter: { multiplier: 7.25, points: 72.5, input: 3625 },
  DLC1CosmicResearchCenter: { multiplier: 7.25, points: 87, input: 87 },
  NuclearResearchCenter: { multiplier: 5.25, points: 31.5, input: 315 },
};

for (const entityId of RESEARCH_FACILITY_ENTITY_IDS) {
  const stats = researchFacilityStats(entityId, {
    attributeLevel: 10,
    lit: true,
    inLaboratory: true,
  });
  const expected = maxExpected[entityId];
  check(`${researchFacilitySpecOf(entityId)?.name} S10 + 有光 + 实验室摘要`,
    near(stats.workSpeed, expected.multiplier)
    && near(stats.pointsPerCycle, expected.points)
    && near(stats.inputAmountPerCycle, expected.input)
    && near(stats.energyKJPerCycle, defaultExpected[entityId].energy),
    JSON.stringify(stats));
}

console.log(failures === 0 ? '\n研究设施纯模型 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
