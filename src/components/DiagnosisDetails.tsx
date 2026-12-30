import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AppDiagnostic } from '../diagnostics/types';
import { boundNodes, flowDetails, solveOverview, type FlowDetail } from '../diagnostics/solveOverview';
import { localizedIndeterminateReason } from '../i18n/solverStatus';
import { transportPoolKeyOf } from '../transportGraph';
import { indexDiagnosticNodes, materialInfo, processInfo, quantityUnit } from '../diagnostics/presentDiagnostic';
import { useStore } from '../store';
import { rateLabel } from '../diagnostics/flowAmounts';

type Row = { id: string; label: string; value?: string; settings?: boolean };
type Section = { key: string; title: string; rows: (() => Row)[]; hint?: string };
type Inspect = (id: string, settings: boolean) => void;

function SectionList({ section, first, inspect }: { section: Section; first: boolean; inspect: Inspect }) {
  const { t } = useTranslation('diagnostics');
  const [limit, setLimit] = useState(12);
  const [open, setOpen] = useState(first);
  return (
    <details open={open} onToggle={e => setOpen(e.currentTarget.open)} data-calculation-section={section.key}>
      <summary className="cursor-pointer py-1.5 font-semibold text-ink">
        {section.title} <span className="ml-1 tabular-nums text-ink/55">{section.rows.length}</span>
      </summary>
      {open && <>
        {section.hint && <p className="mb-1 text-ink/70">{section.hint}</p>}
        <ul className="divide-y divide-divider">
          {section.rows.slice(0,limit).map((item,i) => {
            const row = item();
            return (
              <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1">
                <span className="min-w-0 flex-auto break-words text-ink/85">{row.label}</span>
                {row.value && <span className="font-medium tabular-nums text-ink">{row.value}</span>}
                <button type="button" className="shrink-0 py-0.5 text-warning hover:underline"
                  aria-label={t(row.settings ? 'banner.settingsAria' : 'banner.locateAria',{ label:row.label })}
                  onClick={() => inspect(row.id,!!row.settings)}>
                  {t(row.settings ? 'banner.settings' : 'banner.locate')}
                </button>
              </li>
            );
          })}
        </ul>
        {section.rows.length > limit && (
          <button type="button" className="py-1.5 text-warning hover:underline"
            onClick={() => setLimit(limit+24)}>
            {t('overview.more',{ count:section.rows.length-limit })}
          </button>
        )}
      </>}
    </details>
  );
}

/** This view only reads solver output. Conditional rows never enter the
 * balance bar, and collapsed groups do not format thousands of values. */
