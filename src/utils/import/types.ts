import type { FlowchartProject, ValidationResult } from '../../types/flowchart';

export type ImportDiagnosticSeverity = 'info' | 'warning' | 'error';

export type ImportDiagnosticCategory =
  | 'conversion'
  | 'warning'
  | 'blocking'
  | 'unsupported_format';

export type ImportDiagnosticCode =
  | 'INVALID_JSON_SYNTAX'
  | 'FILE_TOO_LARGE'
  | 'EXCESSIVE_NESTING'
  | 'RESOURCE_LIMIT_EXCEEDED'
  | 'PROTOTYPE_POLLUTION_RISK'
  | 'UNKNOWN_SCHEMA'
  | 'UNSUPPORTED_EXTERNAL_FORMAT'
  | 'EMPTY_PROJECT'
  | 'UNSUPPORTED_BLOCK_TYPE'
  | 'INVALID_NODE_STRUCTURE'
  | 'MISSING_NODE_ID'
  | 'DUPLICATE_NODE_ID'
  | 'INVALID_EDGE_STRUCTURE'
  | 'DUPLICATE_EDGE_ID'
  | 'INVALID_EDGE_REFERENCE'
  | 'INVALID_BRANCH_HANDLE'
  | 'MISSING_REQUIRED_PROPERTY'
  | 'AMBIGUOUS_CONDITION'
  | 'AMBIGUOUS_LOOP'
  | 'INVALID_EXPRESSION'
  | 'LEGACY_BLOCK_MAPPED'
  | 'PROPERTY_NORMALIZED'
  | 'SCHEMA_MIGRATED';

export interface ImportDiagnostic {
  code: ImportDiagnosticCode;
  severity: ImportDiagnosticSeverity;
  category: ImportDiagnosticCategory;
  nodeId?: string;
  edgeId?: string;
  path?: string;
  originalValue?: unknown;
  message: string;
  recoveryAction: string;
}

export interface ImportConversionRecord {
  target: 'schema' | 'node' | 'edge';
  id?: string;
  from: string;
  to: string;
  detail: string;
}

export interface DetectedFormatInfo {
  adapterId: string;
  formatName: string;
  schemaVersion: string;
  confidence: 'exact' | 'inferred' | 'unsupported';
  migratedFrom?: string;
}

export interface RawExtractedDiagram {
  name?: unknown;
  description?: unknown;
  templateId?: unknown;
  nodes: unknown[];
  edges: unknown[];
  conversions: ImportConversionRecord[];
}

export interface ImportFormatAdapter {
  id: string;
  name: string;
  detect(parsed: Record<string, unknown>): DetectedFormatInfo | null;
  extract(parsed: Record<string, unknown>): RawExtractedDiagram;
}

export interface ImportAnalysisReport {
  ok: boolean;
  format: DetectedFormatInfo;
  nodeCount: number;
  edgeCount: number;
  conversions: ImportConversionRecord[];
  diagnostics: ImportDiagnostic[];
  warnings: ImportDiagnostic[];
  errors: ImportDiagnostic[];
  project: FlowchartProject | null;
  validation: ValidationResult | null;
}

export class ImportCompatibilityError extends Error {
  public readonly report: ImportAnalysisReport;
  public readonly diagnostics: ImportDiagnostic[];

  constructor(message: string, report: ImportAnalysisReport) {
    super(message);
    this.name = 'ImportCompatibilityError';
    this.report = report;
    this.diagnostics = report.diagnostics;
  }
}
