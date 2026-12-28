import { readFileSync } from 'node:fs';
import { groupByEntity, processes } from '../data/processes';
import { SWEEPY_DOCK_ID, SWEEPY_ENERGY_PROCESS_ID } from '../data/robotEnergyModel';
import { SAP_TREE_ID, SAP_TREE_PROCESS_ID } from '../data/sapTreeModel';
import { localizePaletteItem } from './Palette';

const source = readFileSync(new URL('./Palette.tsx', import.meta.url), 'utf8');
const balanceSource = readFileSync(new URL('./BalanceBar.tsx', import.meta.url), 'utf8');
const canvasSource = readFileSync(new URL('./Canvas.tsx', import.meta.url), 'utf8');
const stylesheet = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const mobilePowerSource = balanceSource.slice(
  balanceSource.indexOf('function MobilePowerSection'),
  balanceSource.indexOf('export function BalanceBar'),
);
const mobileFlowTileSource = balanceSource.slice(
  balanceSource.indexOf('function MobileFlowTile'),
  balanceSource.indexOf('function MobileFlowSection'),
);
const mobileSquareMetricTileSource = balanceSource.slice(
  balanceSource.indexOf('function MobileSquareMetricTile'),
  balanceSource.indexOf('function MobileFlowTile'),
);
const externalFlowSource = balanceSource.slice(
  balanceSource.indexOf('function FlowValueUnit'),
  balanceSource.indexOf('function PowerBlock'),
);
const externalPowerSource = balanceSource.slice(
  balanceSource.indexOf('function PowerMetric'),
  balanceSource.indexOf('type MobileFlowEntry'),
);
const desktopBalanceSource = balanceSource.slice(
  balanceSource.indexOf('function DesktopBalanceDialog'),
  balanceSource.indexOf('export function BalanceBar'),
);
let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures += 1;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

for (const [category, id, processId, alias, zh, en] of [
  ['building', SWEEPY_DOCK_ID, SWEEPY_ENERGY_PROCESS_ID, '扫扫机', '扫扫基站', "Sweepy's Dock"],
  ['plant', SAP_TREE_ID, SAP_TREE_PROCESS_ID, '实验体52B', '试验体52B', 'Experiment 52B'],
] as const) {
  const groups = groupByEntity(processes.filter((p) => (p.paletteKind ?? p.kind) === category));
  for (const locale of ['zh-CN', 'en'] as const) {
    const matches = groups.map((group) => localizePaletteItem({
      id: group.entityId, category, name: group.entityName, iconUrl: group.iconUrl, drag: 'process', group,
    }, category, locale)).filter((item) => item.searchNames?.includes(alias));
    check(`${locale} 搜索「${alias}」只命中原有节点并保留目录名称`,
      matches.length === 1 && matches[0].id === id && matches[0].group?.recipes[0].id === processId
      && matches[0].name === (locale === 'en' ? en : zh)
      && !!matches[0].searchNames?.includes(zh) && matches[0].searchNames.includes(en));
  }
}

check('系统目录只给内置节点显示来源提示',
  (source.match(/it\.systemSource === 'builtin'/g) ?? []).length === 3
    && !source.includes('>自定义</span>'));
check('自定义系统的网格与列表删除按钮都没有外框和底色',
  (source.match(/border-0 bg-transparent/g) ?? []).length >= 2
    && (source.match(/shadow-none/g) ?? []).length >= 2);
check('系统目录不向用户暴露测试物质或测试驱动',
  !source.includes("id: 'test-driver'")
    && !source.includes("name: '测试驱动'")
    && !source.includes("id: 'test-material'")
    && !source.includes("name: '测试物质'")
    && !source.includes("kind: 'test-material'")
    && !source.includes("kind: 'test-driver'"));
check('画布没有可直接放置测试节点的用户入口',
  !canvasSource.includes('addTestMaterialNode')
    && !canvasSource.includes('addTestDriverNode')
    && !canvasSource.includes("p.kind === 'test-material'")
    && !canvasSource.includes("p.kind === 'test-driver'"));
