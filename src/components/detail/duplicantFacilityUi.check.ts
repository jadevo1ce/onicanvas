// 复制人娱乐设施面板静态回归：node --import tsx src/components/detail/duplicantFacilityUi.check.ts
import { readFileSync } from 'node:fs';
import { expandStaticTranslations } from '../../i18n/staticSourceCheck';

const source = expandStaticTranslations(
  readFileSync(new URL('./driverRegistry.tsx', import.meta.url), 'utf8'),
  'drivers',
  ['driverText'],
);
const driverPanelSource = expandStaticTranslations(
  readFileSync(new URL('./DriverPanel.tsx', import.meta.url), 'utf8'),
  'detail',
  ['t'],
);
const addonSource = expandStaticTranslations(
  readFileSync(new URL('./AddonModules.tsx', import.meta.url), 'utf8'),
  'detail',
  ['t'],
);
const squarePickerSource = readFileSync(new URL('./SquareCardPicker.tsx', import.meta.url), 'utf8');
const squareCardSource = readFileSync(new URL('./SquareOptionCard.tsx', import.meta.url), 'utf8');
const stylesheet = readFileSync(new URL('../../index.css', import.meta.url), 'utf8');
const primitives = expandStaticTranslations(
  readFileSync(new URL('./primitives.tsx', import.meta.url), 'utf8'),
  'detail',
  ['t'],
);
const detailPanel = readFileSync(new URL('./DetailPanel.tsx', import.meta.url), 'utf8');
const recipeFlow = readFileSync(new URL('../recipe/RecipeFlow.tsx', import.meta.url), 'utf8');
const rateEdge = readFileSync(new URL('../edges/RateEdge.tsx', import.meta.url), 'utf8');
const start = source.indexOf('// ── 复制人:饥饿难度缩放食物');
const end = source.indexOf('// ── 仿生人:电池/耗电/润滑', start);
const panel = source.slice(start, end);
const sharedStart = source.indexOf('function SharedFacilityModuleEditor');
const sharedEnd = source.indexOf('function optionLabel', sharedStart);
const sharedPanel = source.slice(sharedStart, sharedEnd);
const addonStart = source.indexOf('function SharedFacilityModuleEditor');
const addonEnd = source.indexOf('export const REGISTRY', addonStart);
const addonPanel = source.slice(addonStart, addonEnd);
const suitStart = source.indexOf('function DuplicantAtmoSuitControl');
const suitEnd = source.indexOf('const bionicBatteryOptions', suitStart);
const suitPanel = source.slice(suitStart, suitEnd);
const dreamStart = source.indexOf('function DuplicantPajamaDreamingControl');
const dreamEnd = source.indexOf('function DuplicantAddonModules', dreamStart);
const dreamPanel = source.slice(dreamStart, dreamEnd);
const foodStart = source.indexOf('function DuplicantFoodSelect');
const foodEnd = source.indexOf('type VisualCardOption', foodStart);
const foodPanel = source.slice(foodStart, foodEnd);
const bionicEnd = source.indexOf('// ── 植物:', end);
const bionicPanel = source.slice(end, bionicEnd);
const bionicAddonStart = source.indexOf('function BionicAddonModules');
const bionicAddonEnd = source.indexOf('export const REGISTRY', bionicAddonStart);
const bionicAddonPanel = source.slice(bionicAddonStart, bionicAddonEnd);
const facilityStart = source.indexOf('// ── 人物设施：');
const facilityEnd = source.indexOf('// ── 建筑/蛋加工:', facilityStart);
const facilitySpec = source.slice(facilityStart, facilityEnd);
const visualGridStart = source.indexOf('function VisualCardGrid');
const visualGridEnd = source.indexOf('function MinionGarnishControl', visualGridStart);
const visualGrid = source.slice(visualGridStart, visualGridEnd);
let failures = 0;
const check = (label: string, condition: boolean) => {
  if (!condition) failures++;
  console.log(`${condition ? '✅' : '❌'} ${label}`);
};

check('设施节点统一提供独立工作格光照开关',
  facilitySpec.includes("label: '工作格光照'")
  && facilitySpec.includes("label: '有光 +15%'")
  && facilitySpec.includes('set: (lit) => ({ lit })'));
check('人物节点不再保存设施光照条件',
  !sharedPanel.includes('饮品光照')
  && !sharedPanel.includes('桑拿光照')
  && !sharedPanel.includes('浴缸光照'));
