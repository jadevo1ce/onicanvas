import type { FoldNameMode, FoldNodeData, MaterialNodeData } from '../types';
import type { SupportedLocale } from '../i18n';
import { itemMaterialIdentityKey } from './itemPhaseModel';

export type SystemTemplateId =
  | 'steam-turbine-aquatuner-power'
  | 'steam-turbine-self-cooling';

/** 内置系统与个人系统共用的黑盒物质接口描述。 */
export type SystemPublicPort = {
  materialId: string;
  itemMaterial?: MaterialNodeData['itemMaterial'];
  direction: 'input' | 'output';
  temperatureC?: number;
};

export type SystemTemplate = {
  id: SystemTemplateId;
  name: string;
  nameEn?: string;
  iconUrl: string;
  note: string;
  /** 静态声明内置系统可从物质详情直接连接的公开端口。 */
  publicPorts: SystemPublicPort[];
};

/**
 * Built-in instance names are presentation state, not user data.  New instances
 * record whether their title still follows the template so a real user rename is
 * never overwritten by a later locale change.  `undefined` remains supported for
 * canvases written before this marker existed.
 */
export type BuiltinSystemNameMode = 'default' | 'custom';

const INTEGRATED_DRIVER_DEFAULT_NAMES: Record<SupportedLocale, string> = {
  'zh-CN': '整合驱动',
  en: 'Integrated Driver',
};

export function integratedDriverDefaultName(locale: SupportedLocale): string {
  return INTEGRATED_DRIVER_DEFAULT_NAMES[locale];
}

function localizedIntegratedDriverName(
  currentName: string,
  locale: SupportedLocale,
  nameMode?: FoldNameMode,
): string {
  if (nameMode === 'custom') return currentName;
  const isKnownLegacyDefault = Object.values(INTEGRATED_DRIVER_DEFAULT_NAMES).includes(currentName);
  if (nameMode !== 'default' && !isKnownLegacyDefault) return currentName;
  return integratedDriverDefaultName(locale);
}

export const SYSTEM_TEMPLATES: SystemTemplate[] = [
  {
    id: 'steam-turbine-aquatuner-power',
    name: '涡轮液冷热电系统',
    nameEn: 'Steam Turbine + Thermo Aquatuner System',
    iconUrl: '/oni-icons/SteamTurbine2.png',
    note: '内置折叠图：外部热量 -> 蒸汽涡轮 + 液冷机；净电力显示在右上汇总',
    publicPorts: [{ materialId: 'Heat', direction: 'input' }],
  },
  {
    id: 'steam-turbine-self-cooling',
    name: '涡轮自冷系统',
    nameEn: 'Self-Cooling Steam Turbine',
    iconUrl: '/oni-icons/SteamTurbine2.png',
    note: '内置折叠图：95°C 冷凝水循环加热为 125°C 蒸汽；外部只补充循环所需热量',
    publicPorts: [{ materialId: 'Heat', direction: 'input' }],
  },
];

export function builtinSystemDefaultName(
  template: SystemTemplate,
  locale: SupportedLocale,
): string {
  return locale === 'en' ? template.nameEn ?? template.name : template.name;
}

export function builtinSystemDefaultNames(template: SystemTemplate): readonly string[] {
  return [...new Set([template.name, template.nameEn].filter((name): name is string => !!name))];
}

export function builtinSystemTemplateForDefaultName(currentName: string): SystemTemplate | undefined {
  const normalized = currentName.trim();
  return SYSTEM_TEMPLATES.find((template) => (
    builtinSystemDefaultNames(template).some((name) => name.trim() === normalized)
  ));
}

/**
 * Resolve only names that are proven to belong to a built-in template.
 * User-created and renamed fold titles must remain byte-for-byte intact.
 */
export function localizedBuiltinSystemName(
  currentName: string,
  templateId: string | undefined,
  locale: SupportedLocale,
  nameMode?: BuiltinSystemNameMode,
): string {
  const template = templateId
    ? SYSTEM_TEMPLATES.find((candidate) => candidate.id === templateId)
    : builtinSystemTemplateForDefaultName(currentName);
  if (!template || nameMode === 'custom') return currentName;

  // Old canvases have no nameMode.  Only exact, known Chinese/English defaults
  // are migrated; arbitrary names are user-authored and must remain untouched.
  const isKnownDefault = builtinSystemDefaultNames(template).some((name) => name === currentName);
  if (nameMode !== 'default' && !isKnownDefault) return currentName;
  return builtinSystemDefaultName(template, locale);
}

/** Shared presentation boundary for every placed fold/system title. */
export function localizedSystemNodeName(
  data: Pick<FoldNodeData, 'name' | 'foldNameMode' | 'systemOrigin'>,
  locale: SupportedLocale,
): string {
  if (!data.systemOrigin) {
    return localizedIntegratedDriverName(data.name, locale, data.foldNameMode);
  }
  return localizedBuiltinSystemName(
    data.name,
    data.systemOrigin?.templateId,
    locale,
    data.systemOrigin?.nameMode,
  );
}

export function matchesSystemPublicPort(
  port: SystemPublicPort,
  materialId: string,
  itemMaterial: MaterialNodeData['itemMaterial'],
  direction: SystemPublicPort['direction'],
): boolean {
  return port.direction === direction
    && itemMaterialIdentityKey(port.materialId, port.itemMaterial) === itemMaterialIdentityKey(materialId, itemMaterial);
}
