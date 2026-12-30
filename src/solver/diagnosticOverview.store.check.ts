import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createSolveGraphRuntime, solveGraph, useStore } from '../store';
import { flowDetails, issueKind, reviewKind, solveOverview } from '../diagnostics/solveOverview';
import { presentIssue } from '../diagnostics/presentDiagnostic';
import { canApplyRemedy } from '../diagnostics/remedyPolicy';
import { initializeI18n, i18n } from '../i18n';
import { setUnitPreferences } from '../units/preferences';
import { transportPoolKeyOf } from '../transportGraph';
import { materialQuantityInput } from '../utils/materialQuantityInput';
import { solveIntMinMax } from '@engine-test/linsolve';

const state = useStore.getState;
const fixture = readFileSync(new URL('./fixtures/diagnosis-mixed.canvas.json',import.meta.url),'utf8');
state().resetCanvas();
state().importCanvas(fixture);
const { solveTrace: trace, diagnostics, balance, nodes, edges } = state();
const original = state().exportCanvas();
const [shortage, integer] = diagnostics;
assert.equal(diagnostics.filter(d => d.blocking).length,2);
assert.equal(trace.conflictRegions?.length,2);
const one = solveOverview(trace,balance,shortage);
const two = solveOverview(trace,balance,integer);
assert.equal(issueKind(shortage,one.region),'conflict');
assert.equal(issueKind(integer,two.region),'integer');
assert.equal(one.region?.phase,'continuous');
assert.equal(two.region?.phase,'integer-rounding');
assert.deepEqual(one.region?.facts.ports.map(x => x.net).sort((a,b) => a-b),[-1000,112,888]);
assert.equal(one.region?.facts.totals.find(r => r.materialNodeId === 'bad-oxygen')?.shortfall,112);
assert.equal(two.region?.facts.ports.length,0);
assert.equal(trace.processes['bad-electrolyzer'].actualScale,undefined);
assert.deepEqual(trace.processes['bad-electrolyzer'].recipes,[]);
assert.ok(one.affected.includes('bad-hydrogen'));
assert.ok([...two.affected,...two.focus].every(id => id.startsWith('palm-')));
assert.ok(balance.length === 3 && balance.every(row => row.nodeId.startsWith('healthy-')));
assert.equal(one.actual.length,4);
assert.deepEqual(one.actual,two.actual);
const oxygen = one.actual.find(row => row.nodeId === 'healthy-oxygen');
assert.ok(oxygen?.kind === 'material' && oxygen.output === 1000 && oxygen.input === 0);
const gap = integer.evidence.find(e => e.kind === 'integer-gap');
if (!gap) throw new Error('No integer gap evidence');
assert.ok(gap.minimum === 2 && gap.maximum === 1);
assert.ok(Math.abs(gap.requiredSupply * 0.6 - 40) < 1e-9);
assert.ok(Math.abs(gap.possibleDemand * 0.6 - 70) < 1e-9);
const partial = solveOverview({...trace,nodeReasons:{
  'healthy-water':'multiple-solutions', 'healthy-oxygen':'verification-incomplete',
  'bad-hydrogen':'near-tie', 'healthy-electrolyzer':'numeric-range-unavailable',
},unanchoredNodeIds:['healthy-hydrogen']},balance,shortage);
assert.deepEqual(partial.actual,[]);
assert.deepEqual(partial.pending,['healthy-oxygen','healthy-electrolyzer']);
assert.deepEqual(partial.multiple,['healthy-water']);
assert.deepEqual(partial.unanchored,['healthy-hydrogen']);

const runtime = createSolveGraphRuntime();
const cold = solveGraph(nodes,edges,{},runtime);
const warm = solveGraph(nodes,edges,{},runtime);
assert.deepEqual(warm.solveTrace.conflictRegions,cold.solveTrace.conflictRegions);
assert.deepEqual(cold.solveTrace.conflictRegions,trace.conflictRegions);
assert.deepEqual(warm.balance,cold.balance);
const incomplete = solveGraph(nodes,edges,{maxIntegerSearchNodes:0});
assert.equal(incomplete.solveIncomplete?.reason,'integer-node-budget');
assert.equal(incomplete.solveTrace.conflictRegions,undefined);
assert.deepEqual(incomplete.balance,[]);
assert.ok(!incomplete.diagnostics.some(d => d.blocking));
assert.equal(reviewKind(incomplete.solveTrace,true),'budget');
assert.deepEqual(solveOverview(incomplete.solveTrace,[]).pending.sort(),['palm-palmwood','palm-sulfur','palm-tree']);

