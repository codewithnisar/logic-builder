import type { EdgeCurveType, FlowchartEdge, FlowchartNode } from '../../types/flowchart';
import { resolveBranchToken } from './blockRegistry';
import { isPlainObject } from './sanitizer';
import type { ImportConversionRecord, ImportDiagnostic } from './types';

const VALID_EDGE_TYPES = new Set<EdgeCurveType>([
  'smoothstep',
  'default',
  'straight',
]);

const LOOP_BODY_TOKENS = new Set(['body', 'loop', 'yes', 'true', 'repeat']);
const LOOP_EXIT_TOKENS = new Set(['exit', 'done', 'no', 'false', 'end', 'after']);

function resolveLoopBranchToken(
  value: unknown
): 'body' | 'exit' | 'unrecognized' | null {
  if (typeof value !== 'string') return null;
  const norm = value.trim().toLowerCase();
  if (!norm || norm === 'out') return null;
  if (LOOP_BODY_TOKENS.has(norm)) return 'body';
  if (LOOP_EXIT_TOKENS.has(norm)) return 'exit';
  return 'unrecognized';
}

export interface EdgeNormalizationResult {
  edges: FlowchartEdge[];
  conversions: ImportConversionRecord[];
  diagnostics: ImportDiagnostic[];
  hasBlockingErrors: boolean;
}

