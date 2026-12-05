import { CANVAS_PERSIST_KEY } from './canvasStorageKey';
import { strict as assert } from 'node:assert';
import { CANVAS_FILE_FORMAT, CANVAS_FILE_VERSION, CANVAS_FILE_BUILDING_MODE_VERSION,
  CANVAS_PERSIST_VERSION, CANVAS_PERSIST_BUILDING_MODE_VERSION, decodeCanvasDocument } from './canvasDocument';
import { compileSystemGraph } from '../systems/systemGraph';

const storage = new Map<string, string>();
const localStorage = { getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value); },
  removeItem: (key: string) => { storage.delete(key); } };
(globalThis as { window?: unknown }).window = { localStorage };
(globalThis as { localStorage?: unknown }).localStorage = localStorage;
const { useStore, consumePersistenceHydrationError } = await import('../store');
const state = () => useStore.getState();
state().setAutoSolve(false);
state().resetCanvas();
const oxygen = state().addMaterialNode('Oxygen', { x: 400, y: 0 });
state().addSourceProcess(oxygen, 'b:Electrolyzer#0');
const id = state().nodes.find((node) => node.data.kind === 'process')!.id;
state().setExternalPort(oxygen, { mode: 'pin', value: 888 });
state().setProcessCount(id, 2);
state().calculateNow();
const near = (value: number | undefined, expected: number) => assert.ok(value != null && Math.abs(value - expected) < 1e-6);
near(state().solveTrace.processes[id]?.actualScale, 2);
near(state().balance.find((entry) => entry.nodeId === oxygen)?.externalOutput, 1776);
near(state().balance.find((entry) => entry.nodeId === oxygen)?.surplus, 888);
assert.equal(state().solveTrace.processes[id]?.capacity, undefined);
assert.ok(!('setBuildingMode' in state()));
const fixed = JSON.parse(state().exportCanvas());
assert.equal(fixed.version, CANVAS_FILE_VERSION);
assert.ok(!('mode' in fixed.nodes.find((node: {id:string}) => node.id === id).data));

state().setProcessCount(id, undefined);
state().calculateNow();
near(state().solveTrace.processes[id]?.actualScale, 1);
near(state().balance.find((entry) => entry.nodeId === oxygen)?.surplus, 0);
state().importCanvas(state().exportCanvas());
state().calculateNow();
near(state().solveTrace.processes[id]?.actualScale, 1);
const automatic = state().nodes.find((node) => node.id === id)?.data;
assert.equal(automatic?.kind === 'process' && automatic.pinned, false);

const legacy = structuredClone(fixed);
legacy.version = CANVAS_FILE_BUILDING_MODE_VERSION;
legacy.nodes.find((node: {id:string}) => node.id === id).data.mode = 'cap';
state().importCanvas(JSON.stringify(legacy));
assert.ok(state().notice?.includes('固定运行数量'));
state().calculateNow();
near(state().solveTrace.processes[id]?.actualScale, 2);
assert.equal(state().solveTrace.processes[id]?.capacity, undefined);
assert.throws(() => decodeCanvasDocument(JSON.stringify({...legacy,version:CANVAS_FILE_VERSION})));

// Legacy modes are stripped recursively without altering any original quantity.
const nested = {format:CANVAS_FILE_FORMAT,version:CANVAS_FILE_BUILDING_MODE_VERSION,nodes:[{
 id:'system',type:'system',position:{x:0,y:0},data:{kind:'system',name:'Nested',implementation:{
 nodes:[{id:'nested',type:'process',position:{x:0,y:0},data:{kind:'process',processId:'b:Electrolyzer#0',recipeIds:['b:Electrolyzer#0'],count:3,pinned:true,mode:'cap'}}],edges:[],ports:[]}}
}],edges:[],moduleLabels:{}};
state().importCanvas(JSON.stringify(nested));
const inner = compileSystemGraph(state().sourceGraph).nodes.find((node) => node.id === 'nested');
assert.equal(inner?.data.kind === 'process' && inner.data.count,3);
assert.ok(inner?.data.kind === 'process' && inner.data.mode === undefined);

// The cache uses its historical file mapping, and migrations are not repeated after save.
const cache = {version:CANVAS_PERSIST_BUILDING_MODE_VERSION,state:{nodes:legacy.nodes,edges:legacy.edges,moduleLabels:{},autoSolve:false}};
storage.set(CANVAS_PERSIST_KEY,JSON.stringify(cache));
await useStore.persist.rehydrate();
assert.equal(consumePersistenceHydrationError(),null);
assert.ok(state().notice?.includes('固定运行数量'));
state().calculateNow();
near(state().solveTrace.processes[id]?.actualScale,2);
assert.equal(JSON.parse(storage.get(CANVAS_PERSIST_KEY)!).version,CANVAS_PERSIST_VERSION);
assert.ok(!JSON.parse(state().exportCanvas()).nodes.some((node: {data:{mode?:string}})=>node.data.mode));
console.log('Fixed quantities, automatic quantities, old files, nested systems and browser cache migration passed.');
