import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Edge } from '@xyflow/react';
import { flowUnitLabel } from '../../units/flowPresentation';
import { materialNodeDisplayName } from '../../data/itemMaterialDisplay';
import { findNodeDeep, useStore, type AppNode } from '../../store';
import type {
  FoldNodeData,
  MaterialNodeData,
  ProcessNodeData,
  TestDriverPort,
  TestDriverPortDirection,
} from '../../types';
import {
  TEST_DRIVER_MAX_AMOUNT,
  TEST_DRIVER_MAX_PORTS,
  TEST_NODE_NAME_MAX_LENGTH,
} from '../../data/testNodes';
import { DetailPanel } from './DetailPanel';
import {
  CountField,
  DraftNumberUnitField,
  OneCardSettingRow,
  Row,
  Seg,
  SelectField,
  TextField,
  TwoCardSettingRow,
} from './primitives';
import { officialGameName } from '../../i18n/game';
import type { SupportedLocale } from '../../i18n';

type GraphScope = {
  nodes: AppNode[];
  edges: Edge[];
};

type MaterialOption = {
  nodeId: string;
  materialId: string;
  name: string;
  label: string;
};

type TestPortEdgeData = {
  testPort?: { id?: string };
};

/** Locate the real graph that owns a driver: either the root canvas or one nested fold. */
function graphContainingNode(nodes: AppNode[], edges: Edge[], nodeId: string): GraphScope | undefined {
  if (nodes.some((node) => node.id === nodeId)) return { nodes, edges };
  for (const node of nodes) {
    if (node.data.kind !== 'group') continue;
    const subgraph = (node.data as FoldNodeData).subgraph;
    const found = graphContainingNode(subgraph.nodes as AppNode[], subgraph.edges, nodeId);
    if (found) return found;
  }
  return undefined;
}

function materialOptionsOf(nodes: AppNode[], locale: SupportedLocale): MaterialOption[] {
  const base = nodes.flatMap((node) => {
    if (node.data.kind !== 'material') return [];
    const data = node.data as MaterialNodeData;
    const currentName = materialNodeDisplayName(data);
    const officialZh = !data.testMaterial ? officialGameName(data.materialId, { locale: 'zh-CN' }) : null;
    return [{
      nodeId: node.id,
      materialId: data.materialId,
      name: locale === 'en' && officialZh === currentName
        ? officialGameName(data.materialId, { locale: 'en' }) ?? currentName
        : currentName,
    }];
  });
  const occurrences = new Map<string, number>();
  for (const option of base) occurrences.set(option.name, (occurrences.get(option.name) ?? 0) + 1);
  return base.map((option) => ({
    ...option,
    label: (occurrences.get(option.name) ?? 0) > 1
      ? `${option.name}（${option.nodeId.slice(-4)}）`
      : option.name,
  }));
}

function connectedMaterialNodeId(
  edges: Edge[],
  processNodeId: string,
  portId: string,
): string | undefined {
  const edge = edges.find((candidate) => (
    (candidate.source === processNodeId || candidate.target === processNodeId)
    && (candidate.data as TestPortEdgeData | undefined)?.testPort?.id === portId
  ));
  if (!edge) return undefined;
  return edge.source === processNodeId ? edge.target : edge.source;
}