await initializeI18n();
await i18n.changeLanguage('en');
const en = presentIssue(shortage,nodes,one.region);
assert.match(en.title,/67\.2 kg\/cycle/);
const bounds = presentIssue(integer,nodes,two.region);
assert.equal(bounds.checks?.length,2);
assert.ok(bounds.checks?.[0].detail.includes('40 kg/cycle'));
assert.ok(bounds.checks?.[1].detail.includes('70 kg/cycle'));
assert.ok(!/[\u3400-\u9fff]/u.test(JSON.stringify([en,bounds])));
setUnitPreferences({time:'s'});
const seconds = presentIssue(shortage,nodes,one.region);
assert.notEqual(seconds.title,en.title);
setUnitPreferences({time:'cycle'});
await i18n.changeLanguage('zh-CN');
assert.ok(presentIssue(shortage,nodes,one.region).title.includes('67.2 kg/周期'));
assert.equal(state().exportCanvas(),original);
assert.ok(!original.includes('conflictRegions') && !original.includes('integer-gap'));

const remedy = integer.remedies.find(r => r.action.kind === 'release-boundary-pin'
  && r.action.materialNodeId === 'palm-sulfur')!;
assert.ok(remedy);
assert.equal(canApplyRemedy(remedy.action,{kind:'material',materialId:'Sulfur',
  settlement:'all',externalPort:{mode:'pin',value:-50}}),false);
for (const value of [0,50,Infinity,NaN]) assert.equal(canApplyRemedy(remedy.action,{
  kind:'material',materialId:'Sulfur',externalPort:{mode:'pin',value},
}),false);
useStore.setState({solveDirty:true,solveStatus:'queued'});
assert.equal(state().applyDiagnosticRemedy(integer.id,remedy.id),false);
useStore.setState({solveDirty:false,solveStatus:'idle'});
assert.equal(state().exportCanvas(),original);
const history = state().historyPast.length;
assert.ok(state().applyDiagnosticRemedy(integer.id,remedy.id));
assert.equal(state().historyPast.length,history+1);
assert.deepEqual(state().diagnostics.map(d => d.id),[shortage.id]);
assert.ok(state().notice?.includes('剩余问题'));
assert.equal(state().solveTrace.processes['palm-tree'].actualScale,2);
const released = state().nodes.find(node => node.id === 'palm-sulfur')!.data;
assert.ok(released.kind === 'material' && !released.externalPort && released.settlement !== 'breakpoint');
assert.equal(state().applyDiagnosticRemedy(integer.id,remedy.id),false);
state().undo();
assert.equal(state().exportCanvas(),original);
assert.deepEqual(state().solveTrace.conflictRegions,trace.conflictRegions);
function open(name: string) {
  state().resetCanvas();
  state().setAutoSolve(false);
  state().importCanvas(readFileSync(new URL('./fixtures/'+name+'.canvas.json',import.meta.url),'utf8'));
  state().calculateNow({});
  return state();
}
function inspect(chart: ReturnType<typeof state>) {
  const issue = chart.diagnostics.find(d => d.blocking)!;
  assert.ok(issue);
  const view = solveOverview(chart.solveTrace,chart.balance,issue);
  return {view, kind:issueKind(issue,view.region), show:()=>presentIssue(issue,chart.nodes,view.region,chart.edges)};
}
const water = inspect(open('diagnosis-water'));
assert.equal(water.kind,'conflict');
assert.equal(water.view.region?.additionalCuts?.length,1);
assert.deepEqual(water.view.actual,[]);
assert.match(water.show().title,/330 kg\/周期/);
assert.match(water.show().restrictions![0],/沙子.*浮土.*420 kg\/周期/);
assert.match(water.show().restrictions![1],/污染水.*600 kg\/周期/);
for (const [nodeId,value] of [['sand',126],['regolith',90],['polluted-water',750],['water',420]]) {
  assert.ok(water.show().checks!.some(check => check.nodeId === nodeId && check.detail.includes(value+' kg/周期')));
}
const clean = open('diagnosis-water-fixed');
assert.equal(clean.solveTrace.status,'determined');
assert.equal(clean.solveTrace.conflictRegions,undefined);
assert.equal(clean.balance.find(e => e.nodeId === 'water')?.externalOutput,1250);
const coral = inspect(open('diagnosis-coral'));
assert.equal(coral.kind,'integer');
const step = coral.view.region?.stepGaps?.[0];
assert.ok(step?.all && step.direction === 'produce' && step.materialNodeId === 'oxygen');
assert.deepEqual([step.required,step.step,step.lower,step.upper],[500,150,450,600]);
assert.deepEqual(step.fixedProcessNodeIds,['pump']);
assert.deepEqual(step.processNodeIds,['coral']);
assert.match(coral.show().detail,/300 kg.*90 kg.*270 kg.*360 kg/);
assert.ok(coral.show().checks!.some(c => c.nodeId === 'oxygen' && c.label.includes('全部处理')));
await i18n.changeLanguage('en');
setUnitPreferences({time:'s'});
assert.match(coral.show().detail,/0\.5 kg\/s.*0\.15 kg\/s.*0\.45 kg\/s.*0\.6 kg\/s/);
assert.ok(!/[\u3400-\u9fff]/u.test(JSON.stringify([coral.show(),water.show()])));
setUnitPreferences({time:'cycle'});
await i18n.changeLanguage('zh-CN');
for (const [file,plants,pumps,out] of [['fixed',5,1.5,0],['delivery',4,1,100]] as const) {
  const result = open('diagnosis-coral-'+file);
  assert.equal(result.solveTrace.status,'determined');
  assert.equal(result.solveTrace.processes.coral.actualScale,plants);
  assert.equal(result.solveTrace.processes.pump.actualScale,pumps);
  const o = result.balance.find(row => row.nodeId === 'oxygen');
  assert.equal(o?.externalOutput,out);
  assert.equal(o?.surplus,0);
}

