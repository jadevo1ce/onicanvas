// 剪刀拆分(splitEdge,对边操作)回归:npx tsx src/solver/split.check.ts
// 点一条边 → 把它的物质端从共享枢纽剪下来,单独成一个同名节点(一次一条):
//   节点 +1、该边的物质端改指新节点、其余边留在枢纽、不丢边、总吞吐守恒。
import { useStore } from '../store';
import { processById } from '../data/processes';
import { storeToLinear } from '../calculation/integration/store-bridge';

const st = () => useStore.getState();
let fails = 0;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const matIdOf = (id: string) => { const n = st().nodes.find((x) => x.id === id); return n?.data.kind === 'material' ? (n.data as { materialId: string }).materialId : undefined; };
const meatNodeIds = () => st().nodes.filter((n) => n.data.kind === 'material' && (n.data as { materialId: string }).materialId === 'Meat').map((n) => n.id);
const meatFlowSum = () => st().balance.filter((b) => b.materialId === 'Meat').reduce((s, b) => s + b.flow, 0);
const edgesTouching = (id: string) => st().edges.filter((e) => e.source === id || e.target === id);

// 精养哈奇(老死掉肉) + 孵化屠宰(驱动边产肉)→「肉」节点拿到 2 条入边(产肉来源不同)。
//  grouped 驱动边是一颗蛋→多产物的隐藏配方;剪这类边时只能拆产物端,不能拆源蛋。
const hatch = [...processById.values()].find((p) => p.kind === 'critter' && p.entityId === 'Hatch')!;
const pid = st().addProcessNode(hatch.id, { x: 0, y: 0 });
st().setCritterConfig(pid, { tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult' });
st().setProcessCount(pid, 6);
const eggEdge = st().edges.find((e) => e.source === pid && matIdOf(e.target) === 'HatchEgg')!;
st().addEggConversion(eggEdge.target, 'cull:HatchEgg');

const meatId = meatNodeIds()[0];
const eggIdsBefore = st().nodes.filter((n) => matIdOf(n.id) === 'HatchEgg').map((n) => n.id);
const before = { nodes: meatNodeIds().length, edges: edgesTouching(meatId).length, totalEdges: st().edges.length, flow: meatFlowSum() };
check('拆前「肉」是 1 个节点', before.nodes === 1);
check('拆前「肉」有 ≥2 条边', before.edges >= 2, `got ${before.edges}`);

// 剪「肉」枢纽上的 grouped 驱动边 → 多出 1 个肉节点,源蛋节点不被复制。
const oneEdge = edgesTouching(meatId).find((e) => e.target === meatId && !!(e.data as { driver?: { group?: string } })?.driver?.group)!;
st().splitEdge(oneEdge.id);
const after = meatNodeIds();
check('剪一条边后「肉」节点 +1(=2)', after.length === before.nodes + 1, `got ${after.length}`);
check('grouped 驱动边剪刀不复制源蛋', st().nodes.filter((n) => matIdOf(n.id) === 'HatchEgg').length === eggIdsBefore.length);
check('总边数不变(不丢不加)', st().edges.length === before.totalEdges, `${st().edges.length} vs ${before.totalEdges}`);
const newMeat = after.find((id) => id !== meatId)!;
check('新节点恰 1 条边', edgesTouching(newMeat).length === 1, `度=${edgesTouching(newMeat).length}`);
check('枢纽边数 −1', edgesTouching(meatId).length === before.edges - 1, `度=${edgesTouching(meatId).length}`);
check('总产肉吞吐守恒', Math.abs(meatFlowSum() - before.flow) < 1, `before=${Math.round(before.flow)} after=${Math.round(meatFlowSum())}`);

// 边界:剪「物质端已是单边」的边 → 无操作;剪不存在的边 → 无操作。
{
  const loneEdge = edgesTouching(newMeat)[0]; // 新肉节点只有这 1 条边 → 它的物质端是单边
  const nBefore = st().nodes.length;
  st().splitEdge(loneEdge.id);
  check('剪单边物质端的边 = 无操作', st().nodes.length === nBefore);
  st().splitEdge('e_does_not_exist');
  check('剪不存在的边 = 无操作', st().nodes.length === nBefore);
}

// 分组驱动边(一份输入→多个产物)按点击半区拆分：
// source/输入侧必须把整组边一起迁到新输入；target/输出侧仍只拆所点产物。
{
  useStore.setState({ nodes: [], edges: [], balance: [], conflict: null, historyPast: [], historyFuture: [] });
  const ranchId = st().addProcessNode(hatch.id, { x: 0, y: 0 });
  st().setCritterConfig(ranchId, { tame: true, fed: true, happiness: 8, foodIds: ['Dirt'], replenish: 'adult' });
  const sourceEggEdge = st().edges.find((edge) => edge.source === ranchId && matIdOf(edge.target) === 'HatchEgg')!;
  const originalEggId = sourceEggEdge.target;
  st().addEggConversion(originalEggId, 'cull:HatchEgg');
  const groupedBefore = st().edges.filter((edge) => (
    (edge.data as { driver?: { group?: string } } | undefined)?.driver?.group
    && edge.source === originalEggId
  ));
  const originalTargets = groupedBefore.map((edge) => edge.target).sort();
  check('输入半区回归场景含多条同组驱动边', groupedBefore.length >= 2, `got ${groupedBefore.length}`);
  st().splitEdge(groupedBefore[0].id, 'source');
  const groupedAfter = st().edges.filter((edge) => groupedBefore.some((beforeEdge) => beforeEdge.id === edge.id));
  const newInputIds = [...new Set(groupedAfter.map((edge) => edge.source))];
  check('剪输入后整组驱动边共享同一个新输入', newInputIds.length === 1 && newInputIds[0] !== originalEggId, JSON.stringify(newInputIds));
  check('剪输入不改变各产物输出端', JSON.stringify(groupedAfter.map((edge) => edge.target).sort()) === JSON.stringify(originalTargets));
  check('原蛋节点仍连接养殖驱动', st().edges.some((edge) => edge.source === ranchId && edge.target === originalEggId));
  check('剪输入后新增一个同名蛋节点', st().nodes.filter((node) => matIdOf(node.id) === 'HatchEgg').length === 2);
}

// ── 方向感知桥接:吃自产料的肉食(霸王鹦吃硬肉/掉硬肉)→ 剪开食物边后,食物/产物各算各的 ──
// 共节点(吃+产同一节点)会以净额余量展示;剪开食物边 → 食物入边落新节点(负系数)、掉肉/屠宰出边留枢纽(正系数)。
{
  useStore.setState({ nodes: [], edges: [], balance: [], conflict: null });
  const rid = st().addProcessNode('c:Raptor:DinosaurMeat', { x: 0, y: 0 });
  st().setCritterConfig(rid, { tame: true, fed: true, happiness: 10, replenish: 'adult', feeder: 'milk' });
  const eggE = st().edges.find((e) => e.source === rid && /Egg/i.test(matIdOf(e.target) || ''))!;
  st().addEggConversion(eggE.target, 'cull:RaptorEgg');
  st().setMaterialSurplusPolicy(eggE.target, 'all');
  st().setProcessCount(rid, 1);
  check('霸王鹦 吃硬肉+掉硬肉+屠宰 默认共一个节点', st().nodes.filter((n) => matIdOf(n.id) === 'DinosaurMeat').length === 1);
  check('共节点 → 同名物质以净额余量展示', !st().conflict && st().balance.some((b) => b.materialId === 'DinosaurMeat' && Math.abs(b.net) > 1e-6));
  // 剪掉「食物入边」(硬肉 → 霸王鹦)
  const foodEdge = st().edges.find((e) => e.target === rid && matIdOf(e.source) === 'DinosaurMeat')!;
  st().splitEdge(foodEdge.id);
  st().setProcessCount(rid, 1);
  check('剪开食物边后不再冲突', !st().conflict);
  const g = storeToLinear(st().nodes, st().edges, { autoSlackOpenEnds: true });
  const rates = g.graph.drivers.find((d) => d.id === rid)?.recipes[0]?.rates ?? {};
  const foodNode = st().nodes.find((n) => matIdOf(n.id) === 'DinosaurMeat' && st().edges.some((e) => e.source === n.id && e.target === rid))!;
  const deathNode = st().nodes.find((n) => matIdOf(n.id) === 'DinosaurMeat' && st().edges.some((e) => e.source === rid && e.target === n.id))!;
  check('食物入节点系数 < 0(被吃)', (rates[foodNode.id] ?? 0) < 0, `=${rates[foodNode.id]}`);
  check('掉肉出节点系数 > 0(被产)', (rates[deathNode.id] ?? 0) > 0, `=${rates[deathNode.id]}`);
  check('两端口落在不同节点(未被并)', foodNode.id !== deathNode.id);
}

// 折叠可视边不是真实流量边。剪开它时必须把被剪系统的边界身份一起迁移到
// 新物质节点；否则 solve 会按旧 boundaryNodeId 重建 fold 边，留下一个孤立物质。
{
  useStore.setState({ nodes: [], edges: [], balance: [], conflict: null, historyPast: [], historyFuture: [] });
  const heaterId = st().addProcessNode('b:LiquidHeater#heat', { x: 0, y: 0 });
  st().addRecipeToProcess(heaterId, 'b:LiquidHeater#heat');
  st().setProcessCount(heaterId, 1);
  const sourceHeatId = st().edges.find((edge) => edge.source === heaterId && matIdOf(edge.target) === 'Heat')?.target;
  const groupId = sourceHeatId
    ? st().addBuiltinSystemForMaterial('steam-turbine-aquatuner-power', sourceHeatId, 'dest')
    : undefined;
  const groupBefore = groupId ? st().nodes.find((node) => node.id === groupId && node.data.kind === 'group') : undefined;
  const boundaryBefore = groupBefore?.data.kind === 'group'
    ? groupBefore.data.subgraph.boundaryNodeIds.find((id) => matIdOf(id) === 'Heat')
    : undefined;
  const foldEdge = groupId && boundaryBefore
    ? st().edges.find((edge) => (
        !!(edge.data as { fold?: boolean } | undefined)?.fold
        && edge.source === boundaryBefore
        && edge.target === groupId
      ))
    : undefined;
  check('存在可用于 fold 剪切回归的热电系统输入', !!groupId && !!boundaryBefore && !!foldEdge);
  if (groupId && boundaryBefore && foldEdge) {
    st().setTool('cut');
    st().activateEdge({ edgeId: foldEdge.id, groupPath: [] });
    st().setTool('hand');
  }

  const groupAfter = groupId ? st().nodes.find((node) => node.id === groupId && node.data.kind === 'group') : undefined;
  const boundaryAfter = groupAfter?.data.kind === 'group'
    ? groupAfter.data.subgraph.boundaryNodeIds.find((id) => matIdOf(id) === 'Heat')
    : undefined;
  const externalHeatAfter = st().edges.find((edge) => edge.source === heaterId && matIdOf(edge.target) === 'Heat')?.target;
  const foldHeatAfter = st().edges.find((edge) => (
    !!(edge.data as { fold?: boolean } | undefined)?.fold && edge.target === groupId
  ))?.source;
  const heatNodeIds = st().nodes.filter((node) => matIdOf(node.id) === 'Heat').map((node) => node.id);
  check('剪开 fold 边后外部热源与系统输入分成两个 Heat',
    heatNodeIds.length === 2
      && !!externalHeatAfter
      && !!foldHeatAfter
      && externalHeatAfter !== foldHeatAfter);
  check('剪开 fold 边不留下无连接 Heat',
    heatNodeIds.every((id) => edgesTouching(id).length > 0),
    JSON.stringify(heatNodeIds.map((id) => ({ id, degree: edgesTouching(id).length }))));
  check('被剪系统的子图改用新 Heat 边界身份',
    !!boundaryAfter
      && boundaryAfter === foldHeatAfter
      && boundaryAfter !== boundaryBefore
      && groupAfter?.data.kind === 'group'
      && groupAfter.data.subgraph.nodes.some((node) => node.id === boundaryAfter)
      && groupAfter.data.subgraph.edges.some((edge) => edge.source === boundaryAfter || edge.target === boundaryAfter));
}

console.log(fails === 0 ? '\n剪刀拆分(对边) 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
