import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { useStore, solveGraph, type SolveGraphResult } from '../store';
import { setUnitPreferences } from '../units/preferences';
import { supplyTrialCount, testSupplyTrial, type TrialResult } from '../diagnostics/supplyTrial';
import { initializeI18n, i18n } from '../i18n';
import { countGap } from '@engine-test/diagnostics/countGap';
import type { Graph } from '@engine-test/linsolve';
import { editableBound } from '../diagnostics/flowAmounts';
import { flowSourceRational } from '../data/flowSource';

const get = useStore.getState;
const solve: Parameters<typeof testSupplyTrial>[3] = async (...args) => solveGraph(...args);
const view = () => JSON.parse(get().exportCanvas());
const pin = (id:string) => {
  const data = get().nodes.find(n => n.id === id)?.data;
  if (data?.kind !== 'material' || data.externalPort?.mode !== 'pin') throw new Error('Expected a pin at '+id);
  return data.externalPort;
};
function load(name:string,auto = true) {
  get().resetCanvas();
  get().setAutoSolve(auto);
  get().importCanvas(readFileSync(new URL('./fixtures/diagnosis-'+name+'.canvas.json',import.meta.url),'utf8'));
  if (!auto) get().calculateNow();
  return get().diagnostics.filter(d => d.blocking);
}
function valid(value:TrialResult | undefined,status:TrialResult['status']='ok'): asserts value is TrialResult {
  if (!value) throw new Error('Missing preview result');
  assert.equal(value.status,status);
  assert.ok(Object.isFrozen(value) && Object.isFrozen(value.changes) && value.changes.every(Object.isFrozen));
}
await initializeI18n();
for (const locale of ['zh-CN','en']) {
  await i18n.changeLanguage(locale);
  for (const time of ['cycle','s'] as const) for (const choice of [0,1]) {
    setUnitPreferences({time});
    const [issue] = load('water');
    const original = view(), count = get().historyPast.length;
    const src = get(), demand = structuredClone(pin('water'));
    assert.equal(supplyTrialCount(src.nodes,issue,src.solveTrace.conflictRegions![0]),2);
    if (locale === 'zh-CN' && time === 'cycle' && choice === 0) {
      // A Worker clones the complete response together. A detached proposal
      // with the same displayed numbers is not evidence for this region.
      const region = structuredClone(src.solveTrace.conflictRegions![0]);
      const plans = region.supplyPlans!;
      assert.ok(plans?.length);
      const count = () => supplyTrialCount(src.nodes,issue,region);
      assert.equal(count(),2);
      region.supplyPlans = structuredClone(plans);
      assert.equal(count(),0);
      region.supplyPlans = plans.map(p => ({...p,issueId:'unrelated'}));
      assert.equal(count(),0);
      region.supplyPlans = plans.map(p => ({...p,eligible:p.eligible.slice(1)}));
      assert.equal(count(),0);
      delete region.supplyPlans;
      assert.equal(count(),0);
      const missing = {...src,solveTrace:{...src.solveTrace,conflictRegions:[region]}};
      assert.equal(await testSupplyTrial(missing,issue,0,async () => {
        throw new Error('An unverified edit reached the solve loop');
      }),undefined);
      // A stale reply that proposes the same caps cannot trigger another solve.
      let repeated = 0;
      const stale = await testSupplyTrial(src,issue,0,async () => {
        repeated++;
        return src;
      });
      valid(stale,'incomplete');
      assert.equal(repeated,1);
      assert.equal(get().applySupplyTrial(stale),false);
    }
    let calls = 0;
    const trial = await testSupplyTrial(src,issue,choice,async (...args) => {
      calls++;
      return solve(...args);
    });
    valid(trial);
    assert.equal(trial.remaining,0);
    assert.equal(calls,1);
    assert.deepEqual(trial.changes.map(c => c.id).sort(),['polluted-water',choice ? 'regolith' : 'sand'].sort());
    assert.deepEqual(view(),original);
    assert.equal(get().historyPast.length,count);
    assert.equal(get().applySupplyTrial(structuredClone(trial)),false);
    assert.equal(get().applySupplyTrial(trial),true);
    assert.equal(get().applySupplyTrial(trial),false);
    assert.equal(get().historyPast.length,count+1);
    assert.deepEqual(pin('water'),demand);
    assert.ok(pin('polluted-water').value <= -1250);
    assert.ok(pin(choice ? 'regolith' : 'sand').value <= (choice ? -150 : -210));
    assert.equal(pin(choice ? 'sand' : 'regolith').value,choice ? -100 : -40);
    assert.equal(get().solveTrace.verification?.complete,true);
    assert.equal(get().balance.find(b => b.nodeId === 'water')?.externalOutput,1250);
    const applied = view();
    assert.notDeepEqual(applied,original);
    get().undo();
    assert.deepEqual(view(),original);
    get().redo();
    assert.deepEqual(view(),applied);
  }
}
await i18n.changeLanguage('zh-CN');
setUnitPreferences({time:'cycle'});

