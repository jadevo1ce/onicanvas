// Transport is authored endpoint configuration: unrelated port maintenance may not erase it.
import { useStore } from '../store';
import { processById } from '../data/processes';
import { compileSystemGraph } from '../systems/systemGraph';
import { transportPoolKeyOf } from '../transportGraph';
import type { MaterialNodeData } from '../types';

const st = () => useStore.getState();
const flat = () => compileSystemGraph(st().sourceGraph);
const material = (id: string): MaterialNodeData | undefined => {
  const node = flat().nodes.find((candidate) => candidate.id === id);
  return node?.data.kind === 'material' ? node.data : undefined;
};
const portEdge = (processId: string, materialId: string, direction: 'in' | 'out') => flat().edges.find((edge) => (
  direction === 'in'
    ? edge.target === processId && material(edge.source)?.materialId === materialId
    : edge.source === processId && material(edge.target)?.materialId === materialId
));
const keepsTransport = (id: string, channel: string) => (
  material(id)?.transport?.channel === channel && material(id)?.externalPort === undefined
);
const sharesTransport = (left: string, right: string) => {
  const a = material(left), b = material(right);
  return !!a && !!b && transportPoolKeyOf(a) != null && transportPoolKeyOf(a) === transportPoolKeyOf(b);
};
let failures = 0;
const check = (name: string, passed: boolean) => {
  if (!passed) failures += 1;
  console.log(`${passed ? '✅' : '❌'} ${name}`);
};
st().setAutoSolve(false);

for (const action of ['remove', 'rebind'] as const) {
  st().resetCanvas();
  const processId = st().addTestDriverNode({ x: 0, y: 0 });
  const portId = st().addTestDriverPort(processId, 'input')!;
  const materialId = flat().edges.find((edge) => (edge.data?.testPort as { id?: string })?.id === portId)!.source;
  st().setMaterialTransport(materialId, { channel: 'test-route', role: 'withdraw' });
  if (action === 'remove') st().removeTestDriverPort(processId, portId);
  else st().setTestDriverPortMaterial(processId, portId, st().addMaterialNode('Water', { x: 300, y: 0 }));
  check(`${action === 'remove' ? '移除' : '改接'}测试端口保留已配置运输的自动物质`, keepsTransport(materialId, 'test-route'));
  check(`${action === 'remove' ? '移除' : '改接'}测试端口不会保留失效实边`,
    !flat().edges.some((edge) => edge.source === materialId || edge.target === materialId));
}

st().resetCanvas();
const plainDriver = st().addTestDriverNode({ x: 0, y: 0 });
const plainPort = st().addTestDriverPort(plainDriver, 'input')!;
const plainMaterial = flat().edges.find((edge) => (edge.data?.testPort as { id?: string })?.id === plainPort)!.source;
st().removeTestDriverPort(plainDriver, plainPort);
check('无运输或外部配置的自动测试物质仍按原规则清理', material(plainMaterial) === undefined);

st().resetCanvas();
const hatchProcess = [...processById.values()].find((process) => process.kind === 'critter' && process.entityId === 'Hatch')!;
const hatch = st().addProcessNode(hatchProcess.id, { x: 0, y: 0 });
const critterConfig = { tame: true, fed: true, happiness: 8, replenish: 'adult' as const };
st().setCritterConfig(hatch, { ...critterConfig, foodIds: ['Dirt'] });
const dirt = portEdge(hatch, 'Dirt', 'in')!.source;
const remoteDirt = st().addMaterialNode('Dirt', { x: 800, y: 0 });
st().setMaterialTransport(dirt, { channel: 'food', role: 'withdraw' });
st().setMaterialTransport(remoteDirt, { channel: 'food', role: 'deposit' });
st().setCritterConfig(hatch, { ...critterConfig, foodIds: ['Sand'] });
check('换食物保留旧运输视图及其远端关联，不创建外部开口',
  keepsTransport(dirt, 'food') && keepsTransport(remoteDirt, 'food') && sharesTransport(dirt, remoteDirt));
check('换食物仍正确移除旧消费边并创建新消费边',
  portEdge(hatch, 'Dirt', 'in') == null && portEdge(hatch, 'Sand', 'in') != null);
st().deleteCanvasElements([hatch], []);
check('删除过程不会顺带删除已配置运输的物质视图',
  !flat().nodes.some((node) => node.id === hatch) && keepsTransport(dirt, 'food') && sharesTransport(dirt, remoteDirt));