export function normalizeAndValidateImportedEdges(
  rawEdges: unknown[],
  nodesById: Map<string, FlowchartNode>
): EdgeNormalizationResult {
  const cleanEdges: FlowchartEdge[] = [];
  const conversions: ImportConversionRecord[] = [];
  const diagnostics: ImportDiagnostic[] = [];
  const seenEdgeIds = new Set<string>();
  const outgoingCountBySource = new Map<string, number>();

  // Pre-count outgoing edges per source node for branch disambiguation
  for (const rawEdge of rawEdges) {
    if (!isPlainObject(rawEdge)) continue;
    const src = rawEdge.source ?? rawEdge.sourceId ?? rawEdge.from ?? rawEdge.fromNode;
    if (typeof src === 'string' && src.trim().length > 0) {
      outgoingCountBySource.set(src, (outgoingCountBySource.get(src) ?? 0) + 1);
    }
  }

  const usedHandlesBySource = new Map<string, Set<string>>();

  for (let i = 0; i < rawEdges.length; i++) {
    const rawEdge = rawEdges[i];
    if (!isPlainObject(rawEdge)) {
      diagnostics.push({
        code: 'INVALID_EDGE_STRUCTURE',
        severity: 'error',
        category: 'blocking',
        path: `$.edges[${i}]`,
        originalValue: rawEdge,
        message: `Invalid edge at index ${i}: expected an object.`,
        recoveryAction: 'Each item in "edges" must be a JSON object.',
      });
      continue;
    }

    let edgeId: string;
    if (rawEdge.id === undefined || (typeof rawEdge.id === 'string' && rawEdge.id.trim() === '')) {
      edgeId = `edge_import_${i + 1}`;
      conversions.push({
        target: 'edge',
        id: edgeId,
        from: 'missing edge.id',
        to: edgeId,
        detail: `Generated unique ID "${edgeId}" for edge at index ${i}.`,
      });
    } else if (typeof rawEdge.id === 'number' && Number.isFinite(rawEdge.id)) {
      edgeId = String(rawEdge.id);
    } else if (typeof rawEdge.id === 'string') {
      edgeId = rawEdge.id;
    } else {
      diagnostics.push({
        code: 'INVALID_EDGE_STRUCTURE',
        severity: 'error',
        category: 'blocking',
        path: `$.edges[${i}].id`,
        originalValue: rawEdge.id,
        message: `Invalid edge at index ${i}: missing or invalid edge ID.`,
        recoveryAction: 'Provide a string edge ID.',
      });
      continue;
    }

    if (seenEdgeIds.has(edgeId)) {
      let suffix = 2;
      let candidateId = `${edgeId}__${suffix}`;
      while (seenEdgeIds.has(candidateId)) {
        suffix++;
        candidateId = `${edgeId}__${suffix}`;
      }
      diagnostics.push({
        code: 'DUPLICATE_EDGE_ID',
        severity: 'warning',
        category: 'warning',
        edgeId: candidateId,
        path: `$.edges[${i}].id`,
        originalValue: edgeId,
        message: `Duplicate edge ID "${edgeId}" at index ${i} was safely renamed to "${candidateId}".`,
        recoveryAction: 'No action required; unique edge IDs were assigned automatically.',
      });
      conversions.push({
        target: 'edge',
        id: candidateId,
        from: edgeId,
        to: candidateId,
        detail: `Deduplicated duplicate edge ID "${edgeId}" → "${candidateId}".`,
      });
      edgeId = candidateId;
    }
    seenEdgeIds.add(edgeId);

    const sourceRaw =
      rawEdge.source ?? rawEdge.sourceId ?? rawEdge.from ?? rawEdge.fromNode;
    if (typeof sourceRaw !== 'string' || sourceRaw.trim().length === 0) {
      diagnostics.push({
        code: 'INVALID_EDGE_REFERENCE',
        severity: 'error',
        category: 'blocking',
        edgeId,
        path: `$.edges[${i}].source`,
        originalValue: sourceRaw,
        message: `Invalid edge "${edgeId}" at index ${i}: missing source node ID.`,
        recoveryAction: 'Set "source" to the ID of an existing node.',
      });
      continue;
    }
    if (rawEdge.source === undefined) {
      conversions.push({
        target: 'edge',
        id: edgeId,
        from: 'sourceId/from',
        to: 'source',
        detail: `Normalized edge "${edgeId}" source reference "${sourceRaw}".`,
      });
    }

    const targetRaw =
      rawEdge.target ?? rawEdge.targetId ?? rawEdge.to ?? rawEdge.toNode;
    if (typeof targetRaw !== 'string' || targetRaw.trim().length === 0) {
      diagnostics.push({
        code: 'INVALID_EDGE_REFERENCE',
        severity: 'error',
        category: 'blocking',
        edgeId,
        path: `$.edges[${i}].target`,
        originalValue: targetRaw,
        message: `Invalid edge "${edgeId}" at index ${i}: missing target node ID.`,
        recoveryAction: 'Set "target" to the ID of an existing node.',
      });
      continue;
    }
    if (rawEdge.target === undefined) {
      conversions.push({
        target: 'edge',
        id: edgeId,
        from: 'targetId/to',
        to: 'target',
        detail: `Normalized edge "${edgeId}" target reference "${targetRaw}".`,
      });
    }

    const sourceNode = nodesById.get(sourceRaw);
    if (!sourceNode) {
      diagnostics.push({
        code: 'INVALID_EDGE_REFERENCE',
        severity: 'error',
        category: 'blocking',
        edgeId,
        path: `$.edges[${i}].source`,
        originalValue: sourceRaw,
        message: `Invalid edge "${edgeId}" at index ${i}: source node "${sourceRaw}" does not exist.`,
        recoveryAction: `Ensure node "${sourceRaw}" exists in "nodes" or update edge "${edgeId}".`,
      });
      continue;
    }

    const targetNode = nodesById.get(targetRaw);
    if (!targetNode) {
      diagnostics.push({
        code: 'INVALID_EDGE_REFERENCE',
        severity: 'error',
        category: 'blocking',
        edgeId,
        path: `$.edges[${i}].target`,
        originalValue: targetRaw,
        message: `Invalid edge "${edgeId}" at index ${i}: target node "${targetRaw}" does not exist.`,
        recoveryAction: `Ensure node "${targetRaw}" exists in "nodes" or update edge "${edgeId}".`,
      });
      continue;
    }

    if (sourceRaw === targetRaw) {
      diagnostics.push({
        code: 'INVALID_EDGE_REFERENCE',
        severity: 'error',
        category: 'blocking',
        edgeId,
        nodeId: sourceRaw,
        path: `$.edges[${i}]`,
        message: `Invalid edge "${edgeId}" at index ${i}: node "${sourceRaw}" cannot connect directly to itself.`,
        recoveryAction: 'Route loops through a loop body block instead of a direct self-edge.',
      });
      continue;
    }

    if (sourceNode.data.blockType === 'end') {
      diagnostics.push({
        code: 'INVALID_BRANCH_HANDLE',
        severity: 'error',
        category: 'blocking',
        edgeId,
        nodeId: sourceRaw,
        path: `$.edges[${i}].source`,
        message: `Invalid edge "${edgeId}" at index ${i}: End block "${sourceRaw}" cannot have outgoing connections.`,
        recoveryAction: 'Remove outgoing edges from the End block.',
      });
      continue;
    }

    if (targetNode.data.blockType === 'start') {
      diagnostics.push({
        code: 'INVALID_BRANCH_HANDLE',
        severity: 'error',
        category: 'blocking',
        edgeId,
        nodeId: targetRaw,
        path: `$.edges[${i}].target`,
        message: `Invalid edge "${edgeId}" at index ${i}: Start block "${targetRaw}" cannot have incoming connections.`,
        recoveryAction: 'Remove incoming edges targeting the Start block.',
      });
      continue;
    }

    const rawSourceHandle =
      rawEdge.sourceHandle ??
      rawEdge.fromHandle ??
      rawEdge.sourcePort ??
      rawEdge.fromPort;
    if (
      rawSourceHandle !== undefined &&
      rawSourceHandle !== null &&
      typeof rawSourceHandle !== 'string'
    ) {
      diagnostics.push({
        code: 'INVALID_BRANCH_HANDLE',
        severity: 'error',
        category: 'blocking',
        edgeId,
        path: `$.edges[${i}].sourceHandle`,
        originalValue: rawSourceHandle,
        message: `Invalid edge "${edgeId}" at index ${i}: sourceHandle must be a string.`,
        recoveryAction: 'Set sourceHandle to a string or omit it.',
      });
      continue;
    }

    const rawTargetHandle =
      rawEdge.targetHandle ??
      rawEdge.toHandle ??
      rawEdge.targetPort ??
      rawEdge.toPort;
    if (
      rawTargetHandle !== undefined &&
      rawTargetHandle !== null &&
      typeof rawTargetHandle !== 'string'
    ) {
      diagnostics.push({
        code: 'INVALID_BRANCH_HANDLE',
        severity: 'error',
        category: 'blocking',
        edgeId,
        path: `$.edges[${i}].targetHandle`,
        originalValue: rawTargetHandle,
        message: `Invalid edge "${edgeId}" at index ${i}: targetHandle must be a string.`,
        recoveryAction: 'Set targetHandle to "in" or omit it.',
      });
      continue;
    }

    if (
      rawEdge.label !== undefined &&
      rawEdge.label !== null &&
      typeof rawEdge.label !== 'string'
    ) {
      diagnostics.push({
        code: 'INVALID_EDGE_STRUCTURE',
        severity: 'error',
        category: 'blocking',
        edgeId,
        path: `$.edges[${i}].label`,
        originalValue: rawEdge.label,
        message: `Invalid edge "${edgeId}" at index ${i}: label must be a string.`,
        recoveryAction: 'Set edge label to a string or omit it.',
      });
      continue;
    }

    const rawLabel =
      typeof rawEdge.label === 'string'
        ? rawEdge.label
        : isPlainObject(rawEdge.data) && typeof rawEdge.data.label === 'string'
        ? rawEdge.data.label
        : undefined;

    const rawBranchMeta =
      isPlainObject(rawEdge.data) && typeof rawEdge.data.branch === 'string'
        ? rawEdge.data.branch
        : undefined;

    // Resolve and validate sourceHandle based on source block type
    const srcType = sourceNode.data.blockType;
    let normalizedSourceHandle = 'out';

    if (srcType === 'if' || srcType === 'ifElse') {
      const totalOut = outgoingCountBySource.get(sourceRaw) ?? 0;
      if (totalOut > 2) {
        diagnostics.push({
          code: 'AMBIGUOUS_CONDITION',
          severity: 'error',
          category: 'blocking',
          edgeId,
          nodeId: sourceRaw,
          path: `$.edges[${i}]`,
          message: `Invalid node "${sourceRaw}": conditional block has ${totalOut} outgoing connections, but at most 2 branches (true/false) are supported.`,
          recoveryAction: 'Keep at most one TRUE and one FALSE branch, or use a Switch block.',
        });
        continue;
      }

      const handleTok = resolveBranchToken(rawSourceHandle);
      if (handleTok === 'unrecognized') {
        diagnostics.push({
          code: 'INVALID_BRANCH_HANDLE',
          severity: 'error',
          category: 'blocking',
          edgeId,
          nodeId: sourceRaw,
          path: `$.edges[${i}].sourceHandle`,
          originalValue: rawSourceHandle,
          message: `Invalid edge "${edgeId}": conditional block "${sourceRaw}" has unsupported outgoing handle "${String(
            rawSourceHandle
          )}".`,
          recoveryAction: 'Use "true" or "false" (or "yes"/"no"/"else").',
        });
        continue;
      }

      if (handleTok === 'true' || handleTok === 'false') {
        normalizedSourceHandle = handleTok;
      } else {
        const dataTok = resolveBranchToken(rawBranchMeta);
        const labelTok = resolveBranchToken(rawLabel);
        const validData = dataTok === 'true' || dataTok === 'false' ? dataTok : null;
        const validLabel = labelTok === 'true' || labelTok === 'false' ? labelTok : null;
        if (validData && validLabel && validData !== validLabel) {
          diagnostics.push({
            code: 'AMBIGUOUS_CONDITION',
            severity: 'error',
            category: 'blocking',
            edgeId,
            nodeId: sourceRaw,
            path: `$.edges[${i}]`,
            message: `Invalid edge "${edgeId}": conflicting branch metadata ("${String(
              rawBranchMeta
            )}" vs "${String(rawLabel)}") on node "${sourceRaw}".`,
            recoveryAction: 'Ensure edge sourceHandle, data.branch, and label agree on true/false.',
          });
          continue;
        }
        if (validData) {
          normalizedSourceHandle = validData;
        } else if (validLabel) {
          normalizedSourceHandle = validLabel;
        } else if (totalOut === 1) {
          normalizedSourceHandle = 'true';
        } else {
          diagnostics.push({
            code: 'AMBIGUOUS_CONDITION',
            severity: 'error',
            category: 'blocking',
            edgeId,
            nodeId: sourceRaw,
            path: `$.edges[${i}].sourceHandle`,
            message: `Invalid node "${sourceRaw}": conditional block has ${totalOut} outgoing branches with ambiguous handles. Specify true/false (or yes/no/else) on each edge.`,
            recoveryAction: 'Set sourceHandle to "true" and "false" on outgoing conditional edges.',
          });
          continue;
        }
      }
    } else if (
      srcType === 'forLoop' ||
      srcType === 'whileLoop' ||
      srcType === 'doWhileLoop'
    ) {
      const totalOut = outgoingCountBySource.get(sourceRaw) ?? 0;
      if (totalOut > 2) {
        diagnostics.push({
          code: 'AMBIGUOUS_LOOP',
          severity: 'error',
          category: 'blocking',
          edgeId,
          nodeId: sourceRaw,
          path: `$.edges[${i}]`,
          message: `Invalid loop "${sourceRaw}": loop block has ${totalOut} outgoing connections, but only "body" and "exit" are supported.`,
          recoveryAction: 'Keep only one LOOP ("body") and one EXIT ("exit") edge.',
        });
        continue;
      }

      const handleTok = resolveLoopBranchToken(rawSourceHandle);
      if (handleTok === 'unrecognized') {
        diagnostics.push({
          code: 'INVALID_BRANCH_HANDLE',
          severity: 'error',
          category: 'blocking',
          edgeId,
          nodeId: sourceRaw,
          path: `$.edges[${i}].sourceHandle`,
          originalValue: rawSourceHandle,
          message: `Invalid edge "${edgeId}": loop block "${sourceRaw}" has unsupported handle "${String(
            rawSourceHandle
          )}".`,
          recoveryAction: 'Use "body" (or "loop") and "exit" (or "done").',
        });
        continue;
      }

      if (handleTok === 'body' || handleTok === 'exit') {
        normalizedSourceHandle = handleTok;
      } else {
        const dataTok = resolveLoopBranchToken(rawBranchMeta);
        const labelTok = resolveLoopBranchToken(rawLabel);
        const validData = dataTok === 'body' || dataTok === 'exit' ? dataTok : null;
        const validLabel = labelTok === 'body' || labelTok === 'exit' ? labelTok : null;
        if (validData && validLabel && validData !== validLabel) {
          diagnostics.push({
            code: 'AMBIGUOUS_LOOP',
            severity: 'error',
            category: 'blocking',
            edgeId,
            nodeId: sourceRaw,
            path: `$.edges[${i}]`,
            message: `Invalid edge "${edgeId}": conflicting loop branch metadata on "${sourceRaw}".`,
            recoveryAction: 'Ensure sourceHandle, data.branch, and label agree on body/exit.',
          });
          continue;
        }
        if (validData) {
          normalizedSourceHandle = validData;
        } else if (validLabel) {
          normalizedSourceHandle = validLabel;
        } else {
          diagnostics.push({
            code: 'AMBIGUOUS_LOOP',
            severity: 'error',
            category: 'blocking',
            edgeId,
            nodeId: sourceRaw,
            path: `$.edges[${i}].sourceHandle`,
            message: `Invalid edge "${edgeId}": loop node "${sourceRaw}" requires explicit "body" or "exit" branch handles.`,
            recoveryAction: 'Set sourceHandle to "body" (loop pass) or "exit" (completion).',
          });
          continue;
        }
      }
    } else if (srcType === 'switch') {
      const cases = sourceNode.data.switchCases ?? [];
      const caseIdSet = new Set(cases.map((c) => c.id));
      const explicitHandle =
        typeof rawSourceHandle === 'string' ? rawSourceHandle.trim() : '';
      const rawH =
        explicitHandle && explicitHandle.toLowerCase() !== 'out'
          ? explicitHandle
          : typeof rawBranchMeta === 'string' && rawBranchMeta.trim().length > 0
          ? rawBranchMeta.trim()
          : typeof rawLabel === 'string' && rawLabel.trim().length > 0
          ? rawLabel.trim()
          : explicitHandle;

      if (
        rawH.toLowerCase() === 'default' ||
        rawH.toLowerCase() === 'else' ||
        rawH.toLowerCase() === 'otherwise'
      ) {
        normalizedSourceHandle = 'default';
      } else if (caseIdSet.has(rawH)) {
        normalizedSourceHandle = rawH;
      } else {
        const dashNormalized = rawH.replace(/^case[_]?(\d+)$/i, 'case-$1');
        if (caseIdSet.has(dashNormalized)) {
          normalizedSourceHandle = dashNormalized;
        } else {
          const byLabelOrMatch = cases.find(
            (c) => c.label === rawH || c.matchValue === rawH
          );
          if (byLabelOrMatch) {
            normalizedSourceHandle = byLabelOrMatch.id;
          } else {
            diagnostics.push({
              code: 'INVALID_BRANCH_HANDLE',
              severity: 'error',
              category: 'blocking',
              edgeId,
              nodeId: sourceRaw,
              path: `$.edges[${i}].sourceHandle`,
              originalValue: rawSourceHandle,
              message: `Invalid edge "${edgeId}": Switch block "${sourceRaw}" has unknown branch handle "${rawH || 'out'}".`,
              recoveryAction: `Set sourceHandle to "default" or one of the switch case IDs (${cases
                .map((c) => c.id)
                .join(', ')}).`,
            });
            continue;
          }
        }
      }
    } else {
      // Single-output blocks: start, input, output, process, comment, variable, customFunction
      const rawH =
        typeof rawSourceHandle === 'string' ? rawSourceHandle.trim().toLowerCase() : '';
      if (
        rawH === '' ||
        rawH === 'out' ||
        rawH === 'next' ||
        rawH === 'output' ||
        rawH === 'bottom' ||
        rawH === 'default'
      ) {
        normalizedSourceHandle = 'out';
      } else {
        diagnostics.push({
          code: 'INVALID_BRANCH_HANDLE',
          severity: 'error',
          category: 'blocking',
          edgeId,
          nodeId: sourceRaw,
          path: `$.edges[${i}].sourceHandle`,
          originalValue: rawSourceHandle,
          message: `Invalid edge "${edgeId}": block "${sourceRaw}" (${srcType}) does not support branch handle "${String(
            rawSourceHandle
          )}".`,
          recoveryAction: 'Use "out" (or omit sourceHandle) for linear blocks.',
        });
        continue;
      }
    }

    // Track handle usage per source node to detect duplicate branch connections
    const usedSet = usedHandlesBySource.get(sourceRaw) ?? new Set<string>();
    if (usedSet.has(normalizedSourceHandle)) {
      diagnostics.push({
        code: 'INVALID_BRANCH_HANDLE',
        severity: 'error',
        category: 'blocking',
        edgeId,
        nodeId: sourceRaw,
        path: `$.edges[${i}].sourceHandle`,
        originalValue: normalizedSourceHandle,
        message: `Invalid node "${sourceRaw}": duplicate outgoing connection on branch handle "${normalizedSourceHandle}".`,
        recoveryAction: `Keep only one outgoing edge per handle on "${sourceRaw}".`,
      });
      continue;
    }
    usedSet.add(normalizedSourceHandle);
    usedHandlesBySource.set(sourceRaw, usedSet);

    if (
      typeof rawSourceHandle === 'string' &&
      rawSourceHandle !== normalizedSourceHandle
    ) {
      conversions.push({
        target: 'edge',
        id: edgeId,
        from: `${sourceRaw}:${rawSourceHandle}`,
        to: `${sourceRaw}:${normalizedSourceHandle}`,
        detail: `Normalized branch handle "${rawSourceHandle}" → "${normalizedSourceHandle}".`,
      });
    }

    const rawTargetNorm =
      typeof rawTargetHandle === 'string' &&
      rawTargetHandle.trim().length > 0 &&
      rawTargetHandle.trim().toLowerCase() !== 'top' &&
      rawTargetHandle.trim().toLowerCase() !== 'input'
        ? rawTargetHandle
        : 'in';

    const edgeType =
      typeof rawEdge.type === 'string' &&
      VALID_EDGE_TYPES.has(rawEdge.type as EdgeCurveType)
        ? (rawEdge.type as EdgeCurveType)
        : 'smoothstep';

    const cleanEdge: FlowchartEdge = {
      id: edgeId,
      source: sourceRaw,
      target: targetRaw,
      sourceHandle: normalizedSourceHandle,
      targetHandle: rawTargetNorm,
      type: edgeType,
    };

    if (typeof rawLabel === 'string' && rawLabel.length > 0) {
      cleanEdge.label = rawLabel;
    }

    if (isPlainObject(rawEdge.data)) {
      const dataLabel =
        typeof rawEdge.data.label === 'string' ? rawEdge.data.label : undefined;
      const dataBranch =
        typeof rawEdge.data.branch === 'string'
          ? normalizedSourceHandle
          : undefined;
      if (dataLabel !== undefined || dataBranch !== undefined) {
        cleanEdge.data = {
          ...(dataLabel !== undefined ? { label: dataLabel } : {}),
          ...(dataBranch !== undefined ? { branch: dataBranch } : {}),
        };
      }
    }

    cleanEdges.push(cleanEdge);
  }

  return {
    edges: cleanEdges,
    conversions,
    diagnostics,
    hasBlockingErrors: diagnostics.some((d) => d.severity === 'error'),
  };
}
