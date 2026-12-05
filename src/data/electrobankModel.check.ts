import {
  ATOMIC_ELECTROBANK_FALLOUT_KG_PER_EVENT,
  ATOMIC_ELECTROBANK_LIFETIME_CYCLES,
  ATOMIC_ELECTROBANK_LIFETIME_SECONDS,
  ATOMIC_ELECTROBANK_RADIATION_RADS_PER_CYCLE,
  ATOMIC_ELECTROBANK_SELF_CHARGE_W,
  ATOMIC_ELECTROBANK_SIMPLIFIED_HEAT_KDTU_PER_EVENT,
  ELECTROBANK_CAPACITY_J,
  ELECTROBANK_CHARGE_RATE_W,
  ELECTROBANK_CHARGER_ACTIVE_POWER_W,
  ELECTROBANK_DISCHARGER_PROCESS_SPECS,
  ELECTROBANK_EXPLOSION_HEAT_KDTU_PER_EVENT,
  ELECTROBANK_EXPLOSION_PROCESS_SPECS,
  ELECTROBANK_PROCESS_SPECS,
  URANIUM_ELECTROBANK_RADIATION_RADS_PER_CYCLE,
  electrobankProcessOutputs,
} from './electrobankModel';
import { buildingCards, consumerCards, materials, producerCards, recipes } from './database';
import {
  driverTransformOutputs,
  driverTransformsConsuming,
  driverTransformsProducing,
  processById,
  processesConsuming,
  processesProducing,
} from './processes';
import { processAnnotations } from '../annotations/processAnnotations';
import type { ProcessNodeData } from '../types';

let failures = 0;
const check = (label: string, ok: boolean, detail = '') => {
  console.log(`${ok ? '✅' : '❌'} ${label}${ok || !detail ? '' : `：${detail}`}`);
  if (!ok) failures++;
};
const near = (actual: number | undefined, expected: number, tolerance = 1e-9) => (
  actual != null && Math.abs(actual - expected) <= tolerance
);

const charger = ELECTROBANK_PROCESS_SPECS.find((spec) => spec.entityId === 'ElectrobankCharger');
const small = ELECTROBANK_DISCHARGER_PROCESS_SPECS.filter((spec) => spec.entityId === 'SmallElectrobankDischarger');
const large = ELECTROBANK_DISCHARGER_PROCESS_SPECS.filter((spec) => spec.entityId === 'LargeElectrobankDischarger');
const smallReusable = small.find((spec) => spec.batteryKind === 'reusable');
const largeReusable = large.find((spec) => spec.batteryKind === 'reusable');

check('反编译容量与充电功率保持 120kJ / 400W / 建筑耗电480W',
  ELECTROBANK_CAPACITY_J === 120_000
  && ELECTROBANK_CHARGE_RATE_W === 400
  && ELECTROBANK_CHARGER_ACTIVE_POWER_W === 480);
check('充电机满载每周期把2个空电源变为2个复用电源',
  charger?.itemsPerCycle === 2
  && near(charger.inputRateGs, 20000 * 2 / 600)
  && near(charger && electrobankProcessOutputs(charger)[0]?.rate, 20000 * 2 / 600));
check('袖珍放电器满载60W并以0.3个/周期返空',
  smallReusable?.powerGeneratedW === 60
  && smallReusable.itemsPerCycle === 0.3
  && near(smallReusable.inputRateGs, 10)
  && near(smallReusable.outputs[0]?.rate, 10));
check('大型放电器满载480W并以2.4个/周期返空',
  largeReusable?.powerGeneratedW === 480
  && largeReusable.itemsPerCycle === 2.4
  && near(largeReusable.inputRateGs, 80)
  && near(largeReusable.outputs[0]?.rate, 80));

check('两种放电器各登记复用、金属、铀矿、原子能四个配方',
  small.length === 4 && large.length === 4
  && [small, large].every((specs) => specs.map((spec) => spec.batteryKind).join(',') === 'reusable,metal,uranium,atomic'));
for (const specs of [small, large]) {
  const expectedItems = specs[0]?.entityId === 'SmallElectrobankDischarger' ? 0.3 : 2.4;
  check(`${specs[0]?.entityId} 三种普通电池均按120kJ耗尽`, specs
    .filter((spec) => spec.batteryKind !== 'atomic')
    .every((spec) => near(spec.itemsPerCycle, expectedItems)));
  check(`${specs[0]?.entityId} 金属与铀矿电池耗尽后消失`, specs
    .filter((spec) => spec.batteryKind === 'metal' || spec.batteryKind === 'uranium')
    .every((spec) => spec.outputs.length === 0));
  check(`${specs[0]?.entityId} 铀矿放电辐射为60 rads/周期`,
    specs.find((spec) => spec.batteryKind === 'uranium')?.radiationRadsPerCycle
      === URANIUM_ELECTROBANK_RADIATION_RADS_PER_CYCLE);
}