check('节点目录只在候选列表滚动后于提示文字下显示分隔线',
  source.includes('const [itemsScrolled, setItemsScrolled] = useState(false)')
    && source.includes('event.currentTarget.scrollTop > 0')
    && source.includes("itemsScrolled ? 'shadow-[inset_0_-1px_0_var(--color-divider)]' : ''")
    && source.includes('ref={itemsScrollRef} onScroll={onItemsScroll}')
    && !source.includes('items-center gap-2.5 border-b border-black/10 bg-white/40')
    && !source.includes('items-center gap-1.5 border-b border-black/10 px-2 py-2'));
check('手机添加分类和节点列表只在滚动后显示固定区分隔线',
  source.includes('oni-mobile-palette-controls relative z-10 shrink-0 transition-shadow')
    && source.includes("itemsScrolled ? 'shadow-[inset_0_-1px_0_var(--color-divider)]' : ''")
    && (source.match(/ref=\{itemsScrollRef\} onScroll=\{onItemsScroll\}/g) ?? []).length === 4
    && !source.includes('border-b border-black/10 px-4 py-3')
    && !stylesheet.includes('border-bottom: 1px solid rgba(0, 0, 0, 0.09);'));
check('节点目录顶部控制区与详情面板使用紧凑统一的排版节奏',
  source.includes('oni-detail-panel-header flex min-h-11 items-center gap-2 bg-surface-subtle px-3')
    && source.includes('min-w-0 truncate text-[15px] font-semibold text-ink')
    && source.includes('shrink-0 text-[10px] font-semibold tabular-nums text-ink-soft')
    && source.includes('oni-desktop-panel-close oni-floating-close ml-auto')
    && source.includes('flex items-center gap-2 px-3 py-1')
    && source.includes('h-7 w-full border border-border')
    && source.includes('px-3 pb-2 pt-1 text-[10px]'));
check('桌面添加节点网格仍使用三列卡片',
  source.includes('grid-cols-3 content-start gap-2')
    && source.includes("searching ? 'h-[128px]' : 'h-[115px]'")
    && !source.includes('relative flex aspect-square w-full cursor-grab'));
check('手机端添加分类和节点列表固定三列标准方卡',
  (source.match(/oni-mobile-add-grid/g) ?? []).length === 2
    && source.includes('oni-mobile-category-card oni-mobile-add-tile')
    && source.includes('oni-mobile-add-tile oni-plan-tile')
    && stylesheet.includes('grid-template-columns: repeat(3, minmax(0, 1fr));')
    && stylesheet.includes('grid-auto-rows: max-content;')
    && stylesheet.includes('aspect-ratio: 1 / 1;'));
check('手机端输入输出继续使用随屏宽自动增列的 80px 方格',
  (balanceSource.match(/oni-mobile-square-grid/g) ?? []).length === 2
    && mobileSquareMetricTileSource.includes('oni-mobile-square-tile flex min-w-0')
    && stylesheet.includes('grid-template-columns: repeat(auto-fill, 80px);')
    && stylesheet.includes('justify-content: space-between;')
    && stylesheet.includes('width: 80px;')
    && stylesheet.includes('height: 80px;'));
check('手机端所有流量（包括生长度）都将单位单独放在数值下方',
  mobileFlowTileSource.includes('value={`${sign}${flowDisplayValue(materialId, amt)}`}')
    && mobileFlowTileSource.includes('unit={flowUnitLabel(materialId)}')
    && !mobileFlowTileSource.includes('growth ?')
    && !mobileFlowTileSource.includes('!growth'));
check('外部输入输出条统一将单位以小字放在数值下方',
  externalFlowSource.includes('oni-balance-value-unit flex flex-col')
    && externalFlowSource.includes('oni-balance-value text-[11px]')
    && externalFlowSource.includes('oni-balance-unit text-[8px] font-semibold leading-tight text-ink-soft')
    && (externalFlowSource.match(/<FlowValueUnit materialId=/g) ?? []).length === 1
    && !externalFlowSource.includes('growth ?')
    && stylesheet.includes('.oni-mobile-balance-strip .oni-balance-unit')
    && stylesheet.includes('.oni-mobile-balance-strip .oni-balance-hover-label'));