// A fixed limit is an input. Its size alone is never evidence that zero
// is an acceptable result. Old documents may have no source metadata.
function testRates(cap: number, demand: number, target?: string) {
  const inputs = structuredClone(nodes.filter(n => n.id.startsWith('healthy-')));
  for (const n of inputs) {
    if (n.data.kind === 'process') n.data.count = 0.0004;
    if (n.data.kind !== 'material') continue;
    if (n.id === 'healthy-water') n.data.externalPort = {mode:'pin',value:-cap};
    if (n.id === 'healthy-oxygen') n.data.externalPort = target
      ? materialQuantityInput(target,'Oxygen','out') : {mode:'pin',value:demand};
  }
  return solveGraph(inputs,edges.filter(e => e.source.startsWith('healthy-')),{},runtime);
}
for (const [cap,demand] of [[3e-10,2e-10],[3e-6,2e-6],[0.0002,0.0001],[0.002,0.001]]) {
  const r = testRates(cap,demand);
  const scale = r.solveTrace.processes['healthy-electrolyzer'].actualScale;
  assert.ok(scale && scale > 0);
  const plant = r.nodes.find(n => n.id === 'healthy-electrolyzer')!;
  assert.ok(plant.data.kind === 'process' && plant.data.count === scale);
  assert.ok(r.balance.find(n => n.nodeId === 'healthy-oxygen')!.externalOutput! >= demand);
}
for (const [cap,demand] of [[1.66e-10,2e-10],[0,2e-10],[1e-304,2e-304]]) {
  const r = testRates(cap,demand);
  assert.ok(r.solveTrace.status === 'conflict' || reviewKind(r.solveTrace,false) === 'verification-incomplete');
  assert.equal(r.balance.length,0);
  assert.equal(solveOverview(r.solveTrace,r.balance).actual.length,0);
}
const discrete = solveIntMinMax({drivers:[{id:'tree',discrete:true,capCount:0,
  recipes:[{id:'tree',rates:{Oxygen:888}}]}],boundaries:[{material:'Oxygen',minExport:1e-10}]},
  {exactVerification:false,maxSearchNodes:8});
