// User quantities have one meaning. Intrinsic solver capacities remain available.
import { strict as assert } from 'node:assert';
import { useStore } from '../store';
import { storeToLinear } from '../calculation/integration/store-bridge';
import { solveIntMinMax } from '@engine-test/linsolve';
const st=()=>useStore.getState();
st().setAutoSolve(false);
st().resetCanvas();
const oxygen=st().addMaterialNode('Oxygen',{x:0,y:0});
st().addSourceProcess(oxygen,'b:Electrolyzer#0');
const id=st().nodes.find(n=>n.data.kind==='process')!.id;
st().setExternalPort(oxygen,{mode:'pin',value:888});
st().setProcessCount(id,2);
st().calculateNow();
assert.equal(st().solveTrace.processes[id].actualScale,2);
assert.equal(st().solveTrace.processes[id].capacity,undefined);
st().setProcessCount(id,undefined);
st().calculateNow();
assert.equal(st().solveTrace.processes[id].actualScale,1);
st().setProcessCount(id,1);
st().setExternalPort(oxygen,{mode:'pin',value:1776});
st().calculateNow();
assert.ok(st().conflict);
assert.ok(st().diagnostics.every(d=>d.remedies.every(r=>!r.action.kind.includes('cap'))));
for(const processId of ['g:OilWell','g:UnderwaterVent']){
 st().resetCanvas();
 const id=st().addProcessNode(processId,{x:0,y:0});
 let driver=storeToLinear(st().nodes,st().edges).graph.drivers.find(d=>d.id===id)!;
 assert.equal(driver.fixedCount,1);
 assert.equal(driver.capCount,undefined);
 st().setProcessCount(id,undefined);
 driver=storeToLinear(st().nodes,st().edges).graph.drivers.find(d=>d.id===id)!;
 assert.equal(driver.fixedCount,undefined);
 assert.equal(driver.capCount,undefined);
}
const capped=solveIntMinMax({drivers:[{id:'intrinsic',capCount:1,recipes:[{id:'r',rates:{P:1}}]}],boundaries:[{material:'P',minExport:2,exportOnly:true}]});
assert.equal(capped.status,'conflict','Physical model capacity remains a hard solver constraint');
console.log('Fixed quantity, automatic quantity, shortage diagnostics and intrinsic capacity passed.');
