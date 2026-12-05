import calculationEn from '../../i18n/locales/en/calculation.json';
// 旧存档边文本本地化桥接回归：node --import tsx src/components/edges/localizeLegacyEdgeText.check.ts
import {
  buildLegacyEdgeTextTerms,
  localizeLegacyEdgeText,
  type LegacyEdgeTextTerms,
} from './localizeLegacyEdgeText';

const englishTerms: LegacyEdgeTextTerms = calculationEn.edge.legacyText;

let failures = 0;
const check = (label: string, actual: string | undefined, expected: string) => {
  const passed = actual === expected;
  if (!passed) failures += 1;
  console.log(`${passed ? '✅' : '❌'} ${label}${passed ? '' : `\n   期望：${expected}\n   实际：${actual}`}`);
};

check('周期与小动物计数单位',
  localizeLegacyEdgeText('0.14 kg/周期·只', 'en', englishTerms),
  '0.14 kg/cycle/critter');
check('生长度与组合单位',
  localizeLegacyEdgeText('8.9% 生长度/周期·只', 'en', englishTerms),
  '8.9% growth/cycle/critter');
check('已保存火箭距离边在切换英文后翻译距离与单艘单位',
  localizeLegacyEdgeText('3.15 星图格/周期·艘', 'en', englishTerms),
  '3.15 hex/cycle/rocket');
check('半本地化火箭距离边与供给边也完全英文化',
  `${localizeLegacyEdgeText('3.15 星图格/cycle·艘', 'en', englishTerms)}; ${localizeLegacyEdgeText('139.5 kg/cycle·艘', 'en', englishTerms)}`,
  '3.15 hex/cycle/rocket; 139.5 kg/cycle/rocket');
check('火箭数据库计件边保留计件单位',
  localizeLegacyEdgeText('6.3 个/周期·艘', 'en', englishTerms),
  '6.3 items/cycle/rocket');
check('孵化屠宰动作',
  localizeLegacyEdgeText('孵化屠宰', 'en', englishTerms),
  'Hatch & Cull');
check('物品计数单位',
  localizeLegacyEdgeText('3200 kcal/个', 'en', englishTerms),
  '3200 kcal/item');
check('自然掉落动作与周期',
  localizeLegacyEdgeText('自然掉落 · 19.09 kg/周期', 'en', englishTerms),
  'Natural Drop · 19.09 kg/cycle');
check('相变及其余计数单位白名单',
  localizeLegacyEdgeText('相变 · kg/株 · kg/棵 · kg/台 · kg/份', 'en-US', englishTerms),
  'Phase Change · kg/plant · kg/tree · kg/building · kg/serving');
check('强制相变在普通相变之前完整替换',
  localizeLegacyEdgeText('强制相变', 'en', englishTerms),
  'Forced Phase Transition');
check('待求与驱动占位文案',
  `${localizeLegacyEdgeText('待求', 'en', englishTerms)} / ${localizeLegacyEdgeText('驱动', 'en', englishTerms)}`,
  'Pending / Driver');
check('测试驱动旧存档每份后缀',
  localizeLegacyEdgeText('1 kg/周期 · 每份驱动', 'en', englishTerms),
  '1 kg/cycle · per driver');
check('计件流量与每复制人后缀',
  localizeLegacyEdgeText('1 个/周期·人', 'en', englishTerms),
  '1 items/cycle/Duplicant');
check('半本地化计件流量的每复制人后缀',
  localizeLegacyEdgeText('1 个/cycle·人', 'en', englishTerms),
  '1 items/cycle/Duplicant');
check('半本地化质量流量的每复制人后缀',
  localizeLegacyEdgeText('60 kg/cycle·人', 'en', englishTerms),
  '60 kg/cycle/Duplicant');
check('半本地化蛋计件流量保留已英文化的小动物后缀',
  localizeLegacyEdgeText('0.15 个/cycle/critter', 'en', englishTerms),
  '0.15 items/cycle/critter');
check('完整旧中文蛋计件流量一次完成物品与小动物单位本地化',
  localizeLegacyEdgeText('0.15 个/周期·只', 'en', englishTerms),
  '0.15 items/cycle/critter');
check('半本地化种子计件流量保留已英文化的植物后缀',
  localizeLegacyEdgeText('1 个/cycle/plant', 'en', englishTerms),
  '1 items/cycle/plant');
const builtTerms = buildLegacyEdgeTextTerms((key) => {
  const parts = key.split('.');
  const section = englishTerms[parts[2] as keyof LegacyEdgeTextTerms] as Record<string, string>;
  return section[parts[3]] ?? key;
});
check('视觉标签与无障碍标签共享同一术语构造器',
  localizeLegacyEdgeText('60 kg/周期·人', 'en', builtTerms),
  '60 kg/cycle/Duplicant');
check('火箭视觉、无障碍和折叠预览使用共享的完整术语表',
  localizeLegacyEdgeText('3.15 星图格/周期·艘', 'en', builtTerms),
  '3.15 hex/cycle/rocket');
check('切回中文保留原始火箭边文本',
  localizeLegacyEdgeText('3.15 星图格/周期·艘', 'zh-CN', englishTerms),
  '3.15 星图格/周期·艘');
check('中文界面不改写历史文本',
  localizeLegacyEdgeText('孵化屠宰 · 0.14 kg/周期·只', 'zh-CN', englishTerms),
  '孵化屠宰 · 0.14 kg/周期·只');
check('不猜译白名单外的自由文本',
  localizeLegacyEdgeText('玩家自定义说明', 'en', englishTerms),
  '玩家自定义说明');
check('自由文本中的普通“个”和“人”保持原样',
  localizeLegacyEdgeText('我有 1 个备用，并告诉人', 'en', englishTerms),
  '我有 1 个备用，并告诉人');

const extraCases: readonly [string, string][] = [
  ['自然失活', 'Natural Deactivation'], ['食物腐烂', 'Food Spoilage'], ['死亡', 'Death Drop'],
  ['修复消耗', 'Repair'], ['自动煎蛋', 'Auto-Cook'], ['自然分解', 'Natural Decay'],
  ['充分挥发', 'Full Volatilization'], ['爆炸', 'Explosion'], ['挖掘', 'Dig'], ['屠宰', 'Butcher'],
  ['孵化成年', 'Hatch to Adult'], ['孵化成体', 'Hatch to Adult'], ['孵化幼体', 'Hatch to Juvenile'],
  ['食物腐烂 · 19.09 kg/周期', 'Food Spoilage · 19.09 kg/cycle'],
  ['2 次/周期·只', '2 uses/cycle/critter'], ['60 点/周期·台', '60 points/cycle/building'],
  ['0.1 只/周期', '0.1 critters/cycle'], ['2 条/cycle', '2 critters/cycle'],
  ['2 份/周期', '2 batches/cycle'], ['1 kg/人次', '1 kg/visit'],
  ['1 次/人次', '1 uses/visit'], ['0.5 只/周期/只', '0.5 critters/cycle/critter'],
  ['1 kg/周期·设备', '1 kg/cycle/device'], ['1 kg/周期·座', '1 kg/cycle/building'],
  ['玩家的死亡笔记有 2 次修改和 3 只小动物', '玩家的死亡笔记有 2 次修改和 3 只小动物'],
];
for (const [input, expected] of extraCases) {
  check(`反馈遗漏：${input}`, localizeLegacyEdgeText(input, 'en', builtTerms), expected);
}

console.log(failures === 0
  ? '\n旧存档边文本本地化桥接检查全部通过 ✅'
  : `\n旧存档边文本本地化桥接检查 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