check('运输内部流量不生成额外收支卡片，自动池输入统一加入物质汇总',
  !balanceSource.includes('function PoolItem')
    && balanceSource.includes('s.poolBalance')
    && balanceSource.includes('canvasMaterialFlowSummary(nodes, balance, poolBalance, solveTrace)'));
check('顶部电力条按净值、发电、耗电、平均功率显示四个传感器指标',
  externalPowerSource.includes('oni-balance-power-marker')
    && externalPowerSource.includes('oni-balance-power-metric')
    && externalPowerSource.includes('src="/oni-icons/Power.png"')
    && externalPowerSource.includes('src="/oni-icons/LogicWattageSensor.png"')
    && externalPowerSource.indexOf("t('power.netValue')") < externalPowerSource.indexOf("t('power.generated')")
    && externalPowerSource.includes("t('power.generated')")
    && externalPowerSource.includes("t('power.consumed')")
    && externalPowerSource.includes("t('power.averagePower')")
    && externalPowerSource.includes('powerMetrics.map')
    && !externalPowerSource.includes("t('power.generatedConsumed'"));
check('桌面输入输出条支持鼠标滚轮横向滚动并可点击打开浮窗',
  balanceSource.includes('const desktopStripRef = useRef<HTMLDivElement>(null)')
    && balanceSource.includes("strip.addEventListener('wheel', scrollHorizontally, { passive: false })")
    && balanceSource.includes('strip.scrollLeft += event.deltaY * scale')
    && balanceSource.includes('ref={desktopStripRef}')
    && balanceSource.includes('onClick={() => setDesktopOpen(true)}')
    && desktopBalanceSource.includes('role="dialog"')
    && desktopBalanceSource.includes('createPortal(')
    && stylesheet.includes('.oni-desktop-balance-dialog .oni-mobile-square-grid'));
check('桌面输入输出浮窗顶部使用与帮助说明一致的内缩分割线',
  desktopBalanceSource.includes('className="mx-5 shrink-0 border-t border-divider"')
    && !desktopBalanceSource.includes('gap-3 border-b border-black/10 bg-white/55'));
check('手机输入输出页恢复与帮助说明一致的标题和内缩分割线',
  balanceSource.includes('aria-labelledby="mobile-balance-page-title"')
    && balanceSource.includes('id="mobile-balance-page-title"')
    && balanceSource.includes("selectedScope.active ? t('mobile.selectionTitle') : t('mobile.title')")
    && (balanceSource.match(/className="mx-5 shrink-0 border-t border-divider"/g) ?? []).length === 2
    && balanceSource.includes('oni-scroll flex-1 overflow-y-auto px-5 pb-28'));
check('详细面板电力区按相同顺序显示净值、发电、耗电和平均功率',
  mobilePowerSource.includes('src="/oni-icons/Power.png"')
    && mobilePowerSource.includes('src="/oni-icons/LogicWattageSensor.png"')
    && mobilePowerSource.indexOf("t('power.netValue')") < mobilePowerSource.indexOf("t('power.generated')")
    && mobilePowerSource.includes("t('power.averagePower')")
    && mobilePowerSource.includes('{item.unit}')
    && !mobilePowerSource.includes('src="/oni-icons/Wire.png"'));
check('详细面板电力指标与输入输出复用同一方格和文字层级',
  (balanceSource.match(/<MobileSquareMetricTile/g) ?? []).length === 2
    && mobileSquareMetricTileSource.includes('truncate px-0.5 text-[9px] font-semibold leading-tight text-ink')
    && mobileSquareMetricTileSource.includes('truncate whitespace-nowrap text-[11px] font-extrabold leading-tight')
    && mobileSquareMetricTileSource.includes('truncate text-[8px] font-semibold leading-tight text-ink-soft')
    && mobilePowerSource.includes('name={item.label}')
    && mobilePowerSource.includes('value={item.value}')
    && mobilePowerSource.includes('unit={item.unit}'));

console.log(failures === 0 ? '\n系统目录 UI 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
