// Heat 供需相抵、漏项和迭代容差必须在真实画布上保留相同的发布行为。
import { strict as assert } from 'node:assert';
import { useStore } from '../store';

const state = useStore.getState;
const trace = () => state().solveTrace;
const data = (id: string) => state().nodes.find(node => node.id === id)!.data;
const materialId = (id: string) => {
  const node = data(id);
  return node.kind === 'material' ? node.materialId : undefined;
};
const solve = () => state().calculateNow({ exactVerification: true });
const reset = () => {
  state().resetCanvas();
  state().setAutoSolve(false);
};

// 火成岩比热为 1，流量用 g/s，热量用 kDTU/s。旧温变端口只给入口温度，
// 暂无出口温度时它仍是待求边，但连一条可汇总的热学项也没有。
function rock(from: number, to: number | undefined, flow?: number) {
  const input = state().addMaterialNode('IgneousRock', { x: 0, y: 0 });
  const recipe = to == null ? 'custom:TemperatureChange#heat'
    : from > to ? 'custom:TemperatureCooling#heat' : 'custom:TemperatureHeating#heat';
  const process = state().addBareDriver(input, recipe, 'dest');
  if (!process) throw new Error('无法添加温变过程');
  state().setTemperatureChangeConfig(process, {
    materialId: 'IgneousRock', ...(to == null ? { heatSide: 'input', fromC: from } : {}),
  });
  const output = state().edges.find(e => e.source === process && materialId(e.target) === 'IgneousRock')!.target;
  const edge = state().edges.find(e => (e.target === process && materialId(e.source) === 'Heat')
    || (e.source === process && materialId(e.target) === 'Heat'))!;
  const heat = edge.source === process ? edge.target : edge.source;
  state().setMaterialTemperature(input, { mode: 'fixed', valueC: from });
  if (to != null) state().setMaterialTemperature(output, { mode: 'fixed', valueC: to });
  if (flow != null) {
    state().setExternalPort(input, { mode: 'pin', value: -flow });
    state().setExternalPort(output, { mode: 'pin', value: flow });
  }
  return { input, output, heat, edge: edge.id, process };
}

// 自定义驱动的热量与质量端口分别按 MDTU/周期、kg/周期填写。
type Port = [node: string, amount: number];
function driver(input?: Port, output?: Port) {
  const id = state().addTestDriverNode({ x: 500, y: 0 });
  const node = data(id);
  if (node.kind !== 'process' || !node.testDriver) throw new Error('无法添加自定义驱动');
  for (const port of node.testDriver.ports) {
    const target = port.direction === 'input' ? input : output;
    if (!target) state().removeTestDriverPort(id, port.id);
    else {
      state().setTestDriverPortMaterial(id, port.id, target[0]);
      state().setTestDriverPortAmount(id, port.id, target[1]);
    }
  }
  return id;
}

function scale(id: string, expected: number) {
  const result = trace().processes[id];
  assert.equal(result.determined, true);
  assert.ok(result.actualScale != null && Math.abs(result.actualScale - expected) < 1e-11,
    `${id} 运行量应为 ${expected}，实际为 ${result.actualScale}`);
}

function pending(subject: string, drivers: string[], edges: string[]) {
  assert.equal(trace().status, 'underdetermined');
  assert.equal(trace().verification?.complete, false);
  const diagnostics = state().diagnostics;
  assert.ok(diagnostics.some(d => d.code === 'thermal.feedback-pending' && d.blocking
    && d.subjects.some(s => s.nodeId === subject)));
  assert.ok(!diagnostics.some(d => d.code === 'thermal.equation-conflict'));
  for (const id of drivers) {
    assert.equal(trace().processes[id].determined, false);
    assert.equal(trace().processes[id].actualScale, undefined);
  }
  for (const id of edges) assert.equal(trace().edges[id], undefined);
  assert.ok(!state().balance.some(row => row.nodeId === subject));
}

reset();
const supply = rock(64, 32, 1000);
const demand = rock(32, 64, 1000);
state().mergeMaterialNodes(supply.heat, demand.heat);
state().setExternalPort(supply.heat, { mode: 'balance', dir: 'out' });
const consumer = driver([supply.heat, 60]);
const producer = driver(undefined, [supply.heat, 60]);
const heatNet = () => state().balance.find(row => row.nodeId === supply.heat)?.net;

// +32 和 -32 分别存在，净额恰好抵消。减小吸热后，仅按剩余 16 启动消费者。
solve();
assert.equal(trace().edges[supply.edge].value, 32);
assert.equal(trace().edges[demand.edge].value, 32);
assert.equal(heatNet(), 0);
scale(consumer, 0);
scale(producer, 0);
state().setMaterialTemperature(demand.output, { mode: 'fixed', valueC: 48 });
solve();
scale(consumer, 0.16);
scale(producer, 0);

