import { solveIntMinMax, solveMinMax, type Graph, type SolveResult } from '@engine-test/linsolve';

const check = (condition: boolean, message: string) => {
  if (!condition) throw new Error(message);
};
const same = (actual: unknown, expected: unknown, message: string) => {
  check(JSON.stringify(actual) === JSON.stringify(expected), message);
};

// Keep a publication baseline for future candidate performance work: every
// value, range and verification flag must match eager display materialization
// on the same winning integer domain.
function checkPublishedDisplay(name: string, graph: Graph) {
  const snapshot = structuredClone(graph);
  const result = solveIntMinMax(graph, { exactVerification: false });
  check(result.integerSearch?.complete === true, `${name}: integer search complete`);
  check(result.verification?.complete === true, `${name}: verification complete`);
  check(result.status !== 'conflict', `${name}: feasible plan`);
  const fixed: Graph = {
    ...graph,
    drivers: graph.drivers.map((driver) => driver.discrete && driver.fixedCount == null ? {
      ...driver,
      fixedCount: result.scales.filter((scale) => scale.driver === driver.id)
        .reduce((sum, scale) => sum + scale.value, 0),
      fixedCountOrigin: 'solver',
    } : driver),
  };
  const eager = solveMinMax(fixed, { exactVerification: false });
  const display = (value: SolveResult) => {
    const { integerSearch: _search, ...published } = value;
    return published;
  };
  same(display(result), display(eager), `${name}: complete display parity`);
  same(graph, snapshot, `${name}: preserve user inputs`);
  console.log(`✅ ${name}`);
  return result;
}

checkPublishedDisplay('multiple integer leaves retain the winning eager display', {
  drivers: [
    { id: 'X', discrete: true, recipes: [{ id: 'X:r', rates: { A: 1, B: 1, R: -1 } }] },
    { id: 'Y', discrete: true, recipes: [{ id: 'Y:r', rates: { A: 1, B: 2, R: -5 } }] },
  ],
  boundaries: [
    { material: 'A', minExport: 1, exportOnly: true },
    { material: 'B', minExport: 4, exportOnly: true },
    { material: 'R', maxImport: 9, importOnly: true },
  ],
});

const tied = checkPublishedDisplay('winning multi-recipe integer plans still publish true ranges', {
  drivers: [{
    id: 'Maker', discrete: true,
    recipes: [
      { id: 'left', rates: { Raw: -1, Product: 1 } },
      { id: 'right', rates: { Raw: -1, Product: 1 } },
    ],
  }],
  boundaries: [
    { material: 'Raw', importOnly: true },
    { material: 'Product', minExport: 1.5, exportOnly: true },
  ],
});
check(tied.status === 'underdetermined', 'tied recipes remain underdetermined');
check(tied.scales.every((scale) => !scale.determined
  && scale.indeterminateReason === 'multiple-solutions'
  && scale.range?.min === 0 && scale.range.max === 2), 'publish the full 0..2 recipe ranges');

checkPublishedDisplay('fixed source values remain exact in published integer plans', {
  drivers: [
    { id: 'Source', fixedCount: 0.1, recipes: [{ id: 'source', rates: { Raw: 30 } }] },
    { id: 'Maker', discrete: true, recipes: [{ id: 'make', rates: { Raw: -2, Product: 1 } }] },
  ],
  boundaries: [
    { material: 'Raw', exportOnly: true },
    { material: 'Product', minExport: 0.5, exportOnly: true },
  ],
});
