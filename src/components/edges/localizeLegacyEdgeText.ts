/**
 * 旧存档会把边上的展示文本直接保存为中文。这里仅在英语界面下桥接一组
 * 边界明确的历史动作词和单位片段；未知文本原样保留，且不会回写存档数据。
 */
const ACTION_SOURCES = {
  hatchAndCull: '孵化屠宰', naturalDrop: '自然掉落', forcedPhaseChange: '强制相变',
  phaseChange: '相变', driver: '驱动', naturalDeactivation: '自然失活',
  repair: '修复消耗', autoCook: '自动煎蛋', naturalDecay: '自然分解', death: '死亡',
  volatilization: '充分挥发', explosion: '爆炸', dig: '挖掘', foodSpoilage: '食物腐烂',
  hatchAdult: '孵化成年', hatchJuvenile: '孵化幼体', butcher: '屠宰',
} as const;

export type LegacyEdgeTextTerms = {
  states: {
    pending: string;
  };
  actions: Record<keyof typeof ACTION_SOURCES, string>;
  units: {
    cycle: string;
    growth: string;
    critter: string;
    plant: string;
    tree: string;
    building: string;
    rocket: string;
    hex: string;
    item: string;
    items: string;
    serving: string;
    duplicant: string;
    perDriver: string;
    uses: string;
    points: string;
    critters: string;
    batches: string;
    visit: string;
    device: string;
  };
};

export type LegacyEdgeTextKey =
  | 'edge.legacyText.states.pending'
  | `edge.legacyText.actions.${keyof LegacyEdgeTextTerms['actions']}`
  | `edge.legacyText.units.${keyof LegacyEdgeTextTerms['units']}`;

type LegacyEdgeTextTranslator = (key: LegacyEdgeTextKey) => string;

/**
 * Keep every edge presentation surface (visible SVG text, React Flow aria labels,
 * Fold previews, and future exports) on the same terminology table.  Building
 * this object in each consumer previously let the visual label become English
 * while the accessible edge name continued to expose the persisted Chinese
 * text.
 */
export function buildLegacyEdgeTextTerms(
  translate: LegacyEdgeTextTranslator,
): LegacyEdgeTextTerms {
  return {
    states: {
      pending: translate('edge.legacyText.states.pending'),
    },
    actions: Object.fromEntries(Object.keys(ACTION_SOURCES).map((key) => [key,
      translate(`edge.legacyText.actions.${key as keyof typeof ACTION_SOURCES}`),
    ])) as LegacyEdgeTextTerms['actions'],
    units: {
      cycle: translate('edge.legacyText.units.cycle'),
      growth: translate('edge.legacyText.units.growth'),
      critter: translate('edge.legacyText.units.critter'),
      plant: translate('edge.legacyText.units.plant'),
      tree: translate('edge.legacyText.units.tree'),
      building: translate('edge.legacyText.units.building'),
      rocket: translate('edge.legacyText.units.rocket'),
      hex: translate('edge.legacyText.units.hex'),
      item: translate('edge.legacyText.units.item'),
      items: translate('edge.legacyText.units.items'),
      serving: translate('edge.legacyText.units.serving'),
      duplicant: translate('edge.legacyText.units.duplicant'),
      perDriver: translate('edge.legacyText.units.perDriver'),
      uses: translate('edge.legacyText.units.uses'),
      points: translate('edge.legacyText.units.points'),
      critters: translate('edge.legacyText.units.critters'),
      batches: translate('edge.legacyText.units.batches'),
      visit: translate('edge.legacyText.units.visit'),
      device: translate('edge.legacyText.units.device'),
    },
  };
}

const COUNT_UNIT_SOURCES = ['人次', '设备', '只', '条', '株', '棵', '台', '座', '个', '份', '艘'] as const;
type CountUnitSource = typeof COUNT_UNIT_SOURCES[number];