// The first cut can hide another cap. Check each candidate once and
// keep the earlier change when adding the second supply.
{
  const [issue] = load('three-sieves');
  const calls: SolveGraphResult[] = [];
  const trial = await testSupplyTrial(get(),issue,0,async (...args) => {
    const result = await solve(...args);
    calls.push(result);
    return result;
  });
  valid(trial);
  assert.deepEqual(calls.map(x => !!x.conflict),[true,false]);
  assert.equal(calls[1].solveTrace.verification?.complete,true);
  assert.deepEqual(trial.changes.map(r => r.id).sort(),['polluted-water-3','sand-3']);
  assert.ok(trial.changes.every(c => c.name.includes('#3')));
  assert.ok(get().applySupplyTrial(trial));
  assert.equal(pin('sand-3').value,-160);
  assert.equal(pin('polluted-water-3').value,-800);
  assert.equal(get().balance.find(b => b.nodeId === 'water')?.externalOutput,1800);
}
{
  const [first,integer] = load('mixed');
  // A new blocker cannot replace an unrelated one with the same count.
  // Duplicate IDs cannot establish which problems remain.
  const extra = {...first,id:first.id + '-another'};
  for (const [blockers,status] of [
    [[extra],'blocked'], [[first,extra],'blocked'], [[first,{...first}],'incomplete'],
  ] as const) {
    const trial = await testSupplyTrial(get(),integer,0,async (...args) => ({
      ...await solve(...args),diagnostics:[...blockers],
    }));
    valid(trial,status);
    assert.equal(get().applySupplyTrial(trial),false);
  }
  // An unrelated problem can disappear while a different one remains.
  const src = {...get(),diagnostics:[...get().diagnostics,extra]};
  const fewer = await testSupplyTrial(src,integer,0,solve);
  valid(fewer,'other');
  assert.equal(fewer.remaining,1);
  // The legacy row needs slightly more than 40 kg/cycle. A fresh pin
  // restores the source recipe, which consumes exactly 20 kg per plant.
  const gap = integer.evidence.find(e => e.kind === 'integer-gap');
  assert.ok(gap);
  assert.equal(editableBound('Sulfur',gap.requiredSupply,gap.exact.requiredSupply,'supply')?.input,'40.00001');
  assert.deepEqual(gap.editedSupply,{numerator:'200',denominator:'3'});
  const trial = await testSupplyTrial(get(),integer,0,solve);
  valid(trial,'other');
  assert.equal(trial.changes[0].after,'40 kg/周期');
  assert.equal(trial.remaining,1);
  assert.ok(get().applySupplyTrial(trial));
  assert.deepEqual(get().diagnostics.filter(d => d.blocking).map(d => d.id),[first.id]);
  assert.ok(get().balance.find(b => b.nodeId === 'palm-palmwood')!.externalOutput! >= 150);
  assert.equal(pin('palm-palmwood').value,150);
  const sulfur = pin('palm-sulfur');
  assert.deepEqual(flowSourceRational('Sulfur',sulfur.value,sulfur.source),{numerator:'-200',denominator:'3'});
}
{
  const [issue] = load('hydrogen');
  const before = view();
  const result = await testSupplyTrial(get(),issue,0,solve);
  valid(result,'blocked');
  assert.equal(get().applySupplyTrial(result),false);
  assert.deepEqual(view(),before);
}
{
  const [issue] = load('water',false);
  const original = view();
  const trial = await testSupplyTrial(get(),issue,0,solve);
  valid(trial);
  assert.ok(get().applySupplyTrial(trial));
  assert.ok(!get().autoSolve && get().solveDirty);
  get().calculateNow();
  assert.equal(get().conflict,null);
  get().undo();
  assert.deepEqual(view(),original);
}
{
  const [issue] = load('water');
  const original = view();
  assert.equal(await testSupplyTrial(get(),issue,2,solve),undefined);
  const controller = new AbortController();
  const cancelled = await testSupplyTrial(get(),issue,0,async (...args) => {
    controller.abort();
    return solve(...args);
  },controller.signal);
  assert.equal(cancelled,undefined);
  const issued = new AbortController();
  const closed = await testSupplyTrial(get(),issue,0,solve,issued.signal);
  valid(closed);
  issued.abort();
  assert.equal(get().applySupplyTrial(closed),false);
  for (const bad of ['unverified','no-receipt','budget','delivered','limit','missing']) {
    const result = await testSupplyTrial(get(),issue,0,async (...args) => {
      const r = await solve(...args);
      if (bad === 'unverified') r.solveTrace.verification = {complete:false,issues:[]};
      if (bad === 'no-receipt') delete r.solveTrace.verification;
      if (bad === 'budget') r.solveIncomplete = {reason:'integer-node-budget',exploredNodes:0,nodeBudget:0};
      if (bad === 'delivered') r.balance.find(b => b.nodeId === 'water')!.externalOutput = 1249;
      if (bad === 'limit') r.balance.find(b => b.nodeId === 'sand')!.externalInput = 211;
      if (bad === 'missing') r.balance = [];
      return r;
    });
    valid(result,'incomplete');
    assert.equal(get().applySupplyTrial(result),false);
  }
  assert.deepEqual(view(),original);
  const expired = await testSupplyTrial(get(),issue,0,solve);
  valid(expired);
  setUnitPreferences({time:'s'});
  assert.equal(get().applySupplyTrial(expired),false);
  setUnitPreferences({time:'cycle'});
  const replaced = await testSupplyTrial(get(),issue,0,solve);
  valid(replaced);
  load('water');
  assert.equal(get().applySupplyTrial(replaced),false);
  assert.deepEqual(view(),original);
}
// A binary projection alone cannot certify a rounded-down recommendation.
{
  const options = { canvasMaterialIds:new Set(['S','D']), canvasProcessIds:new Set(['P']) };
  const recipe = { id:'q', rates:{S:-100/3,D:350/3}, exactRates:{S:{numerator:'-100',denominator:'3'}} };
  const graph: Graph = {
    drivers:[{id:'P',discrete:true,recipes:[recipe]}],
    boundaries:[{material:'S',maxImport:50},{material:'D',minExport:150}],
  };
  function proposed(input: Graph) {
    const gap = countGap(input,options);
    assert.ok(gap);
    return editableBound('Sulfur',gap.requiredSupply,gap.exact.requiredSupply,'supply',gap.editedSupply)?.input;
  }
  assert.equal(proposed(graph),'40');
  const unknown = structuredClone(graph);
  delete unknown.drivers[0].recipes[0].exactRates;
  assert.equal(proposed(unknown),'40.00001');
  const alternative = structuredClone(graph);
  alternative.drivers[0].recipes.push({...recipe,id:'other'});
  assert.equal(proposed(alternative),'40.00001');
  const shared = structuredClone(graph);
  shared.drivers.push({id:'aux',recipes:[{id:'other',rates:{S:-0.25}}]});
  assert.equal(proposed(shared),'40.00001');
  const larger = structuredClone(graph);
  larger.drivers[0].recipes[0].exactRates = {S:{numerator:'-100000000000000001',denominator:'3000000000000000'}};
  assert.equal(proposed(larger),'40.00001');
}
console.log('Supply trial passed. Copies, alternative plans, new constraints, cancellation, stale results and one-step undo checked.');