for (const folded of [false, true]) {
  st().resetCanvas();
  const generator = st().addProcessNode('b:HydrogenGenerator#0', { x: 0, y: 0 });
  st().setGeneratorTuneConfig(generator, { enabled: true });
  const chip = portEdge(generator, 'PowerStationTools', 'in')!.source;
  st().setMaterialTransport(chip, { channel: 'maintenance', role: 'deposit' });
  if (folded) {
    useStore.setState({ nodes: st().nodes.map((node) => ({ ...node, selected: true })) });
    st().foldSelection('调校维护');
  }
  st().setGeneratorTuneConfig(generator, { enabled: false });
  check(`${folded ? '系统内部' : '主图'}关闭调校保留运输芯片视图，不自动设断点`, keepsTransport(chip, 'maintenance'));
  check(`${folded ? '系统内部' : '主图'}关闭调校移除维护边但不复制物质实体`,
    portEdge(generator, 'PowerStationTools', 'in') == null && flat().nodes.filter((node) => node.id === chip).length === 1);
}

st().resetCanvas();
const chip = st().addMaterialNode('PowerStationTools', { x: 0, y: 0 });
st().setItemMaterial(chip, 'Aluminum');
const melting = st().addBareDriver(chip, 't:PowerStationTools>MoltenAluminum', 'dest')!;
st().addRecipeToProcess(melting, 't:PowerStationTools>MoltenAluminum');
st().setTransitionConfig(melting, { heatMode: 'normal' });
const molten = portEdge(melting, 'MoltenAluminum', 'out')!.target;
const meltHeat = portEdge(melting, 'Heat', 'in')!.source;
st().setMaterialTransport(molten, { channel: 'molten', role: 'deposit' });
st().setMaterialTransport(meltHeat, { channel: 'heat', role: 'deposit' });
st().setItemMaterial(chip, null);
check('清除主要材料后移除失效相变过程及实边',
  !flat().nodes.some((node) => node.id === melting)
  && !flat().edges.some((edge) => edge.source === melting || edge.target === melting));
check('移除失效过程仍保留其物质和热量运输视图',
  keepsTransport(molten, 'molten') && keepsTransport(meltHeat, 'heat'));

// Exercise the real phase/turbine maintenance path, including its ordinary
// external-Heat control: preserving a view must not make it an external anchor.
for (const mode of ['ordinary', 'protected-view', 'transport-target'] as const) {
  st().resetCanvas();
  const water = st().addMaterialNode('Water', { x: 0, y: 0 });
  const phase = st().addBareDriver(water, 't:Water>Steam', 'dest')!;
  st().addRecipeToProcess(phase, 't:Water>Steam');
  st().setTransitionConfig(phase, { heatMode: 'normal', fromC: 95, phaseC: 150 });
  const steam = portEdge(phase, 'Steam', 'out')!.target;
  const turbine = st().addBareDriver(steam, 'b:SteamTurbine2#thermal', 'dest')!;
  st().setSteamTurbineConfig(turbine, { steamTempC: 150 });
  const phaseHeat = portEdge(phase, 'Heat', 'in')!.source;
  let waste = portEdge(turbine, 'Heat', 'out')!.target;
  if (waste === phaseHeat) {
    st().splitEdge(portEdge(turbine, 'Heat', 'out')!.id);
    waste = portEdge(turbine, 'Heat', 'out')!.target;
  }
  if (mode === 'transport-target') st().setMaterialTransport(waste, { channel: 'turbine-heat', role: 'deposit' });
  else st().setExternalPort(waste, { mode: 'balance', dir: 'out' });
  if (mode === 'protected-view') st().setMaterialTransport(phaseHeat, { channel: 'phase-heat', role: 'deposit' });
  st().setSteamTurbineConfig(turbine, { openInlets: 4 });
  if (mode === 'ordinary') {
    check('普通相变热端仍按已有规则接回真正外部热口',
      portEdge(phase, 'Heat', 'in')?.source === waste && material(phaseHeat) === undefined);
  } else if (mode === 'protected-view') {
    check('涡轮端口重建不改接已配置运输的相变热端',
      portEdge(phase, 'Heat', 'in')?.source === phaseHeat && keepsTransport(phaseHeat, 'phase-heat'));
    check('保留相变运输热端不影响另一节点原有显式断点', material(waste)?.externalPort?.mode === 'balance');
    st().deleteCanvasElements([phaseHeat], []);
    check('用户显式删除运输视图仍可执行，不被生命周期保护拦截', material(phaseHeat) === undefined);
  } else {
    check('只有运输标记的热节点不能成为自动重接的外部热源',
      portEdge(phase, 'Heat', 'in')?.source === phaseHeat && keepsTransport(waste, 'turbine-heat'));
  }
}

console.log(failures === 0 ? '\n运输节点生命周期全部通过 ✅' : `\n${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
