import { useStore } from '../store';
import { TOOL_SHORTCUT_HINT, type ShortcutToolKind } from '../canvasShortcuts';
import { useTranslation } from 'react-i18next';

// 右下角工具区(照搬游戏)：每个工具 = 一块「白玻璃菱形键帽」,并排放置、无外框,标签在下方。
// 与左侧分类键帽(oni-cat-float)同一套白玻璃设计语言,只是旋转成菱形。
// hand=拖手 / box=框选 / priority=优先度(选1-9点真实边、运输口或显式外部输入口) / cut=剪刀(点边把它从共享物质上剪开成单独一条)。
// 图标采用游戏原生美术：拖手=游戏光标、剪刀=断开工具、优先度=游戏优先度工具红箭头。
const halo = { textShadow: '0 1px 2px var(--color-paper), 0 0 2px var(--color-paper)' };

const TOOLS: { key: ShortcutToolKind; icon: string }[] = [
  { key: 'hand', icon: '/oni-icons/ui/tool/hand.png' },
  { key: 'box', icon: '/oni-icons/ui/tool/box.png' },
  { key: 'priority', icon: '/oni-icons/ui/tool/priority.png' },
  { key: 'cut', icon: '/oni-icons/ui/tool/scissors.png' },
];

const TOOL_LABEL_KEYS = {
  hand: 'toolbar.hand',
  box: 'toolbar.box',
  priority: 'toolbar.priority',
  cut: 'toolbar.cut',
} as const;

const TOOL_HELP_KEYS = {
  hand: 'toolbar.handHelp',
  box: 'toolbar.boxHelp',
  priority: 'toolbar.priorityHelp',
  cut: 'toolbar.cutHelp',
} as const;

// 优先度工具激活时,工具栏上方弹出的 1-9 选级条(照搬游戏优先度面板)。
function PriorityPicker({ disabled = false }: { disabled?: boolean }) {
  const { t } = useTranslation('canvas');
  const level = useStore((s) => s.priorityLevel);
  const setLevel = useStore((s) => s.setPriorityLevel);
  return (
    <div className="mb-1 flex items-center gap-1 rounded-none border border-border bg-surface-glass px-1.5 py-1 shadow-[var(--shadow-control)] backdrop-blur">
      {Array.from({ length: 9 }, (_, i) => i + 1).map((n) => {
        const on = level === n;
        // 照搬游戏优先度选级条:一排干净的纯数字,选中项用实心方块高亮(不按优先级染色——
        // 颜色语义留给边上的游戏数字图标,选级条只管「选哪个级」)。
        return (
          <button key={n} disabled={disabled} onClick={() => setLevel(n)} title={t('toolbar.priorityLevel', {
            level: n,
            meaning: t(n === 5 ? 'toolbar.priorityDefault' : n > 5 ? 'toolbar.priorityHigher' : 'toolbar.priorityLower'),
          })}
            className={`grid h-7 w-7 place-items-center rounded-none text-[14px] font-extrabold leading-none transition ${on ? 'bg-accent-fill text-on-accent shadow-[var(--shadow-control)]' : 'text-ink hover:bg-surface-hover'}`}>{n}</button>
        );
      })}
    </div>
  );
}

export function ToolBar() {
  const { t } = useTranslation('canvas');
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const hand = TOOLS[0];
  const box = TOOLS[1];
  const priority = TOOLS[2];
  const cut = TOOLS[3];
  return (
    <>
    {tool === 'priority' && <div className="oni-mobile-priority-picker oni-mobile-only"><PriorityPicker /></div>}
    <div className="oni-mobile-tool-dock oni-mobile-only">
      {[hand, box].map((entry) => {
        const on = tool === entry.key;
        const label = t(TOOL_LABEL_KEYS[entry.key]);
        return (
          <button key={entry.key} type="button" onClick={() => setTool(entry.key)} className={`oni-mobile-tool-button ${on ? 'on' : ''}`} aria-label={label}>
            <img src={entry.icon} alt="" className="h-9 w-9 object-contain" />
            <span>{label}</span>
          </button>
        );
      })}
      <button type="button" onClick={() => setTool('priority')} className={`oni-mobile-tool-button ${tool === 'priority' ? 'on' : ''}`} aria-label={t('toolbar.prioritySettings')}
        title={t(TOOL_HELP_KEYS.priority, { shortcut: TOOL_SHORTCUT_HINT.priority })}>
        <img src={priority.icon} alt="" className="h-9 w-9 object-contain" />
        <span>{t(TOOL_LABEL_KEYS.priority)}</span>
      </button>
      <button type="button" onClick={() => setTool('cut')} className={`oni-mobile-tool-button ${tool === 'cut' ? 'on' : ''}`} aria-label={t(TOOL_LABEL_KEYS.cut)}>
        <img src={cut.icon} alt="" className="h-9 w-9 object-contain" />
        <span>{t(TOOL_LABEL_KEYS.cut)}</span>
      </button>
    </div>

    {/* 右下角：游戏式菱形工具并排,无外框(对称于左下角的分类键帽行)。优先度工具激活 → 上方出 1-9 选级条。 */}
    <div className="oni-desktop-only absolute bottom-3 right-3 z-30 flex flex-col items-end">
      {tool === 'priority' && <PriorityPicker />}
      <div className="flex items-start gap-2.5">
        {TOOLS.map((entry) => {
          const on = tool === entry.key;
          const label = t(TOOL_LABEL_KEYS[entry.key]);
          return (
            <button key={entry.key} onClick={() => setTool(entry.key)} title={t(TOOL_HELP_KEYS[entry.key], { shortcut: TOOL_SHORTCUT_HINT[entry.key] })} className="oni-tool group flex flex-col items-center gap-1.5">
              {/* 无卡片外框:图标直接浮在画布上;选中=图标 maroon 辉光 + 标签 maroon */}
              <span className="grid h-16 w-16 place-items-center">
                <img src={entry.icon} alt={label} className={`oni-tool-ico h-[50px] w-[50px] object-contain ${on ? 'on' : ''}`} />
              </span>
              <span className={`text-[11px] font-bold leading-none ${on ? 'text-accent' : 'text-ink'}`} style={halo}>{label}</span>
            </button>
          );
        })}
      </div>
    </div>
    </>
  );
}