check('热水浴缸设施节点提供1–4人同时使用设置',
  facilitySpec.includes("label: '同时使用'")
  && facilitySpec.includes('HOT_TUB_MAX_OCCUPANCY')
  && facilitySpec.includes('normalizeHotTubOccupancy'));
check('设施 footer 明确展示有光+15%', facilitySpec.includes('（有光 +15%）'));
check('人物面板以附加模块承载设施使用频率，不再堆叠旧说明块',
  addonPanel.includes('facilityUseSummary')
  && addonPanel.includes('MinionFacilityUseControl')
  && !source.includes('人物节点按使用频率输出对应“设施使用”事件'));
check('娱乐设施逐类提供默认开启的娱乐室选项与离散频率折叠说明',
  source.includes('label="设施位置"')
  && source.includes("{ v: true, label: '娱乐室内' }")
  && source.includes("{ v: false, label: '非娱乐室' }")
  && source.includes('minionRecreationUseStats(model, effectCycles, use.inRecreationRoom)')
  && source.includes("driverText('dynamic.d134'")
  && source.includes("driverText('dynamic.d135'")
  && (source.match(/\.\.\.\(stored \?\? \{\}\)/g)?.length ?? 0) >= 2
  && source.includes('位置只改变模型默认值；手动填写的使用频率不会被覆盖。'));
check('共享服务配置整体写回，不会漏掉人数或药品', sharedPanel.includes('normalizeMinionServicesConfig({ ...services, ...next }, model)')
  && addonPanel.includes("normalizeMinionServicesConfig(next, 'standard')")
  && addonPanel.includes("normalizeMinionServicesConfig(next, 'bionic')")
  && panel.includes('mirrorMinionServicesIntoDuplicant'));
check('六类非排泄设施都提供按模型/手动人次控件', [
  'kind="wash"', 'kind="shower"', 'kind="waterCooler"',
  'kind="drink"', 'kind="sauna"', 'kind="hotTub"',
].every((needle) => (panel + sharedPanel + addonPanel).includes(needle))
  && source.includes('function DirectRateInput')
  && source.includes('data-direct-rate-input')
  && source.includes('恢复默认值')
  && source.includes('人次/周期·人'));
check('频率默认直接显示模型值，输入数字自动改为手动值',
  (source.match(/<DirectRateInput/g)?.length ?? 0) >= 4
  && source.includes("mode: 'manual'")
  && source.includes('else onManualValue(nextValue)')
  && source.includes('当前正在使用默认值；直接修改数字即可自定义')
  && source.includes('title="恢复默认值"')
  && !source.includes('>自动</span>')
  && !addonPanel.includes("label: '按模型计算'")
  && !addonPanel.includes("label: '手动填写'"));
check('默认状态依据当前值与模型默认值比较，不依据是否曾修改',
  source.includes('defaultValue: number')
  && source.includes('Math.abs(value - defaultValue) < 1e-9')
  && source.includes("const usesDefault = mode === 'calculated' || matchesDefault")
  && source.includes('Math.abs(nextValue - defaultValue) < 1e-9) onAuto()')
  && (source.match(/defaultValue=\{use\.calculatedUsesPerCycle\}/g)?.length ?? 0) >= 3
  && source.includes('defaultValue={defaultStats.usesPerCycle}'));
check('三周期频率输入保留足够精度，失焦不会把模型默认值误存成 0.333 手动值',
  source.includes('value={Number(value.toFixed(9))}')
  && !source.includes('value={round3(value)}'));
check('默认值状态使用固定宽度纯文字，不显示按钮底框或底色',
  source.includes('h-8 w-12 shrink-0 items-center justify-center text-[10px] font-semibold text-ink-soft')
  && source.includes('border-0 bg-transparent p-0 text-[10px] font-semibold text-accent')
  && source.includes('hover:underline')
  && !source.includes('当前正在使用默认值；直接修改数字即可自定义">自动'));
