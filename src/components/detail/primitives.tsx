import { temperatureInputValue, temperatureInputCommit, temperatureDeltaFromC, temperatureSymbol } from '../../units/temperature';
import { canStoreDecimal } from '../../utils/authoredDecimal';
import { presentQuantityText } from '../../units/presentation';
import { useUnitPreferences } from '../../units/useUnitPreferences';
import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { useTranslation } from 'react-i18next';
import { iconUrl } from '../../data/database';
import { hideOnErr } from './chrome';

// 详情面板共用原语 kit。所有标签/控件行都由 DetailSettingRow 生成；旧名称保留为
// 兼容包装，调用方可以逐步迁移，而不会继续复制网格公式与行高。
export type DetailSettingRowProps = {
  label: ReactNode;
  children: ReactNode;
  controlSpan?: 1 | 2 | 'auto' | 'fill';
  align?: 'center' | 'start';
  prominent?: boolean;
  compactLabel?: boolean;
  labelClassName?: string;
  valueClassName?: string;
  className?: string;
};

export function DetailSettingRow({
  label,
  children,
  controlSpan = 'auto',
  align = 'center',
  prominent = false,
  compactLabel = false,
  labelClassName = '',
  valueClassName = '',
  className = '',
}: DetailSettingRowProps) {
  const fixedGrid = controlSpan === 1 || controlSpan === 2;
  return (
    <div className={`oni-setting-row ${align === 'start' ? 'is-multiline' : 'is-single-line'} ${prominent ? 'is-prominent' : ''} ${fixedGrid ? `oni-setting-row--span-${controlSpan}` : controlSpan === 'fill' ? 'oni-setting-row--fill' : 'oni-setting-row--auto'} ${className}`.trim()}>
      <span className={`oni-setting-label ${compactLabel ? 'is-compact' : ''} ${prominent ? 'is-prominent-label' : ''} ${labelClassName}`.trim()}>
        {label}
      </span>
      <div className={`oni-setting-value ${valueClassName}`.trim()}>{children}</div>
    </div>
  );
}

// 兼容旧面板的紧凑标签列；内部仍只使用统一行内核。
export function Row({ label, align = 'center', prominent = false, children }: {
  label: string; align?: 'center' | 'start'; prominent?: boolean; children: ReactNode;
}) {
  return (
    <DetailSettingRow label={label} align={align} prominent={prominent} controlSpan="fill" compactLabel>
      {children}
    </DetailSettingRow>
  );
}

export function SettingRow({ label, labelClassName = 'text-[11px] text-ink-soft', children }: {
  label: string;
  labelClassName?: string;
  children: ReactNode;
}) {
  return (
    <DetailSettingRow label={label} labelClassName={labelClassName} controlSpan="auto">
      {children}
    </DetailSettingRow>
  );
}

export function TwoCardSettingRow({ label, labelClassName = 'text-xs font-bold text-ink', children }: {
  label: string;
  labelClassName?: string;
  children: ReactNode;
}) {
  return (
    <DetailSettingRow label={label} labelClassName={labelClassName} controlSpan={2}>
      {children}
    </DetailSettingRow>
  );
}

export function OneCardSettingRow({ label, labelClassName = 'text-[11px] font-bold text-ink-soft', children }: {
  label: string;
  labelClassName?: string;
  children: ReactNode;
}) {
  return (
    <DetailSettingRow label={label} labelClassName={labelClassName} controlSpan={1}>
      {children}
    </DetailSettingRow>
  );
}

