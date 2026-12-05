// 动物新版卡片面板的唯一启用入口。
// 普通养殖节点全部使用统一设计语言；蜂巢与疫病章鱼没有常规食物、幸福度和繁殖配置，保留专用面板。
const SPECIAL_CRITTER_PANEL_IDS = new Set(['BeeHive', 'Glom']);

export function usesCritterCardPanel(critterId: string): boolean {
  return !SPECIAL_CRITTER_PANEL_IDS.has(critterId);
}