assert.ok(discrete.status === 'conflict' || discrete.verification?.complete === false);
assert.ok((discrete.integerSearch?.exploredNodes ?? 0) <= 8);
const huge = testRates(1e307/0.6,0,'8.87e306');
assert.equal(huge.solveTrace.status,'determined');
assert.ok(Number.isFinite(huge.balance.find(b => b.nodeId === 'healthy-oxygen')?.externalOutput));
const over = testRates(1.666666666666e308,1.77e308);
assert.ok(!over.diagnostics.some(d => d.code === 'solver.boundary-direction'));

const burger = open('burger-starship');
assert.equal(reviewKind(burger.solveTrace,false),'multiple-solutions');
const result = solveOverview(burger.solveTrace,burger.balance);
assert.deepEqual(result.multiple.sort(),['mat_142','mat_71']);
assert.equal(result.actual.length,75);
const byId = new Map(burger.nodes.map(n => [n.id,n.data]));
const flows = flowDetails(burger.solveTrace,burger.poolPorts,burger.edges,id => byId.get(id)?.kind,id => {
  const data = byId.get(id);
  return data?.kind === 'material' ? transportPoolKeyOf(data) : undefined;
});
assert.equal(flows.fixed.length,101);
assert.deepEqual(flows.ranges.map(row => [row.min,row.max]),[[544,625],[75,156]]);
assert.deepEqual(flows.totals,[{id:'mat_71',direction:'deposit',value:700}]);

// A small absolute error may consume a material fraction of a tiny input.
// Retain the diagnostic, never publish an unverified amount as a flow.
state().resetCanvas();
state().setAutoSolve(false);
const algaeDriver = state().addProcessNode('b:AlgaeHabitat#0',{x:0,y:0});
const algae = structuredClone(state().nodes), algaeEdges = structuredClone(state().edges);
function setAlgaePort(material: string, value: number) {
  const node = algae.find(n => n.data.kind === 'material' && n.data.materialId === material);
  assert.ok(node?.data.kind === 'material');
  node.data.externalPort = { mode:'pin', value };
}
const algaeRuntime = createSolveGraphRuntime();
setAlgaePort('Algae',-0.00006);
for (const target of [0.000588,0.00058,0.000588]) {
  setAlgaePort('DirtyWater',target);
  const solved = solveGraph(algae,algaeEdges,{exactVerification:false},algaeRuntime);
  const valid = target === 0.00058;
  assert.equal(solved.solveTrace.verification?.complete,valid);
  assert.equal(solved.solveTrace.status, valid ? 'determined' : 'underdetermined');
  assert.equal(solved.conflict,null);
  if (valid) {
    const use = solved.balance.find(item => item.materialId === 'Algae')?.externalInput;
    assert.ok(use != null && use > 0 && use <= 0.00006);
  } else {
    assert.equal(solved.balance.length,0);
    assert.equal(solved.solveTrace.processes[algaeDriver]?.actualScale,undefined);
  }
}
// An unrelated tiny deficit leaves both verified transport ranges and
// their common total intact, including after a cached solve.
const extraNodes = algae.map(n => ({...n,id:'extra-'+n.id}));
const extraEdges = algaeEdges.map(e => ({...e,id:'extra-'+e.id,source:'extra-'+e.source,target:'extra-'+e.target}));
const mixedRuntime = createSolveGraphRuntime();
for (const warm of [false,true]) {
  const mixed = solveGraph([...burger.nodes,...extraNodes],[...burger.edges,...extraEdges],{},mixedRuntime);
  assert.equal(mixed.solveTrace.verification?.complete,false);
  const local = flowDetails(mixed.solveTrace,mixed.poolPorts,mixed.edges,id => byId.get(id)?.kind,id => {
    const data = byId.get(id);
    return data?.kind === 'material' ? transportPoolKeyOf(data) : undefined;
  });
  assert.deepEqual(local.ranges,flows.ranges);
  assert.deepEqual(local.totals,flows.totals);
  assert.ok(!mixed.solveTrace.verifiedRangeNodeIds?.some(id => id.startsWith('extra-')));
  assert.equal(flowDetails({...mixed.solveTrace,verifiedRangeNodeIds:[]},mixed.poolPorts,
    mixed.edges,id => byId.get(id)?.kind).ranges.length,0);
  if (warm) assert.ok(mixed.incrementalSolve!.cacheHits > 0);
}
console.log('Diagnostic overview: partial results, multiple limits, integer steps, precision, ranges, localization and undo passed.');
