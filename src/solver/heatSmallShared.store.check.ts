// node --import tsx src/solver/heatSmallShared.store.check.ts
import { strict as assert } from 'node:assert';
import { strictExecution } from 'rattle-flow-engine';
import { createSolveGraphRuntime, solveGraph, useStore, type SolveGraphResult } from '../store.ts';
import { setUnitPreferences } from '../units/preferences.ts';
import { materialQuantityInput } from '../utils/materialQuantityInput.ts';
import { storeToLinear } from '../calculation/integration/store-bridge.ts';

const state = useStore.getState;
const reset = () => { state().resetCanvas(); state().setAutoSolve(false); };
type Graph = Pick<SolveGraphResult, 'nodes' | 'edges'>;
type Sign = -1 | 1; // Heat flows out of (+) or into (-) the rock.
function material(graph: Graph, id: string) {
  const data = graph.nodes.find(n => n.id === id)?.data;
  assert.ok(data?.kind === 'material');
  return data;
}
function outlet(graph: Graph, id: string) {
  const edge = graph.edges.find(e => e.source === id && material(graph,e.target).materialId === 'IgneousRock');
  assert.ok(edge);
  return material(graph,edge.target);
}
function heatEdge(graph: Graph, id: string) {
  const edge = graph.edges.find(e => (e.source === id && material(graph,e.target).materialId === 'Heat')
    || (e.target === id && material(graph,e.source).materialId === 'Heat'));
  assert.ok(edge);
  return edge;
}
function rock(sign: Sign, mass: number, inverse: boolean, fixed: boolean, cold = 20, hot = 84) {
  const materialId = 'IgneousRock';
  const [fromC,toC] = sign < 0 ? [cold,hot] : [hot,cold];
  const input = state().addMaterialNode(materialId,{x:0,y:0});
  state().setMaterialTemperature(input,{mode:'fixed',valueC:fromC});
  const recipe = inverse ? 'custom:TemperatureChange#heat'
    : sign < 0 ? 'custom:TemperatureHeating#heat' : 'custom:TemperatureCooling#heat';
  const id = state().addBareDriver(input,recipe,'dest');
  assert.ok(id);
  state().setTemperatureChangeConfig(id,inverse
    ? {materialId,fromC,toCMode:'fromHeat',heatSide:sign < 0 ? 'input' : 'output'} : {materialId});
  const output = state().edges.find(e => e.source === id && material(state(),e.target).materialId === materialId)!.target;
  if (fixed) state().setMaterialTemperature(output,{mode:'fixed',valueC:toC});
  state().setExternalPort(input,{mode:'pin',value:-mass});
  if (inverse) state().setProcessCount(id,mass);
  else state().setExternalPort(output,{mode:'pin',value:mass});
  const edge = heatEdge(state(),id);
  const heat = edge.source === id ? edge.target : edge.source;
  return {id,heat,output,toC,mass};
}

const smallMass = 1000 * 2 ** -20;
function shared(sign: Sign, inverse: boolean, mass: number, opposite = false, fixed = true) {
  reset();
  const main = rock(sign,1000,inverse,false);
  const smallSign = opposite ? sign === 1 ? -1 : 1 : sign;
  const small = mass === 0.001
    ? rock(smallSign,mass,false,fixed,0,61.03515625)
    : rock(smallSign,mass,false,fixed);
  state().mergeMaterialNodes(main.heat,small.heat);
  // Specific heat is 1. The extra duty is exactly 2^-14 at both smallMass
  // and 0.001 g/s. At the cutoff use 0 → 61.03515625 to avoid rounding
  // the pin a second time when the inverse port is rebuilt.
  const duty = mass === 2 * smallMass ? 2 ** -13 : 2 ** -14;
  const value = sign * (64 + (opposite ? -duty : duty));
  state().setExternalPort(main.heat,{mode:'pin',value});
  return {main,small,inverse,duty};
}
function solve(exactVerification: boolean, runtime = createSolveGraphRuntime(), maxIntegerSearchNodes = 512) {
  const {nodes,edges} = state();
  return solveGraph(nodes,edges,{exactVerification,maxIntegerSearchNodes},runtime);
}
function check(result: SolveGraphResult, pair: ReturnType<typeof shared>) {
  assert.equal(result.solveIncomplete,null);
  assert.equal(result.conflict,null);
  assert.equal(result.solveTrace.verification?.complete,true);
  assert.equal(result.incrementalSolve?.components.some(c => c.inversePass === 1),pair.inverse);
  for (const row of [pair.main,pair.small]) {
    assert.equal(outlet(result,row.id).temperature?.valueC,row.toC);
    assert.equal(result.solveTrace.processes[row.id]?.actualScale,row.mass);
    const measure = result.solveTrace.edges[heatEdge(result,row.id).id];
    assert.equal(measure?.determined,true);
    assert.equal(measure?.value,row === pair.main ? 64 : pair.duty);
  }
  assert.equal(result.balance.find(b => b.nodeId === pair.main.heat)?.net,0);
  if (pair.inverse) {
    const p = result.nodes.find(n => n.id === pair.main.id)!.data;
    assert.ok(p.kind === 'process');
    assert.equal(p.temperatureChange?.toC,pair.main.toC);
  }
}