check('数量设置支持点击紫色待求值快捷输入，提交后切换为蓝色固定值',
  primitives.includes('data-count-field')
  && primitives.includes('const [editingWait, setEditingWait] = useState(false)')
  && primitives.includes('{pinned || editingWait ? (')
  && primitives.includes('<NumberField ref={inputRef}')
  && primitives.includes('onClick={startWaitEdit}')
  && primitives.includes("value == null ? '待求' : countDraftOf(value)")
  && driverPanelSource.includes('<Row label={countLabel} prominent>')
  && driverPanelSource.includes('<CountField value={processData.count}')
  && stylesheet.includes('.oni-setting-row.is-prominent')
  && stylesheet.includes('min-height: 3rem')
  && primitives.includes('fieldSize="prominent" tone={pinned ? \'fixed\' : \'accent\'}')
  && /export type DetailFieldTone = [^;]*'accent'[^;]*'fixed'[^;]*'muted';/.test(primitives)
  && primitives.includes('if (!pinned || normalized !== value) onChange(normalized)')
  && primitives.includes("pinned ? 'text-accent' : 'text-info'")
  && primitives.includes("{t(pinned ? 'countField.switchToPending' : 'countField.switchToFixed')}")
  && primitives.includes('onClick={pinned ? () => onChange(undefined) : switchToFixed}')
  && !primitives.includes('>固定值</button>')
  && !primitives.includes('交求解器按需求反求（不钉死）'));
check('详情标题分隔线仅在正文滚动后出现',
  detailPanel.includes('const [bodyScrolled, setBodyScrolled] = useState(false)')
  && detailPanel.includes('event.currentTarget.scrollTop > 0')
  && detailPanel.includes("bodyScrolled ? 'shadow-[inset_0_-1px_0_var(--color-divider)]' : ''")
  && !detailPanel.includes('oni-detail-panel-header flex items-center gap-2.5 border-b'));
check('驱动节点在人数组下方复用带外框且无标题的配方流',
  driverPanelSource.includes("import { RecipeFlow } from '../recipe/RecipeFlow'")
  && driverPanelSource.includes('function DriverRecipeOverview')
  && driverPanelSource.includes('data-driver-recipe-overview')
  && driverPanelSource.includes('<RecipeFlow entityIcon={entityIcon} inputs={inputs} outputs={outputs} active maxPortsPerRow={3} minPortRows={2} />')
  && driverPanelSource.indexOf('showRecipeOverview && <DriverRecipeOverview nodeId={nodeId} data={data} entityIcon={iconUrl} ports={ports} />')
    < driverPanelSource.indexOf('{fields.map((f, i) => <FieldView')
  && (source.match(/showRecipeOverview: true/g)?.length ?? 0) >= 2
  && driverPanelSource.includes('overflow-hidden border border-border bg-surface-subtle py-1.5')
  && driverPanelSource.includes('py-1.5 -mt-1.5')
  && driverPanelSource.includes('aria-label="节点输入输出"')
  && recipeFlow.includes('maxPortsPerRow?: number')
  && recipeFlow.includes('minPortRows?: number')
  && recipeFlow.includes('ports.slice(row * maxPortsPerRow, (row + 1) * maxPortsPerRow)')
  && recipeFlow.includes('Math.max(1, minPortRows) * 57 + Math.max(0, minPortRows - 1) * 4')
  && recipeFlow.includes("compact ? 'w-10' : 'w-[52px]'")
  && recipeFlow.includes('items-center gap-1 px-2.5 py-2')
  && !recipeFlow.includes('pb-2 pt-0.5')
  && !driverPanelSource.includes('>配方总览</span>'));
check('复制人食物使用三列方形添加卡，支持拖拽优先级和移除最后一种食物',
  foodPanel.includes('data-duplicant-foods')
  && foodPanel.includes('<SquareCardPicker')
  && foodPanel.includes('mode="ordered-multi"')
  && foodPanel.includes('minSelected={0}')
  && foodPanel.includes("selected.length > 1 ? 'max ' : ''")
  && squarePickerSource.includes('<SquareCardGrid className="grid grid-cols-3 gap-2"')
  && squarePickerSource.includes("const draggable = mode === 'ordered-multi' && selected.length > 1")
  && squarePickerSource.includes("event.dataTransfer.effectAllowed = 'move'")
  && squarePickerSource.includes('if (sourceId) reorder(sourceId, id)')
  && squarePickerSource.includes('onRemove={selected.length > minSelected ? () => remove(id) : undefined}')
  && squarePickerSource.includes('<SquareAddCard label={addLabel}'));
check('多食物的卡片、配方总览和画布边统一显示 max 上限语义',
  source.includes('maxAlternative: c.foodIds.length > 1')
  && recipeFlow.includes('maxAlternative?: boolean')
  && recipeFlow.includes('{maxAlternative && <span')
  && rateEdge.includes("d?.maxAlternative ? translate('edge.maximum', { label }) : label"));
