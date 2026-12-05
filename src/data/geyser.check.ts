// 间歇泉数据回归：npx tsx src/data/geyser.check.ts
// 反编译 GeyserConfigurator.GeyserType 校准。供给 = 整体典型均值 avgRate(含休眠);另存喷发期均值/峰值/范围。
//  公式(g/s)：activeAvg=peakRate×喷发占比;avgRate=activeAvg×年活跃占比。
import {
  geysers,
  geyserAverageActiveSecondsPerCycle,
  geyserAverageEruptionSecondsPerCycle,
  geyserEruptionFraction,
  geyserIterationFraction,
  geyserPorts,
  geyserYearActiveFraction,
} from './database';

let fails = 0;
const check = (name: string, cond: boolean, extra = '') => { if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${name}${extra ? ` ${extra}` : ''}`); };
const near = (a: number, b: number, tol = 0.6) => Math.abs(a - b) <= tol;
const byId = (id: string) => (geysers as any[]).find((g) => g.id === id);

// 结构：27 个标准 GeyserType + 热气裂缝/潮汐泉/储油石 3 个特殊自然设施、无重复 id、都有 element + 四个产率字段。
check('30 个间歇泉/自然设施(去重铌火山)', geysers.length === 30, `got ${geysers.length}`);
check('id 无重复', new Set((geysers as any[]).map((g) => g.id)).size === geysers.length);
check('都有 element/avgRate/activeAvg/peakRate', (geysers as any[]).every((g) => g.element && g.avgRate != null && g.activeAvg != null && g.peakRate != null));

// 已知 wiki 值(反编译验证)：天然气/二氧化碳/氯气=70-140 kg/周期 → 均值 105 g/s。
for (const id of ['methane', 'hot_co2', 'chlorine_gas']) {
  check(`${id} 整体均值≈105 g/s`, near(byId(id).avgRate, 105), `got ${byId(id).avgRate}`);
  check(`${id} 范围≈46.7~186.7`, near(byId(id).avgMin, 46.7) && near(byId(id).avgMax, 186.7), `${byId(id).avgMin}~${byId(id).avgMax}`);
  check(`${id} 喷发期≈175 峰值≈350`, near(byId(id).activeAvg, 175) && near(byId(id).peakRate, 350));
}
check('清水泉(hot_water) 均值≈3000 g/s', near(byId('hot_water').avgRate, 3000, 1), `got ${byId('hot_water').avgRate}`);
check('蒸汽喷泉(steam) 均值≈1500 g/s', near(byId('steam').avgRate, 1500, 1), `got ${byId('steam').avgRate}`);
check('小型火山 均值≈600 g/s, 峰值大(短喷发)', near(byId('small_volcano').avgRate, 600, 1) && byId('small_volcano').peakRate > 100000);
check('渗油裂缝(oil_drip) 喷发占比=1 → 峰值=喷发期', near(byId('oil_drip').peakRate, byId('oil_drip').activeAvg, 0.1));
check('渗油裂缝默认端口精确使用125.50g/s', near(geyserPorts(byId('oil_drip')).outputs[0]?.rate ?? 0, 125.5, 0.0001), `got ${geyserPorts(byId('oil_drip')).outputs[0]?.rate}`);
const fullyTunedOilDrip = geyserPorts(byId('oil_drip'), { tuners: 5 });
check('渗油裂缝调谐5次后401.9°C仍低于原油402.85°C触发线',
  fullyTunedOilDrip.meta.tunedTempC === 401.9
  && fullyTunedOilDrip.meta.phaseChanged === false
  && fullyTunedOilDrip.outputs.some((output) => output.materialId === 'CrudeOil')
  && !fullyTunedOilDrip.outputs.some((output) => output.materialId === 'Petroleum'),
  JSON.stringify(fullyTunedOilDrip));
check('热气裂缝:维护周期均值 天然气≈76.9g/s 硫≈769.2g/s 钻石≈76.9g/s, 电力不走物质端口', (() => {
  const ports = geyserPorts(byId('UnderwaterVent'));
  const out = (id: string) => ports.outputs.find((p) => p.materialId === id)?.rate ?? 0;
  const inn = (id: string) => ports.inputs.find((p) => p.materialId === id)?.rate ?? 0;
  return near(out('Methane'), 76.9, 0.1)
    && near(out('Sulfur'), 769.2, 0.1)
    && near(inn('Diamond'), 76.9, 0.1)
    && !ports.inputs.some((p) => p.materialId === 'Power');
})());
check('潮汐泉:喷发期300W × 90/120 = 平均225W, 无净液体端口', (() => {
  const ports = geyserPorts(byId('SmallReefGeyser'));
  return near(byId('SmallReefGeyser').peakRate, 300, 0.1)
    && near(geyserEruptionFraction(byId('SmallReefGeyser')), 0.75, 0.0001)
    && ports.outputs.length === 1
    && ports.outputs[0].materialId === 'Power'
    && near(ports.outputs[0].rate, 225, 0.1)
    && ports.inputs.length === 0;
})());
check('储油石:水1000g/s → 原油3333.333g/s+天然气33.333g/s, 电力不走物质端口', (() => {
  const ports = geyserPorts(byId('OilWell'));
  const out = (id: string) => ports.outputs.find((p) => p.materialId === id)?.rate ?? 0;
  const inn = (id: string) => ports.inputs.find((p) => p.materialId === id)?.rate ?? 0;
  return near(out('CrudeOil'), 3333.333, 0.1)
    && near(out('Methane'), 33.333, 0.1)
    && near(inn('Water'), 1000, 0.1)
    && !ports.inputs.some((p) => p.materialId === 'Power');
})());

// 关系自洽：avgRate = activeAvg × 年活跃占比；peakRate × 喷发占比中位 = activeAvg。
for (const g of geysers as any[]) {
  check(`${g.id} avgRate=activeAvg×年活跃%`, near(g.avgRate, g.activeAvg * geyserYearActiveFraction(g), 0.6), `${g.avgRate} vs ${g.activeAvg}×${g.activePct}%`);
  const iterMid = geyserIterationFraction(g);
  check(`${g.id} peakRate×喷发占比=activeAvg`, near(g.peakRate * iterMid, g.activeAvg, 1));
}
check('清水泉典型年活跃=60% → 平均每周期活跃360秒', near(geyserAverageActiveSecondsPerCycle(byId('hot_water')), 360, 0.01));
check('清水泉典型喷发=50%×年活跃60% → 平均每周期喷发180秒', near(geyserAverageEruptionSecondsPerCycle(byId('hot_water')), 180, 0.01));
check('清水泉实际产出占比=30%', near(geyserEruptionFraction(byId('hot_water')), 0.3, 0.0001));

// 产量配置：game+average 钳制在 [avgMin,avgMax]、落子即接通输出、改产量更新供给。
{
  const { useStore } = await import('../store');
  const st = () => useStore.getState();
  useStore.setState({ nodes: [], edges: [] });
  const id = st().addProcessNode('g:methane', { x: 0, y: 0 });
  const cnt = () => (st().nodes.find((x: any) => x.id === id)!.data as any).count;
  const flow = () => Math.round((st().balance.find((b: any) => b.materialId === 'Methane')?.flow ?? 0) * 10) / 10;
  check('落子默认 1 个(钉死)', cnt() === 1 && (st().nodes.find((x: any) => x.id === id)!.data as any).pinned === true, `count=${cnt()}`);
  st().setProcessCount(id, undefined); // 待求
  check('待求+无需求/无锚点 → 个数保持待求', cnt() == null, `count=${cnt()}`);
  st().setProcessCount(id, 1);
  check('落子默认 quick 拖条模式', (st().nodes.find((x: any) => x.id === id)!.data as any).geyser?.mode === 'quick');
  check('落子即接通输出=平均(105)', flow() === 105, `got ${flow()}`);
  const setAverageRate = (rate: number) => st().setGeyserConfig(id, {
    mode: 'game',
    gameRateMode: 'average',
    gameAverageRateGs: rate,
  });
  setAverageRate(999); check('超上限钳到 avgMax(186.7)', flow() === 186.7, `got ${flow()}`);
  setAverageRate(0); check('低于下限钳到 avgMin(46.7)', flow() === 46.7, `got ${flow()}`);
  setAverageRate(120); check('区间内取所设值(120)', flow() === 120, `got ${flow()}`);

  // 地质调谐(0-5,叠加):+20%/台、温度+Δ×N 越沸点换相变产物。
  // 调谐料只在实际喷发时消耗；清水泉典型 年活跃60%×喷发50% → 平均耗料=喷发时耗料×30%。
  useStore.setState({ nodes: [], edges: [] });
  const w = st().addProcessNode('g:hot_water', { x: 0, y: 0 });
  const net = (m: string) => Math.round((st().balance.find((b: any) => b.materialId === m)?.net ?? 0) * 10) / 10;
  check('调谐0:出水3000', net('Water') === 3000, `Water=${net('Water')}`);
  st().setGeyserTuners(w, 1);
  check('调谐1:水→蒸汽(相变)×1.2=3600', net('Water') === 0 && net('Steam') === 3600, `Water=${net('Water')} Steam=${net('Steam')}`);
  check('调谐1:平均耗漂白石 15kg/周期=25g/s（喷发时50kg/周期）', net('BleachStone') === -25, `got ${net('BleachStone')}`);
  st().setGeyserTuners(w, 5);
  check('调谐5:蒸汽×2=6000、平均漂白石=-125g/s', net('Steam') === 6000 && net('BleachStone') === -125, `Steam=${net('Steam')} Bleach=${net('BleachStone')}`);
  st().setGeyserTuners(w, 9);
  check('调谐超5 → 钳到5(蒸汽仍6000)', net('Steam') === 6000, `Steam=${net('Steam')}`);
  st().setGeyserTuners(w, 0);
  check('调谐0:回到出水3000(相变还原)', net('Water') === 3000 && net('Steam') === 0, `Water=${net('Water')} Steam=${net('Steam')}`);

  // 游戏分析面板直填：峰值喷量 × 喷发占比 × 年活跃占比 = 平均产量；调谐按同一实际喷发占比摊薄。
  useStore.setState({ nodes: [], edges: [] });
  const s = st().addProcessNode('g:steam', { x: 0, y: 0 });
  st().setGeyserConfig(s, {
    mode: 'game',
    gameRateMode: 'peak',
    gamePeakRateGs: 3697.2,
    eruptionPeriodSec: 437,
    eruptionDurationSec: 315,
    activePeriodCycles: 139.6,
    activeDurationCycles: 84.4,
    tuners: 1,
  });
  const steamPorts = geyserPorts(byId('steam'), (st().nodes.find((x: any) => x.id === s)!.data as any).geyser);
  const steamOut = Math.round((st().balance.find((b: any) => b.materialId === 'Steam')?.net ?? 0) * 10) / 10;
  const bleach = Math.round((st().balance.find((b: any) => b.materialId === 'BleachStone')?.net ?? 0) * 10) / 10;
  const screenshotFraction = (315 / 437) * (84.4 / 139.6);
  check('游戏数据模式:截图参数平均产出=峰值×喷发占比×年活跃占比, 调谐后×1.2', near(steamOut, 3697.2 * screenshotFraction * 1.2, 0.3), `Steam=${steamOut}`);
  check('游戏数据模式:调谐耗材按 315/437×84.4/139.6 摊薄≈36.4g/s', near(bleach, -36.4, 0.2), `Bleach=${bleach}`);
  check('游戏数据模式:meta 保留真实喷发占比', near(steamPorts.meta.eruptionFraction, screenshotFraction, 0.0001), `got ${steamPorts.meta.eruptionFraction}`);
}

console.log(fails === 0 ? '\n间歇泉数据 全部通过 ✅' : `\n${fails} 项失败 ❌`);
process.exit(fails === 0 ? 0 : 1);
