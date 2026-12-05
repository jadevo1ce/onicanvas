import { useTranslation } from 'react-i18next';
import { nameOf } from '../../data/database';
import { flowToGs } from '../../units/flowPresentation';
import { driverEdgeGroup, driverOf } from '../../driverPortState';
import { locateGraphAtPath, type EdgeInspectionRef } from '../../explain/edgeCertificate';
import { useStore } from '../../store';
import { Port } from '../recipe/RecipeFlow';
import { buildLegacyEdgeTextTerms, localizeLegacyEdgeText } from '../edges/localizeLegacyEdgeText';

export function EdgePortSettings({ reference, onViewCalculation }: {
  reference: EdgeInspectionRef;
  onViewCalculation: () => void;
}) {
  const { t, i18n } = useTranslation('calculation');
  const { t: detailT } = useTranslation('detail');
  const nodes = useStore((state) => state.nodes);
  const edges = useStore((state) => state.edges);
  const setIgnored = useStore((state) => state.setDriverPortIgnored);
  const location = locateGraphAtPath(nodes, edges, reference);
  if (!location.ok) return null;
  const group = driverEdgeGroup(location.location.edges, reference.edgeId);
  const first = group[0];
  if (!first) return null;
  const source = location.location.nodes.find((node) => node.id === first.source);
  if (source?.data.kind !== 'material') return null;
  const sourceMaterialId = source.data.materialId;
  const unitRate = flowToGs(sourceMaterialId, 1);
  const port = (nodeId: string, materialId: string, direction: 'input' | 'output', ignored: boolean, rate: number) => (
    <Port key={`${direction}:${nodeId}`} materialId={materialId} rate={rate} ignored={ignored}
      toggleLabel={detailT(ignored ? 'driver.restorePort' : 'driver.ignorePort', { material: nameOf(materialId) })}
      onToggle={() => setIgnored(reference, direction, nodeId, !ignored)} />
  );
  return (
    <div className="space-y-5" data-edge-port-settings>
      <div>
        <h2 className="text-[15px] font-semibold text-ink">{t('edgeSettings.title')}</h2>
        {driverOf(first)?.short && <p className="mt-1 text-[13px] font-medium text-ink/80">
          {localizeLegacyEdgeText(driverOf(first)?.short, i18n.resolvedLanguage ?? i18n.language, buildLegacyEdgeTextTerms(t))}
        </p>}
        <p className="mt-2 text-[12px] leading-6 text-ink-soft">{t('edgeSettings.hint')}</p>
      </div>
      <fieldset className="min-w-0 border border-border bg-surface-subtle p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col items-center gap-2">
            <span className="text-[11px] text-ink-soft">{t('edgeSettings.input')}</span>
            {port(first.source, sourceMaterialId, 'input', group.some((edge) => driverOf(edge)?.ignoredInput), unitRate)}
          </div>
          <span aria-hidden className="text-ink-soft">→</span>
          <div className="flex min-w-0 flex-1 flex-col items-center gap-2">
            <span className="text-[11px] text-ink-soft">{t('edgeSettings.outputs')}</span>
            <div className="flex flex-wrap justify-center gap-3">
              {group.map((edge) => {
                const target = location.location.nodes.find((node) => node.id === edge.target);
                if (target?.data.kind !== 'material') return null;
                return port(edge.target, target.data.materialId, 'output', !!driverOf(edge)?.ignoredOutput, unitRate * driverOf(edge)!.ratio);
              })}
            </div>
          </div>
        </div>
      </fieldset>
      <p className="text-[11px] leading-6 text-ink-soft">{t('edgeSettings.groupHint')}</p>
      <p className="border-l-2 border-accent/45 pl-3 text-[12px] leading-6 text-ink/80">{t('edgeSettings.restoreHint')}</p>
      <button type="button" onClick={onViewCalculation}
        className="w-full border border-border bg-surface-subtle px-4 py-3 text-left text-[13px] font-semibold text-ink hover:bg-surface-hover">
        {t('edgeSettings.viewCalculation')} <span aria-hidden className="float-right">→</span>
      </button>
    </div>
  );
}