setUnitPreferences({time:'s',heat:'kDTU'});
if (strictExecution) {
  const {main,small} = shared(-1,true,smallMass);
  const independent = rock(-1,1000,false,false);
  state().setExternalPort(independent.heat,{mode:'pin',value:-64});
  const runtime = createSolveGraphRuntime();
  const text = '64.00006103515625';
  const port = (raw: string) => {
    const p = materialQuantityInput(raw,'Heat','in');
    assert.ok(p);
    assert.equal(p.value,-64.00006103515625);
    state().setExternalPort(main.heat,p);
  };
  // Same binary64 pin, but the original decimal cannot be certified.
  // Reusing a hot flow component must not restore either shared heat edge.
  port(text);
  solve(true,runtime);
  const long = text + '0'.repeat(1235 - text.length) + '1';
  port(long);
  const {graph} = storeToLinear(state().nodes,state().edges,{autoSlackOpenEnds:true,exactVerification:true});
  const source = graph.boundaries.find(b => b.material === main.heat);
  assert.equal(source?.authoredLimit,true);
  assert.equal(source?.exactLimit,undefined);
  const pending = solve(true,runtime);
  assert.equal(pending.conflict,null);
  assert.equal(pending.solveIncomplete,null);
  assert.equal(pending.solveTrace.verification?.complete,false);
  for (const {id} of [main,small]) {
    assert.equal(pending.solveTrace.nodeReasons?.[id],'verification-incomplete');
    assert.equal(pending.solveTrace.processes[id]?.actualScale,undefined);
    assert.equal(pending.solveTrace.edges[heatEdge(pending,id).id],undefined);
  }
  assert.ok(outlet(pending,main.id).temperature?.valueC == null);
  assert.equal(outlet(pending,small.id).temperature?.valueC,84);
  assert.equal(outlet(pending,independent.id).temperature?.valueC,84);
  assert.ok(!pending.balance.some(b => b.nodeId === main.heat));
  port(text);

  // An independent integer decision needs a real branch. Budget exhaustion
  // must withhold the full canvas on both a cold and a cached solve.
  const palm = state().addProcessNode('p:DewPalm',{x:600,y:0});
  state().setPlantConfig(palm,{wild:false,mutation:null});
  const wood = state().nodes.find(n => n.data.kind === 'material' && n.data.materialId === 'PalmWood')!;
  state().setExternalPort(wood.id,{mode:'pin',value:200});
  const warm = solve(true,runtime);
  assert.equal(warm.solveIncomplete,null);
  for (const session of [createSolveGraphRuntime(),runtime]) {
    const limited = solve(true,session,0);
    assert.deepEqual(limited.solveIncomplete,{reason:'integer-node-budget',exploredNodes:0,nodeBudget:0});
    assert.equal(limited.conflict,null);
    assert.deepEqual(limited.solveTrace.edges,{});
    assert.deepEqual(limited.solveTrace.processes,{});
    assert.deepEqual(limited.balance,[]);
    assert.ok(outlet(limited,main.id).temperature?.valueC == null);
    assert.equal(outlet(limited,small.id).temperature?.valueC,84);
  }
  check(warm,{main,small,inverse:true,duty:2 ** -14});
}

for (const sign of [-1,1] as const) for (const inverse of [false,true]) {
  for (const mass of [2 * smallMass,smallMass,0.001]) {
    const pair = shared(sign,inverse,mass);
    for (const exact of [false,true]) check(solve(exact),pair);
  }
  const pair = shared(sign,inverse,smallMass,true);
  check(solve(true),pair);
}

function checkConflict(heat: string, rows: ReturnType<typeof rock>[]) {
  const conflict = solve(true);
  assert.equal(conflict.solveIncomplete,null);
  assert.ok(conflict.conflict?.nodeIds.includes(heat));
  assert.ok(conflict.diagnostics.some(d => d.blocking && d.code === 'thermal.equation-conflict'
    && d.subjects.some(subject => subject.nodeId === heat)));
  for (const row of rows) {
    assert.equal(outlet(conflict,row.id).temperature?.valueC,row.toC);
    assert.ok(conflict.solveTrace.edges[heatEdge(conflict,row.id).id]?.value == null);
  }
}

