/**
 * “充分挥发”是面向物质平衡的长期结算模型，不模拟实际挥发时间。
 *
 * 游戏有两套来源规则：
 * - debris：Pickupable / 瓶装物质上的 Sublimates 组件，实际释放时按等质量转移；
 * - natural-cell：元素格上的 sublimateEfficiency，未成为产物的质量不保留。
 *
 * 污染水的液体格与瓶装机制最终都是等质量，因此合并成一个选项，避免展示
 * 两张计算结果完全相同的卡片。液态核废料只发生空间泄漏、不改变物质总量，
 * 不进入本物质转换清单。
 */
export type VolatilizationForm = 'debris' | 'natural-cell' | 'cell-or-bottle';

export type FullVolatilizationSpec = Readonly<{
  id: string;
  sourceId: string;
  targetId: string;
  form: VolatilizationForm;
  /** 每 1 kg 来源在充分挥发后得到的目标质量，单位 kg/kg。 */
  massRatio: number;
  /** 选择前、落图后都应直接展示的风险提示。 */
  warning?: Readonly<{ label: string; note: string }>;
}>;

export const FULL_VOLATILIZATION_SPECS: readonly FullVolatilizationSpec[] = Object.freeze([
  { id: 'volatile:debris:BleachStone', sourceId: 'BleachStone', targetId: 'ChlorineGas', form: 'debris', massRatio: 1 },
  { id: 'volatile:debris:SlimeMold', sourceId: 'SlimeMold', targetId: 'ContaminatedOxygen', form: 'debris', massRatio: 1 },
  { id: 'volatile:any:DirtyWater', sourceId: 'DirtyWater', targetId: 'ContaminatedOxygen', form: 'cell-or-bottle', massRatio: 1 },
  { id: 'volatile:debris:OxyRock', sourceId: 'OxyRock', targetId: 'Oxygen', form: 'debris', massRatio: 1 },
  { id: 'volatile:cell:OxyRock', sourceId: 'OxyRock', targetId: 'Oxygen', form: 'natural-cell', massRatio: 0.5 },
  {
    id: 'volatile:debris:ToxicSand',
    sourceId: 'ToxicSand',
    targetId: 'ContaminatedOxygen',
    form: 'debris',
    massRatio: 1,
    warning: {
      label: '碎片极慢',
      note: '自然挥发非常缓慢：约 20 kg 的单块污染土初始仅约 0.089 g/s（约 54 g/周期），且会随碎片质量下降继续变慢；不建议作为稳定的污染氧生产方式。',
    },
  },
  { id: 'volatile:cell:ToxicSand', sourceId: 'ToxicSand', targetId: 'ContaminatedOxygen', form: 'natural-cell', massRatio: 0.2 },
  { id: 'volatile:cell:ToxicMud', sourceId: 'ToxicMud', targetId: 'ContaminatedOxygen', form: 'natural-cell', massRatio: 0.2 },
  { id: 'volatile:cell:Corium', sourceId: 'Corium', targetId: 'NuclearWaste', form: 'natural-cell', massRatio: 0.5 },
]);

export const volatilizationFormLabel = (form: VolatilizationForm): string => {
  if (form === 'debris') return '碎屑';
  if (form === 'natural-cell') return '自然方块';
  return '液体格/瓶装';
};

export const fullVolatilizationSpec = (id: string): FullVolatilizationSpec | undefined => (
  FULL_VOLATILIZATION_SPECS.find((spec) => spec.id === id)
);

/** 旧升华过程只代表元素格规则；保留此查询用于旧画布兼容。 */
export const naturalCellVolatilizationRatio = (sourceId: string, targetId: string): number | undefined => (
  FULL_VOLATILIZATION_SPECS.find((spec) => (
    spec.form !== 'debris'
    && spec.sourceId === sourceId
    && spec.targetId === targetId
  ))?.massRatio
);