const countUnitPattern = COUNT_UNIT_SOURCES.join('|');
const slashCountUnit = new RegExp(`/\\s*(${countUnitPattern})`, 'g');
const middleDotCountUnit = new RegExp(`\\s*·\\s*(${countUnitPattern})`, 'g');

// Only numeric flow units are bridged; ordinary counters in user notes remain intact.
const itemRateUnit = /(^|[\s(（=≈:：])(-?\d+(?:\.\d+)?)\s*(个|只|条|份|次|点|人次)(?=\s*\/\s*(?:周期|cycle|人次|visit)(?:\s*(?:[·/]\s*(?:人次|设备|人|只|条|株|棵|台|座|个|份|艘)|\/\s*[A-Za-z][A-Za-z -]*))?(?:$|[\s,，;；)）]))/g;
const hexRateUnit = /星图格(?=\s*\/\s*(?:周期|cycle))/g;
// 新边在切换语言后可能已得到 cycle、但仍带旧的中文每人后缀；两种半本地化形态都要桥接。
const perDuplicantUnit = /(\/\s*(?:周期|cycle))\s*·\s*人(?=$|[\s,，;；)）])/g;

const translatedCountUnit = (source: CountUnitSource, terms: LegacyEdgeTextTerms): string => ({
  '人次': terms.units.visit,
  '设备': terms.units.device,
  '条': terms.units.critter,
  '座': terms.units.building,
  '只': terms.units.critter,
  '株': terms.units.plant,
  '棵': terms.units.tree,
  '台': terms.units.building,
  '个': terms.units.item,
  '份': terms.units.serving,
  '艘': terms.units.rocket,
})[source];

/**
 * 返回只用于当前渲染的文本。非英语 locale、空值及不在白名单内的文本均保持不变。
 */
export function localizeLegacyEdgeText(
  text: string | undefined,
  locale: string,
  terms: LegacyEdgeTextTerms,
): string | undefined {
  if (!text || (locale !== 'en' && !locale.startsWith('en-'))) return text;

  let localized = text
    .replaceAll('强制相变', terms.actions.forcedPhaseChange)
    .replaceAll('孵化屠宰', terms.actions.hatchAndCull)
    .replaceAll('自然掉落', terms.actions.naturalDrop)
    .replaceAll('相变', terms.actions.phaseChange)
    .replaceAll('生长度', terms.units.growth)
    .replaceAll('每份驱动', terms.units.perDriver);

  for (const [key, source] of Object.entries(ACTION_SOURCES)) {
    if (localized === source || localized.startsWith(`${source} · `)) {
      localized = terms.actions[key as keyof typeof ACTION_SOURCES] + localized.slice(source.length);
      break;
    }
  }
  // An older spelling of the adult hatch action appears in persisted canvases.
  if (localized === '孵化成体') localized = terms.actions.hatchAdult;

  if (localized === '待求') localized = terms.states.pending;
  if (localized === '驱动') localized = terms.actions.driver;

  localized = localized.replace(itemRateUnit, (_match, prefix: string, value: string, unit: string) => {
    const translated = ({ 个: terms.units.items, 只: terms.units.critters, 条: terms.units.critters,
      份: terms.units.batches, 次: terms.units.uses, 点: terms.units.points, 人次: terms.units.visit })[unit];
    return `${prefix}${value} ${translated}`;
  });
  localized = localized.replace(hexRateUnit, terms.units.hex);
  localized = localized.replace(perDuplicantUnit, (_match, cycleUnit: string) =>
    `${cycleUnit}/${terms.units.duplicant}`);
  localized = localized.replaceAll('周期', terms.units.cycle);

  localized = localized.replace(slashCountUnit, (_match, source: CountUnitSource) =>
    `/${translatedCountUnit(source, terms)}`);
  localized = localized.replace(middleDotCountUnit, (_match, source: CountUnitSource) =>
    `/${translatedCountUnit(source, terms)}`);
  return localized;
}