export function DiagnosisDetails({ issue, inspect }: { issue?: AppDiagnostic; inspect: Inspect }) {
  const { t } = useTranslation('diagnostics');
  const nodes = useStore(s => s.nodes);
  const trace = useStore(s => s.solveTrace);
  const balance = useStore(s => s.balance);
  const edges = useStore(s => s.edges);
  const pools = useStore(s => s.poolPorts);
  const interrupted = useStore(s => !!s.solveIncomplete);
  const view = useMemo(() => solveOverview(trace,balance,issue), [trace,balance,issue]);
  const index = useMemo(() => indexDiagnosticNodes(nodes, issue && boundNodes(issue,view.region)),
    [nodes,issue,view.region,t]);
  const flows = useMemo(() => {
    const all = [...edges];
    for (const {data} of index.values()) if (data.kind === 'group') {
      for (const edge of data.subgraph.edges) all.push(edge);
    }
    return flowDetails(trace,pools,all,id => index.get(id)?.data.kind,id => {
      const data = index.get(id)?.data;
      return data?.kind === 'material' ? transportPoolKeyOf(data) : undefined;
    });
  }, [trace,pools,index,edges]);
  const facts = view.region?.facts;
  const material = (id: string) => materialInfo(index,id);
  const process = (id: string) => processInfo(index,id);
  const named = (ids: string[], settings = false) => ids.filter(id => index.has(id)).map(id => () => ({
    id, settings, label: index.get(id)?.data.kind === 'process' ? process(id).name : material(id).name,
  }));
  const amount = (id: string, rate: number) => rateLabel(material(id).id,Math.abs(rate));
  const net = (id: string, rate: number) => rate === 0 ? t('overview.fixedNetZero')
    : t(rate > 0 ? 'overview.produced' : 'overview.consumed', {amount:amount(id,rate)});
  const endpoint = (row: FlowDetail) => () => {
    const id = row.materialNodeId;
    const mat = row.adjacentProcess ? process(row.adjacentProcess).name+' · '+material(id).name : material(id).name;
    const actor = row.processNodeId ? process(row.processNodeId).name : t('results.transport');
    const label = row.direction === 'produce' || row.direction === 'withdraw'
      ? actor+' → '+mat : mat+' → '+actor;
    if ('value' in row) return {id,label,value:amount(id,row.value)};
    const low = amount(id,row.min), high = amount(id,row.max);
    const value = low === high || low === t('overview.small') || high === t('overview.small')
      ? t('overview.small') : t('results.range',{low,high});
    return {id,label,value};
  };
  const totals = facts?.totals ?? [];
  const ports = facts?.ports ?? [];
  const known = new Map<string,number>();
  for (const port of ports) known.set(port.materialNodeId,(known.get(port.materialNodeId) ?? 0)+1);
  const totalsById = new Map(totals.map(total => [total.materialNodeId,total]));
  const difference = (id: string) => {
    const total = totalsById.get(id);
    if (total?.shortfall) return t('overview.short',{ amount:amount(id,total.shortfall) });
    if (total?.excess) return t('overview.excess',{ amount:amount(id,total.excess) });
    return '';
  };
  const local = ports.map(({processNodeId,materialNodeId:id,net:rate}) => () => ({
    id, label: process(processNodeId).name + ' · ' + material(id).name,
    value: net(id,rate) + (known.get(id) === 1 ? difference(id) : ''),
  }));
  for (const {materialNodeId:id,net:rate} of totals) {
    if (known.get(id) === 1) continue;
    local.push(() => ({id,label:t('overview.total',{material:material(id).name}),value:net(id,rate)+difference(id)}));
  }
  const conditions = new Map<string, () => Row>();
  const propagated: Section['rows'] = [];
  for (const chain of view.region?.chains ?? []) {
    // All counts in a connected proof can share the same support list.
    // Deduplicate by node, retaining the exact amount in the trace.
    for (const count of chain.counts) {
      const id = count.processNodeId;
      propagated.push(() => {
        const p = process(id);
        const value = Number(count.count.toPrecision(8))+' '+quantityUnit(p.unit,count.count);
        return {id,label:p.name,value:t(count.method === 'linear' ? 'overview.jointCount' : 'overview.chainCount',{value})};
      });
      for (const fixed of count.fixedProcessNodeIds) {
        if (conditions.has(fixed)) continue;
        conditions.set(fixed,() => {
          const data = index.get(fixed)?.data;
          const p = process(fixed);
          const value = data?.kind === 'process' && data.count != null
            ? (data.countInput ?? data.count)+' '+quantityUnit(p.unit,data.count) : '';
          return {id:fixed,label:p.name,settings:true,value:t('overview.chainSource',{value})};
        });
      }
      const delivered = new Set(count.deliveryMaterialNodeIds);
      for (const mat of count.materialNodeIds) {
        if (conditions.has(mat)) continue;
        conditions.set(mat,() => {
          const data = index.get(mat)?.data;
          const value = delivered.has(mat) && data?.kind === 'material' && data.externalPort?.mode === 'pin'
            ? t('overview.chainDelivery',{value:amount(mat,data.externalPort.value)})
            : t('overview.chainEquation');
          return {id:mat,label:material(mat).name,settings:true,value};
        });
      }
    }
    const contributors = new Map<string,number>();
    for (const port of chain.ports) {
      const id = port.materialNodeId;
      contributors.set(id,(contributors.get(id) ?? 0)+1);
      propagated.push(() => ({id,label:process(port.processNodeId).name+' · '+material(id).name,value:net(id,port.net)}));
    }
    for (const total of chain.totals) {
      const id = total.materialNodeId;
      const delta = total.shortfall ? t('overview.short',{amount:amount(id,total.shortfall)})
        : total.excess ? t('overview.excess',{amount:amount(id,total.excess)}) : '';
      // A single process row above already reports this exact amount.
      if (!delta && contributors.get(id) === 1 && !known.has(id)) continue;
      propagated.push(() => ({id,label:t('overview.total',{material:material(id).name}),value:net(id,total.net)+delta}));
    }
  }
  const uncertainty: Section[] = [
    { key:'pending', title:t(interrupted ? 'results.interrupted' : 'overview.pending'),
      rows:named(view.pending,true).map(get => () => {
        const row = get();
        return {...row, value:localizedIndeterminateReason(trace.nodeReasons?.[row.id])};
      }) },
    { key:'ranges', title:t('results.ranges'), hint:t('results.rangeHint'), rows:[
      ...flows.totals.map(({id,direction,value}) => () => ({
        id,label:t(direction === 'deposit' ? 'results.totalDeposits' : 'results.totalWithdrawals',{
          material:material(id).name,
        }),value:amount(id,value),
      })),
      ...flows.ranges.map(endpoint),
    ] },
    { key:'multiple', title:t('overview.multiple'), hint:t('results.multipleHint'), rows:named(view.multiple,true) },
  ];
  const sections: Section[] = [
    { key:'conditional', title:t('overview.conditional'), hint:t('overview.assumption'), rows:local },
    { key:'chain', title:t('overview.chain'), hint:t('overview.chainHint'), rows:propagated },
    { key:'support', title:t('overview.chainSupport'), rows:[...conditions.values()] },
    { key:'focus', title:t('overview.focus'), rows:named(view.focus,true) },
    { key:'affected', title:t('overview.affected'), hint:t('overview.dependent'), rows:named(view.affected) },
    ...(!issue ? uncertainty : []),
    { key:'actual', title:t(view.region ? 'overview.actual' : 'results.known'), rows:view.actual.map(row => () => {
      const id = row.nodeId;
      if (row.kind === 'scale') {
        const p = process(id);
        return { id, label:p.name, value:t('overview.scale',{amount:Number(row.value.toPrecision(8))+' '+quantityUnit(p.unit,row.value)}) };
      }
      const flows = [];
      if (row.input) flows.push(t('overview.input',{amount:amount(id,row.input)}));
      if (row.output) flows.push(t('overview.output',{amount:amount(id,row.output)}));
      return {id,label:material(id).name,value:flows.join(' · ') || t('overview.throughput',{amount:amount(id,row.flow)})};
    }) },
    { key:'links', title:t('results.links'), hint:t('results.linkHint'), rows:flows.fixed.map(endpoint) },
    ...(issue ? uncertainty : []),
    { key:'unanchored', title:t('overview.unanchored'), hint:t('overview.noAnchor'), rows:named(view.unanchored) },
  ];
  return (
    <div data-calculation-overview="" className="mt-2 divide-y divide-divider border-t border-divider text-[13px] leading-relaxed">
      {sections.filter(s => s.rows.length).map((section,i) =>
        <SectionList key={section.key} section={section} first={i === 0} inspect={inspect} />)}
    </div>
  );
}
