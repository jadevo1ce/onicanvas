// 间歇泉新版面板静态回归：node --import tsx src/components/detail/geyserUi.check.ts
import { readFileSync } from 'node:fs';
import { expandStaticTranslations } from '../../i18n/staticSourceCheck';

const source = expandStaticTranslations(
  readFileSync(new URL('./driverRegistry.tsx', import.meta.url), 'utf8'),
  'drivers',
  ['driverText'],
);
const rateStart = source.indexOf('function GeyserRateControl');
const rateEnd = source.indexOf('type StandardDuplicantConfig', rateStart);
const ratePanel = source.slice(rateStart, rateEnd);
const summaryStart = source.indexOf('function GeyserSummary');
const tunerStart = source.indexOf('function GeyserTuners', summaryStart);
const summaryPanel = source.slice(summaryStart, tunerStart);
const tunerPanel = source.slice(tunerStart, rateStart);
const specStart = source.indexOf('  geyser: {');
const specEnd = source.indexOf('// ── 辐射粒子发生器', specStart);
const spec = source.slice(specStart, specEnd);

let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('间歇泉数量与输入输出总览使用新版布局',
  spec.includes('countOneCardWidth: true')
  && spec.includes('showRecipeOverview: true')
  && spec.includes('ports: (proc, config: GeyserConfig)'));
check('产量模式和估算预设统一为两卡宽选择',
  ratePanel.includes('<TwoCardSettingRow label="产量设置">')
  && ratePanel.includes('<TwoCardSettingRow label="估算预设">')
  && ratePanel.includes('<TwoCardSettingRow label="流量口径">'));
check('快速估算使用标准数值输入并为产出与活跃时间提供统一拖条',
  ratePanel.includes('平均产出（克/秒）')
  && ratePanel.includes('rateLabel(')
  && !ratePanel.includes('<OneCardSettingRow label="平均产出（克/秒）"')
  && ratePanel.includes('<OneCardSettingRow label="活跃时间（秒/周期）"')
  && ratePanel.includes('<RangeField value={stats.baseAverageRateGs}')
  && ratePanel.includes('<RangeField value={activeSec}')
  && ratePanel.includes('min={quickAvgTrackMin} max={quickAvgTrackMax}')
  && ratePanel.includes('allowedMin={quickAvgMin} allowedMax={quickAvgMax}')
  && ratePanel.includes('min={activeSecTrackMin} max={activeSecTrackMax}')
  && ratePanel.includes('allowedMin={activeSecMin} allowedMax={activeSecMax}')
  && ratePanel.includes('aria-label="调整平均产出"')
  && ratePanel.includes('aria-label="调整活跃时间"')
  && ratePanel.includes("const numberClass = 'w-full'")
  && !ratePanel.includes('border-black/15 bg-white/80')
  && !ratePanel.includes('type="range"'));
check('游戏数据的五项参数使用统一一卡宽输入',
  ratePanel.includes('流量（克/秒）')
  && ratePanel.includes('rateLabel(')
  && ['喷发间隔（秒）', '喷发时长（秒）', '活跃间隔（周期）', '活跃时长（周期）']
    .every((label) => ratePanel.includes(`<OneCardSettingRow label="${label}"`)));
check('产量计算收口为折叠结论与指标列表',
  ratePanel.includes("<CalculationDisclosure summary={driverText('dynamic.d115'")
  && ratePanel.includes('<MetricRows rows={[')
  && !ratePanel.includes('bg-black/[0.025]'));
check('地质调谐使用一卡宽数字输入和折叠说明',
  tunerPanel.includes('<OneCardSettingRow label="地质调谐"')
  && tunerPanel.includes('max={5}')
  && tunerPanel.includes('className="w-full"')
  && !tunerPanel.includes('focus:border-codex-maroon')
  && tunerPanel.includes('<CalculationDisclosure summary={n > 0')
  && tunerPanel.includes('<MetricRows rows={n > 0'));
check('喷泉总体数据使用折叠结论且警告保持可见',
  summaryPanel.includes("<CalculationDisclosure summary={driverText('dynamic.d104'")
  && summaryPanel.includes('<MetricRows rows={rows} />')
  && summaryPanel.includes('<Callout tone="warn">')
  && !summaryPanel.includes('border-t border-black/10'));

if (failures) process.exit(1);
console.log('\n间歇泉新版 UI 全部通过 ✅');
