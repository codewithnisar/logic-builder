import { validateExpressionSyntax } from '../../engine/expressionParser';
import { validateFlowchart } from '../../engine/validator';
import type { FlowchartNode, FlowchartProject } from '../../types/flowchart';
import {
  CURRENT_CANONICAL_SCHEMA,
  resolveAdapterAndExtract,
} from './adapters';
import { normalizeImportedNode } from './blockRegistry';
import { normalizeAndValidateImportedEdges } from './edgeNormalizer';
import {
  MAX_IMPORT_EDGES,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_NODES,
  isPlainObject,
  safeCloneJsonValue,
  sanitizeImportedJsonStructure,
} from './sanitizer';
import {
  ImportCompatibilityError,
  type DetectedFormatInfo,
  type ImportAnalysisReport,
  type ImportConversionRecord,
  type ImportDiagnostic,
  type ImportFormatAdapter,
} from './types';

function collectExpressionDiagnostics(nodes: FlowchartNode[]): ImportDiagnostic[] {
  const diags: ImportDiagnostic[] = [];

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const d = node.data;

    const checkExpr = (expr: string | undefined, field: string) => {
      if (expr === undefined) return;
      const err = validateExpressionSyntax(expr);
      if (err) {
        diags.push({
          code: 'INVALID_EXPRESSION',
          severity: 'warning',
          category: 'warning',
          nodeId: node.id,
          path: `$.nodes[${i}].data.${field}`,
          originalValue: expr,
          message: `Block "${d.label}" (${node.id}) has an invalid ${field}: ${err}`,
          recoveryAction: `Open "${d.label}" in the Properties Panel after import and fix "${field}".`,
        });
      }
    };

    switch (d.blockType) {
      case 'output':
        checkExpr(d.outputExpression, 'outputExpression');
        break;
      case 'process':
        checkExpr(d.expression, 'expression');
        break;
      case 'variable':
        checkExpr(d.initialValue, 'initialValue');
        break;
      case 'if':
      case 'ifElse':
      case 'whileLoop':
      case 'doWhileLoop':
        if (d.conditionMode === 'expression') {
          checkExpr(d.conditionExpression, 'conditionExpression');
        } else {
          if (d.conditionVariable !== undefined) {
            checkExpr(d.conditionVariable, 'conditionVariable');
          }
          if (d.conditionValue !== undefined) {
            checkExpr(d.conditionValue, 'conditionValue');
          }
        }
        break;
      case 'switch':
        checkExpr(d.switchVariable, 'switchVariable');
        break;
      case 'forLoop':
        checkExpr(d.loopInitialValue, 'loopInitialValue');
        checkExpr(d.loopTargetValue, 'loopTargetValue');
        checkExpr(d.loopStep, 'loopStep');
        break;
      case 'customFunction':
        checkExpr(d.functionBodyExpr, 'functionBodyExpr');
        break;
    }
  }

  return diags;
}

function finalizeReport(
  format: DetectedFormatInfo,
  nodeCount: number,
  edgeCount: number,
  conversions: ImportConversionRecord[],
  diagnostics: ImportDiagnostic[],
  project: FlowchartProject | null
): ImportAnalysisReport {
  const warnings = diagnostics.filter((d) => d.severity === 'warning');
  const errors = diagnostics.filter((d) => d.severity === 'error');
  const validation = project ? validateFlowchart(project.nodes, project.edges) : null;

  return {
    ok: errors.length === 0 && project !== null,
    format,
    nodeCount,
    edgeCount,
    conversions,
    diagnostics,
    warnings,
    errors,
    project: errors.length === 0 ? project : null,
    validation,
  };
}

