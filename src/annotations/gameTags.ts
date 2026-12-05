import { runtimeT } from '../i18n/runtime';

export const GAME_TAGS = {
  'CREATURES.MODIFIERS.TAME': { label: '温顺', tone: 'neutral' },
  'CREATURES.MODIFIERS.WILD': { label: '野性', tone: 'neutral' },
  'CREATURES.MODIFIERS.HAPPY_TAME': { label: '心情：快乐', tone: 'positive' },
  'CREATURES.MODIFIERS.HAPPY_WILD': { label: '心情：快乐', tone: 'positive' },
  'CREATURES.MODIFIERS.NEUTRAL': { label: '心情：满足', tone: 'neutral' },
  'CREATURES.MODIFIERS.GLUM': { label: '心情：郁闷', tone: 'negative' },
  'CREATURES.MODIFIERS.MISERABLE': { label: '心情：痛苦', tone: 'negative' },
  'CREATURES.MODIFIERS.RANCHED': { label: '打扮', tone: 'positive' },
  'CREATURES.MODIFIERS.CRITTERCONDOINTERACTEFFECT': { label: '舒适', tone: 'positive' },
  'CREATURES.MODIFIERS.HADMILK': { label: '补水：咸乳', tone: 'positive' },
  'CREATURES.MODIFIERS.HADINK': { label: '补水：鱿鱼墨汁', tone: 'positive' },
  'CREATURES.MODIFIERS.SURFACEAIRCONSUMED': { label: '呼吸新鲜空气', tone: 'positive' },
  'CREATURES.MODIFIERS.OVERCROWDED.CROWDED': { label: '拥挤', tone: 'negative' },
  'CREATURES.MODIFIERS.CRITTER_TEMPERATURE_UNCOMFORTABLE': { label: '不适体温', tone: 'negative' },
  'CREATURES.MODIFIERS.CRITTER_MOSQUITO_BITE': { label: '蚋虱叮咬', tone: 'negative' },
  'CREATURES.MODIFIERS.MOSQUITO_FED': { label: '叮咬了目标', tone: 'positive' },
  'CREATURES.STATUSITEMS.BECKONING': { label: '哞叫', tone: 'positive' },
  'CREATURES.STATUSITEMS.BECKONINGBLOCKED': { label: '沉默', tone: 'warning' },
  'CREATURES.MODIFIERS.MOISTURE_GAIN_RATE': { label: '在液体中', tone: 'positive' },
  'CREATURES.MODIFIERS.MOISTURE_LOSS_RATE': { label: '未在液体中', tone: 'warning' },
  'CREATURES.STATUSITEMS.ELEMENT_GROWTH_GROWING': { label: '挑剔进食：刚好', tone: 'positive' },
  'CREATURES.STATUSITEMS.ELEMENT_GROWTH_STUNTED': { label: '挑剔进食：温度不合适', tone: 'warning' },
  'CREATURES.STATUSITEMS.ORIGINALPLANTMUTATION': { label: '原始植株', tone: 'neutral' },
  'CREATURES.STATUSITEMS.SPECIFICPLANTMUTATION': { label: '变异植物', tone: 'neutral' },
  'DUPLICANTS.MODIFIERS.FARMTINKER': { label: '农民的呵护', tone: 'positive' },
  'DUPLICANTS.MODIFIERS.POWERTINKER': { label: '工程师的调校', tone: 'positive' },
  'CREATURES.MODIFIERS.DIVERGENTPLANTTENDED': { label: '授粉：甜素甲虫', tone: 'positive' },
  'CREATURES.MODIFIERS.DIVERGENTPLANTTENDEDWORM': { label: '授粉：虫果果虫', tone: 'positive' },
  'CREATURES.MODIFIERS.BUTTERFLYPOLLINATED': { label: '授粉：拟蛾', tone: 'positive' },
  'CREATURES.STATUSITEMS.NOT_POLLINATED': { label: '缺少授粉', tone: 'warning' },
  'CREATURES.STATUSITEMS.CARNIVOROUSPLANTAWAITINGVICTIM': { label: '等待猎物', tone: 'warning' },
  'CREATURES.STATUSITEMS.SPACETREEBRANCHLIGHTSTATUS': { label: '枝杈生产力', tone: 'neutral' },
  'CREATURES.STATUSITEMS.SUGARWATERPRODUCTIONPAUSED': { label: '花蜜生产中断', tone: 'warning' },
  'DUPLICANTS.MODIFIERS.FRESHOIL': { label: '新鲜润滑油', tone: 'positive' },
  'DUPLICANTS.MODIFIERS.NOLUBRICATIONMAJOR': { label: '齿轮磨损', tone: 'negative' },
  'DUPLICANTS.STATUSITEMS.BIONICMICROCHIPGENERATION': { label: '编程微芯片', tone: 'positive' },
  'DUPLICANTS.STATUSITEMS.LIGHTWORKEFFICIENCYBONUS': { label: '明亮的工作区', tone: 'positive' },
  'DUPLICANTS.STATUSITEMS.LABORATORYWORKEFFICIENCYBONUS': { label: '实验室工作区', tone: 'positive' },
  'BUILDING.STATUSITEMS.TURBINE_INSUFFICIENT_TEMPERATURE': { label: '蒸汽温度过低', tone: 'negative' },
  'BUILDING.STATUSITEMS.TURBINE_PARTIALLY_BLOCKED_INPUT': { label: '输入口受阻', tone: 'warning' },
  'BUILDING.STATUSITEMS.GEYSER_GEOTUNED': { label: '地质调谐', tone: 'positive' },
  'BUILDING.STATUSITEMS.COLLECTINGHEP': { label: '聚集辐射粒子', tone: 'neutral' },
  'BUILDING.STATUSITEMS.COOLING': { label: '冷却', tone: 'neutral' },
} as const;

export type GameTagKey = keyof typeof GAME_TAGS;

export function gameTagOf(key: string) {
  const tag = GAME_TAGS[key as GameTagKey];
  if (!tag) return undefined;
  return {
    ...tag,
    label: runtimeT('annotations', `gameTags.${key.replaceAll('.', '_')}`, tag.label),
  };
}
