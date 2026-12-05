import type { Node } from '@xyflow/react';
import type { AppNodeData, FoldNodeData, MaterialNodeData, ProcessNodeData } from '../types';
import { flowLabel, nameOf } from '../data/database';
import { materialNodeDisplayName } from '../data/itemMaterialDisplay';
import { processById, processScaleUnitLabel } from '../data/processes';
import type {
  AppDiagnostic,
  DiagnosticRemedy,
} from './types';
import type { SolverConstraintRef } from '../solver/linsolve';
import { runtimeT } from '../i18n/runtime';
import { localizedProcessTitle } from '../i18n/game';
import { rocketDiagnosticTranslationKey } from '../i18n/rocket';
import rocketZhCN from '../i18n/locales/zh-CN/rocket.json';

export interface DiagnosticPresentation {
  title: string;
  detail: string;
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
  return String(Math.round(value * factor) / factor);
};

function nodeById(nodes: Node<AppNodeData>[], nodeId: string): Node<AppNodeData> | undefined {
  for (const node of nodes) {
    if (node.id === nodeId) return node;
    if (node.data.kind !== 'group') continue;
    const nested = nodeById((node.data as FoldNodeData).subgraph.nodes as Node<AppNodeData>[], nodeId);
    if (nested) return nested;
  }
  return undefined;
}

function materialInfo(nodes: Node<AppNodeData>[], nodeId: string): { id?: string; name: string } {
  const node = nodeById(nodes, nodeId);
  if (node?.data.kind !== 'material') return { name: dt('fallback.material', '该物质') };
  const data = node.data as MaterialNodeData;
  return { id: data.materialId, name: materialNodeDisplayName(data) };
}

function processInfo(nodes: Node<AppNodeData>[], nodeId: string): { name: string; unit: string } {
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
    name: node.data.testDriver ? node.data.testDriver.name : process
      ? (process.kind === 'duplicant' ? localizedProcessTitle(process)
        : process.entityType === 'element' ? process.entityName : nameOf(process.entityId))
      : dt('fallback.process', '该过程'),
    unit,
  };
}

function flow(nodes: Node<AppNodeData>[], materialNodeId: string, value: number): string {
  const materialId = materialInfo(nodes, materialNodeId).id;
  return flowLabel(materialId, Math.abs(value));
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
): string {
  if (remedy.action.kind === 'set-material-balance') {
    const material = materialInfo(nodes, remedy.action.materialNodeId);
    return remedy.action.direction === 'input'
      ? dt('remedy.allowExternalInput', '允许从图外补入“{{material}}”', { material: material.name })
      : dt('remedy.setBalance', '将“{{material}}”设为平衡断点', { material: material.name });
  }
  if (remedy.action.kind === 'release-process-count') {
    const process = processInfo(nodes, remedy.action.processNodeId);
    return dt('remedy.releaseCount', '取消“{{process}}”的固定数量，交由需求反推', { process: process.name });
  }
  if (remedy.action.kind === 'release-boundary-pin') {
    const material = materialInfo(nodes, remedy.action.materialNodeId);
    return remedy.action.direction === 'input'
      ? dt('remedy.releaseInputPin', '取消“{{material}}”的供给量上限，允许按需补入', { material: material.name })
      : dt('remedy.releaseOutputPin', '取消“{{material}}”的最低需求，只结算盈余', { material: material.name });
  }
  const material = materialInfo(nodes, remedy.action.materialNodeId);
  return remedy.action.direction === 'input'
    ? dt('remedy.allowImport', '将“{{material}}”改为允许外部补入', { material: material.name })
    : dt('remedy.surplusOnly', '将“{{material}}”改为只排出盈余', { material: material.name });
}

export function presentDiagnostic(
  diagnostic: AppDiagnostic,
  nodes: Node<AppNodeData>[],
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
    .filter((remedy) => remedy.verification === 'resolves')
    .sort((left, right) => left.rank - right.rank)
    .map((remedy) => ({ id: remedy.id, label: remedyLabel(remedy, nodes) }));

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
      ? ` ${rounded(node.data.count)} ${processInfo(nodes, check.nodeId).unit}`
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
        '{{chain}}构成物料闭环，但当前产耗比例无法在图内闭合。请为循环选择一个{{boundary}}。',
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
      return {
        title: dt(shortage ? 'balance.shortageTitle' : 'balance.surplusTitle', shortage
          ? '{{material}}供给不足 {{amount}}'
          : '{{material}}产出过剩 {{amount}}', {
          material: material.name,
          amount: flow(nodes, balance.materialNodeId, delta),
        }),
        detail: dt(shortage ? 'balance.shortageDetail' : 'balance.surplusDetail', shortage
          ? '图内每周期供给 {{supply}}，需求 {{demand}}，仍缺少 {{delta}}。'
          : '图内每周期供给 {{supply}}，需求 {{demand}}，多出 {{delta}}。', {
          supply: flow(nodes, balance.materialNodeId, balance.supply),
          demand: flow(nodes, balance.materialNodeId, balance.demand),
          delta: flow(nodes, balance.materialNodeId, delta),
        }),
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
