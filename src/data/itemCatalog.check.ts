import { isPaletteItem, isPaletteSolid } from './itemCatalog';
import { library } from './library';
import { RESEARCH_POINT_IDS } from './researchModel';
import { VIRTUAL_RESOURCE_SPECS } from './virtualResources';

const check = (message: string, condition: boolean) => {
  if (!condition) throw new Error(message);
};

const shown = (id: string) => {
  const material = library.materials[id];
  return !!material && isPaletteItem(material);
};

check('reed fiber is a palette item', shown('BasicFabric'));
check('plywood is a palette item despite using a Solid element internally', shown('FabricatedWood'));
check('industrial wood products no longer appear in the solid palette',
  ['FabricatedWood', 'WoodLog', 'PalmWood'].every((id) => !isPaletteSolid(library.materials[id])));
check('lubrication sticks are palette items', shown('LubricationStick'));
check('plant seeds are palette items', shown('MushroomSeed'));
check('critter eggs are palette items', shown('HatchEgg'));
check('foods stay in the food category', !shown('Burger'));
check('live critter solver abstractions are hidden', !shown('LiveHatch'));
check('direct-feeding solver abstractions are hidden', !shown('SpaceTreeNectarFeed'));
check('all canvas-only facility/action resources are hidden',
  VIRTUAL_RESOURCE_SPECS.every(({ id }) => !shown(id)));
check('recipe category tags are hidden', !shown('Filter'));
check('non-material element sentinels are hidden', !shown('Vacuum'));
check('in-game research point resources remain available', RESEARCH_POINT_IDS.every(shown));

console.log('itemCatalog checks passed');
