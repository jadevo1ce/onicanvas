import { type SolverConstraintRef } from 'rattle-flow-engine';
import type { Edge, Node } from '@xyflow/react';
import { materialSettlementContext } from '../utils/materialSettlementContext';
import type { AppNodeData, FoldNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import { nameOf } from '../data/database';
import { detailRate, flowSourceInputValue, flowUnitLabel } from '../units/flowPresentation';
import { materialNodeDisplayName } from '../data/itemMaterialDisplay';
import { processById, processScaleUnitLabel } from '../data/processes';
import type {
  AppDiagnostic,
  DiagnosticRemedy,
} from './types';
import { canApplyRemedy, remedyTarget } from './remedyPolicy';
import { boundFamily, boundNodes, localStepGaps, type Region } from './solveOverview';
import { compareRational, type SourceRational } from '../explain/core/rational';
import { editableBound, rateLabel } from './flowAmounts';
import { runtimeT } from '../i18n/runtime';
import { localizedProcessTitle } from '../i18n/game';
import { rocketDiagnosticTranslationKey } from '../i18n/rocket';
import rocketZhCN from '../i18n/locales/zh-CN/rocket.json';

export interface DiagnosticPresentation {
  title: string;
  detail: string;
  restrictions?: string[];
  remedies: Array<{ id: string; label: string }>;
  checks?: Array<{ nodeId: string; label: string; detail: string; confirmed: boolean }>;
}

const dt = (
  key: string,
  fallbackZhCN: string,
  values: Readonly<Record<string, string | number>> = {},
): string => runtimeT('diagnostics', `presentation.${key}`, fallbackZhCN, values);

const rounded = (value: number, digits = 2): string => {
  const factor = 10 ** digits;
  const label = Math.round(value * factor) / factor;
  return String(Number.isFinite(label) && (label || !value) ? label : value);
};

type DiagnosticNodes = Node<AppNodeData>[] | ReadonlyMap<string,Node<AppNodeData>>;

class DiagnosticIndex extends Map<string,Node<AppNodeData>> {
  labels = new Map<string,string>();
}

export function indexDiagnosticNodes(nodes: Node<AppNodeData>[], participants?: ReadonlySet<string>) {
  const index = new DiagnosticIndex();
  const visit = (items: Node<AppNodeData>[]) => {
    for (const node of items) {
      if (!index.has(node.id)) index.set(node.id,node);
      if (node.data.kind === 'group') visit(node.data.subgraph.nodes as Node<AppNodeData>[]);
    }
  };
  visit(nodes);
  // Number only duplicates involved in this explanation. Traverse the
  // canvas once so the condition list, actions and locator agree on IDs.
  if (participants) {
    const same = new Map<string,string[]>();
    for (const [id,node] of index) {
      if (!participants.has(id)) continue;
      const name = node.data.kind === 'material' ? materialInfo(index,id).name : processInfo(index,id).name;
      const ids = same.get(name);
      if (ids) ids.push(id);
      else same.set(name,[id]);
    }
    for (const [name,ids] of same) if (ids.length > 1) {
      ids.forEach((id,n) => index.labels.set(id,name+' #'+(n+1)));
    }
  }
  return index;
}

function indexedName(nodes: DiagnosticNodes, id: string) {
  return nodes instanceof DiagnosticIndex ? nodes.labels.get(id) : undefined;
}

function nodeById(nodes: DiagnosticNodes, nodeId: string): Node<AppNodeData> | undefined {
  if (!Array.isArray(nodes)) return nodes.get(nodeId);
  for (const node of nodes) {
    if (node.id === nodeId) return node;
    if (node.data.kind !== 'group') continue;
    const nested = nodeById((node.data as FoldNodeData).subgraph.nodes as Node<AppNodeData>[], nodeId);
    if (nested) return nested;
  }
  return undefined;
}

export function materialInfo(nodes: DiagnosticNodes, nodeId: string): { id?: string; name: string } {
  const node = nodeById(nodes, nodeId);
  if (node?.data.kind !== 'material') return { name: dt('fallback.material', '该物质') };
  const data = node.data as MaterialNodeData;
  return { id: data.materialId, name: indexedName(nodes,nodeId) ?? materialNodeDisplayName(data) };
}

export function processInfo(nodes: DiagnosticNodes, nodeId: string): { name: string; unit: string } {
  const node = nodeById(nodes, nodeId);
  if (node?.data.kind !== 'process') {
    return { name: dt('fallback.process', '该过程'), unit: dt('fallback.unit', '台') };
  }
  const process = processById.get((node.data as ProcessNodeData).processId);
  const rawUnit = processScaleUnitLabel(process) || '台';
  const unit = ({
    '台': dt('unit.machine', '台'),
    '只': dt('unit.critter', '只'),
    '株': dt('unit.plant', '株'),
    '人': dt('unit.duplicant', '人'),
    '份': dt('unit.batch', '份'),
    '棵': dt('unit.tree', '棵'),
    '座': dt('unit.facility', '座'),
    '个': dt('unit.item', '个'),
    '设备': dt('unit.device', '设备'),
    '艘': dt('unit.rocket', '艘'),
    '人次/周期': dt('unit.visitPerCycle', '人次/周期'),
  } as Record<string, string>)[rawUnit] ?? rawUnit;
  return {
    name: indexedName(nodes,nodeId) ?? (node.data.testDriver ? node.data.testDriver.name : process
      ? (process.kind === 'duplicant' ? localizedProcessTitle(process)
        : process.entityType === 'element' ? process.entityName : nameOf(process.entityId))
      : dt('fallback.process', '该过程')),
    unit,
  };
}

export function quantityUnit(unit: string, count: number) {
  if (count !== 1) return unit;
  return ({
    machines:'machine', critters:'critter', plants:'plant', Duplicants:'Duplicant',
    batches:'batch', trees:'tree', facilities:'facility', items:'item', devices:'device',
    rockets:'rocket', 'visits/cycle':'visit/cycle',
  } as Record<string,string>)[unit] ?? unit;
}

function flow(nodes: Node<AppNodeData>[], materialNodeId: string, value: number): string {
  const materialId = materialInfo(nodes, materialNodeId).id;
  return rateLabel(materialId, Math.abs(value));
}

function constraintLabel(nodes: Node<AppNodeData>[], constraint: SolverConstraintRef): string {
  if (constraint.kind === 'fixed-process-count' || constraint.kind === 'derived-integer-count') {
    const process = processInfo(nodes, constraint.driverId);
    return dt('constraint.fixedProcess', '{{process}} {{value}} {{unit}}', {
      process: process.name,
      value: rounded(constraint.value),
      unit: process.unit,
    });
  }
  if (constraint.kind === 'process-capacity') {
    const process = processInfo(nodes, constraint.driverId);
    return dt('constraint.capacity', '{{process}}上限 {{value}} {{unit}}', {
      process: process.name,
      value: rounded(constraint.value),
      unit: process.unit,
    });
  }
  if (constraint.kind === 'fixed-boundary') {
    const material = materialInfo(nodes, constraint.material);
    return dt('constraint.fixedBoundary', '{{material}}{{direction}} {{amount}}', {
      material: material.name,
      direction: constraint.value >= 0 ? dt('term.supply', '供给量') : dt('term.demand', '需求量'),
      amount: flow(nodes, constraint.material, constraint.value),
    });
  }
  const material = materialInfo(nodes, constraint.material);
  return dt('constraint.direction', '{{material}}只允许{{direction}}', {
    material: material.name,
    direction: constraint.direction === 'import-only' ? dt('term.input', '输入') : dt('term.output', '输出'),
  });
}

function remedyLabel(
  remedy: DiagnosticRemedy,
  nodes: Node<AppNodeData>[],
  edges?: readonly Edge[],
  names: DiagnosticNodes = nodes,
): string {
  if (remedy.action.kind === 'set-material-balance') {
    const material = materialInfo(names, remedy.action.materialNodeId);
    return remedy.action.direction === 'input'
      ? dt('remedy.allowExternalInput', '允许从图外补入“{{material}}”', { material: material.name })
      : dt('remedy.setBalance', '将“{{material}}”设为平衡断点', { material: material.name });
  }
  if (remedy.action.kind === 'release-process-count') {
    const process = processInfo(names, remedy.action.processNodeId);
    return dt('remedy.releaseCount', '取消“{{process}}”的固定数量，交由需求反推', { process: process.name });
  }
  if (remedy.action.kind === 'release-boundary-pin') {
    const material = materialInfo(names, remedy.action.materialNodeId);
    const data = nodeById(nodes,remedy.action.materialNodeId)?.data;
    const pin = data?.kind === 'material' && data.externalPort?.mode === 'pin' ? data.externalPort : undefined;
    const label = {material:material.name, amount:pin ? rateLabel(material.id,Math.abs(pin.value)) : ''};
    const intermediate = edges && materialSettlementContext(nodes,edges).isIntermediate(remedy.action.materialNodeId);
    if (intermediate) return pin && pin.value < 0
      ? runtimeT('diagnostics','overview.unpinIn','取消“{{material}}”的供给上限 {{amount}}，启用平衡断点并允许补入',label)
      : runtimeT('diagnostics','overview.unpinOut','取消“{{material}}”的最低需求 {{amount}}，启用平衡断点并结算盈余',label);
    return pin && pin.value < 0
      ? dt('remedy.releaseInputPin', '取消“{{material}}”的供给量上限 {{amount}}，允许按需补入', label)
      : dt('remedy.releaseOutputPin', '取消“{{material}}”的最低需求 {{amount}}，只结算盈余', label);
  }
  const material = materialInfo(names, remedy.action.materialNodeId);
  return remedy.action.direction === 'input'
    ? dt('remedy.allowImport', '将“{{material}}”改为允许外部补入', { material: material.name })
    : dt('remedy.surplusOnly', '将“{{material}}”改为只排出盈余', { material: material.name });
}

export function presentDiagnostic(
  diagnostic: AppDiagnostic,
  nodes: Node<AppNodeData>[],
  edges?: readonly Edge[],
  names?: DiagnosticNodes,
): DiagnosticPresentation {
  if (diagnostic.code === 'provider.rocket-configuration') {
    const evidence = diagnostic.evidence.filter((item) => item.kind === 'rocket-configuration');
    const keys = new Set(evidence.flatMap((item) => item.codes.map(rocketDiagnosticTranslationKey)));
    const details = [...keys].map((key) => runtimeT('rocket', `diagnostics.${key}`, rocketZhCN.diagnostics[key]));
    if (evidence.some((item) => item.missingPorts)) {
      details.push(dt('rocket.missingPorts', '请补齐当前构型所需的输入和航行距离输出连接，再重新计算。'));
    }
    return {
      title: dt('rocket.title', '火箭构型尚未就绪'),
      detail: details.join(' ') || dt('rocket.detail', '请检查火箭引擎、模块和驾驶设置，使构型满足计算条件。'),
      // A configuration gate is never repaired by changing this craft's utilization.
      remedies: [],
    };
  }

  const remedies = diagnostic.remedies
    .filter((remedy) => remedy.verification === 'resolves'
      && canApplyRemedy(remedy.action, nodeById(nodes, remedyTarget(remedy.action))?.data))
    .sort((left, right) => left.rank - right.rank)
    .map((remedy) => ({ id: remedy.id, label: remedyLabel(remedy, nodes, edges, names) }));

  const checks = diagnostic.checks?.map(check => {
    const material = materialInfo(nodes, check.nodeId);
    const node = nodeById(nodes, check.nodeId);
    const setting = check.setting === 'all'
      ? dt('inspection.all', '全部处理')
      : check.setting === 'quantity' ? dt('inspection.quantity', '固定数量')
        : check.setting === 'supply' ? dt('inspection.supply', '供给量上限')
          : check.setting === 'demand' ? dt('inspection.demand', '最低需求')
            : dt('inspection.direction', '外部补入与排出方向');
    const name = check.setting === 'quantity' ? processInfo(nodes, check.nodeId).name : material.name;
    const defaultSetting = check.setting === 'all' && node?.data.kind === 'material' && node.data.settlementSource === 'default';
    const quantity = check.setting === 'quantity' && node?.data.kind === 'process' && node.data.count != null
      ? ` ${rounded(node.data.count)} ${quantityUnit(processInfo(nodes,check.nodeId).unit,node.data.count)}`
      : (check.setting === 'supply' || check.setting === 'demand') && node?.data.kind === 'material' && node.data.externalPort?.mode === 'pin'
        ? ` ${flow(nodes, check.nodeId, node.data.externalPort.value)}` : '';
    const blocker = diagnostic.evidence.find(evidence => evidence.kind === 'processing-blocker'
      && evidence.materialNodeId === check.nodeId);
    const producerNames = blocker?.kind === 'processing-blocker'
      ? blocker.producerDriverIds.map(id => processInfo(nodes, id).name).join(dt('separator.list', '、')) : '';
    return {
      nodeId: check.nodeId,
      label: `${name} · ${setting}${quantity}${defaultSetting ? dt('inspection.default', '（默认）') : ''}`,
      confirmed: check.confidence === 'confirmed',
      detail: blocker?.kind === 'processing-blocker'
        ? dt('inspection.blockedDetail', '{{process}}运行时仍有净产出，但当前连接没有消耗这部分余量的去处，相关生产只能为零。请检查处理去处或“全部处理”设置。', {
          process: producerNames || dt('fallback.process', '该过程'),
        })
        : check.setting === 'all' ? dt('inspection.reviewAll', '请检查来料是否都有处理去处；仅用于补充的回流可能无法消耗全部余量。')
          : check.setting === 'supply' ? dt('inspection.reviewSupply', '请检查此供给上限是否足够满足下游需求。')
            : check.setting === 'demand' ? dt('inspection.reviewDemand', '请检查上游供给与其他已填数量能否同时满足此需求。')
              : check.setting === 'quantity' ? dt('inspection.reviewQuantity', '这是已填写的运行数量，请结合该节点的输入和输出检查。')
                : dt('inspection.reviewDirection', '请检查此处需要外部补入还是余量排出，以及当前方向是否允许。'),
    };
  });

  if (diagnostic.code === 'solver.processing-blocked') {
    const evidence = diagnostic.evidence.find(item => item.kind === 'constraints');
    const goals = evidence?.kind === 'constraints'
      ? evidence.constraints.map(constraint => constraintLabel(nodes, constraint)).join(dt('separator.list', '、')) : '';
    return {
      title: dt('processingBlocked.title', '全部处理缺少去处'),
      detail: goals ? dt('processingBlocked.goals', '当前需要满足：{{goals}}。下列处理设置阻碍了相关生产，请优先检查。', { goals })
        : dt('processingBlocked.detail', '下列处理设置阻碍了相关生产，请优先检查。'),
      checks, remedies: [],
    };
  }

  if (diagnostic.code === 'topology.transport-direction-required') {
    return {
      title: runtimeT('interaction', 'store.transportDirectionTitle', '运输节点尚未选择方向'),
      detail: runtimeT('interaction', 'store.transportDirectionDetail', '请先选择这些节点是送入还是取出，未选方向前不能计算。配置完整后，同池没有送入端才自动输入；有送入端（含零流量）则只用图内供给，不足也不补入。池不自动外排。'),
      remedies,
    };
  }

  if (diagnostic.code === 'topology.ambiguous-process-port') {
    const ambiguous = diagnostic.evidence.find((evidence) => evidence.kind === 'ambiguous-process-port');
    if (ambiguous?.kind === 'ambiguous-process-port') {
      const process = processInfo(nodes, ambiguous.processNodeId);
      const material = materialInfo(nodes, ambiguous.materialNodeIds[0]);
      const direction = ambiguous.direction === 'input' ? dt('term.input', '输入') : dt('term.output', '输出');
      const destination = ambiguous.direction === 'input'
        ? dt('ambiguous.destinationInput', '无法确定应从哪一个物质库存取用')
        : dt('ambiguous.destinationOutput', '无法确定应写入哪一个物质库存');
      if (ambiguous.reason === 'shared-material-variant-node') {
        if ((ambiguous.processNodeIds?.length ?? 1) > 1) {
          return {
            title: dt('ambiguous.sharedMultipleTitle', '{{material}}库存的主要元素对应冲突', { material: material.name }),
            detail: dt(
              'ambiguous.sharedMultipleDetail',
              '同一个{{material}}库存连接的多个过程要求不同主要元素，无法把它同时视为这些物质身份。请删除并重新添加相关过程，让每种主要元素生成并连接各自的库存。',
              { material: material.name },
            ),
            remedies,
          };
        }
        return {
          title: dt('ambiguous.sharedSingleTitle', '{{process}}的{{material}}{{direction}}主要元素对应冲突', {
            process: process.name,
            material: material.name,
            direction,
          }),
          detail: dt(
            'ambiguous.sharedSingleDetail',
            '同一个{{material}}库存被 {{count}} 个不同主要元素的配方端口共同使用，无法保持各配方的物质身份。请删除并重新添加该过程，让每种主要元素生成并连接各自的库存。',
            { material: material.name, count: ambiguous.logicalIdentityKeys?.length ?? 2 },
          ),
          remedies,
        };
      }
      if (ambiguous.reason === 'mismatched-material-variant') {
        return {
          title: dt('ambiguous.mismatchTitle', '{{process}}的{{material}}{{direction}}主要元素不匹配', {
            process: process.name,
            material: material.name,
            direction,
          }),
          detail: dt(
            'ambiguous.mismatchDetail',
            '配方要求的{{material}}主要元素与当前连接库存不一致，不能把系数写入错误库存。请删除并重新添加该过程，让该端口连接到对应主要元素的库存。',
            { material: material.name },
          ),
          remedies,
        };
      }
      if (ambiguous.reason === 'unmatched-material-connection') {
        return {
          title: dt('ambiguous.extraTitle', '{{process}}的{{material}}{{direction}}存在多余连接', {
            process: process.name,
            material: material.name,
            direction,
          }),
          detail: dt(
            'ambiguous.extraDetail',
            '其中 {{count}} 个{{material}}库存连接无法对应到任何当前启用的配方端口，计算不能静默忽略这些连线。请删除并重新添加该过程，使每个库存连接都对应一个实际端口。',
            { count: ambiguous.materialNodeIds.length, material: material.name },
          ),
          remedies,
        };
      }
      if (ambiguous.reason === 'ambiguous-material-variant') {
        return {
          title: dt('ambiguous.variantTitle', '{{process}}的{{material}}{{direction}}无法对应到唯一库存', {
            process: process.name,
            material: material.name,
            direction,
          }),
          detail: dt(
            'ambiguous.variantDetail',
            '配方只声明“{{material}}”而未指定主要元素，但画布同时连接了 {{count}} 个不同主要元素的库存，{{destination}}。请删除并重新添加该过程，只连接一个库存；需要同时使用多个库存时，请拆成多个过程节点。',
            { material: material.name, count: ambiguous.materialNodeIds.length, destination },
          ),
          remedies,
        };
      }
      return {
        title: dt('ambiguous.duplicateTitle', '{{process}}的{{material}}{{direction}}端口重复连接', {
          process: process.name,
          material: material.name,
          direction,
        }),
        detail: dt(
          'ambiguous.duplicateDetail',
          '同一个{{material}}{{direction}}端口连接了 {{count}} 条连线，{{destination}}。请拖动合并这些物质节点；如果两边使用不同的供需条件、断点或物流设置，请先保留或取消其中一个。若是同一节点的平行重复线，请删除并重新添加该过程。',
          { material: material.name, direction, count: ambiguous.edgeIds.length, destination },
        ),
        remedies,
      };
    }
  }

  if (diagnostic.code === 'solver.cycle-zero-only') {
    return {
      title: dt('zeroCycle.title', '循环无法平衡'),
      detail: dt('zeroCycle.detail', '当前连接与设置下，相关循环无法正常运行，只能得到全零结果。请检查回流连接或设置平衡断点。'),
      remedies: [],
    };
  }

  if (diagnostic.code === 'solver.cycle-needs-balance') {
    const cycle = diagnostic.evidence.find((evidence) => evidence.kind === 'cycle');
    const names = cycle?.kind === 'cycle'
      ? cycle.materialNodeIds.map((nodeId) => materialInfo(nodes, nodeId).name)
      : [];
    const needsInput = diagnostic.remedies.some((remedy) => (
      remedy.action.kind === 'set-material-balance' && remedy.action.direction === 'input'
    ));
    return {
      title: dt('cycle.title', '循环无法自行平衡'),
      detail: dt(
        'cycle.detail',
        '{{chain}}在循环中的产量和用量不匹配。请选择一个{{boundary}}。',
        {
          chain: names.join(dt('separator.list', '、')) || dt('fallback.chain', '该生产链'),
          boundary: needsInput ? dt('term.externalInputPoint', '外部补入点') : dt('term.balanceBoundary', '平衡断点'),
        },
      ),
      remedies,
    };
  }

  if (diagnostic.code === 'solver.material-shortage' || diagnostic.code === 'solver.material-surplus') {
    const balance = diagnostic.evidence.find((evidence) => evidence.kind === 'material-balance');
    if (balance?.kind === 'material-balance') {
      const material = materialInfo(nodes, balance.materialNodeId);
      const delta = Math.abs(balance.externalFlow);
      const shortage = diagnostic.code === 'solver.material-shortage';
      const supply = flow(nodes, balance.materialNodeId, balance.supply);
      const demand = flow(nodes, balance.materialNodeId, balance.demand);
      const amount = flow(nodes, balance.materialNodeId, delta);
      return {
        title: dt(shortage ? 'balance.shortageTitle' : 'balance.surplusTitle', shortage
          ? '{{material}}供给不足 {{amount}}'
          : '{{material}}产出过剩 {{amount}}', {
          material: material.name, amount,
        }),
        detail: supply === demand && delta > 0
          ? dt('balance.rounded', '供给和需求都显示为 {{amount}}。按原始数值计算，两者相差 {{delta}}。', { amount: supply, delta: amount })
          : dt(shortage ? 'balance.shortageDetail' : 'balance.surplusDetail', shortage
            ? '图内供给 {{supply}}，需求 {{demand}}，仍缺少 {{delta}}。'
            : '图内供给 {{supply}}，需求 {{demand}}，多出 {{delta}}。', { supply, demand, delta: amount }),
        remedies,
      };
    }
  }

  if (diagnostic.code === 'solver.capacity-insufficient') {
    const capacity = diagnostic.evidence.find((evidence) => evidence.kind === 'capacity');
    if (capacity?.kind === 'capacity') {
      const process = processInfo(nodes, capacity.processNodeId);
      return {
        title: dt('capacity.title', '{{process}}运行上限不足', { process: process.name }),
        detail: dt(
          'capacity.detail',
          '当前上限为 {{capacity}} {{unit}}，满足现有需求至少需要 {{required}} {{unit}}。',
          { capacity: rounded(capacity.capacity), required: rounded(capacity.required), unit: process.unit },
        ),
        remedies,
      };
    }
  }

  if (diagnostic.code === 'solver.boundary-direction') {
    const boundary = diagnostic.evidence.find((evidence) => evidence.kind === 'boundary-direction');
    if (boundary?.kind === 'boundary-direction') {
      const material = materialInfo(nodes, boundary.materialNodeId);
      const amount = boundary.value != null ? ` ${flow(nodes, boundary.materialNodeId, boundary.value)}` : '';
      return {
        title: dt('boundary.title', '{{material}}外部端口方向不符', { material: material.name }),
        detail: dt(
          'boundary.detail',
          '当前只允许{{configured}}，但现有计算需要{{required}}{{amount}}。',
          {
            configured: boundary.configured === 'input' ? dt('term.input', '输入') : dt('term.output', '输出'),
            required: boundary.required === 'input' ? dt('term.externalInput', '从图外输入') : dt('term.externalOutput', '向图外输出'),
            amount,
          },
        ),
        remedies,
      };
    }
  }

  if (diagnostic.code === 'solver.fixed-targets-incompatible') {
    const constraintEvidence = diagnostic.evidence.find((evidence) => evidence.kind === 'constraints');
    const labels = constraintEvidence?.kind === 'constraints'
      ? constraintEvidence.constraints.filter((constraint) => constraint.kind === 'fixed-boundary').map((constraint) => constraintLabel(nodes, constraint))
      : [];
    return {
      title: dt('fixedTargets.title', '供需条件无法同时满足'),
      detail: dt(
        'fixedTargets.detail',
        '在当前转换比例和其他约束下，{{targets}}无法同时成立。请调整供给量、需求量或相关约束。',
        { targets: labels.join(dt('separator.and', ' 与 ')) || dt('fallback.fixedTargets', '当前供给量和需求量') },
      ),
      remedies,
    };
  }

  if (diagnostic.code === 'solver.integer-infeasible') {
    const gap = diagnostic.evidence.find(item => item.kind === 'integer-gap');
    if (gap) {
      const { name, unit } = processInfo(nodes,gap.processNodeId);
      const supply = materialInfo(nodes,gap.supplyMaterialId);
      const demand = materialInfo(nodes,gap.demandMaterialId);
      const bounds = checks?.map(check => {
        const input = check.nodeId === gap.supplyMaterialId;
        const material = input ? supply : demand;
        const present = input ? gap.supply : gap.demand;
        const threshold = input ? gap.requiredSupply : gap.possibleDemand;
        const exact = input ? gap.exact.requiredSupply : gap.exact.possibleDemand;
        const safe = editableBound(material.id,threshold,exact,input ? 'supply' : 'demand',input ? gap.editedSupply : undefined);
        const amount = rateLabel(material.id,threshold);
        const value = nodeById(nodes,check.nodeId)?.data;
        const pin = value?.kind === 'material' ? value.externalPort : undefined;
        const draft = pin?.mode === 'pin' && material.id
          ? flowSourceInputValue(material.id,pin.value,pin.source) : undefined;
        // The precise input and the nearest usable bound can have the
        // same rounded label. Never suggest changing a value to itself.
        const hidden = !safe || rateLabel(material.id,present) === amount || rateLabel(material.id,present) === safe.label;
        const label = typeof draft === 'string' && hidden
          ? `${material.name} · ${draft} ${flowUnitLabel(material.id)}` : check.label;
        const explanation = input
          ? dt('integer.supply', '保持需求不变，{{minimum}} {{unit}}至少需供给约 {{amount}}。', {
            minimum: gap.minimum, unit:quantityUnit(unit,gap.minimum), amount,
          })
          : dt('integer.demand', '保持供给不变，{{maximum}} {{unit}}最多可交付约 {{amount}}。', {
            maximum: gap.maximum, unit:quantityUnit(unit,gap.maximum), amount,
          });
        const detail = !input && exact.numerator === '0'
          ? runtimeT('diagnostics','overview.zeroLimit','保留其他条件时，不能再要求正交付量。可取消这项需求或调整其他条件后再复算。')
          : hidden ? dt('integer.precision', '差值小于当前显示精度，请打开设置核对原始数值。')
            : safe.label === amount ? explanation
              : explanation+' '+runtimeT('diagnostics','overview.rounding','为避免舍入误差，可试填 {{amount}} 并复算。',{amount:safe.label});
        return { ...check, label, detail };
      });
      return {
        title: dt('integer.gap', '{{process}}的整数数量冲突', { process: name }),
        detail: dt('integer.bounds', '{{demand}}的需求至少要 {{minimum}} {{lowerUnit}}，{{supply}}的供给最多支持 {{maximum}} {{upperUnit}}。', {
          demand: demand.name, supply: supply.name, minimum: gap.minimum, maximum: gap.maximum,
          lowerUnit:quantityUnit(unit,gap.minimum), upperUnit:quantityUnit(unit,gap.maximum),
        }),
        checks: bounds, remedies,
      };
    }
    return {
      title: dt('integer.title', '整数数量无法满足当前供需'),
      detail: dt('integer.detail', '分数规模可以成立，但动植物取整后会超过供给量上限或无法达到最低需求。请调整数量、供需条件，或在适当位置设置平衡断点。'),
      remedies,
    };
  }

  if (diagnostic.code === 'solver.input-underutilized') {
    const utilization = diagnostic.evidence.find((evidence) => evidence.kind === 'supply-utilization');
    if (utilization?.kind === 'supply-utilization') {
      const material = materialInfo(nodes, utilization.materialNodeId);
      const unused = Math.max(0, utilization.target - utilization.actual);
      return {
        title: dt('underutilized.title', '{{material}}未能用满', { material: material.name }),
        detail: dt(
          'underutilized.detail',
          '供给量为 {{target}}，当前图在满足物料平衡与其他约束时最多使用 {{actual}}，剩余 {{unused}}。供给不要求全部消耗；如需继续利用，可检查闭合循环、过程上限或整数数量。',
          {
            target: flow(nodes, utilization.materialNodeId, utilization.target),
            actual: flow(nodes, utilization.materialNodeId, utilization.actual),
            unused: flow(nodes, utilization.materialNodeId, unused),
          },
        ),
        remedies,
      };
    }
  }

  if (diagnostic.code === 'thermal.feedback-pending') {
    return {
      title: dt('thermalFeedback.title', '热量与流量仍待核对'),
      detail: dt('thermalFeedback.detail', '还不能确认各支路的温度、流量与总热量相符，暂不显示热源运行量。'),
      remedies,
    };
  }

  if (diagnostic.code === 'thermal.flow-pending') {
    const pending = diagnostic.evidence.find((evidence) => evidence.kind === 'thermal-flow-pending');
    const process = pending?.kind === 'thermal-flow-pending'
      ? processInfo(nodes, pending.processNodeId)
      : { name: dt('fallback.temperatureChange', '温度变化') };
    return {
      title: dt('thermalPending.title', '流量数据还待求'),
      detail: dt('thermalPending.detail', '{{process}}需要先确定物质流量，才能根据热量反推温度。', { process: process.name }),
      remedies,
    };
  }

  if (diagnostic.code === 'thermal.equation-conflict') {
    const equation = diagnostic.evidence.find((evidence) => evidence.kind === 'thermal-equation');
    return {
      title: dt('thermalEquation.title', '热量约束无法同时成立'),
      detail: equation?.kind === 'thermal-equation'
        ? equation.reason === 'variable-conflict'
          ? dt('thermalEquation.variableDetail', '温度变量 {{variables}} 被多个热量约束要求为不同结果。', {
              variables: equation.variableNames.join(dt('separator.list', '、')),
            })
          : dt('thermalEquation.balanceDetail', '闭合 Heat 节点内部热量不守恒。')
        : dt('thermalEquation.detail', '闭合热账不守恒，或同一个温度变量被要求取不同数值。'),
      remedies,
    };
  }

  if (diagnostic.code === 'thermal.invalid-state') {
    const thermal = diagnostic.evidence.find((evidence) => evidence.kind === 'thermal');
    return {
      title: dt('thermalInvalid.title', '物质温度超出稳定范围'),
      detail: thermal?.kind === 'thermal'
        ? thermal.message
        : dt('thermalInvalid.detail', '当前温度与物质状态不兼容。'),
      remedies,
    };
  }

  if (diagnostic.code === 'thermal.direction-mismatch') {
    const direction = diagnostic.evidence.find((evidence) => evidence.kind === 'thermal-direction');
    return {
      title: dt('thermalDirection.title', '温度方向与节点不符'),
      detail: direction?.kind === 'thermal-direction'
        ? direction.message
        : dt('thermalDirection.detail', '请改用正确方向的升温或降温节点。'),
      remedies,
    };
  }

  const constraintEvidence = diagnostic.evidence.find((evidence) => evidence.kind === 'constraints');
  const labels = constraintEvidence?.kind === 'constraints'
    ? constraintEvidence.constraints
      .filter((constraint) => constraint.origin !== 'solver')
      .map((constraint) => constraintLabel(nodes, constraint))
    : [];
  return {
    title: dt('generic.title', '当前设置无法同时成立'),
    detail: checks?.length
      ? dt('inspection.genericDetail', '尚未定位到单项修复方案。下列节点的设置与冲突相关，可从这里开始检查。')
      : labels.length
      ? dt('generic.detailWithLabels', '涉及：{{labels}}。请调整其中一项设置，或为失衡物质添加平衡断点。', {
        labels: labels.join(dt('separator.list', '、')),
      })
      : dt('generic.detail', '求解器无法同时满足当前物料、数量和边界设置。'),
    remedies,
    checks,
  };
}

type Family = ReturnType<typeof boundFamily>;
type Check = NonNullable<DiagnosticPresentation['checks']>[number];
type Supply = {id:string; cap:number; needed?:number; exact?:SourceRational};

function supplies(bound: Family[number]): Supply[] {
  if (bound.kind === 'network-cut') return bound.rows.flatMap(row => row.kind === 'supply' ? [{
    id:row.materialNodeId, cap:-row.minimum, needed:row.requiredSupply, exact:row.exactRequiredSupply,
  }] : []);
  return bound.supplyMaterialId && bound.supply != null
    ? [{id:bound.supplyMaterialId, cap:bound.supply, needed:bound.requiredSupply, exact:bound.exact.requiredSupply}]
    : [];
}

function explainBound(group: Family, index: DiagnosticIndex, basic: DiagnosticPresentation,
    fixedRow: boolean): DiagnosticPresentation {
  const bound = group[0];
  const demand = materialInfo(index,bound.demandMaterialId);
  const deficit = bound.demand-bound.possibleDemand;
  const target = rateLabel(demand.id,bound.demand);
  const limit = rateLabel(demand.id,Math.max(0,bound.possibleDemand));
  const visible = target !== limit && [bound.demand,bound.possibleDemand,deficit].every(v => detailRate(demand.id,v) != null);
  const precision = runtimeT('diagnostics','overview.outside','当前单位无法清楚显示这个差值。请核对输入精度。');
  const quantities = {material:demand.name, amount:rateLabel(demand.id,deficit)};
  const title = !visible || bound.possibleDemand < 0
    ? runtimeT('diagnostics','overview.supplyTitle','{{material}}达不到最低需求',quantities)
    : fixedRow ? runtimeT('diagnostics','overview.shortTitle','{{material}}还缺 {{amount}}',quantities)
      : runtimeT('diagnostics','overview.lowerBound','{{material}}至少缺约 {{amount}}',quantities);
  const detail = bound.possibleDemand < 0
    ? runtimeT('diagnostics','overview.negativeBound','即使取消对{{material}}的交付要求，其余供给、交付或工艺条件仍有冲突。请一起检查。',quantities)
    : !visible ? precision
      : group.length > 1
        ? runtimeT('diagnostics','overview.several','需要交付 {{target}}，当前最多约 {{limit}}。多项条件共同限制了供应。', {target,limit})
        : runtimeT('diagnostics','overview.supplyDetail','需要交付 {{target}}，当前最多约 {{limit}}。',{target,limit});
  const low = editableBound(demand.id,bound.possibleDemand,bound.exact.possibleDemand,'demand');
  const demandCheck: Check = {
    nodeId:bound.demandMaterialId, confirmed:true,
    label:demand.name+' · '+dt('inspection.demand','最低需求')+' '+target,
    detail:bound.possibleDemand < 0 ? runtimeT('diagnostics','overview.noDemandFix','仅降低需求无法消除这个缺口。')
      : bound.exact.possibleDemand.numerator === '0'
        ? runtimeT('diagnostics','overview.zeroLimit','保留其他条件时，不能再要求正交付量。可取消这项需求或调整其他条件后再复算。')
      : visible && low && low.label !== target
        ? runtimeT('diagnostics','overview.tryDemand','可将需求降至 {{amount}} 或更低，再复算。',{amount:low.label})
        : precision,
  };
  const restrictions: string[] = [];
  const capacities = new Map<string,Supply>();
  const others = new Map<string,Check>();
  for (const cut of group) {
    const inlets = supplies(cut);
    const names: string[] = [];
    for (const inlet of inlets) {
      names.push(materialInfo(index,inlet.id).name);
      const old = capacities.get(inlet.id);
      if (!old || (inlet.exact && (!old.exact || compareRational(inlet.exact,old.exact) === 1)))
        capacities.set(inlet.id,inlet);
    }
    for (const c of cut.conditions) {
      const p = processInfo(index,c.processNodeId);
      const pinned = c.kind === 'fixed';
      names.push(p.name);
      const label = pinned ? dt('inspection.quantity','固定数量') : runtimeT('diagnostics','overview.capacityLabel','数量上限');
      others.set(c.processNodeId,{
        nodeId:c.processNodeId, confirmed:true,
        label:p.name+' · '+label+' '+c.count+' '+quantityUnit(p.unit,c.count),
        detail:pinned ? runtimeT('diagnostics','overview.boundFixed','推算用到了这个固定数量。请核对能否调整运行量。')
          : runtimeT('diagnostics','overview.boundCap','这个上限限制了交付量。请检查是否可以扩容。'),
      });
    }
    if (cut.kind === 'network-cut') for (const row of cut.rows) {
      const nodeId = row.materialNodeId;
      if (nodeId === bound.demandMaterialId || row.kind === 'supply') continue;
      const mat = materialInfo(index,nodeId);
      const internal = row.kind === 'internal';
      if (!internal) names.push(mat.name);
      others.set(nodeId,{
        nodeId, confirmed:true,
        label:mat.name+' · '+(internal ? runtimeT('diagnostics','overview.internal','内部供给')
          : dt('inspection.demand','最低需求')+' '+rateLabel(mat.id,row.minimum)),
        detail:internal
          ? runtimeT('diagnostics','overview.internalLimit','这处用量由画布内的产出来满足。请检查是否漏接了来源。')
          : runtimeT('diagnostics','overview.sharedDemand','计算上限时还必须留出这笔交付量。请检查两处需求是否都要保留。'),
      });
    }
    if (group.length > 1 && names.length && visible) {
      const keys = names.join(dt('separator.list','、'));
      if (cut.exact.possibleDemand.numerator.startsWith('-')) {
        restrictions.push(runtimeT('diagnostics','overview.negativeGroup','受{{keys}}限制，即使取消{{material}}的交付要求，仍有冲突。',{keys,material:demand.name}));
        continue;
      }
      const amount = rateLabel(demand.id,cut.possibleDemand);
      restrictions.push(runtimeT('diagnostics','overview.eachLimit','受{{keys}}限制，最多交付约 {{amount}}。',{keys,amount}));
    }
  }
  const checks = [demandCheck];
  for (const {id,cap,needed,exact} of capacities.values()) {
    const supply = materialInfo(index,id);
    const current = rateLabel(supply.id,cap);
    const next = needed != null && needed > cap && editableBound(supply.id,needed,exact,'supply');
    checks.push({
      nodeId:id,confirmed:true,
      label:supply.name+' · '+dt('inspection.supply','供给量上限')+' '+current,
      detail:needed == null
        ? runtimeT('diagnostics','overview.checkSupply','请检查这一处的供给上限，或确认是否还有其他来源。')
        : next && next.label !== current ? runtimeT('diagnostics','overview.trySupply',
          '这组其余条件不变时，可将此上限调到 {{amount}} 或更高，再复算。',{amount:next.label}) : precision,
    });
  }
  if (group.some(cut => supplies(cut).length > 1) && capacities.size > 1) {
    restrictions.push(runtimeT('diagnostics','overview.alternatives','每项供给建议都假设其他上限不变。也可以同时调整多项，再复算。'));
  }
  return {title,detail,checks:[...checks,...others.values()],restrictions,remedies:basic.remedies};
}

function explainSteps(gaps: ReturnType<typeof localStepGaps>, index: DiagnosticIndex, basic: DiagnosticPresentation): DiagnosticPresentation {
  const checks = new Map<string,Check>();
  const restrictions: string[] = [];
  for (const g of gaps) {
    const {id,name} = materialInfo(index,g.materialNodeId);
    const [required,step,lower,upper] = [g.required,g.step,g.lower,g.upper].map(x => rateLabel(id,x));
    const operation = g.direction === 'produce'
      ? runtimeT('diagnostics','overview.needProduct','净产出')
      : runtimeT('diagnostics','overview.needUse','净消耗');
    const values = {material:name,operation,required,step,lower,upper};
    const collision = required === lower || required === upper ||
      [g.required,g.step,g.lower,g.upper].some(v => detailRate(id,v) == null);
    restrictions.push(collision
      ? runtimeT('diagnostics','overview.fineStep','{{material}}需要的{{operation}}与整数配方能达到的量不同。当前单位下的显示精度不足以区分，请核对固定值的原始输入。',values)
      : runtimeT('diagnostics','overview.stepReason','{{material}}需要的{{operation}}为 {{required}}。整数配方的{{operation}}只能是 {{step}} 的整数倍，需求落在 {{lower}} 和 {{upper}} 之间。',values));
    const mode = g.all ? dt('inspection.all','全部处理') : runtimeT('diagnostics','overview.closed','严格平衡');
    checks.set(g.materialNodeId,{nodeId:g.materialNodeId,confirmed:true,label:name+' · '+mode,
      detail:g.all ? runtimeT('diagnostics','overview.stepAll','如果允许留下余量，可以检查“全部处理”。如需保留它，请调整固定数量或配方。')
        : runtimeT('diagnostics','overview.stepClosed','这里需要供需恰好相等。请检查参与计算的配方与固定量。')});
    for (const nodeId of g.fixedProcessNodeIds) {
      const p = processInfo(index,nodeId);
      const data = index.get(nodeId)?.data;
      const count = data?.kind === 'process' && data.count != null
        ? ' '+(data.countInput ?? data.count)+' '+quantityUnit(p.unit,data.count) : '';
      checks.set(nodeId,{nodeId,confirmed:true,label:p.name+' · '+dt('inspection.quantity','固定数量')+count,
        detail:dt('inspection.reviewQuantity','这是已填写的运行数量，请结合该节点的输入和输出检查。')});
    }
    for (const nodeId of g.processNodeIds) checks.set(nodeId,{nodeId,confirmed:true,label:processInfo(index,nodeId).name,
      detail:runtimeT('diagnostics','overview.stepInteger','这个过程只能按整数份运行。请核对每份的用量和产量。')});
  }
  return {
    title:runtimeT('diagnostics','overview.stepTitle','{{material}}无法按整数份恰好平衡',{material:materialInfo(index,gaps[0].materialNodeId).name}),
    detail:restrictions.shift()!, restrictions, checks:[...checks.values()], remedies:basic.remedies,
  };
}

/** The first visible explanation should include a quantified local conflict
 * when its entire material row is known. Never promote a partial port sum. */
export function presentIssue(issue: AppDiagnostic, nodes: Node<AppNodeData>[], region?: Region, edges?: readonly Edge[]) {
  const ids = boundNodes(issue,region);
  const index = ids && indexDiagnosticNodes(nodes,ids);
  const basic = presentDiagnostic(issue, nodes, edges, index);
  const family = boundFamily(issue,region);
  const bound = family[0];
  if (bound && index) {
    const row = region?.facts.totals.find(r => r.materialNodeId === bound.demandMaterialId);
    return explainBound(family,index,basic,!!row?.shortfall && row.exact.numerator === bound.exact.possibleDemand.numerator
      && row.exact.denominator === bound.exact.possibleDemand.denominator);
  }
  const steps = localStepGaps(issue,region);
  if (steps.length && index) return explainSteps(steps,index,basic);
  if (!region || issue.code !== 'solver.unknown-infeasible') return basic;
  const relevant = new Set([...issue.subjects.map(s => s.nodeId), ...(issue.checks ?? []).map(c => c.nodeId)]);
  const row = region.facts.totals.find(r => (r.shortfall || r.excess)
    && (region.diagnosticIds.length === 1 || relevant.has(r.materialNodeId)));
  if (!row) return basic;
  const mat = materialInfo(nodes, row.materialNodeId);
  const change = row.shortfall ?? row.excess!;
  const visible = (v: number) => detailRate(mat.id, v) != null;
  const parameters = { material: mat.name, amount: rateLabel(mat.id, change) };
  if (!visible(change) || !visible(row.net)) {
    return { ...basic, detail: runtimeT('diagnostics', 'overview.changed', '差值不足以用当前精度显示。请打开设置查看原值。') };
  }
  const rate = { ...parameters, amount: rateLabel(mat.id, Math.abs(row.net)) };
  const title = row.shortfall
    ? runtimeT('diagnostics','overview.shortTitle','{{material}}还缺 {{amount}}',parameters)
    : runtimeT('diagnostics','overview.excessTitle','{{material}}多出 {{amount}}',parameters);
  const detail = row.net > 0
    ? runtimeT('diagnostics','overview.fixedReason','按已填数量和当前配方，{{material}}的净产出为 {{amount}}。请检查相关数量和需求。',rate)
    : row.net < 0
      ? runtimeT('diagnostics','overview.fixedUse','按已填数量和当前配方，{{material}}的净消耗为 {{amount}}。请检查相关数量和供给。',rate)
      : runtimeT('diagnostics','overview.fixedZero','按已填数量和当前配方，{{material}}的净量为零。请检查相关数量和供需条件。',rate);
  return { ...basic, title, detail };
}
