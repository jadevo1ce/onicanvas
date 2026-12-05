import type { Edge, Node } from '@xyflow/react';
import { iconUrl, nameOf } from '../data/database';
import { processById } from '../data/processes';
import { isTestMaterialId, TEST_DRIVER_PROCESS_ID } from '../data/testNodes';
import { activeLocale } from '../i18n';
import { localizedProcessTitle } from '../i18n/game';
import type { SupportedLocale } from '../i18n/locale';
import type { AppNodeData } from '../types';
import { localizedBuiltinSystemName } from '../data/systemTemplates';
import {
  buildEdgeCertificate,
  type EdgeCertificate,
  type EdgeCertificateEndpoint,
  type EdgeInspectionRef,
} from './edgeCertificate';

export type EdgeSelectionPresentation = {
  sourceName: string;
  targetName: string;
  sourceIcon: string;
  targetIcon: string;
  route: string;
  shortName: string;
  /** Stable endpoint semantics used to relocalize an already-open inspector. */
  localization?: Readonly<{
    source: EdgeCertificateEndpoint;
    target: EdgeCertificateEndpoint;
    semantic: EdgeCertificate['semantic'];
    direction?: EdgeCertificate['values']['direction'];
    title: string;
  }>;
};

const FALLBACK_ICON = '/oni-icons/ui/tool/box.png';

function endpointIcon(endpoint: EdgeCertificateEndpoint): string {
  if (endpoint.kind === 'material' && endpoint.materialId) return iconUrl(endpoint.materialId);
  if (endpoint.kind === 'process' && endpoint.processId) {
    const process = processById.get(endpoint.processId);
    return process?.iconSrc ?? (process ? iconUrl(process.entityId) : FALLBACK_ICON);
  }
  return FALLBACK_ICON;
}

type ShortNameInput = Readonly<{
  semantic: EdgeCertificate['semantic'];
  values: Readonly<{ direction?: EdgeCertificate['values']['direction'] }>;
  title: string;
}>;

function shortName(
  certificate: ShortNameInput,
  sourceName: string,
  targetName: string,
  locale: SupportedLocale,
): string {
  const output = locale === 'en' ? 'Output' : '产出';
  const input = locale === 'en' ? 'Input' : '投入';
  const conversion = locale === 'en' ? 'Conversion' : '转化';
  if (certificate.semantic === 'material-flow' || certificate.semantic === 'thermal') {
    if (certificate.values.direction === 'output') return locale === 'en' ? `${targetName} ${output}` : `${targetName}${output}`;
    if (certificate.values.direction === 'input') return locale === 'en' ? `${sourceName} ${input}` : `${sourceName}${input}`;
  }
  if (certificate.semantic === 'hidden-conversion') return locale === 'en' ? `${targetName} ${conversion}` : `${targetName}${conversion}`;
  if (certificate.semantic === 'logistics') {
    return locale === 'en' && /[\u3400-\u9fff]/u.test(certificate.title)
      ? `${sourceName} → ${targetName}`
      : certificate.title;
  }
  return `${sourceName} → ${targetName}`;
}

function endpointName(endpoint: EdgeCertificateEndpoint, locale: SupportedLocale): string {
  if (endpoint.kind === 'group') {
    return localizedBuiltinSystemName(
      endpoint.name,
      endpoint.systemTemplateId,
      locale,
      endpoint.systemNameMode,
    );
  }
  if (locale !== 'en') return endpoint.name;
  if (endpoint.kind === 'material' && endpoint.materialId) {
    return isTestMaterialId(endpoint.materialId) ? endpoint.name : nameOf(endpoint.materialId);
  }
  if (endpoint.kind === 'process' && endpoint.processId) {
    if (endpoint.processId === TEST_DRIVER_PROCESS_ID) return endpoint.name;
    const process = processById.get(endpoint.processId);
    return process ? localizedProcessTitle(process, endpoint.name, { locale }) : endpoint.name;
  }
  return endpoint.name;
}

/** Re-localize cached edge presentation when the language changes in-place. */
export function localizeEdgeSelectionPresentation(
  presentation: EdgeSelectionPresentation,
  locale: SupportedLocale,
): EdgeSelectionPresentation {
  const context = presentation.localization;
  if (!context) return presentation;
  const sourceName = endpointName(context.source, locale);
  const targetName = endpointName(context.target, locale);
  const certificate: ShortNameInput = {
    semantic: context.semantic,
    values: { direction: context.direction },
    title: context.title,
  };
  return Object.freeze({
    ...presentation,
    sourceName,
    targetName,
    route: `${sourceName} → ${targetName}`,
    shortName: shortName(certificate, sourceName, targetName, locale),
  });
}

/** Header and bottom-bar labels/icons for the currently selected edge. */
export function buildEdgeSelectionPresentation(
  nodes: readonly Node<AppNodeData>[],
  edges: readonly Edge[],
  ref: EdgeInspectionRef,
): EdgeSelectionPresentation | null {
  const result = buildEdgeCertificate(nodes, edges, ref);
  if (!result.ok) return null;
  const { certificate } = result;
  const presentation: EdgeSelectionPresentation = {
    sourceName: certificate.source.name,
    targetName: certificate.target.name,
    sourceIcon: endpointIcon(certificate.source),
    targetIcon: endpointIcon(certificate.target),
    route: `${certificate.source.name} → ${certificate.target.name}`,
    shortName: shortName(certificate, certificate.source.name, certificate.target.name, 'zh-CN'),
    localization: Object.freeze({
      source: certificate.source,
      target: certificate.target,
      semantic: certificate.semantic,
      ...(certificate.values.direction ? { direction: certificate.values.direction } : {}),
      title: certificate.title,
    }),
  };
  return localizeEdgeSelectionPresentation(presentation, activeLocale());
}
