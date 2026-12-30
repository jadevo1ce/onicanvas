import type { FlowDiagnostic, FlowDiagnosticCode, FlowEvidence } from 'rattle-flow-engine';
export type { DiagnosticRemedy, DiagnosticRemedyAction, DiagnosticSubject, DiagnosticSubjectRole } from 'rattle-flow-engine';

export type DiagnosticCode =
  | 'provider.rocket-configuration'
  | 'topology.ambiguous-process-port'
  | 'topology.transport-direction-required'
  | FlowDiagnosticCode
  | 'thermal.flow-pending'
  | 'thermal.feedback-pending'
  | 'thermal.equation-conflict'
  | 'thermal.direction-mismatch'
  | 'thermal.invalid-state';

export type DiagnosticEvidence =
  | FlowEvidence
  | {
      kind: 'rocket-configuration';
      processNodeId: string;
      codes: string[];
      missingPorts: boolean;
    }
  | {
      kind: 'ambiguous-process-port';
      reason:
        | 'duplicate-material-connection'
        | 'ambiguous-material-variant'
        | 'shared-material-variant-node'
        | 'mismatched-material-variant'
        | 'unmatched-material-connection'
        | 'duplicate-test-port-connection';
      processNodeId: string;
      processNodeIds?: string[];
      direction: 'input' | 'output';
      materialId: string;
      identityKey: string;
      materialNodeIds: string[];
      edgeIds: string[];
      testPortId?: string;
      logicalIdentityKeys?: string[];
    }
  | {
      kind: 'thermal-flow-pending';
      processNodeId: string;
    }
  | {
      kind: 'thermal-equation';
      heatNodeIds: string[];
      variableKeys: string[];
      reason: 'variable-conflict' | 'heat-balance';
      variableNames: string[];
    }
  | {
      kind: 'thermal';
      materialNodeId: string;
      temperatureC: number;
      minC?: number;
      maxC?: number;
      message: string;
    }
  | {
      kind: 'thermal-direction';
      processNodeId: string;
      expected: 'heating' | 'cooling';
      fromC: number;
      toC: number;
      message: string;
    };

export interface AppDiagnostic extends Omit<FlowDiagnostic, 'code' | 'source' | 'evidence'> {
  code: DiagnosticCode;
  source: 'solver' | 'thermal' | 'provider' | 'topology';
  evidence: DiagnosticEvidence[];
}