// 配置内计算结果：默认只露出一句可读结论，推导、假设和边界条件按需展开。
// 警告与可操作控件不应放进这里，避免重要状态被折叠隐藏。
export function CalculationDisclosure({ summary, children, defaultOpen = false, className = '' }: {
  summary: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  useUnitPreferences();
  const [open, setOpen] = useState(defaultOpen);
  const reactId = useId();
  const panelId = `calculation-${reactId.replace(/:/g, '')}`;
  return (
    <div className={`-mx-1 mb-1 w-[calc(100%+0.5rem)] ${className}`.trim()}>
      <button type="button" onClick={() => setOpen((current) => !current)}
        aria-expanded={open} aria-controls={panelId}
        className="flex w-full items-center justify-between bg-surface-subtle px-3 py-2 text-left text-[12px] font-bold text-ink transition hover:bg-accent-surface hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-focus-ring/45">
        <span className="min-w-0">{typeof summary === 'string' ? presentQuantityText(summary) : summary}</span>
        <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center text-ink-soft transition-transform ${open ? 'rotate-180' : ''}`}>
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none">
            <path d="M3.5 6 8 10.5 12.5 6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>
      {open && (
        <div id={panelId} className="mx-1 border-l-2 border-divider px-3 py-2 text-[11px] leading-5 text-ink-soft">
          {children}
        </div>
      )}
    </div>
  );
}

// 折叠说明里的统一指标列表。标签保持安静，数值右对齐；避免每个节点重新拼一套
// 11px 灰字 + 等宽数值，造成行高、颜色和间距漂移。
export function MetricRows({ rows }: {
  rows: readonly {
    label: ReactNode;
    value: ReactNode;
    tone?: 'default' | 'positive' | 'negative' | 'warning';
  }[];
}) {
  useUnitPreferences();
  const toneClass = {
    default: 'text-ink',
    positive: 'text-success',
    negative: 'text-danger',
    warning: 'text-warning',
  } as const;
  return (
    <div className="flex flex-col gap-1">
      {rows.map((row, index) => (
        <div key={index} className="flex min-h-5 items-baseline justify-between gap-3 text-[11px]">
          <span className="min-w-0 text-ink-soft">{row.label}</span>
          <span className={`shrink-0 text-right font-mono font-semibold tabular-nums ${toneClass[row.tone ?? 'default']}`}>
            {typeof row.value === 'string' ? presentQuantityText(row.value) : row.value}
          </span>
        </div>
      ))}
    </div>
  );
}

// 单选控件。默认 = 等宽分段(segmented);wrap = 按钮流(吸收原 Btns,用于项较多/不定宽场景)。
export function Seg<T extends string | boolean>({ value, options, onChange, wrap = false, ariaLabel }: {
  value: T;
  options: { v: T; label: string; activeClassName?: string }[];
  onChange: (v: T) => void;
  wrap?: boolean;
  ariaLabel?: string;
}) {
  const { t } = useTranslation('detail');
  const shownAriaLabel = ariaLabel ?? t('common.options');
  if (wrap) {
    // 流式按钮(项多/不定宽):安静 —— 选中 = 极淡 maroon 底 + maroon 字 + 内描边,而非整块实心 maroon。
    return (
      <div className="oni-segmented-control is-wrap flex flex-wrap gap-1" role="radiogroup" aria-label={shownAriaLabel}>
        {options.map((o) => (
          <button key={String(o.v)} type="button" role="radio" aria-checked={o.v === value}
            aria-pressed={o.v === value} onClick={() => onChange(o.v)}
            className={`px-2 py-1 text-[12px] font-semibold transition ${
              o.v === value
                ? o.activeClassName ?? 'bg-accent-surface text-accent ring-1 ring-inset ring-focus-ring/35'
                : 'bg-surface-subtle text-ink-soft hover:bg-surface-hover'}`}>
            {o.label}
          </button>
        ))}
      </div>
    );
  }
  // 等宽分段:安静轨道(浅灰槽)+ 选中 = 白色药丸抬起 + maroon 字。maroon 只作强调点缀,不再整条铺满。方角。
  return (
    <div className="oni-segmented-control flex gap-0.5 bg-surface-subtle p-0.5" role="radiogroup" aria-label={shownAriaLabel}>
      {options.map((o) => (
        <button key={String(o.v)} type="button" role="radio" aria-checked={o.v === value}
          aria-pressed={o.v === value} onClick={() => onChange(o.v)}
          className={`flex-1 px-2 py-1 text-[12px] font-semibold transition ${
            o.v === value ? o.activeClassName ?? 'bg-control text-accent shadow-[var(--shadow-control)]' : 'text-ink-soft hover:text-ink'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

type StandardInputProps = InputHTMLAttributes<HTMLInputElement>;

export type DetailFieldSize = 'compact' | 'standard' | 'prominent';
export type DetailFieldTone = 'default' | 'accent' | 'fixed' | 'variable' | 'muted';

type DetailFieldVisualProps = {
  fieldSize?: DetailFieldSize;
  tone?: DetailFieldTone;
};

const detailFieldClassName = (
  kind: string,
  fieldSize: DetailFieldSize,
  tone: DetailFieldTone,
  className: string,
) => `oni-field ${kind} is-${fieldSize} is-${tone} ${className}`.trim();

export const NumberField = forwardRef<HTMLInputElement, Omit<StandardInputProps, 'type'> & DetailFieldVisualProps>(
  function NumberField({ className = '', fieldSize = 'standard', tone = 'default', ...props }, ref) {
    return <input {...props} ref={ref} type="number"
      className={detailFieldClassName('oni-number-field', fieldSize, tone, className)} />;
  },
);

export const TextField = forwardRef<HTMLInputElement, StandardInputProps & DetailFieldVisualProps>(
  function TextField({ className = '', type = 'text', fieldSize = 'standard', tone = 'default', ...props }, ref) {
    return <input {...props} ref={ref} type={type}
      className={detailFieldClassName('oni-text-field', fieldSize, tone, className)} />;
  },
);

export const SelectField = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & DetailFieldVisualProps>(
  function SelectField({ className = '', children, fieldSize = 'standard', tone = 'default', ...props }, ref) {
    return (
      <select {...props} ref={ref} className={detailFieldClassName('oni-select-field', fieldSize, tone, className)}>
        {children}
      </select>
    );
  },
);

export type RangeFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'min' | 'max' | 'value'> & {
  /** 固定的完整标尺；不会随另一个关联参数变化。 */
  min: number;
  max: number;
  value: number;
  /** 当前条件下真正可拖动的区间；省略时等同完整标尺。 */
  allowedMin?: number;
  allowedMax?: number;
};

/**
 * 详情面板的统一拖条。填充段沿用唯一交互强调色，业务组件只提供物理范围与数值，
 * 不再各自复制浏览器私有的轨道、滑块和焦点样式。
 */
export const RangeField = forwardRef<HTMLInputElement, RangeFieldProps>(
  function RangeField({ className = '', min, max, value, allowedMin, allowedMax, style, disabled, ...props }, ref) {
    const finiteMin = Number.isFinite(min) ? min : 0;
    const finiteMax = Number.isFinite(max) ? max : finiteMin;
    const trackMin = Math.min(finiteMin, finiteMax);
    const trackMax = Math.max(finiteMin, finiteMax);
    const span = trackMax - trackMin;
    const clampToTrack = (candidate: number) => Math.max(trackMin, Math.min(trackMax, candidate));
    const requestedAllowedMin = Number.isFinite(allowedMin) ? Number(allowedMin) : trackMin;
    const requestedAllowedMax = Number.isFinite(allowedMax) ? Number(allowedMax) : trackMax;
    const allowedStart = clampToTrack(Math.min(requestedAllowedMin, requestedAllowedMax));
    const allowedEnd = clampToTrack(Math.max(requestedAllowedMin, requestedAllowedMax));
    const currentValue = Math.max(allowedStart, Math.min(allowedEnd, Number.isFinite(value) ? value : allowedStart));
    const percentOf = (candidate: number) => span > 0 ? ((candidate - trackMin) / span) * 100 : 0;
    const allowedStartPct = percentOf(allowedStart);
    const allowedEndPct = percentOf(allowedEnd);
    const progressPct = percentOf(currentValue);
    const allowedSpanPct = Math.max(0, allowedEndPct - allowedStartPct);
    const fixedPoint = span <= 0 || allowedEnd <= allowedStart;
    const rangeStyle = {
      ...style,
      '--oni-range-allowed-start': `${allowedStartPct}%`,
      '--oni-range-allowed-end': `${allowedEndPct}%`,
      '--oni-range-progress': `${progressPct}%`,
      '--oni-range-input-left': `${allowedStartPct}%`,
      '--oni-range-input-width': `${allowedSpanPct}%`,
    } as CSSProperties;
    return (
      <span style={rangeStyle} className={`oni-range-field ${className}`.trim()}
        data-track-min={trackMin} data-track-max={trackMax}
        data-allowed-min={allowedStart} data-allowed-max={allowedEnd}>
        <span className="oni-range-field__track" aria-hidden="true" />
        <span className="oni-range-field__allowed" aria-hidden="true" />
        <span className="oni-range-field__progress" aria-hidden="true" />
        {fixedPoint ? (
          <>
            <input {...props} ref={ref} type="range" min={allowedStart} max={allowedEnd} value={currentValue}
              disabled className="sr-only" />
            <span className="oni-range-field__fixed-point" aria-hidden="true" />
          </>
        ) : (
          <input {...props} ref={ref} type="range" min={allowedStart} max={allowedEnd} value={currentValue}
            disabled={disabled} className="oni-range-field__input" />
        )}
      </span>
    );
  },
);

/**
 * 节点配置的标准下拉行：与复制人“饥饿难度”一致，标签占前两列，
 * 下拉框固定占最右侧一张方卡宽。业务面板不再自行组合行宽和 SelectField。
 */
export function SelectSettingRow({
  label,
  labelClassName = 'text-xs font-bold text-ink',
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & DetailFieldVisualProps & {
  label: string;
  labelClassName?: string;
}) {
  return (
    <OneCardSettingRow label={label} labelClassName={labelClassName}>
      <SelectField {...props} className={`w-full ${className}`.trim()}>{children}</SelectField>
    </OneCardSettingRow>
  );
}

// 可选配置关闭时仍保留在原位：统一用柔和蒙版表达“可看但暂不可改”。
// 业务开关必须放在这个 fieldset 外，避免连恢复入口也一起被禁用。
export function DisabledSettings({ disabled, ariaLabel, className = '', children }: {
  disabled: boolean;
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <fieldset disabled={disabled} aria-disabled={disabled || undefined} aria-label={ariaLabel}
      className={`oni-disabled-settings ${disabled ? 'is-disabled' : ''} ${className}`.trim()}>
      {children}
    </fieldset>
  );
}

// 允许先清空、输入负号或小数，再在失焦/回车时一次提交；Escape 恢复外部值。
// 这是详情面板数值输入的通用草稿态，不属于任何具体驱动。
export type DraftNumberInputProps = {
  value: string | number;
  disabled?: boolean;
  placeholder?: string;
  step?: number;
  min?: number;
  max?: number;
  className?: string;
  fieldSize?: DetailFieldSize;
  tone?: DetailFieldTone;
  onCommit: (raw: string) => void;
  onUnedited?: () => void;
  onBadInput?: () => void;
};

export function DraftNumberInput({
  value,
  disabled,
  placeholder,
  step,
  min,
  max,
  className,
  fieldSize = 'standard',
  tone = 'default',
  onCommit,
  onUnedited,
  onBadInput,
}: DraftNumberInputProps) {
  const externalValue = value === '' ? '' : String(value);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(externalValue);
  const skipNextCommit = useRef(false);
  const edited = useRef(false);

  useEffect(() => {
    if (!editing) setDraft(externalValue);
  }, [editing, externalValue]);

  const commit = (input: HTMLInputElement) => {
    if (skipNextCommit.current) {
      skipNextCommit.current = false;
      return;
    }
    setEditing(false);
    // Number inputs expose both a genuine clear and e.g. 1e400 as ''.
    // Only a genuine clear may remove a limit or zero a rate.
    if (input.validity.badInput) {
      input.value = externalValue;
      setDraft(externalValue);
      onBadInput?.();
      return;
    }
    if (onUnedited && !edited.current) onUnedited();
    else onCommit(draft);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') event.currentTarget.blur();
    if (event.key === 'Escape') {
      skipNextCommit.current = true;
      setDraft(externalValue);
      setEditing(false);
      event.currentTarget.blur();
    }
  };

  return (
    <NumberField step={step} min={min} max={max} value={editing ? draft : externalValue}
      disabled={disabled} placeholder={placeholder}
      fieldSize={fieldSize} tone={tone}
      onFocus={() => { edited.current = false; setEditing(true); }}
      onChange={(event) => { edited.current = true; setDraft(event.currentTarget.value); }}
      onBlur={event => commit(event.currentTarget)}
      onKeyDown={onKeyDown}
      className={className} />
  );
}

/**
 * 框内单位数值输入。边框属于整体容器，数字只在扣除右侧单位后的输入区居中，
 * 因而不会被单位视觉挤偏，也不需要业务组件估算 padding。
 */
export function DraftNumberUnitField({
  unit,
  className = '',
  fieldSize = 'standard',
  tone = 'default',
  disabled,
  ...props
}: DraftNumberInputProps & { unit: ReactNode }) {
  const { temperature } = useUnitPreferences();
  const isTemperature = unit === '°C';
  const display = (value: string | number) => temperatureInputValue(value, temperature);
  const shownProps = isTemperature ? {
    ...props,
    value: display(props.value),
    min: props.min == null ? undefined : Number(display(props.min)),
    max: props.max == null ? undefined : Number(display(props.max)),
    step: props.step == null ? undefined : temperatureDeltaFromC(props.step, temperature),
    onCommit: (raw: string) => props.onCommit(temperatureInputCommit(raw, props.value, temperature)),
  } : props;
  const shownUnit = isTemperature ? temperatureSymbol(temperature) : unit;
  return (
    <div className={`oni-unit-field is-${fieldSize} is-${tone} ${disabled ? 'is-disabled' : ''}`.trim()}>
      <DraftNumberInput key={typeof shownUnit === 'string' ? shownUnit : undefined} {...shownProps} disabled={disabled} fieldSize={fieldSize} tone={tone}
        className={`oni-unit-field__input ${className}`.trim()} />
      <span className="oni-unit-field__unit">{shownUnit}</span>
    </div>
  );
}

// 数量统一为「当前值 + 来源切换」：
//  · 待求但尚无解：紫色“待求”；求解完成：紫色求解值。
//  · 固定模式：蓝色可编辑数值；右侧紫色文字可切回待求。
//  ⚠️状态判据必须用 pinned，不是 value —— 求解器也会把结果回填到 data.count。
const countDraftOf = (count: number) => String(Math.round(count * 1000) / 1000);

export function CountField({ value, pinned, countInput, unit, oneCardWidth = false, max, onChange }: {
  value: number | undefined;
  pinned: boolean;
  countInput?: string;
  unit: string;
  oneCardWidth?: boolean;
  max?: number;
  onChange: (v: number | undefined, raw?: string) => void;
}) {
  const { t } = useTranslation('detail');
  const inputRef = useRef<HTMLInputElement>(null);
  const skipNextBlur = useRef(false);
  const edited = useRef(false);
  const valueWidthClass = oneCardWidth ? 'oni-one-card-width' : 'w-24';
  const [editingWait, setEditingWait] = useState(false);
  const [invalidDecimal, setInvalidDecimal] = useState(false);
  const [focusInput, setFocusInput] = useState(false);
  // 存档中的 "+1" 等写法能转为数字，但浏览器的 number 输入框会把它显示为空。
  const externalDraft = pinned && typeof countInput === 'string'
    && /^(?:\d+|\d*\.\d+)(?:[eE][+-]?\d+)?$/.test(countInput) && Number(countInput) === value
    ? countInput : value == null ? '' : String(value);
  const [draft, setDraft] = useState(externalDraft);
  const cap = (candidate: number) => Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(0, candidate));
  const fixedDefault = value != null && value > 0 ? cap(value) : Math.min(max ?? 1, 1);

  // 外部求解值变化时仅在输入框未聚焦时同步，避免覆盖固定值的编辑草稿。
  useEffect(() => {
    if (pinned) setEditingWait(false);
    if (document.activeElement !== inputRef.current) {
      edited.current = false;
      setDraft(externalDraft);
    }
  }, [pinned, externalDraft]);

  useEffect(() => {
    if ((!pinned && !editingWait) || !focusInput) return;
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
      setFocusInput(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [editingWait, focusInput, pinned]);

  const commitFixed = (parsed: number, raw?: string) => {
    if (raw && !canStoreDecimal(raw, parsed)) {
      edited.current = false;
      setInvalidDecimal(true);
      setDraft(externalDraft);
      if (!pinned) setEditingWait(false);
      return;
    }
    setInvalidDecimal(false);
    const normalized = cap(parsed);
    edited.current = false;
    // 同一个浮点值可能来自不同十进制原文。求解回填、默认值和截断值均没有输入原文。
    if (raw && normalized === parsed && normalized > 0) {
      setDraft(raw);
      if (!pinned || normalized !== value || raw !== countInput) onChange(normalized, raw);
    } else {
      setDraft(normalized === value ? externalDraft : String(normalized));
      if (!pinned || normalized !== value) onChange(normalized);
    }
  };

  const rejectBadInput = () => {
    const input = inputRef.current;
    if (!input?.validity.badInput) return false;
    input.value = externalDraft;
    edited.current = false;
    setDraft(externalDraft);
    setInvalidDecimal(true);
    if (!pinned) setEditingWait(false);
    return true;
  };

  const switchToFixed = () => {
    if (rejectBadInput()) return;
    const raw = editingWait && edited.current ? draft.trim() : '';
    const parsed = Number(raw);
    setFocusInput(true);
    if (raw && Number.isFinite(parsed)) commitFixed(parsed, raw);
    else commitFixed(fixedDefault);
  };

  const startWaitEdit = () => {
    setInvalidDecimal(false);
    edited.current = false;
    setDraft(externalDraft);
    setEditingWait(true);
    setFocusInput(true);
  };

  const restoreDraft = () => {
    edited.current = false;
    setDraft(externalDraft);
  };

  const commitDraft = () => {
    if (rejectBadInput()) return false;
    if (!edited.current) {
      restoreDraft();
      if (!pinned) setEditingWait(false);
      return true;
    }
    const raw = draft.trim();
    const parsed = Number(raw);
    if (raw === '') {
      edited.current = false;
      setEditingWait(false);
      if (pinned) onChange(undefined);
      return true;
    }
    if (!Number.isFinite(parsed)) {
      restoreDraft();
      if (!pinned) setEditingWait(false);
      return false;
    }
    if (!pinned) setEditingWait(false);
    commitFixed(parsed, raw);
    return true;
  };

  const finishKeyboardEdit = (input: HTMLInputElement) => {
    skipNextBlur.current = true;
    input.blur();
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-2" data-count-field>
      {pinned || editingWait ? (
        <NumberField ref={inputRef} min={0} max={max} value={draft} placeholder={t('countField.quantity')}
          fieldSize="prominent" tone={pinned ? 'fixed' : 'accent'}
          onChange={(e) => {
            setInvalidDecimal(false);
            edited.current = true;
            setDraft(e.target.value);
          }}
          onBlur={() => {
            if (skipNextBlur.current) {
              skipNextBlur.current = false;
              return;
            }
            commitDraft();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft();
              finishKeyboardEdit(e.currentTarget);
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              restoreDraft();
              if (!pinned) setEditingWait(false);
              finishKeyboardEdit(e.currentTarget);
            }
          }}
          aria-label={t(pinned ? 'countField.fixedValueAria' : 'countField.inputFixedValueAria', { unit: unit || t('countField.quantity') })}
          className={`${valueWidthClass} shrink-0`} />
      ) : (
        <button type="button" onClick={startWaitEdit}
          className={`flex h-12 ${valueWidthClass} shrink-0 items-center justify-center border-0 bg-transparent p-0 text-[16px] font-bold tabular-nums text-accent hover:underline focus-visible:outline-none focus-visible:underline`}
          aria-label={value == null ? t('countField.pendingAria') : t('countField.solvedValueAria', { value: countDraftOf(value), unit })}>
          {value == null ? t('common.pending') : countDraftOf(value)}
        </button>
      )}
      <span className="shrink-0 text-[13px] text-ink-soft">{unit}</span>
      <button type="button" onPointerDown={(event) => event.preventDefault()}
        onClick={pinned ? () => onChange(undefined) : switchToFixed}
        className={`flex h-12 w-24 shrink-0 items-center justify-center border-0 bg-transparent p-0 text-[12px] font-semibold transition hover:underline focus-visible:outline-none focus-visible:underline ${pinned ? 'text-accent' : 'text-info'}`}>
        {t(pinned ? 'countField.switchToPending' : 'countField.switchToFixed')}
      </button>
      {invalidDecimal && <p role="alert" className="w-full text-xs text-danger">{t('common.decimalInputLimit')}</p>}
    </div>
  );
}

// 产出预览一行:in/out 着色徽标 + 物质图标 + 名 + 右对齐数值。
export function PreviewRow({ icon, label, name, value, tone }: {
  icon: string; label: string; name: string; value: string; tone: 'in' | 'out';
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className={`w-7 shrink-0 px-1 text-center text-[10px] font-bold ${tone === 'in' ? 'bg-danger-surface text-danger' : 'bg-success-surface text-success'}`}>{label}</span>
      <img src={iconUrl(icon)} alt="" className="h-4 w-4 shrink-0 object-contain" onError={hideOnErr} />
      <span className="text-ink">{name}</span>
      <span className="ml-auto font-semibold text-ink-soft">{value}</span>
    </div>
  );
}

// 分区标题 + 竖排内容。箭头与计算披露、附加模块共用同一矢量轮廓。
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-3">
      <div className="mb-1.5 mt-1 flex items-center gap-1 text-xs font-bold text-ink">
        <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0 text-ink-soft" fill="none" aria-hidden="true">
          <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {title}
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </div>
  );
}

// 提示块只用左侧语义线区分层级，避免在无边框的详情面板中突然出现高饱和度大方框。
export function Callout({ tone, title, children }: {
  tone: 'error' | 'warn' | 'info' | 'ok';
  title?: string;
  children: ReactNode;
}) {
  const c = tone === 'error' ? 'border-danger-border bg-danger-surface text-ink'
    : tone === 'warn' ? 'border-warning-border bg-warning-surface text-ink-soft'
      : tone === 'info' ? 'border-info-border bg-info-surface text-ink-soft'
        : 'border-success-border bg-success-surface text-ink-soft';
  const titleTone = tone === 'error' ? 'text-danger' : tone === 'ok' ? 'text-success' : 'text-ink';
  return (
    <div role={tone === 'error' ? 'alert' : undefined}
      className={`border-0 border-l-[3px] px-3 py-2.5 text-[11px] leading-relaxed ${c}`}>
      {title && <div className={`mb-0.5 font-bold ${titleTone}`}>{title}</div>}
      <div>{children}</div>
    </div>
  );
}
