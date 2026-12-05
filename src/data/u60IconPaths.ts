/** Cache-isolated path for the original game artwork in the local preview. */
export const U60_ICON_DIRECTORY = '/oni-icons/u60-native-local-v1';

const versionedIconIds = new Set([
  'AstronautTrainingCenter', 'SandboxBuilding', 'Trampoline',
  'ResearchArchives', 'WorkshopTools', 'KitchenTools', 'ForgeTools',
  'SquirrelAquatic', 'SquirrelAquaticBaby', 'SquirrelAquaticEgg',
]);

export function u60IconPath(id: string): string | undefined {
  const iconId = id === 'LiveSquirrelAquatic' ? 'SquirrelAquatic'
    : id === 'LiveSquirrelAquaticBaby' ? 'SquirrelAquaticBaby' : id;
  return versionedIconIds.has(iconId) ? `${U60_ICON_DIRECTORY}/${iconId}.png` : undefined;
}
