/**
 * Processes whose material ports are a literal projection of one catalog
 * ElementConverter snapshot. This is deliberately an exact review boundary:
 * adding a process is not permission to call an arbitrary calculated rate
 * "game data".
 *
 * Keep this list explicit. `processes.ts` rejects every unclassified process,
 * and `staticRecipeCatalog.check.ts` verifies that the list and bindings stay
 * identical.
 */
export const STATIC_RECIPE_PROCESS_IDS = Object.freeze([
  // Heat removal / utility converters.
  'b:MassiveHeatSink#0',
  'b:FertilizerMaker#0',
  'b:RadiationLight#0',
  'b:CO2Scrubber#0',
  'b:SublimationStation#0',
  'b:FoodDehydrator#0',

  // Gas and liquid conversion.
  'b:Electrolyzer#0',
  'b:MilkFatSeparator#0',
  'b:MilkFatSeparator#1',
  'b:RustDeoxidizer#0',
  'b:MineralDeoxidizer#0',
  'b:OxyliteRefinery#0',
  'b:OilRefinery#0',
  'b:AlgaeDistillery#0',

  // Concrete-material variants expanded from catalog input categories.
  'b:Campfire#0:WoodLog',
  'b:Campfire#0:PalmWood',
  'b:Campfire#0:FabricatedWood',
  'b:WaterPurifier#0:Sand',
  'b:WaterPurifier#0:Regolith',
  'b:Polymerizer#0:Petroleum',
  'b:Polymerizer#0:NaturalResin',
  'b:Polymerizer#0:SugarWater',
  'b:AirFilter#0:Sand',
  'b:AirFilter#0:Regolith',
  'b:WoodGasGenerator#0:WoodLog',
  'b:WoodGasGenerator#0:PalmWood',
  'b:WoodGasGenerator#0:FabricatedWood',
  'b:PetroleumGenerator#0:Petroleum',
  'b:PetroleumGenerator#0:Ethanol',
  'b:PetroleumGenerator#0:RefinedLipid',
  'b:EthanolDistillery#0:WoodLog',
  'b:EthanolDistillery#0:PalmWood',
  'b:EthanolDistillery#0:FabricatedWood',

  // Generator converters. Generator-tune maintenance is a separate formula
  // port owned by the same Provider and is never treated as a direct fact.
  'b:Generator#0',
  'b:PeatGenerator#0',
  'b:HydrogenGenerator#0',
  'b:MethaneGenerator#0',
  'b:ReefGenerator#power',

  // Other literal converter snapshots.
  'b:MegaBrainTank#0',
  'b:Desalinator#0',
  'b:Desalinator#1',
  'b:Desalinator#2',
  'b:RemoteWorkTerminal#0',
] as const);

export type StaticRecipeProcessId = typeof STATIC_RECIPE_PROCESS_IDS[number];

export const STATIC_RECIPE_PROCESS_ID_SET: ReadonlySet<string> = new Set(
  STATIC_RECIPE_PROCESS_IDS,
);

/**
 * Catalog ports that are deliberately derived from several raw game fields.
 * All other ports in the reviewed process list must match one raw converter
 * port (category expansion may replace only the material identity).
 */
export const STATIC_RECIPE_DERIVED_PORT_KEYS = Object.freeze([
  'b:MassiveHeatSink#0/input/Heat/1',
] as const);

export const STATIC_RECIPE_DERIVED_PORT_KEY_SET: ReadonlySet<string> = new Set(
  STATIC_RECIPE_DERIVED_PORT_KEYS,
);