check('饥饿难度、耗电难度与气压服耐久度难度共用单行下拉样式并直接显示倍率',
  source.includes('function MultiplierDifficultySelect')
  && source.includes('function DuplicantHungerDifficulty')
  && source.includes('function BionicPowerDifficulty')
  && source.includes('<SelectSettingRow label={label} value={value}')
  && source.includes('label="饥饿难度"')
  && source.includes('label="耗电难度"')
  && source.includes("<option key={option.id} value={option.id}>{optionText('difficulty', option.id)} ×{option.mult}</option>")
  && source.includes('<SelectSettingRow label="耐久度难度"')
  && !source.includes('<SelectField')
  && primitives.includes('export function SelectSettingRow')
  && primitives.includes('export const SelectField')
  && primitives.includes("detailFieldClassName('oni-select-field', fieldSize, tone, className)")
  && stylesheet.includes('.oni-select-field')
  && !source.includes('<select')
  && bionicPanel.includes('<BionicPowerDifficulty')
  && !bionicPanel.includes('<VisualCardGrid\n            label="耗电难度"')
  && !panel.includes("{ t: 'seg', label: '饥饿'"));
check('复制人与仿生人统一接入附加模块体系',
  panel.includes('<DuplicantAddonModules')
  && addonPanel.includes('model="standard"')
  && bionicPanel.includes('<BionicAddonModules')
  && bionicAddonPanel.includes('model="bionic"')
  && !source.includes('function MinionServicesPanel'));
check('仿生人模块不展示仅复制人可用的淋浴与热水浴缸',
  !bionicAddonPanel.includes("id: 'shower'")
  && !bionicAddonPanel.includes("id: 'hot-tub'")
  && !bionicAddonPanel.includes('kind="hotTub"'));
check('医疗组件包含五类人物自行服药并使用方形选择卡',
  source.includes('MINION_MEDICINES.map')
  && source.includes('aria-label="医疗用药"')
  && source.includes('<SquareCardGrid>')
  && source.includes('<SquareOptionCard key={medicine.id}')
  && source.includes('selected={use.enabled}')
  && squareCardSource.includes("${selected ? 'on is-selected' : ''}"));
check('人物被叮咬保留独立模块开关并使用结果语义',
  addonPanel.includes("id: 'mosquito-bites'")
  && addonPanel.includes("id: 'bionic-mosquito-bites'")
  && addonPanel.includes('editor: null')
  && addonPanel.includes('接收蚋虱叮咬事件')
  && !addonPanel.includes('消耗叮咬'));
check('复制人气压服面板提供穿戴占比、耐久难度和持久性训练',
  addonPanel.includes('<DuplicantAtmoSuitControl')
  && suitPanel.includes('平均穿戴时间')
  && suitPanel.includes('%/周期')
  && suitPanel.includes('耐久度难度')
  && suitPanel.includes('持久性训练')
  && suitPanel.includes('修复')
  && suitPanel.includes('次/周期·人')
  && !suitPanel.includes('<Row label="气压服"')
  && !suitPanel.includes('计入气压服修复需求'));
check('气压服默认只展示修复周期结论，计算过程点击后展开',
  suitPanel.includes('<CalculationDisclosure')
  && suitPanel.includes("driverText('dynamic.d123', { value0: round3(stats.averageCyclesPerRepair) })")
  && !suitPanel.includes('约 ${round3(stats.averageCyclesPerRepair)}')
  && primitives.includes('export function CalculationDisclosure')
  && primitives.includes('aria-expanded={open}')
  && primitives.includes('{open && (')
  && !suitPanel.includes('bg-emerald-700/[0.06]'));
check('标准复制人提供默认关闭的睡衣做梦模块与 21 格整数输入',
  addonPanel.includes("id: 'pajama-dreaming'")
  && addonPanel.includes("label: '睡衣做梦'")
  && addonPanel.includes('configured: pajamaDreaming.config.enabled')
  && dreamPanel.includes('label="睡眠格数"')
  && dreamPanel.includes('max={MAX_SLEEP_BLOCKS_PER_CYCLE}')
  && dreamPanel.includes('step={1}')
  && source.includes('normalizePajamaDreamingConfig(cfg.pajamaDreaming)'));
check('睡衣做梦折叠说明展示 21÷12、进度保留和梦境合成仪消耗',
  dreamPanel.includes('<CalculationDisclosure')
  && dreamPanel.includes('DREAM_BLOCKS_PER_JOURNAL')
  && dreamPanel.includes('未满一份的进度会跨睡眠保留')
  && dreamPanel.includes('不额外填写“有效做梦比例”')
  && dreamPanel.includes('梦境合成仪持续消耗 10 份/周期')
  && dreamPanel.includes('默认 21 格时每人产 1.75 份'));