for (const atomic of ELECTROBANK_DISCHARGER_PROCESS_SPECS.filter((spec) => spec.batteryKind === 'atomic')) {
  check(`${atomic.name}以1/150个/周期计提到期更换`,
    near(atomic.itemsPerCycle, 1 / ATOMIC_ELECTROBANK_LIFETIME_CYCLES)
    && atomic.atomic?.lifetimeSeconds === ATOMIC_ELECTROBANK_LIFETIME_SECONDS
    && atomic.powerGeneratedW === ATOMIC_ELECTROBANK_SELF_CHARGE_W);
  check(`${atomic.name}到期摊销120kDTU与20kg核尘埃`,
    near(atomic.outputs.find((output) => output.materialId === 'Heat')?.rate,
      ATOMIC_ELECTROBANK_SIMPLIFIED_HEAT_KDTU_PER_EVENT / ATOMIC_ELECTROBANK_LIFETIME_CYCLES / 600)
    && near(atomic.outputs.find((output) => output.materialId === 'Fallout')?.rate,
      ATOMIC_ELECTROBANK_FALLOUT_KG_PER_EVENT * 1000 / ATOMIC_ELECTROBANK_LIFETIME_CYCLES / 600)
    && atomic.atomic?.destroysDischargerAtExpiry === true
    && atomic.radiationRadsPerCycle === ATOMIC_ELECTROBANK_RADIATION_RADS_PER_CYCLE);
}
const largeAtomic = large.find((spec) => spec.batteryKind === 'atomic');
check('大型原子能放电器保留480W突发、420W净放电、约285.714秒与60W稳态',
  largeAtomic?.nameplatePowerGeneratedW === 480
  && largeAtomic.powerGeneratedW === 60
  && near(largeAtomic.atomic?.burstNetDrawW, 420)
  && near(largeAtomic.atomic?.burstDurationSeconds, 120_000 / 420)
  && near(largeAtomic.atomic?.lifetimeEnergyJ, 5_520_000)
  && near(largeAtomic.atomic?.lifetimeAveragePowerW, 5_520_000 / 90_000));

for (const spec of ELECTROBANK_PROCESS_SPECS) {
  const process = processById.get(spec.processId);
  const expectedOutputs = electrobankProcessOutputs(spec);
  check(`${spec.name} 注册唯一完整过程`, !!process
    && process.entityId === spec.entityId
    && process.inputs.length === 1
    && process.outputs.length === expectedOutputs.length
    && process.inputs[0].materialId === spec.inputMaterialId
    && near(process.inputs[0].rate, spec.inputRateGs)
    && expectedOutputs.every((output) => process.outputs.some((port) => (
      port.materialId === output.materialId && near(port.rate, output.rate)
    ))));
  check(`${spec.name} 铭牌功率接入过程元数据`,
    process?.powerConsumed === (spec.powerConsumedW || undefined)
    && process?.powerGenerated === (spec.powerGeneratedW || undefined)
    && process?.nameplatePowerConsumedW === (spec.powerConsumedW || undefined)
    && process?.nameplatePowerGeneratedW === (('nameplatePowerGeneratedW' in spec
      ? spec.nameplatePowerGeneratedW : spec.powerGeneratedW) || undefined));
}

for (const entityId of ['ElectrobankCharger', 'SmallElectrobankDischarger', 'LargeElectrobankDischarger']) {
  const building = recipes.find((recipe) => recipe.id === entityId);
  const cards = building ? buildingCards(building) : [];
  const expected = ELECTROBANK_PROCESS_SPECS.filter((spec) => spec.entityId === entityId);
  check(`${entityId} 资料库按电池类型完整分卡`, cards.length === expected.length
    && expected.every((spec) => cards.some((card) => (
      card.name === spec.name && card.inputs[0]?.id === spec.inputMaterialId
    ))), JSON.stringify(cards));
}
const atomicCard = buildingCards(recipes.find((recipe) => recipe.id === 'LargeElectrobankDischarger'))
  .find((card) => card.inputs[0]?.id === 'SelfChargingElectrobank');
check('原子能低频配方显示0.0067个/周期并列出热量与核尘埃',
  atomicCard?.inputs[0]?.text.includes('0.0067 个/周期') === true
  && atomicCard.outputs.some((output) => output.id === 'Heat')
  && atomicCard.outputs.some((output) => output.id === 'Fallout'), JSON.stringify(atomicCard));

const largeAtomicProcess = processById.get('b:LargeElectrobankDischarger#atomic');
if (largeAtomicProcess) {
  const annotations = processAnnotations({
    kind: 'process', processId: largeAtomicProcess.id, recipeIds: [largeAtomicProcess.id], count: 1, pinned: true,
  } as ProcessNodeData, largeAtomicProcess, { actualScale: 1, determined: true }).statuses;
  check('大型原子能放电节点披露铭牌、平均功率、辐射与到期销毁，运行热交给边',
    annotations.some((item) => item.label === '铭牌功率：发电 480 W')
    && annotations.some((item) => item.label === '平均功率：发电 60 W')
    && annotations.some((item) => item.label === '放电辐射：120 rads/周期')
    && !annotations.some((item) => item.label.startsWith('运行发热：'))
    && annotations.some((item) => item.label === '150周期到期爆炸并摧毁放电器'));
}

