import type { SolverConstraintRef } from '../solver/linsolve';

export type DiagnosticCode =
  | 'provider.rocket-configuration'
  | 'topology.ambiguous-process-port'
  | 'topology.transport-direction-required'
  | 'solver.cycle-needs-balance'
  | 'solver.cycle-zero-only'
  | 'solver.processing-blocked'
  | 'solver.material-shortage'
  | 'solver.material-surplus'
  | 'solver.capacity-insufficient'
  | 'solver.boundary-direction'
  | 'solver.integer-infeasible'
  | 'solver.fixed-targets-incompatible'
  | 'solver.input-underutilized'
  | 'solver.unknown-infeasible'
  | 'thermal.flow-pending'
  | 'thermal.equation-conflict'
  | 'thermal.direction-mismatch'
  | 'thermal.invalid-state';

export type DiagnosticSubjectRole =
  | 'cause'
  | 'imbalanced-material'
  | 'cycle-member'
  | 'repair-target'
  | 'affected';

export interface DiagnosticSubject {
  nodeId: string;
  role: DiagnosticSubjectRole;
}

export type DiagnosticEvidence =
  | {
      kind: 'processing-blocker';
      materialNodeId: string;
      producerDriverIds: string[];
    }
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
      kind: 'constraints';
      constraints: SolverConstraintRef[];
    }
  | {
      kind: 'material-balance';
      materialNodeId: string;
      supply: number;
      demand: number;
      externalFlow: number;
    }
  | {
      kind: 'cycle';
      materialNodeIds: string[];
      driverIds: string[];
    }
  | {
      kind: 'capacity';
      processNodeId: string;
      capacity: number;
      required: number;
    }
  | {
      kind: 'boundary-direction';
      materialNodeId: string;
      configured: 'input' | 'output';
      required: 'input' | 'output';
      value?: number;
    }
  | {
      kind: 'integer';
      processNodeIds: string[];
    }
  | {
      kind: 'supply-utilization';
      materialNodeId: string;
      target: number;
      actual: number;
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

export type DiagnosticRemedyAction =
  | { kind: 'set-material-balance'; materialNodeId: string; direction: 'input' | 'output' }
  | { kind: 'release-process-count'; processNodeId: string }
  | { kind: 'release-boundary-pin'; materialNodeId: string; direction: 'input' | 'output' }
  | { kind: 'relax-boundary-direction'; materialNodeId: string; direction: 'input' | 'output' };

export interface DiagnosticRemedy {
  id: string;
  action: DiagnosticRemedyAction;
  verification: 'resolves' | 'improves' | 'unverified';
  rank: number;
  prediction?: {
    externalFlow?: {
      materialNodeId: string;
      direction: 'input' | 'output';
      value: number;
    };
    processScale?: {
      processNodeId: string;
      value: number;
    };
  };
}

export interface AppDiagnostic {
  id: string;
  code: DiagnosticCode;
  source: 'solver' | 'thermal' | 'provider' | 'topology';
  severity: 'info' | 'warning' | 'error';
  blocking: boolean;
  subjects: DiagnosticSubject[];
  evidence: DiagnosticEvidence[];
  remedies: DiagnosticRemedy[];
  /** Navigation and inspection are not claims that changing this setting resolves the graph. */
  checks?: Array<{
    nodeId: string;
    setting: 'all' | 'supply' | 'demand' | 'direction' | 'quantity';
    confidence: 'confirmed' | 'review';
  }>;
}