function TestDriverPortSection({
  direction,
  ports,
  materialOptions,
  edges,
  processNodeId,
  onAdd,
  onSetAmount,
  onSetMaterial,
  onRemove,
  canAdd,
}: {
  direction: TestDriverPortDirection;
  ports: TestDriverPort[];
  materialOptions: MaterialOption[];
  edges: Edge[];
  processNodeId: string;
  onAdd: () => void;
  onSetAmount: (portId: string, amount: number) => void;
  onSetMaterial: (portId: string, materialNodeId: string) => void;
  onRemove: (portId: string) => void;
  canAdd: boolean;
}) {
  const { t } = useTranslation('detail');
  const directionLabel = t(direction === 'input' ? 'testDriver.input' : 'testDriver.output');
  const materialByNodeId = new Map(materialOptions.map((option) => [option.nodeId, option]));

  return (
    <section className="flex flex-col gap-2" aria-label={t('testDriver.portsAria', { direction: directionLabel })}>
      <div className="flex min-h-7 items-baseline gap-2 border-b border-divider pb-1">
        <h3 className="text-[13px] font-bold text-ink">{directionLabel}</h3>
        <span className="text-[11px] text-ink-soft">{t('testDriver.portCount', { count: ports.length })}</span>
      </div>
      {ports.length > 0 ? (
        <div className="flex flex-col gap-2">
          {ports.map((port, index) => {
            const materialNodeId = connectedMaterialNodeId(edges, processNodeId, port.id);
            const material = materialNodeId ? materialByNodeId.get(materialNodeId) : undefined;
            return (
              <div key={port.id} className="border border-border bg-surface-subtle p-2">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-ink-soft">{directionLabel} {index + 1}</span>
                  <button type="button" onClick={() => onRemove(port.id)}
                    className="min-h-11 px-2 text-[11px] font-semibold text-ink-soft transition-colors hover:text-accent"
                    aria-label={t('testDriver.removePort', { direction: directionLabel, index: index + 1 })}>
                    {t('testDriver.remove')}
                  </button>
                </div>
                <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-2">
                  <SelectField value={materialNodeId ?? ''}
                    onChange={(event) => {
                      if (event.currentTarget.value) onSetMaterial(port.id, event.currentTarget.value);
                    }}
                    fieldSize="prominent" className="w-full"
                    aria-label={t('testDriver.materialAria', { direction: directionLabel, index: index + 1 })}>
                    {!material && <option value="">{t('testDriver.unconnectedMaterial')}</option>}
                    {materialOptions.map((option) => (
                      <option key={option.nodeId} value={option.nodeId}>{option.label}</option>
                    ))}
                  </SelectField>
                  <label className="min-w-0">
                    <span className="sr-only">{t('testDriver.amountAria', { direction: directionLabel, index: index + 1 })}</span>
                    <DraftNumberUnitField value={port.amount} min={0} max={TEST_DRIVER_MAX_AMOUNT} step={0.01}
                      fieldSize="prominent"
                      unit={flowUnitLabel(material?.materialId)}
                      onCommit={(raw) => {
                        const amount = Number(raw);
                        if (Number.isFinite(amount) && amount > 0) onSetAmount(port.id, amount);
                      }} />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="px-1 py-1 text-[11px] text-ink-soft">{t('testDriver.emptyPorts', { direction: directionLabel })}</p>
      )}
      <button type="button" onClick={onAdd} disabled={!canAdd}
        title={canAdd ? undefined : t('testDriver.portLimit', { count: TEST_DRIVER_MAX_PORTS })}
        className="min-h-11 self-start px-2 text-[12px] font-semibold text-accent transition-colors hover:text-ink disabled:cursor-not-allowed disabled:text-ink-soft/45">
        {canAdd ? t('testDriver.addPort', { direction: directionLabel }) : t('testDriver.limitReached')}
      </button>
    </section>
  );
}

export function TestDriverPanel({ nodeId, onClose, embedded = false }: {
  nodeId: string;
  onClose?: () => void;
  embedded?: boolean;
}) {
  const { t, i18n } = useTranslation('detail');
  const locale: SupportedLocale = i18n.resolvedLanguage === 'en' ? 'en' : 'zh-CN';
  const nodes = useStore((state) => state.nodes);
  const edges = useStore((state) => state.edges);
  const setTestDriverName = useStore((state) => state.setTestDriverName);
  const setTestDriverDiscrete = useStore((state) => state.setTestDriverDiscrete);
  const addTestDriverPort = useStore((state) => state.addTestDriverPort);
  const setTestDriverPortAmount = useStore((state) => state.setTestDriverPortAmount);
  const setTestDriverPortMaterial = useStore((state) => state.setTestDriverPortMaterial);
  const removeTestDriverPort = useStore((state) => state.removeTestDriverPort);
  const setProcessCount = useStore((state) => state.setProcessCount);
  const node = findNodeDeep(nodes, nodeId);
  const data = node?.data.kind === 'process' ? node.data as ProcessNodeData : undefined;
  const config = data?.testDriver;
  const scope = useMemo(() => graphContainingNode(nodes, edges, nodeId), [edges, nodeId, nodes]);
  const materialOptions = useMemo(() => materialOptionsOf(scope?.nodes ?? [], locale), [locale, scope]);

  if (!data || !config || !scope) return null;
  const canAddPort = config.ports.length < TEST_DRIVER_MAX_PORTS;

  const content = (
    <div className="flex flex-col gap-2.5">
      <OneCardSettingRow label={t('testDriver.name')} labelClassName="text-xs font-bold text-ink">
        <TextField key={config.name} defaultValue={config.name} maxLength={TEST_NODE_NAME_MAX_LENGTH}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              event.currentTarget.value = config.name;
              event.currentTarget.blur();
            }
          }}
          onBlur={(event) => {
            const name = event.currentTarget.value.trim() || config.name;
            event.currentTarget.value = name;
            setTestDriverName(nodeId, name);
          }}
          aria-label={t('testDriver.nameAria')}
          className="h-12 w-full px-3 text-center text-sm font-bold text-ink" />
      </OneCardSettingRow>
      <Row label={t('testDriver.quantity')} prominent>
        <CountField value={data.count} pinned={!!data.pinned} unit={t('testDriver.portionUnit')} oneCardWidth
          countInput={data.countInput} onChange={(value, raw) => setProcessCount(nodeId, value, raw)} />
      </Row>
      <TwoCardSettingRow label={t('testDriver.quantityType')}>
        <Seg value={config.discrete}
          options={[{ v: false, label: t('testDriver.continuous') }, { v: true, label: t('testDriver.integer') }]}
          onChange={(discrete) => setTestDriverDiscrete(nodeId, discrete)}
          ariaLabel={t('testDriver.quantityTypeAria')} />
      </TwoCardSettingRow>
      <TestDriverPortSection direction="input"
        ports={config.ports.filter((port) => port.direction === 'input')}
        materialOptions={materialOptions} edges={scope.edges} processNodeId={nodeId}
        onAdd={() => { addTestDriverPort(nodeId, 'input'); }}
        onSetAmount={(portId, amount) => setTestDriverPortAmount(nodeId, portId, amount)}
        onSetMaterial={(portId, materialNodeId) => setTestDriverPortMaterial(nodeId, portId, materialNodeId)}
        onRemove={(portId) => removeTestDriverPort(nodeId, portId)} canAdd={canAddPort} />
      <TestDriverPortSection direction="output"
        ports={config.ports.filter((port) => port.direction === 'output')}
        materialOptions={materialOptions} edges={scope.edges} processNodeId={nodeId}
        onAdd={() => { addTestDriverPort(nodeId, 'output'); }}
        onSetAmount={(portId, amount) => setTestDriverPortAmount(nodeId, portId, amount)}
        onSetMaterial={(portId, materialNodeId) => setTestDriverPortMaterial(nodeId, portId, materialNodeId)}
        onRemove={(portId) => removeTestDriverPort(nodeId, portId)} canAdd={canAddPort} />
    </div>
  );

  if (embedded) return <div className="oni-embedded-driver-panel">{content}</div>;
  return (
    <DetailPanel name={config.name} onClose={onClose ?? (() => {})}>
      {content}
    </DetailPanel>
  );
}
