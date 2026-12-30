import recipeData from './oni/recipes.json';
import { ALGAE_HABITAT_MIN_OUTPUT_TEMPERATURE_C, ALGAE_HABITAT_PROCESS_ID } from './algaeHabitatModel';
import { FERTILIZER_MAKER_METHANE_TEMPERATURE_C, FERTILIZER_MAKER_PROCESS_ID } from './fertilizerMakerModel';
import { STAGED_FOOD_DEHYDRATOR_VERSION_SUFFIX } from './smokerModel';

// Reviewed output ports in build 26935396. Temperatures are in °C.
const temperatures = new Map<string, Map<string, number>>();

function fixed(processId: string, output: string, celsius: number) {
  let ports = temperatures.get(processId);
  if (!ports) {
    ports = new Map();
    temperatures.set(processId, ports);
  }
  ports.set(output, celsius);
}

// UnderwaterVentConfig fixes both bubble and debris temperatures at 373.15 K.
// Tunable geysers resolve their output temperatures on the individual nodes.
fixed('g:UnderwaterVent', 'Methane', 100);
fixed('g:UnderwaterVent', 'Sulfur', 100);
// SteamTurbine and the separate FertilizerMaker gas emitter.
fixed('b:SteamTurbine2#thermal', 'Water', 95);
fixed(FERTILIZER_MAKER_PROCESS_ID, 'Methane', FERTILIZER_MAKER_METHANE_TEMPERATURE_C);
// AlgaeHabitatConfig uses a separate, input-free converter for dirty water.
// Its oxygen converter does have a feed, so 30 °C is only a floor there.
fixed(ALGAE_HABITAT_PROCESS_ID, 'DirtyWater', ALGAE_HABITAT_MIN_OUTPUT_TEMPERATURE_C);

// ComplexFabricator.SpawnOrderProduct applies Heated per result, not per
// building. Restrict each reviewed product to real recipes in the catalog.
const products = new Map<string, Map<string, number>>();
function register(fabricator: string, celsius: number, outputs: string[]) {
  products.set(fabricator, new Map(outputs.map(output => [output, celsius])));
}
register('CookingStation', 95, [
  'PickledMeal', 'FriedMushBar', 'FriedMushroom', 'Pancakes', 'CookedMeat',
  'CookedFish', 'GrilledPrickleFruit', 'SwampDelights', 'ColdWheatBread',
  'CookedEgg', 'WormBasicFood', 'WormSuperFood', 'CookedPikeapple', 'ButterflyFood',
]);
register('GourmetCookingStation', 95, [
  'Salsa', 'MushroomWrap', 'SurfAndTurf', 'SpiceBread', 'SpicyTofu',
  'Curry', 'Quiche', 'Burger', 'BerryPie',
]);
register('Deepfryer', 95, ['FriesCarrot', 'DeepFriedNosh', 'DeepFriedFish', 'DeepFriedShellfish']);
register('Smoker', 95, ['SmokedDinosaurMeat', 'SmokedFish', 'SmokedVegetables']);
// Dehydrated applies to the package itself. The food inside is transferred.
register('FoodDehydrator', 95, [
  'Water', 'DehydratedBerryPie', 'DehydratedCurry', 'DehydratedFoodPackage',
  'DehydratedMushroomWrap', 'DehydratedQuiche', 'DehydratedSalsa',
  'DehydratedSpiceBread', 'DehydratedSpicyTofu', 'DehydratedSurfAndTurf',
]);
register('Kiln', 80, ['Ceramic', 'RefinedCarbon']);
register('FabricatedWoodMaker', 60, ['FabricatedWood']);
register('SuitFabricator', 45, ['Atmo_Suit', 'Jet_Suit', 'Lead_Suit']);
register('ChemicalRefinery', 40, ['RefinedLipid', 'SuperCoolant', 'ViscoGel']);
register('SupermaterialRefinery', 40, ['Fullerene', 'HardPolypropylene', 'SuperInsulator', 'TempConductorSolid']);
// Melted uses each element's default temperature (2215 K and 460 K).
register('GlassForge', 1941.85, ['MoltenGlass']);
register('UraniumCentrifuge', 186.85, ['MoltenUranium']);

for (const recipe of recipeData.complexRecipes) {
  const id = `cr:${recipe.id}`;
  const ports = products.get(recipe.fabricator);
  for (const { materialId } of recipe.results) {
    const celsius = ports?.get(materialId);
    if (celsius === undefined) continue;
    fixed(id, materialId, celsius);
    if (recipe.fabricator === 'FoodDehydrator') {
      fixed(id + STAGED_FOOD_DEHYDRATOR_VERSION_SUFFIX, materialId, celsius);
    }
  }
  // LiquidCooledRefinery overrides only the first result (not sulfur).
  if (recipe.fabricator === 'MetalRefinery' && recipe.results[0]) {
    fixed(id, recipe.results[0].materialId, 40);
  }
  // Independent active emissions. Smoker's converter has no consumed
  // elements, so its positive 75 °C floor is also its generation temperature.
  if (recipe.fabricator === 'Smoker') fixed(id, 'CarbonDioxide', 75);
  if (recipe.fabricator === 'MissileFabricator') fixed(id, 'CarbonDioxide', 40);
  if (recipe.fabricator === 'RubberMaker') fixed(id, 'CarbonDioxide', 76);
}

/** Newly generated material, before storage or any environmental exchange. */
export function fixedOutputC(processId: string, output: string): number | undefined {
  return temperatures.get(processId)?.get(output);
}