check('睡衣做梦只属于标准复制人，不进入仿生人附加模块',
  addonPanel.includes('<DuplicantPajamaDreamingControl')
  && !bionicAddonPanel.includes('pajama-dreaming')
  && !bionicAddonPanel.includes('DuplicantPajamaDreamingControl'));
check('修复结论块宽于参数区，折叠箭头使用居中的矢量图标',
  primitives.includes('w-[calc(100%+0.5rem)]')
  && primitives.includes('<svg viewBox="0 0 16 16"')
  && primitives.includes('grid h-5 w-5 shrink-0 place-items-center')
  && !primitives.includes('>⌄</span>'));
check('气压服结论位于参数之前，并移除重复的穿戴时间滑杆',
  suitPanel.indexOf('<CalculationDisclosure') < suitPanel.indexOf('平均穿戴时间')
  && !suitPanel.includes('type="range"')
  && !suitPanel.includes('一周期中平均穿戴气压服的时间百分比'));
check('主要计算说明统一使用结论折叠组件，不再手写绿色计算块',
  (source.match(/<CalculationDisclosure/g)?.length ?? 0) >= 6
  && (driverPanelSource.match(/<CalculationDisclosure/g)?.length ?? 0) >= 1
  && !source.includes('bg-emerald-700/[0.06]')
  && !source.includes('bg-emerald-50/70')
  && !driverPanelSource.includes('bg-emerald-700/[0.06]'));
check('气压服三项参数统一为一卡输入与两卡开关',
  suitPanel.includes('<OneCardSettingRow label="平均穿戴时间（%/周期）"')
  && suitPanel.includes('<SelectSettingRow label="耐久度难度"')
  && suitPanel.includes('<TwoCardSettingRow label="持久性训练">')
  && suitPanel.includes("{ v: true, label: '磨损 −25%' }"));
check('共享单行设置规范统一行高、数字框、下拉框和勾选框',
  primitives.includes('export function DetailSettingRow')
  && primitives.includes('<DetailSettingRow label={label}')
  && primitives.includes('export function OneCardSettingRow')
  && primitives.includes('export function TwoCardSettingRow')
  && primitives.includes('export const NumberField')
  && primitives.includes('export const SelectField')
  && primitives.includes('export function SelectSettingRow')
  && primitives.includes('<NumberField')
  && primitives.includes('oni-segmented-control')
  && stylesheet.includes('.oni-setting-row.is-single-line')
  && stylesheet.includes('.oni-field')
  && stylesheet.includes('.oni-number-field')
  && stylesheet.includes('.oni-select-field')
  && stylesheet.includes('height: var(--oni-detail-control-height)'));
check('标准数字输入隐藏原生步进箭头并在框内真正居中',
  stylesheet.includes(".oni-setting-row input[type='number']")
  && stylesheet.includes('text-align: center')
  && stylesheet.includes('::-webkit-inner-spin-button')
  && stylesheet.includes('appearance: none')
  && primitives.includes("detailFieldClassName('oni-number-field', fieldSize, tone, className)")
  && source.includes("tone={usesDefault ? 'default' : 'accent'}")
  && !source.includes('text-center font-semibold tabular-nums'));
check('复制人与仿生人模块摘要统一披露模型或手动频率',
  addonPanel.includes("driverText('dynamic.d142'")
  && addonPanel.includes('facilityUseSummary')
  && bionicAddonPanel.includes("driverText('dynamic.d148'")
  && bionicAddonPanel.includes('facilityUseSummary')
  && sharedPanel.includes('<MinionFacilityUseControl'));
check('所有配置入口统一按行渲染为三列方形卡',
  addonSource.includes('row.map((module)')
  && addonSource.includes('grid grid-cols-3 gap-2')
  && addonSource.includes('aspect-square')
  && addonSource.includes('oni-plan-tile'));
check('模块内的图形选项复用同一方形卡选中态',
  visualGrid.includes('<SquareCardGrid')
  && visualGrid.includes('<SquareOptionCard')
  && visualGrid.includes('selected={selected}')
  && squareCardSource.includes("${selected ? 'on is-selected' : ''}"));
