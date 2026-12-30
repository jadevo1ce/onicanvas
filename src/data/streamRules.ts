import { CATEGORY_INPUT_MEMBERS } from './materialCategoryModel';
import { OIL_WELL_CRUDE_OIL_MIN_TEMPERATURE_C, OIL_WELL_PROCESS_ID } from './oilWellModel';

export interface ConverterRule {
  /** Each row is one consumed port. Entries within a row are alternatives. */
  inputs: string[][];
  /** Applied to the heat-capacity-weighted input temperature, in °C. */
  minimumC?: number;
  editable?: boolean;
}

type Outputs = Readonly<Record<string, number | null>>;
const rules = new Map<string, Map<string, ConverterRule>>();

// Reviewed ElementConverter configurations, build 26935396. A zero Kelvin
// minimum means no floor for a known nonzero mix. It is not a 0 °C minimum.
// Outputs from other components (emitters, generators, item drops) are absent.
function add(id: string, inputs: string[][], outputs: Outputs, editable = false) {
  const ports = new Map<string, ConverterRule>();
  for (const [material, minimumC] of Object.entries(outputs)) {
    ports.set(material, {
      inputs,
      ...(minimumC == null ? {} : { minimumC }),
      ...(editable ? { editable: true } : {}),
    });
  }
  rules.set(id, ports);
}

function category(id: string, members: readonly string[], other: string[], outputs: Outputs, editable = false) {
  const fixed = other.map(material => [material]);
  add(id, [[...members], ...fixed], outputs, editable);
  for (const member of members) add(id + ':' + member, [[member], ...fixed], outputs, editable);
}

// WaterPurifier's unused target constant is not an output temperature.
category('b:WaterPurifier#0', CATEGORY_INPUT_MEMBERS.Filter, ['DirtyWater'], { Water: null, ToxicSand: null }, true);
category('b:AirFilter#0', CATEGORY_INPUT_MEMBERS.Filter, ['ContaminatedOxygen'], { Clay: null, Oxygen: null });
add('b:CO2Scrubber#0', [['Water'], ['CarbonDioxide']], { DirtyWater: null });

// Separate converters can emit the same material from different feeds.
add('b:Desalinator#0', [['SaltWater']], { Water: null, Salt: null });
add('b:Desalinator#1', [['Brine']], { Water: null, Salt: null });
add('b:Desalinator#2', [['MurkyBrine']], { DirtyWater: null, Salt: null });
add('b:MilkFatSeparator#0', [['Milk']], { MilkFat: null, Brine: null, CarbonDioxide: 75 });
add('b:MilkFatSeparator#1', [['FishMilk']], { Mucus: null, CarbonDioxide: 75 });

// OilWellCap has a single public process. Methane is stored independently.
add(OIL_WELL_PROCESS_ID, [['Water']], { CrudeOil: OIL_WELL_CRUDE_OIL_MIN_TEMPERATURE_C });
add('b:OilRefinery#0', [['CrudeOil']], { Petroleum: 75, Methane: 75 });
category('b:EthanolDistillery#0', CATEGORY_INPUT_MEMBERS.BuildingWood, [], {
  Ethanol: 73.35, ToxicSand: 93.35, CarbonDioxide: 93.35,
});
category('b:Campfire#0', CATEGORY_INPUT_MEMBERS.BuildingWood, [], { CarbonDioxide: 30 });
category('b:Polymerizer#0', CATEGORY_INPUT_MEMBERS.PlastifiableLiquid, [], {
  Polypropylene: 75, Steam: 200, CarbonDioxide: 150,
});

add('b:FertilizerMaker#0', [['DirtyWater'], ['Dirt'], ['Phosphorite']], { Fertilizer: 50 });
add('b:RustDeoxidizer#0', [['Rust'], ['Salt']], { Oxygen: 75, ChlorineGas: 75, IronOre: 75 });
add('b:OxyliteRefinery#0', [['Oxygen'], ['Gold']], { OxyRock: 30 });
add('b:MineralDeoxidizer#0', [['Algae']], { Oxygen: 30 });
add('b:AlgaeDistillery#0', [['SlimeMold']], { Algae: 30, DirtyWater: 30 });
add('b:SublimationStation#0', [['ToxicSand']], { ContaminatedOxygen: 30 });
add('b:RadiationLight#0', [['UraniumOre']], { DepletedUranium: null });
add('b:FoodDehydrator#0', [['Methane']], { CarbonDioxide: 75 });

/** Exact public process ID or the unsuffixed family of a category variant. */
export function converterRule(processId: string, output: string): ConverterRule | undefined {
  const rule = rules.get(processId)?.get(output);
  return rule && { ...rule, inputs: rule.inputs.map(options => [...options]) };
}