// 同一账本出现漏项，先撤回上轮运行量。独立热账仍可算完。
// 补齐 32 的吸热量后净额反向，原先运行的消费者应当停下。
const other = rock(16, 0, 1000);
const independent = driver([other.heat, 60]);
const missing = rock(32, undefined, 1000);
state().mergeMaterialNodes(supply.heat, missing.heat);
solve();
assert.equal(state().edges.find(e => e.id === missing.edge)?.data?.thermalPending, true);
pending(supply.heat, [consumer, producer, missing.process], [supply.edge, demand.edge, missing.edge]);
scale(independent, 0.16);
state().setMaterialTemperature(missing.output, { mode: 'fixed', valueC: 64 });
solve();
assert.equal(state().conflict, null);
assert.equal(trace().verification?.complete, true);
assert.equal(heatNet(), 0);
scale(consumer, 0);
scale(producer, 0.16);
scale(independent, 0.16);

// 每 kg 岩石降温 1°C 放热 1 kDTU。消费者每运行一份，按 step / 4096 kg/s
// 补回入口。step=1 时，首轮热量由 999999/4096 增至 1000000/4096，
// 差值恰等于新值 × 1e-6，应接受首轮规模。略超容差才重算，持续变化则待求。
function feedbackLoop(step: number) {
  const cooling = rock(1, 0);
  const base = 999999 / 4096;
  const source = driver(undefined, [cooling.input, base * 600]);
  state().setProcessCount(source, 1);
  const recycle = driver([cooling.heat, base * 0.6], [cooling.input, step * 600 / 4096]);
  state().setExternalPort(cooling.output, { mode: 'balance', dir: 'out' });
  return { cooling, recycle };
}

for (const step of [1, 1.01, 50000]) {
  reset();
  const { cooling, recycle } = feedbackLoop(step);
  solve();
  assert.equal(state().conflict, null);
  if (step === 50000) {
    pending(cooling.heat, [recycle, cooling.process], [cooling.edge]);
  } else {
    assert.equal(trace().verification?.complete, true);
    scale(recycle, step === 1 ? 1 : 1 + step / 999999);
    if (step === 1) assert.equal(trace().edges[cooling.edge].value, 1000000 / 4096);
  }
}

// 20°C 的水以 1000 g/s 吸收 600 kDTU/s，反推后应改成蒸汽端口。
// 只有收到火成岩放热后，自定义驱动才开始供水。独立的反推若已先
// 用掉唯一一次重建机会，待重建的一组必须暂停，不能发布 163°C 的水。
function inverseWater(heatInput: number) {
  const input = state().addMaterialNode('Water', { x: 0, y: 0 });
  state().setMaterialTemperature(input, { mode: 'fixed', valueC: 20 });
  const process = state().addBareDriver(input, 'custom:TemperatureChange#heat', 'dest');
  assert.ok(process);
  state().setTemperatureChangeConfig(process, {
    materialId: 'Water', fromC: 20, toCMode: 'fromHeat', heatSide: 'input',
  });
  const outlet = state().edges.find(e => e.source === process && materialId(e.target) === 'Water')!;
  const heat = state().edges.find(e => e.target === process && materialId(e.source) === 'Heat')!.source;
  state().setMaterialTemperature(outlet.target, { mode: 'solve', heatSide: 'input' });
  state().setExternalPort(heat, { mode: 'pin', value: -heatInput });
  return { input, process, outlet, heat };
}

for (const exactVerification of [false, true]) for (const rebuilt of [false, true]) {
  reset();
  const first = rebuilt ? inverseWater(100) : undefined;
  if (first) {
    state().setExternalPort(first.input, { mode: 'pin', value: -1000 });
    state().setProcessCount(first.process, 1000);
  }
  const late = inverseWater(600);
  state().setMaterialSettlement(late.input, 'all');
  state().setExternalPort(late.outlet.target, { mode: 'balance', dir: 'out' });
  const hot = rock(64, 32, 1000);
  const water = driver([hot.heat, 19.2], [late.input, 600]);
  // 独立回路还需要第二轮反馈。已暂停的一组不能在这轮变成热量矛盾。
  const { recycle } = feedbackLoop(1.01);
  state().calculateNow({ exactVerification });
  assert.equal(state().conflict, null);
  assert.equal(state().solveIncomplete, null);
  assert.ok(!state().diagnostics.some(d => d.code === 'thermal.invalid-state'));
  scale(recycle, 1 + 1.01 / 999999);
  if (first) {
    scale(first.process, 1000);
    pending(late.process, [late.process, hot.process, water], [late.outlet.id, hot.edge]);
    const output = data(late.outlet.target);
    assert.ok(output.kind === 'material' && output.materialId === 'Water' && output.temperature?.valueC == null);
    assert.ok(!state().balance.some(row => row.nodeId === late.heat || row.nodeId === hot.heat));
    assert.equal(trace().nodeReasons?.[late.process], 'verification-incomplete');
  } else {
    assert.equal(trace().verification?.complete, true);
    scale(late.process, 1000);
    scale(water, 1);
    const steam = state().edges.find(e => e.source === late.process && materialId(e.target) === 'Steam');
    assert.ok(steam);
    const output = data(steam.target);
    assert.ok(output.kind === 'material' && Math.abs((output.temperature?.valueC ?? 0) - 163.575) < 0.01);
  }
}
console.log('Heat 净额、漏项隔离、反馈相对容差和端口重建上限回归通过');