check('模块摘要卡不冒充选中态，未配置模块使用轻灰蒙版状态',
  addonSource.includes("module.configured ? '' : 'is-unconfigured'")
  && addonSource.includes('oni-addon-module-tile')
  && addonSource.includes('oni-addon-module-status')
  && stylesheet.includes('.oni-addon-module-tile.is-unconfigured::after')
  && stylesheet.includes('rgba(218, 219, 216, 0.2)')
  && !addonSource.includes('oni-plan-tile on flex')
  && !addonSource.includes('oni-icon lit h-10'));
check('图形选择器不再使用左侧 Row 标签挤压卡片宽度',
  !visualGrid.includes('<Row')
  && visualGrid.includes('<SquareCardGrid')
  && squareCardSource.includes('oni-square-card-grid grid grid-cols-3 gap-2'));
check('所有图形选项固定三列，不保留两列或四列特例',
  !source.includes('columns?: 2 | 3 | 4')
  && !source.includes('columns={2}')
  && !source.includes('columns={4}'));
check('模块入口始终存在，仅由 configured 区分启用状态',
  addonSource.includes('configured: boolean')
  && addonSource.includes('{module.summary}')
  && !addonSource.includes('added: boolean')
  && !addonPanel.includes('added:'));
check('已启用与未启用由卡片顺序和自然分隔表达',
  addonSource.includes('modules.filter((module) => module.configured)')
  && addonSource.includes('modules.filter((module) => !module.configured)')
  && addonSource.includes("renderGroup('enabled'")
  && addonSource.includes("renderGroup('disabled'")
  && addonSource.includes('data-addon-separator')
  && !addonSource.includes('暂时没有启用的配置')
  && !addonSource.includes('点击卡片展开配置'));
check('点击卡片只展开，业务状态由面板右上角胶囊开关控制',
  addonSource.includes('onClick={() => toggleExpanded(module.id)}')
  && addonSource.includes('role="switch" aria-checked={module.configured}')
  && addonSource.includes('data-addon-switch={module.id}')
  && addonSource.includes('module.onEnable();')
  && addonSource.includes('module.onDisable();')
  && addonSource.includes("module.configured ? 'translate-x-4' : 'translate-x-0'")
  && !addonSource.includes('>\n              启用\n            </button>')
  && !addonSource.includes('>\n              停用\n            </button>'));
check('模块内部不再提供与总开关重复的停用入口',
  addonPanel.includes('showDisableOption={false}')
  && addonPanel.includes(".filter((option) => option.v !== 'none')")
  && addonPanel.includes("id: 'mosquito-bites'")
  && addonPanel.includes('editor: null')
  && !suitPanel.includes('计入气压服修复需求'));
check('配置面板插入所选卡片行下方，不再替换整个菜单',
  addonSource.includes('{expanded && renderEditor(expanded)}')
  && addonSource.includes('rowsOf(items).map((row)')
  && !addonSource.includes('if (editing)'));
check('展开配置直接落在详情面板上，不使用外框卡片',
  addonSource.includes('className="px-1 py-2" data-addon-editor={module.id}')
  && !addonSource.includes('shadow-[0_2px_8px_rgba(0,0,0,0.05)]')
  && !addonSource.includes("module.configured ? 'border-black/10 bg-white/70'"));
check('未启用或被锁定的模块展示完整灰化配置但禁止交互',
  addonSource.includes('<DisabledSettings disabled={!module.configured || module.disabled === true}')
  && addonSource.includes('disabled={module.disabled}')
  && addonSource.includes('{module.editor}')
  && primitives.includes('export function DisabledSettings')
  && primitives.includes('<fieldset disabled={disabled}')
  && primitives.includes("oni-disabled-settings ${disabled ? 'is-disabled' : ''}")
  && stylesheet.includes('.oni-disabled-settings.is-disabled')
  && stylesheet.includes('pointer-events: none'));
check('已启用卡片与面板标题使用紫色，未启用卡不重复状态文案',
  (addonSource.match(/text-accent/g)?.length ?? 0) >= 3
  && addonSource.includes('module.configured && (')
  && !addonSource.includes("module.configured ? module.summary : '未启用'"));
check('二级菜单不再包含添加、移除或目录中转流程',
  !addonSource.includes('onAdd')
  && !addonSource.includes('onRemove')
  && !addonSource.includes('＋ 添加')
  && !addonSource.includes('移除模块')
  && !addonSource.includes('catalogOpen'));

console.log(failures === 0 ? '\n复制人娱乐设施面板 全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