export function analyzeImportedProjectObject(
  parsedUnknown: unknown,
  extraAdapters: ImportFormatAdapter[] = []
): ImportAnalysisReport {
  const defaultFormat: DetectedFormatInfo = {
    adapterId: 'unknown',
    formatName: 'Unrecognized JSON',
    schemaVersion: 'unknown',
    confidence: 'unsupported',
  };

  // Security Sanitization: depth + prototype pollution
  const sanitized = sanitizeImportedJsonStructure(parsedUnknown);
  if (sanitized.error) {
    return finalizeReport(defaultFormat, 0, 0, [], [sanitized.error], null);
  }

  if (!isPlainObject(sanitized.value)) {
    return finalizeReport(
      defaultFormat,
      0,
      0,
      [],
      [
        {
          code: 'UNKNOWN_SCHEMA',
          severity: 'error',
          category: 'blocking',
          path: '$',
          originalValue: typeof sanitized.value,
          message: 'Invalid project JSON format: expected a top-level object.',
          recoveryAction: 'Provide a JSON object representing a Logic Builder project.',
        },
      ],
      null
    );
  }

  const parsedSafe = safeCloneJsonValue(sanitized.value);
  const { format, extracted, diagnostic: adapterDiag } = resolveAdapterAndExtract(
    parsedSafe,
    extraAdapters
  );

  if (adapterDiag || !extracted) {
    return finalizeReport(
      format,
      0,
      0,
      [],
      adapterDiag ? [adapterDiag] : [],
      null
    );
  }

  const diagnostics: ImportDiagnostic[] = [];
  const conversions: ImportConversionRecord[] = [...extracted.conversions];

  for (const conv of extracted.conversions) {
    if (conv.target === 'schema') {
      diagnostics.push({
        code: 'SCHEMA_MIGRATED',
        severity: 'info',
        category: 'conversion',
        path: '$',
        originalValue: conv.from,
        message: conv.detail,
        recoveryAction: `Will be saved in canonical "${CURRENT_CANONICAL_SCHEMA}" format upon import.`,
      });
    }
  }

  if (extracted.name !== undefined && typeof extracted.name !== 'string') {
    diagnostics.push({
      code: 'UNKNOWN_SCHEMA',
      severity: 'error',
      category: 'blocking',
      path: '$.name',
      originalValue: extracted.name,
      message: 'Invalid project metadata: "name" must be a string.',
      recoveryAction: 'Set project "name" to a text string.',
    });
    return finalizeReport(
      format,
      extracted.nodes.length,
      extracted.edges.length,
      conversions,
      diagnostics,
      null
    );
  }

  if (
    extracted.description !== undefined &&
    typeof extracted.description !== 'string'
  ) {
    diagnostics.push({
      code: 'UNKNOWN_SCHEMA',
      severity: 'error',
      category: 'blocking',
      path: '$.description',
      originalValue: extracted.description,
      message: 'Invalid project metadata: "description" must be a string.',
      recoveryAction: 'Set project "description" to a text string.',
    });
    return finalizeReport(
      format,
      extracted.nodes.length,
      extracted.edges.length,
      conversions,
      diagnostics,
      null
    );
  }

  if (extracted.nodes.length > MAX_IMPORT_NODES) {
    diagnostics.push({
      code: 'RESOURCE_LIMIT_EXCEEDED',
      severity: 'error',
      category: 'blocking',
      path: '$.nodes',
      originalValue: extracted.nodes.length,
      message: `Import rejected: node count (${extracted.nodes.length}) exceeds safety limit (${MAX_IMPORT_NODES}).`,
      recoveryAction: `Split the flowchart into smaller projects with at most ${MAX_IMPORT_NODES} blocks.`,
    });
    return finalizeReport(
      format,
      extracted.nodes.length,
      extracted.edges.length,
      conversions,
      diagnostics,
      null
    );
  }

  if (extracted.edges.length > MAX_IMPORT_EDGES) {
    diagnostics.push({
      code: 'RESOURCE_LIMIT_EXCEEDED',
      severity: 'error',
      category: 'blocking',
      path: '$.edges',
      originalValue: extracted.edges.length,
      message: `Import rejected: edge count (${extracted.edges.length}) exceeds safety limit (${MAX_IMPORT_EDGES}).`,
      recoveryAction: `Reduce edge count below ${MAX_IMPORT_EDGES}.`,
    });
    return finalizeReport(
      format,
      extracted.nodes.length,
      extracted.edges.length,
      conversions,
      diagnostics,
      null
    );
  }

  if (extracted.nodes.length === 0) {
    diagnostics.push({
      code: 'EMPTY_PROJECT',
      severity: 'warning',
      category: 'warning',
      path: '$.nodes',
      message: 'Imported flowchart contains 0 blocks (empty canvas).',
      recoveryAction: 'Add a Start block after importing before executing.',
    });
  }

  // Group raw outgoing edges by source node for semantic node mapping
  const outgoingEdgesBySource = new Map<string, Record<string, unknown>[]>();
  for (const rawEdge of extracted.edges) {
    if (!isPlainObject(rawEdge)) continue;
    const src = rawEdge.source ?? rawEdge.sourceId ?? rawEdge.from ?? rawEdge.fromNode;
    if (typeof src === 'string' && src.trim().length > 0) {
      const list = outgoingEdgesBySource.get(src) ?? [];
      list.push(rawEdge);
      outgoingEdgesBySource.set(src, list);
    }
  }

  // Node Normalization
  const cleanNodes: FlowchartNode[] = [];
  const nodesById = new Map<string, FlowchartNode>();

  for (let i = 0; i < extracted.nodes.length; i++) {
    const res = normalizeImportedNode(extracted.nodes[i], i, {
      outgoingEdgesBySource,
    });
    conversions.push(...res.conversions);
    diagnostics.push(...res.diagnostics);

    for (const c of res.conversions) {
      diagnostics.push({
        code: c.from === 'missing label' ? 'PROPERTY_NORMALIZED' : 'LEGACY_BLOCK_MAPPED',
        severity: 'info',
        category: 'conversion',
        nodeId: c.id,
        path: `$.nodes[${i}]`,
        originalValue: c.from,
        message: c.detail,
        recoveryAction: 'Review the converted block in the editor if needed.',
      });
    }

    if (!res.node) {
      continue;
    }

    if (nodesById.has(res.node.id)) {
      diagnostics.push({
        code: 'DUPLICATE_NODE_ID',
        severity: 'error',
        category: 'blocking',
        nodeId: res.node.id,
        path: `$.nodes[${i}].id`,
        originalValue: res.node.id,
        message: `Duplicate node ID "${res.node.id}" at index ${i}.`,
        recoveryAction: `Ensure every node in "nodes" has a unique ID.`,
      });
      continue;
    }

    nodesById.set(res.node.id, res.node);
    cleanNodes.push(res.node);
  }

  // If node normalization already found blocking errors, return early cleanly
  // (note: if all valid nodes are checked, edge validation still runs only if no blocking node errors
  // so invalid node index errors surface cleanly first)
  if (diagnostics.some((d) => d.severity === 'error')) {
    return finalizeReport(
      format,
      extracted.nodes.length,
      extracted.edges.length,
      conversions,
      diagnostics,
      null
    );
  }

  // Edge Normalization & Branch Validation
  const edgeRes = normalizeAndValidateImportedEdges(extracted.edges, nodesById);
  conversions.push(...edgeRes.conversions);
  diagnostics.push(...edgeRes.diagnostics);

  for (const c of edgeRes.conversions) {
    diagnostics.push({
      code: 'PROPERTY_NORMALIZED',
      severity: 'info',
      category: 'conversion',
      edgeId: c.id,
      message: c.detail,
      recoveryAction: 'Connection normalized automatically.',
    });
  }

  if (edgeRes.hasBlockingErrors) {
    return finalizeReport(
      format,
      extracted.nodes.length,
      extracted.edges.length,
      conversions,
      diagnostics,
      null
    );
  }

  // Expression Semantic Validation (non-blocking warnings + surfaced in preview)
  const exprDiags = collectExpressionDiagnostics(cleanNodes);
  diagnostics.push(...exprDiags);

  const now = new Date().toISOString();
  const projectName =
    typeof extracted.name === 'string' && extracted.name.trim().length > 0
      ? extracted.name.trim()
      : 'Imported Flowchart';
  const projectDesc =
    typeof extracted.description === 'string'
      ? extracted.description
      : 'Imported JSON diagram';

  const canonicalProject: FlowchartProject = {
    id: `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: projectName,
    description: projectDesc,
    nodes: cleanNodes,
    edges: edgeRes.edges,
    createdAt: now,
    updatedAt: now,
    executionCount: 0,
    ...(typeof extracted.templateId === 'string'
      ? { templateId: extracted.templateId }
      : {}),
  };

  return finalizeReport(
    format,
    cleanNodes.length,
    edgeRes.edges.length,
    conversions,
    diagnostics,
    canonicalProject
  );
}

export function createOversizedImportReport(fileSizeBytes: number): ImportAnalysisReport {
  return finalizeReport(
    {
      adapterId: 'unknown',
      formatName: 'Oversized File',
      schemaVersion: 'unknown',
      confidence: 'unsupported',
    },
    0,
    0,
    [],
    [
      {
        code: 'FILE_TOO_LARGE',
        severity: 'error',
        category: 'blocking',
        path: '$',
        originalValue: fileSizeBytes,
        message: `Import rejected: file size (${Math.ceil(
          fileSizeBytes / 1024
        )} KB) exceeds maximum allowed limit (${Math.floor(
          MAX_IMPORT_FILE_BYTES / (1024 * 1024)
        )} MB).`,
        recoveryAction:
          'Export a smaller Logic Builder JSON project without embedded blobs.',
      },
    ],
    null
  );
}

export function analyzeImportedProjectJson(
  rawText: string,
  extraAdapters: ImportFormatAdapter[] = []
): ImportAnalysisReport {
  const defaultFormat: DetectedFormatInfo = {
    adapterId: 'unknown',
    formatName: 'Invalid File',
    schemaVersion: 'unknown',
    confidence: 'unsupported',
  };

  if (typeof rawText !== 'string') {
    return finalizeReport(
      defaultFormat,
      0,
      0,
      [],
      [
        {
          code: 'INVALID_JSON_SYNTAX',
          severity: 'error',
          category: 'blocking',
          path: '$',
          message: 'The selected file does not contain valid JSON.',
          recoveryAction: 'Select a valid UTF-8 .json file.',
        },
      ],
      null
    );
  }

  if (rawText.length > MAX_IMPORT_FILE_BYTES) {
    return createOversizedImportReport(rawText.length);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return finalizeReport(
      defaultFormat,
      0,
      0,
      [],
      [
        {
          code: 'INVALID_JSON_SYNTAX',
          severity: 'error',
          category: 'blocking',
          path: '$',
          message: 'The selected file does not contain valid JSON.',
          recoveryAction: 'Fix JSON syntax errors (trailing commas, quotes, brackets) and retry.',
        },
      ],
      null
    );
  }

  return analyzeImportedProjectObject(parsed, extraAdapters);
}

export function importProjectFromJsonStrict(
  rawText: string,
  extraAdapters: ImportFormatAdapter[] = []
): FlowchartProject {
  const report = analyzeImportedProjectJson(rawText, extraAdapters);
  if (!report.ok || !report.project) {
    const firstError =
      report.errors[0]?.message ?? 'Failed to import flowchart JSON.';
    throw new ImportCompatibilityError(firstError, report);
  }
  return report.project;
}