const chargedSources = processesProducing('Electrobank').map((process) => process.entityId);
const chargedDests = processesConsuming('Electrobank').map((process) => process.entityId);
const emptySources = processesProducing('EmptyElectrobank').map((process) => process.entityId);
const emptyDests = processesConsuming('EmptyElectrobank').map((process) => process.entityId);
check('复用移动电源来源新增移动电源充电机', chargedSources.includes('ElectrobankCharger'), chargedSources.join(','));
check('复用移动电源去处包含两种放电器与仿生人',
  ['SmallElectrobankDischarger', 'LargeElectrobankDischarger', 'MinionBionic'].every((id) => chargedDests.includes(id)),
  chargedDests.join(','));
check('空的复用移动电源来源包含两种放电器与仿生人',
  ['SmallElectrobankDischarger', 'LargeElectrobankDischarger', 'MinionBionic'].every((id) => emptySources.includes(id)),
  emptySources.join(','));
check('空的复用移动电源去处新增移动电源充电机', emptyDests.includes('ElectrobankCharger'), emptyDests.join(','));

check('Codex生产源/应用查询同步包含充放电建筑',
  producerCards('Electrobank').some((card) => card.id === 'ElectrobankCharger')
  && consumerCards('Electrobank').some((card) => card.id === 'SmallElectrobankDischarger')
  && consumerCards('Electrobank').some((card) => card.id === 'LargeElectrobankDischarger')
  && producerCards('EmptyElectrobank').some((card) => card.id === 'SmallElectrobankDischarger')
  && producerCards('EmptyElectrobank').some((card) => card.id === 'LargeElectrobankDischarger')
  && consumerCards('EmptyElectrobank').some((card) => card.id === 'ElectrobankCharger'));

check('普通满电爆炸为每个 120000kDTU，原子能保留独立简化热账与20kg核尘埃',
  ELECTROBANK_EXPLOSION_HEAT_KDTU_PER_EVENT === 120_000
  && ATOMIC_ELECTROBANK_SIMPLIFIED_HEAT_KDTU_PER_EVENT === 120
  && ATOMIC_ELECTROBANK_FALLOUT_KG_PER_EVENT === 20);
check('只给四种满电移动电源登记爆炸过程',
  ELECTROBANK_EXPLOSION_PROCESS_SPECS.length === 4
  && ELECTROBANK_EXPLOSION_PROCESS_SPECS.map((spec) => spec.entityId).join(',')
    === 'DisposableElectrobank_RawMetal,DisposableElectrobank_UraniumOre,Electrobank,SelfChargingElectrobank');
for (const spec of ELECTROBANK_EXPLOSION_PROCESS_SPECS) {
  const expectedHeatPerEvent = spec.entityId === 'SelfChargingElectrobank' ? 120 : 120_000;
  const process = processById.get(spec.processId);
  const transform = driverTransformsConsuming(spec.inputMaterialId)
    .find((candidate) => candidate.id === spec.processId);
  check(`${spec.name}保留受审过程但画布改走驱动边`, !!process
    && process.kind === 'custom'
    && process.entityName === '爆炸'
    && process.canvasMode === 'driver'
    && process.calculation.providerId === 'electrobank-explosion'
    && process.inputs.length === 1
    && process.inputs[0].materialId === spec.inputMaterialId
    && process.outputs.some((port) => port.materialId === 'Heat' && near(port.rate, expectedHeatPerEvent / 600))
    && transform?.nameOnly === true
    && transform.sub === `${expectedHeatPerEvent} kDTU/个`
    && driverTransformOutputs(transform).length === spec.outputs.length);
}
check('复用移动电源爆炸复用既有移动电源废料',
  processById.get('explode:Electrobank')?.outputs.some((port) => (
    port.materialId === 'GarbageElectrobank' && near(port.rate, 20_000 / 600)
  )) === true);
check('核尘埃是独立气体物质，不是液态核废料',
  materials.some((material) => material.id === 'Fallout' && material.category === 'gas')
  && materials.some((material) => material.id === 'NuclearWaste' && material.category === 'liquid'));
check('核尘埃资料库来源包含原子能爆炸，既有去处包含冷凝为液态核废料',
  driverTransformsProducing('Fallout').some((transform) => transform.id === 'explode:SelfChargingElectrobank')
  && processesConsuming('Fallout').some((process) => (
    process.kind === 'transition' && process.outputs.some((port) => port.materialId === 'NuclearWaste')
  )));

console.log(failures === 0
  ? '\n复用移动电源充放电模型全部通过 ✅'
  : `\n复用移动电源充放电模型 ${failures} 项失败 ❌`);
process.exit(failures === 0 ? 0 : 1);