// If both outlets are fixed, a pin of 64 covers the main branch alone.
for (const sign of [-1,1] as const) {
  const {main,small} = shared(sign,false,smallMass);
  state().setMaterialTemperature(main.output,{mode:'fixed',valueC:main.toC});
  state().setExternalPort(main.heat,{mode:'pin',value:sign * 64});
  checkConflict(main.heat,[main,small]);
}

// Two free outlets share one equation. The reference sweep in 00/10
// drops the small unknown and retains its 20 °C inlet in the constant.
// Strict mode must keep both outlets undetermined.
const free = shared(-1,false,smallMass,false,false);
const result = solve(true);
assert.equal(result.conflict,null);
assert.equal(result.solveIncomplete,null);
for (const row of [free.main,free.small]) {
  const edge = result.solveTrace.edges[heatEdge(result,row.id).id];
  const published = !strictExecution && row === free.main;
  assert.equal(edge?.determined,published);
  if (published) {
    const heat = 64 + free.duty + 20 * 2 ** -20;
    assert.equal(outlet(result,row.id).temperature?.valueC,20 + heat);
    assert.equal(edge.value,heat);
  } else {
    assert.ok(outlet(result,row.id).temperature?.valueC == null);
    assert.ok(edge.value == null);
  }
}

// If the second contribution is missing altogether, the pin cannot
// determine the other outlet even in a one-variable equation.
state().setMaterialTemperature(free.small.output,{mode:'ignore'});
const incomplete = solve(true);
assert.equal(incomplete.conflict,null);
assert.equal(incomplete.solveIncomplete,null);
for (const {id} of [free.main,free.small]) {
  assert.ok(outlet(incomplete,id).temperature?.valueC == null);
  assert.equal(incomplete.solveTrace.edges[heatEdge(incomplete,id).id]?.determined,false);
  assert.ok(incomplete.solveTrace.edges[heatEdge(incomplete,id).id]?.value == null);
}

// On the inverse replay the rebuilt main duty and the fixed small
// branch are both constants. Their sum rounds to exactly the authored
// pin. Subtracting them one at a time can leave a nonzero tail.
for (const mass of [0.001,0.002,0.0011]) for (const mainFirst of [true,false]) {
  reset();
  const major = () => rock(-1,1000,true,false);
  const first = mainFirst ? major() : undefined;
  const small = rock(-1,mass,false,true);
  const main = first ?? major();
  const duty = 64 * mass / 1000;
  state().mergeMaterialNodes(main.heat,small.heat);
  state().setExternalPort(main.heat,{mode:'pin',value:-(64 + duty)});
  check(solve(true),{main,small,inverse:true,duty});

  // With a fixed main outlet, removing the entire small duty is real.
  reset();
  const fixedFirst = mainFirst ? rock(-1,1000,false,true) : undefined;
  const minor = rock(-1,mass,false,true);
  const fixed = fixedFirst ?? rock(-1,1000,false,true);
  state().mergeMaterialNodes(fixed.heat,minor.heat);
  state().setExternalPort(fixed.heat,{mode:'pin',value:-64});
  checkConflict(fixed.heat,[fixed,minor]);
}

// Each small duty is exactly half a binary64 step above 16384. Both
// together must survive regardless of insertion order. Dropping one
// step of the pin is a genuine conflict even though it is below EPS.
if (strictExecution) for (const mainFirst of [true,false]) {
  reset();
  const major = () => rock(-1,256000,false,true);
  const minor = () => rock(-1,smallMass,false,true,20,20 + 2 ** -19);
  const first = mainFirst ? major() : undefined;
  const a = minor(), b = minor(), main = first ?? major();
  for (const branch of [a,b]) state().mergeMaterialNodes(main.heat,branch.heat);
  state().setExternalPort(main.heat,{mode:'pin',value:-(16384 + 2 ** -38)});
  const balanced = solve(true);
  assert.equal(balanced.solveIncomplete,null);
  assert.equal(balanced.conflict,null);
  assert.equal(balanced.solveTrace.verification?.complete,true);
  for (const row of [main,a,b]) {
    const edge = balanced.solveTrace.edges[heatEdge(balanced,row.id).id];
    assert.equal(edge?.determined,true);
    assert.equal(edge.value,row === main ? 16384 : 2 ** -39);
  }
  state().setExternalPort(main.heat,{mode:'pin',value:-16384});
  checkConflict(main.heat,[main,a,b]);
}
console.log('Shared small heat, source rejection and budget isolation passed.');
