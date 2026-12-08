import type {
  BlockType,
  ComparisonOperator,
  FlowchartNode,
  FlowchartNodeData,
  SwitchCase,
} from '../../types/flowchart';
import { isPlainObject } from './sanitizer';
import type {
  ImportConversionRecord,
  ImportDiagnostic,
} from './types';

export const CANONICAL_BLOCK_TYPES: readonly BlockType[] = [
  'start',
  'end',
  'input',
  'output',
  'process',
  'if',
  'ifElse',
  'switch',
  'forLoop',
  'whileLoop',
  'doWhileLoop',
  'comment',
  'variable',
  'customFunction',
];

export const CANONICAL_BLOCK_TYPE_SET = new Set<BlockType>(CANONICAL_BLOCK_TYPES);

export const VALID_COMPARISON_OPERATORS = new Set<ComparisonOperator>([
  '==',
  '!=',
  '>',
  '<',
  '>=',
  '<=',
]);

export const TRUE_BRANCH_TOKENS = new Set(['true', 'yes', 'then']);
export const FALSE_BRANCH_TOKENS = new Set(['false', 'no', 'else']);

const DIRECT_BLOCK_ALIASES: Record<string, BlockType> = {
  // Canonical exact lowercase keys
  start: 'start',
  end: 'end',
  input: 'input',
  output: 'output',
  process: 'process',
  if: 'if',
  ifelse: 'ifElse',
  switch: 'switch',
  forloop: 'forLoop',
  whileloop: 'whileLoop',
  dowhileloop: 'doWhileLoop',
  comment: 'comment',
  variable: 'variable',
  customfunction: 'customFunction',

  // Legacy / external aliases
  begin: 'start',
  entry: 'start',
  stop: 'end',
  finish: 'end',
  terminate: 'end',

  read: 'input',
  prompt: 'input',
  ask: 'input',
  getinput: 'input',
  get_input: 'input',

  print: 'output',
  display: 'output',
  write: 'output',
  log: 'output',
  echo: 'output',
  show: 'output',

  assign: 'process',
  compute: 'process',
  calculate: 'process',
  operation: 'process',
  action: 'process',
  statement: 'process',
  step: 'process',
  set: 'process',

  declare: 'variable',
  let: 'variable',
  var: 'variable',
  init: 'variable',

  if_else: 'ifElse',
  'if-else': 'ifElse',

  switch_case: 'switch',
  'switch-case': 'switch',
  switchcase: 'switch',
  select: 'switch',
  match: 'switch',

  for: 'forLoop',
  'for-loop': 'forLoop',
  for_loop: 'forLoop',

  while: 'whileLoop',
  'while-loop': 'whileLoop',
  while_loop: 'whileLoop',

  dowhile: 'doWhileLoop',
  'do-while': 'doWhileLoop',
  do_while: 'doWhileLoop',
  'do-while-loop': 'doWhileLoop',
  do_while_loop: 'doWhileLoop',

  note: 'comment',
  annotation: 'comment',

  function: 'customFunction',
  fn: 'customFunction',
  custom_function: 'customFunction',
  'custom-function': 'customFunction',
  formula: 'customFunction',
};

const CONDITIONAL_ALIAS_NAMES = new Set([
  'condition',
  'conditional',
  'decision',
  'branch',
  'check',
]);

const GENERIC_LOOP_ALIAS_NAMES = new Set(['loop', 'repeat']);

const INCOMPATIBLE_CONDITION_FIELDS = [
  'switchCases',
  'switchVariable',
  'cases',
  'defaultBranch',
  'loopVariable',
  'loopInitialValue',
  'loopTargetValue',
  'loopStep',
  'loopOperator',
  'functionName',
  'functionParams',
  'functionArgs',
  'functionBodyExpr',
  'returnVariable',
  'assignmentTarget',
  'outputExpression',
  'commentText',
] as const;

export function normalizeOperatorAlias(
  rawOp: unknown
): ComparisonOperator | null {
  if (typeof rawOp !== 'string') return null;
  const trimmed = rawOp.trim();
  if (trimmed === '===') return '==';
  if (trimmed === '!==') return '!=';
  if (VALID_COMPARISON_OPERATORS.has(trimmed as ComparisonOperator)) {
    return trimmed as ComparisonOperator;
  }
  return null;
}

export function coerceScalarToString(
  raw: unknown
): { value: string | undefined; invalidType: boolean } {
  if (raw === undefined) return { value: undefined, invalidType: false };
  if (typeof raw === 'string') return { value: raw, invalidType: false };
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { value: String(raw), invalidType: false };
  }
  if (typeof raw === 'boolean') {
    return { value: String(raw), invalidType: false };
  }
  return { value: undefined, invalidType: true };
}

function pickFirstString(
  obj: Record<string, unknown>,
  keys: readonly string[]
): { value?: string; usedKey?: string; badKey?: string } {
  for (const key of keys) {
    if (obj[key] === undefined) continue;
    if (typeof obj[key] === 'string') {
      return { value: obj[key] as string, usedKey: key };
    }
    return { badKey: key };
  }
  return {};
}

function pickFirstScalarString(
  obj: Record<string, unknown>,
  keys: readonly string[]
): { value?: string; usedKey?: string; badKey?: string } {
  for (const key of keys) {
    if (obj[key] === undefined) continue;
    const coerced = coerceScalarToString(obj[key]);
    if (!coerced.invalidType && coerced.value !== undefined) {
      return { value: coerced.value, usedKey: key };
    }
    return { badKey: key };
  }
  return {};
}

export function resolveBranchToken(
  value: unknown
): 'true' | 'false' | 'unrecognized' | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized === 'out') return null;
  if (TRUE_BRANCH_TOKENS.has(normalized)) return 'true';
  if (FALSE_BRANCH_TOKENS.has(normalized)) return 'false';
  return 'unrecognized';
}

function normalizeConditionExprText(expr: string): string {
  return expr.replace(/\s+/g, ' ').trim();
}

export interface NodeNormalizationContext {
  outgoingEdgesBySource: Map<string, Record<string, unknown>[]>;
}

export interface NormalizedNodeResult {
  node: FlowchartNode | null;
  conversions: ImportConversionRecord[];
  diagnostics: ImportDiagnostic[];
}

function resolveRawBlockTypeToken(
  rawNode: Record<string, unknown>,
  rawData: Record<string, unknown>
): { token: unknown; sourceField: string } {
  if (rawData.blockType !== undefined) {
    return { token: rawData.blockType, sourceField: 'data.blockType' };
  }
  if (rawData.type !== undefined) {
    return { token: rawData.type, sourceField: 'data.type' };
  }
  if (rawData.kind !== undefined) {
    return { token: rawData.kind, sourceField: 'data.kind' };
  }
  if (rawData.nodeType !== undefined) {
    return { token: rawData.nodeType, sourceField: 'data.nodeType' };
  }
  if (rawNode.blockType !== undefined) {
    return { token: rawNode.blockType, sourceField: 'node.blockType' };
  }
  if (
    typeof rawNode.type === 'string' &&
    rawNode.type !== 'flowchartNode' &&
    rawNode.type !== 'default'
  ) {
    return { token: rawNode.type, sourceField: 'node.type' };
  }
  return { token: undefined, sourceField: 'data.blockType' };
}

function inspectOutgoingFalseIntent(
  outgoingEdges: Record<string, unknown>[]
): boolean {
  for (const edge of outgoingEdges) {
    const h = resolveBranchToken(
      edge.sourceHandle ?? edge.fromHandle ?? edge.sourcePort ?? edge.fromPort
    );
    if (h === 'false') return true;
    if (isPlainObject(edge.data) && resolveBranchToken(edge.data.branch) === 'false') {
      return true;
    }
    if (resolveBranchToken(edge.label) === 'false') {
      return true;
    }
  }
  return false;
}

function resolveConditionSemantics(
  rawData: Record<string, unknown>,
  nodeId: string,
  index: number,
  targetBlockType: 'if' | 'ifElse' | 'whileLoop' | 'doWhileLoop',
  isConditionalAlias: boolean,
  conversions: ImportConversionRecord[]
): {
  ok: boolean;
  diagnostic?: ImportDiagnostic;
  conditionMode?: 'structured' | 'expression';
  conditionVariable?: string;
  conditionOperator?: ComparisonOperator;
  conditionValue?: string;
  conditionExpression?: string;
} {
  if (isConditionalAlias) {
    for (const field of INCOMPATIBLE_CONDITION_FIELDS) {
      if (rawData[field] !== undefined) {
        return {
          ok: false,
          diagnostic: {
            code: 'AMBIGUOUS_CONDITION',
            severity: 'error',
            category: 'blocking',
            nodeId,
            path: `$.nodes[${index}].data.${field}`,
            message: `Invalid node "${nodeId}" at index ${index}: "${String(
              rawData.blockType ?? rawData.type ?? 'condition'
            )}" block contains incompatible "${field}" data.`,
            recoveryAction: `Remove "${field}" or change blockType to the matching block type.`,
          },
        };
      }
    }
  }

  if (rawData.branches !== undefined) {
    if (!Array.isArray(rawData.branches) || rawData.branches.length > 2) {
      return {
        ok: false,
        diagnostic: {
          code: 'AMBIGUOUS_CONDITION',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].data.branches`,
          message: `Invalid node "${nodeId}" at index ${index}: conditional block only supports binary true/false branches.`,
          recoveryAction: 'Use a "switch" block for more than 2 branches.',
        },
      };
    }
    for (const b of rawData.branches) {
      const tok = resolveBranchToken(b);
      if (tok !== 'true' && tok !== 'false') {
        return {
          ok: false,
          diagnostic: {
            code: 'INVALID_BRANCH_HANDLE',
            severity: 'error',
            category: 'blocking',
            nodeId,
            path: `$.nodes[${index}].data.branches`,
            originalValue: b,
            message: `Invalid node "${nodeId}" at index ${index}: unsupported branch entry "${String(
              b
            )}".`,
            recoveryAction: 'Use "true"/"false" (or "yes"/"no"/"else") branch labels.',
          },
        };
      }
    }
  }

  if (
    rawData.conditionMode !== undefined &&
    rawData.conditionMode !== 'structured' &&
    rawData.conditionMode !== 'expression'
  ) {
    return {
      ok: false,
      diagnostic: {
        code: 'INVALID_NODE_STRUCTURE',
        severity: 'error',
        category: 'blocking',
        nodeId,
        path: `$.nodes[${index}].data.conditionMode`,
        originalValue: rawData.conditionMode,
        message: `Invalid node "${nodeId}": conditionMode must be structured or expression.`,
        recoveryAction: 'Set conditionMode to "structured" or "expression".',
      },
    };
  }

  // Handle structured condition nested object if provided on `condition` (e.g., { variable, operator, value })
  let nestedStructVar: string | undefined;
  let nestedStructOp: ComparisonOperator | undefined;
  let nestedStructVal: string | undefined;
  if (isPlainObject(rawData.condition)) {
    const condObj = rawData.condition;
    const vPick = pickFirstScalarString(condObj, ['variable', 'left', 'lhs', 'var']);
    const rPick = pickFirstScalarString(condObj, ['value', 'right', 'rhs']);
    const opNorm = normalizeOperatorAlias(condObj.operator ?? condObj.op);
    if (
      vPick.value &&
      vPick.value.trim().length > 0 &&
      opNorm &&
      rPick.value !== undefined &&
      rPick.value.trim().length > 0
    ) {
      nestedStructVar = vPick.value;
      nestedStructOp = opNorm;
      nestedStructVal = rPick.value;
      conversions.push({
        target: 'node',
        id: nodeId,
        from: 'data.condition{object}',
        to: 'structured condition fields',
        detail: `Converted structured condition object to ${nestedStructVar} ${nestedStructOp} ${nestedStructVal}.`,
      });
    } else {
      return {
        ok: false,
        diagnostic: {
          code: 'AMBIGUOUS_CONDITION',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].data.condition`,
          message: `Invalid node "${nodeId}" at index ${index}: "condition" property must be a string expression or a valid { variable, operator, value } object.`,
          recoveryAction: 'Provide a string condition expression such as "x > 0".',
        },
      };
    }
  }

  // Gather expression aliases
  const exprKeys = [
    'conditionExpression',
    'expression',
    'condition',
    'whileCondition',
    'test',
    'predicate',
    'expr',
  ] as const;

  const exprSources: Array<{ key: string; value: string }> = [];
  for (const key of exprKeys) {
    if (key === 'condition' && isPlainObject(rawData.condition)) continue;
    const val = rawData[key];
    if (val === undefined) continue;
    if (typeof val !== 'string') {
      return {
        ok: false,
        diagnostic: {
          code: 'INVALID_NODE_STRUCTURE',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].data.${key}`,
          originalValue: val,
          message: `Invalid node "${nodeId}" property "${key}": must be a string.`,
          recoveryAction: `Convert "${key}" to a string boolean expression.`,
        },
      };
    }
    const trimmed = val.trim();
    if (trimmed.length > 0) {
      exprSources.push({ key, value: trimmed });
    }
  }

  if (exprSources.length > 1) {
    const firstNorm = normalizeConditionExprText(exprSources[0].value);
    for (let i = 1; i < exprSources.length; i++) {
      if (normalizeConditionExprText(exprSources[i].value) !== firstNorm) {
        return {
          ok: false,
          diagnostic: {
            code: 'AMBIGUOUS_CONDITION',
            severity: 'error',
            category: 'blocking',
            nodeId,
            path: `$.nodes[${index}].data.${exprSources[i].key}`,
            message: `Invalid node "${nodeId}" at index ${index}: ambiguous block has conflicting "${exprSources[0].key}" and "${exprSources[i].key}" values.`,
            recoveryAction: 'Keep only one consistent condition expression.',
          },
        };
      }
    }
  }

  const resolvedExpr = exprSources[0]?.value;
  if (resolvedExpr && exprSources[0].key !== 'conditionExpression') {
    conversions.push({
      target: 'node',
      id: nodeId,
      from: `data.${exprSources[0].key}`,
      to: 'data.conditionExpression',
      detail: `Mapped condition expression from "${exprSources[0].key}" preserving "${resolvedExpr}".`,
    });
  }

  // Gather structured comparison aliases
  const varPick = nestedStructVar
    ? { value: nestedStructVar, usedKey: 'condition.variable' }
    : pickFirstString(rawData, ['conditionVariable', 'left', 'lhs', 'variable', 'var']);
  if (varPick.badKey) {
    return {
      ok: false,
      diagnostic: {
        code: 'INVALID_NODE_STRUCTURE',
        severity: 'error',
        category: 'blocking',
        nodeId,
        path: `$.nodes[${index}].data.${varPick.badKey}`,
        message: `Invalid node "${nodeId}" property "${varPick.badKey}": expected a string.`,
        recoveryAction: `Set "${varPick.badKey}" to a valid variable/expression string.`,
      },
    };
  }

  const valPick =
    nestedStructVal !== undefined
      ? { value: nestedStructVal, usedKey: 'condition.value' }
      : pickFirstScalarString(rawData, ['conditionValue', 'right', 'rhs', 'value']);
  if (valPick.badKey) {
    return {
      ok: false,
      diagnostic: {
        code: 'INVALID_NODE_STRUCTURE',
        severity: 'error',
        category: 'blocking',
        nodeId,
        path: `$.nodes[${index}].data.${valPick.badKey}`,
        message: `Invalid node "${nodeId}" property "${valPick.badKey}": expected a string or number.`,
        recoveryAction: `Set "${valPick.badKey}" to a string or finite number.`,
      },
    };
  }

  const rawOp = nestedStructOp ?? rawData.conditionOperator ?? rawData.operator ?? rawData.op;
  let opNorm: ComparisonOperator | undefined;
  if (rawOp !== undefined) {
    const parsedOp = normalizeOperatorAlias(rawOp);
    if (!parsedOp) {
      return {
        ok: false,
        diagnostic: {
          code: 'INVALID_NODE_STRUCTURE',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].data.conditionOperator`,
          originalValue: rawOp,
          message: `Invalid node "${nodeId}": invalid conditionOperator "${String(rawOp)}".`,
          recoveryAction: 'Use one of: ==, !=, >, <, >=, <= (or === / !==).',
        },
      };
    }
    opNorm = parsedOp;
  }

  const hasAnyStructured =
    varPick.value !== undefined || opNorm !== undefined || valPick.value !== undefined;
  const hasCompleteStructured =
    typeof varPick.value === 'string' &&
    varPick.value.trim().length > 0 &&
    opNorm !== undefined &&
    typeof valPick.value === 'string' &&
    valPick.value.trim().length > 0;

  if (rawData.conditionMode === 'expression') {
    if (isConditionalAlias && !resolvedExpr) {
      return {
        ok: false,
        diagnostic: {
          code: 'MISSING_REQUIRED_PROPERTY',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].data.conditionExpression`,
          message: `Invalid node "${nodeId}" at index ${index}: conditional block in expression mode is missing a non-empty condition expression.`,
          recoveryAction: 'Provide "conditionExpression" (e.g. "num % 2 === 0").',
        },
      };
    }
    return {
      ok: true,
      conditionMode: 'expression',
      ...(resolvedExpr !== undefined
        ? { conditionExpression: resolvedExpr }
        : typeof rawData.conditionExpression === 'string'
        ? { conditionExpression: rawData.conditionExpression }
        : {}),
      ...(varPick.value !== undefined ? { conditionVariable: varPick.value } : {}),
      ...(opNorm !== undefined ? { conditionOperator: opNorm } : {}),
      ...(valPick.value !== undefined ? { conditionValue: valPick.value } : {}),
    };
  }

  if (rawData.conditionMode === 'structured') {
    if (isConditionalAlias && !hasCompleteStructured) {
      return {
        ok: false,
        diagnostic: {
          code: 'MISSING_REQUIRED_PROPERTY',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].data`,
          message: `Invalid node "${nodeId}" at index ${index}: conditional block in structured mode requires conditionVariable, conditionOperator, and conditionValue.`,
          recoveryAction: 'Provide conditionVariable, conditionOperator, and conditionValue, or switch conditionMode to "expression".',
        },
      };
    }
    if (isConditionalAlias && resolvedExpr && hasCompleteStructured) {
      const aliasOnly = exprSources.find((s) => s.key !== 'conditionExpression');
      if (
        aliasOnly &&
        normalizeConditionExprText(aliasOnly.value) !==
          normalizeConditionExprText(`${varPick.value} ${opNorm} ${valPick.value}`)
      ) {
        return {
          ok: false,
          diagnostic: {
            code: 'AMBIGUOUS_CONDITION',
            severity: 'error',
            category: 'blocking',
            nodeId,
            path: `$.nodes[${index}].data.${aliasOnly.key}`,
            message: `Invalid node "${nodeId}" at index ${index}: conflicting structured comparison and "${aliasOnly.key}".`,
            recoveryAction: 'Remove the conflicting expression or set conditionMode="expression".',
          },
        };
      }
    }
    return {
      ok: true,
      conditionMode: 'structured',
      ...(varPick.value !== undefined ? { conditionVariable: varPick.value } : {}),
      ...(opNorm !== undefined ? { conditionOperator: opNorm } : {}),
      ...(valPick.value !== undefined ? { conditionValue: valPick.value } : {}),
      ...(resolvedExpr !== undefined ? { conditionExpression: resolvedExpr } : {}),
    };
  }

  // conditionMode omitted
  if (isConditionalAlias && hasAnyStructured && !hasCompleteStructured) {
    return {
      ok: false,
      diagnostic: {
        code: 'MISSING_REQUIRED_PROPERTY',
        severity: 'error',
        category: 'blocking',
        nodeId,
        path: `$.nodes[${index}].data`,
        message: `Invalid node "${nodeId}" at index ${index}: incomplete structured comparison fields.`,
        recoveryAction: 'Provide conditionVariable, conditionOperator, and conditionValue.',
      },
    };
  }

  if (hasCompleteStructured && resolvedExpr) {
    const structStr = normalizeConditionExprText(
      `${varPick.value} ${opNorm} ${valPick.value}`
    );
    if (
      isConditionalAlias &&
      normalizeConditionExprText(resolvedExpr) !== structStr
    ) {
      return {
        ok: false,
        diagnostic: {
          code: 'AMBIGUOUS_CONDITION',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].data`,
          message: `Invalid node "${nodeId}" at index ${index}: conflicting structured comparison and expression without an explicit conditionMode.`,
          recoveryAction: 'Specify conditionMode ("structured" or "expression") or remove the conflicting field.',
        },
      };
    }
    return {
      ok: true,
      conditionMode: 'structured',
      conditionVariable: varPick.value,
      conditionOperator: opNorm,
      conditionValue: valPick.value,
      conditionExpression: resolvedExpr,
    };
  }

  if (hasCompleteStructured) {
    return {
      ok: true,
      conditionMode: 'structured',
      conditionVariable: varPick.value,
      conditionOperator: opNorm,
      conditionValue: valPick.value,
    };
  }

  if (resolvedExpr) {
    return {
      ok: true,
      conditionMode: 'expression',
      conditionExpression: resolvedExpr,
    };
  }

  // For native canonical if/ifElse/whileLoop/doWhileLoop without conditionMode and empty condition, allow import if canonical (preserving existing Phase 1-4 editor flexibility); reject empty legacy/external conditional aliases!
  if (isConditionalAlias) {
    return {
      ok: false,
      diagnostic: {
        code: 'MISSING_REQUIRED_PROPERTY',
        severity: 'error',
        category: 'blocking',
        nodeId,
        path: `$.nodes[${index}].data`,
        message: `Invalid node "${nodeId}" at index ${index}: "${String(
          rawData.blockType ?? rawData.type ?? targetBlockType
        )}" block is missing a valid condition expression or structured comparison.`,
        recoveryAction: 'Add "conditionExpression" (e.g. "x > 0") or structured comparison fields.',
      },
    };
  }

  return {
    ok: true,
    ...(varPick.value !== undefined ? { conditionVariable: varPick.value } : {}),
    ...(opNorm !== undefined ? { conditionOperator: opNorm } : {}),
    ...(valPick.value !== undefined ? { conditionValue: valPick.value } : {}),
  };
}

export function normalizeImportedNode(
  rawNodeUnknown: unknown,
  index: number,
  ctx: NodeNormalizationContext
): NormalizedNodeResult {
  const conversions: ImportConversionRecord[] = [];
  const diagnostics: ImportDiagnostic[] = [];

  if (!isPlainObject(rawNodeUnknown)) {
    return {
      node: null,
      conversions,
      diagnostics: [
        {
          code: 'INVALID_NODE_STRUCTURE',
          severity: 'error',
          category: 'blocking',
          path: `$.nodes[${index}]`,
          originalValue: rawNodeUnknown,
          message: `Invalid node at index ${index}: expected an object.`,
          recoveryAction: 'Each item in "nodes" must be a JSON object.',
        },
      ],
    };
  }

  const rawNode = rawNodeUnknown;

  if (typeof rawNode.id !== 'string' || rawNode.id.trim().length === 0) {
    return {
      node: null,
      conversions,
      diagnostics: [
        {
          code: 'MISSING_NODE_ID',
          severity: 'error',
          category: 'blocking',
          path: `$.nodes[${index}].id`,
          originalValue: rawNode.id,
          message: `Invalid node at index ${index}: missing or invalid node ID.`,
          recoveryAction: 'Assign a unique non-empty string "id" to the node.',
        },
      ],
    };
  }

  const nodeId = rawNode.id;

  // Position normalization: support position.{x,y} or position.{left,top}
  let posX: unknown;
  let posY: unknown;
  if (isPlainObject(rawNode.position)) {
    posX = rawNode.position.x ?? rawNode.position.left;
    posY = rawNode.position.y ?? rawNode.position.top;
  } else if (
    typeof rawNode.x === 'number' &&
    Number.isFinite(rawNode.x) &&
    typeof rawNode.y === 'number' &&
    Number.isFinite(rawNode.y)
  ) {
    posX = rawNode.x;
    posY = rawNode.y;
    conversions.push({
      target: 'node',
      id: nodeId,
      from: 'node.x / node.y',
      to: 'node.position',
      detail: 'Wrapped top-level x/y coordinates into node.position.',
    });
  } else {
    return {
      node: null,
      conversions,
      diagnostics: [
        {
          code: 'INVALID_NODE_STRUCTURE',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].position`,
          message: `Invalid node "${nodeId}" at index ${index}: missing position object.`,
          recoveryAction: 'Provide "position": { "x": 0, "y": 0 } with finite numbers.',
        },
      ],
    };
  }

  if (
    typeof posX !== 'number' ||
    !Number.isFinite(posX) ||
    typeof posY !== 'number' ||
    !Number.isFinite(posY)
  ) {
    return {
      node: null,
      conversions,
      diagnostics: [
        {
          code: 'INVALID_NODE_STRUCTURE',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].position`,
          originalValue: rawNode.position,
          message: `Invalid node "${nodeId}" at index ${index}: position x and y must be finite numbers.`,
          recoveryAction: 'Set numeric finite values for position.x and position.y.',
        },
      ],
    };
  }

  if (!isPlainObject(rawNode.data)) {
    return {
      node: null,
      conversions,
      diagnostics: [
        {
          code: 'INVALID_NODE_STRUCTURE',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].data`,
          message: `Invalid node "${nodeId}" at index ${index}: missing node data.`,
          recoveryAction: 'Provide a "data" object containing "blockType" and "label".',
        },
      ],
    };
  }

  const rawData = rawNode.data;
  const { token: rawBlockTypeToken, sourceField } = resolveRawBlockTypeToken(
    rawNode,
    rawData
  );

  if (typeof rawBlockTypeToken !== 'string' || rawBlockTypeToken.trim().length === 0) {
    return {
      node: null,
      conversions,
      diagnostics: [
        {
          code: 'UNSUPPORTED_BLOCK_TYPE',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].${sourceField}`,
          originalValue: rawBlockTypeToken,
          message: `Invalid node "${nodeId}" at index ${index}: unsupported blockType "${String(
            rawBlockTypeToken
          )}". Supported blockTypes: ${CANONICAL_BLOCK_TYPES.join(', ')}.`,
          recoveryAction: `Set data.blockType to one of: ${CANONICAL_BLOCK_TYPES.join(', ')}.`,
        },
      ],
    };
  }

  const trimmedRawType = rawBlockTypeToken.trim();
  const normalizedKey = trimmedRawType.toLowerCase();
  const outgoingEdges = ctx.outgoingEdgesBySource.get(nodeId) ?? [];

  let canonicalBlockType: BlockType | undefined;
  let isConditionalAlias = false;

  if (CANONICAL_BLOCK_TYPE_SET.has(trimmedRawType as BlockType)) {
    canonicalBlockType = trimmedRawType as BlockType;
    if (sourceField !== 'data.blockType') {
      conversions.push({
        target: 'node',
        id: nodeId,
        from: sourceField,
        to: 'data.blockType',
        detail: `Normalized blockType from ${sourceField} ("${trimmedRawType}").`,
      });
    }
  } else if (CONDITIONAL_ALIAS_NAMES.has(normalizedKey)) {
    isConditionalAlias = true;
    const hasFalseEdge = inspectOutgoingFalseIntent(outgoingEdges);
    if (rawData.hasElse !== undefined && typeof rawData.hasElse !== 'boolean') {
      return {
        node: null,
        conversions,
        diagnostics: [
          {
            code: 'INVALID_NODE_STRUCTURE',
            severity: 'error',
            category: 'blocking',
            nodeId,
            path: `$.nodes[${index}].data.hasElse`,
            originalValue: rawData.hasElse,
            message: `Invalid node "${nodeId}" at index ${index}: "hasElse" must be a boolean.`,
            recoveryAction: 'Set "hasElse" to true or false, or omit it.',
          },
        ],
      };
    }
    if (rawData.hasElse === false && hasFalseEdge) {
      return {
        node: null,
        conversions,
        diagnostics: [
          {
            code: 'AMBIGUOUS_CONDITION',
            severity: 'error',
            category: 'blocking',
            nodeId,
            path: `$.nodes[${index}].data.hasElse`,
            message: `Invalid node "${nodeId}" at index ${index}: "condition" block specifies hasElse=false but has an outgoing false/else branch.`,
            recoveryAction: 'Remove hasElse=false or remove the outgoing else branch.',
          },
        ],
      };
    }

    const explicitElse =
      rawData.hasElse === true ||
      (['branchType', 'variant', 'conditionType', 'subType'] as const).some(
        (k) =>
          typeof rawData[k] === 'string' &&
          (rawData[k] as string).trim().toLowerCase() === 'ifelse'
      ) ||
      (typeof rawData.elseLabel === 'string' && rawData.elseLabel.trim().length > 0) ||
      (Array.isArray(rawData.branches) &&
        rawData.branches.some((b) => resolveBranchToken(b) === 'false'));

    canonicalBlockType = hasFalseEdge || explicitElse ? 'ifElse' : 'if';
    conversions.push({
      target: 'node',
      id: nodeId,
      from: trimmedRawType,
      to: canonicalBlockType,
      detail: `Mapped legacy conditional block "${trimmedRawType}" to "${canonicalBlockType}".`,
    });
  } else if (normalizedKey === 'assignment') {
    const isVarDecl =
      rawData.isDeclaration === true ||
      rawData.declare === true ||
      rawData.kind === 'declaration' ||
      (rawData.initialValue !== undefined &&
        rawData.expression === undefined &&
        rawData.assignmentTarget === undefined);

    if (isVarDecl) {
      canonicalBlockType = 'variable';
    } else if (
      rawData.assignmentTarget !== undefined ||
      rawData.target !== undefined ||
      rawData.variable !== undefined ||
      rawData.variableName !== undefined ||
      rawData.lhs !== undefined
    ) {
      canonicalBlockType = 'process';
    } else {
      return {
        node: null,
        conversions,
        diagnostics: [
          {
            code: 'MISSING_REQUIRED_PROPERTY',
            severity: 'error',
            category: 'blocking',
            nodeId,
            path: `$.nodes[${index}].data`,
            message: `Invalid node "${nodeId}" at index ${index}: "assignment" block is missing target variable or initialValue.`,
            recoveryAction: 'Provide "assignmentTarget" and "expression" (for process) or "variableName" and "initialValue" (for variable).',
          },
        ],
      };
    }
    conversions.push({
      target: 'node',
      id: nodeId,
      from: trimmedRawType,
      to: canonicalBlockType,
      detail: `Mapped "${trimmedRawType}" to "${canonicalBlockType}" based on properties.`,
    });
  } else if (GENERIC_LOOP_ALIAS_NAMES.has(normalizedKey)) {
    const hasCountedFields =
      rawData.loopInitialValue !== undefined ||
      rawData.start !== undefined ||
      rawData.from !== undefined ||
      rawData.loopTargetValue !== undefined ||
      rawData.end !== undefined ||
      rawData.to !== undefined;
    const isDoWhile =
      rawData.postTest === true ||
      rawData.doWhile === true ||
      (typeof rawData.loopType === 'string' &&
        rawData.loopType.toLowerCase().includes('dowhile')) ||
      (typeof rawData.variant === 'string' &&
        rawData.variant.toLowerCase().includes('dowhile'));
    const hasCondFields =
      rawData.condition !== undefined ||
      rawData.conditionExpression !== undefined ||
      rawData.expression !== undefined ||
      rawData.conditionVariable !== undefined;

    if (hasCountedFields && !isDoWhile) {
      canonicalBlockType = 'forLoop';
    } else if (isDoWhile && hasCondFields) {
      canonicalBlockType = 'doWhileLoop';
    } else if (hasCondFields && !hasCountedFields) {
      canonicalBlockType = 'whileLoop';
    } else {
      return {
        node: null,
        conversions,
        diagnostics: [
          {
            code: 'AMBIGUOUS_LOOP',
            severity: 'error',
            category: 'blocking',
            nodeId,
            path: `$.nodes[${index}].data`,
            originalValue: trimmedRawType,
            message: `Invalid node "${nodeId}" at index ${index}: ambiguous "${trimmedRawType}" block cannot be safely mapped without counted-loop bounds or a loop condition.`,
            recoveryAction:
              'Specify blockType as "forLoop", "whileLoop", or "doWhileLoop" with the corresponding loop parameters or condition.',
          },
        ],
      };
    }
    conversions.push({
      target: 'node',
      id: nodeId,
      from: trimmedRawType,
      to: canonicalBlockType,
      detail: `Mapped "${trimmedRawType}" to "${canonicalBlockType}" based on loop properties.`,
    });
  } else if (Object.hasOwn(DIRECT_BLOCK_ALIASES, normalizedKey)) {
    canonicalBlockType = DIRECT_BLOCK_ALIASES[normalizedKey];
    if (canonicalBlockType !== trimmedRawType) {
      conversions.push({
        target: 'node',
        id: nodeId,
        from: trimmedRawType,
        to: canonicalBlockType,
        detail: `Mapped legacy blockType "${trimmedRawType}" to "${canonicalBlockType}".`,
      });
    }
  } else {
    return {
      node: null,
      conversions,
      diagnostics: [
        {
          code: 'UNSUPPORTED_BLOCK_TYPE',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].${sourceField}`,
          originalValue: trimmedRawType,
          message: `Invalid node "${nodeId}" at index ${index}: unsupported blockType "${trimmedRawType}". Supported blockTypes: ${CANONICAL_BLOCK_TYPES.join(
            ', '
          )}. Compatible aliases such as "condition", "for", "while", "doWhile", "print", "read", and "assignment" are mapped automatically when structurally valid.`,
          recoveryAction: `Replace "${trimmedRawType}" with a supported blockType (${CANONICAL_BLOCK_TYPES.join(', ')}).`,
        },
      ],
    };
  }

  // Label resolution (reject explicit non-string label; normalize name/title or safe default)
  if (rawData.label !== undefined && typeof rawData.label !== 'string') {
    return {
      node: null,
      conversions,
      diagnostics: [
        {
          code: 'INVALID_NODE_STRUCTURE',
          severity: 'error',
          category: 'blocking',
          nodeId,
          path: `$.nodes[${index}].data.label`,
          originalValue: rawData.label,
          message: `Invalid node "${nodeId}" at index ${index}: label must be a string.`,
          recoveryAction: 'Set data.label to a text string.',
        },
      ],
    };
  }

  let resolvedLabel: string;
  if (typeof rawData.label === 'string') {
    resolvedLabel = rawData.label.trim() || canonicalBlockType;
  } else if (typeof rawData.name === 'string' && canonicalBlockType !== 'customFunction') {
    resolvedLabel = rawData.name.trim() || canonicalBlockType;
    conversions.push({
      target: 'node',
      id: nodeId,
      from: 'data.name',
      to: 'data.label',
      detail: `Used data.name ("${resolvedLabel}") as node label.`,
    });
  } else if (typeof rawData.title === 'string') {
    resolvedLabel = rawData.title.trim() || canonicalBlockType;
    conversions.push({
      target: 'node',
      id: nodeId,
      from: 'data.title',
      to: 'data.label',
      detail: `Used data.title ("${resolvedLabel}") as node label.`,
    });
  } else if (typeof rawNode.label === 'string') {
    resolvedLabel = rawNode.label.trim() || canonicalBlockType;
    conversions.push({
      target: 'node',
      id: nodeId,
      from: 'node.label',
      to: 'data.label',
      detail: `Moved node.label ("${resolvedLabel}") into data.label.`,
    });
  } else {
    resolvedLabel = canonicalBlockType === 'if' || canonicalBlockType === 'ifElse'
      ? isConditionalAlias
        ? 'Condition'
        : canonicalBlockType
      : canonicalBlockType;
    conversions.push({
      target: 'node',
      id: nodeId,
      from: 'missing label',
      to: resolvedLabel,
      detail: `Applied default label "${resolvedLabel}" for omitted label.`,
    });
  }

  const cleanData: FlowchartNodeData = {
    blockType: canonicalBlockType,
    label: resolvedLabel,
  };

  if (rawData.description !== undefined) {
    if (typeof rawData.description !== 'string') {
      return {
        node: null,
        conversions,
        diagnostics: [
          {
            code: 'INVALID_NODE_STRUCTURE',
            severity: 'error',
            category: 'blocking',
            nodeId,
            path: `$.nodes[${index}].data.description`,
            message: `Invalid node "${nodeId}" property "description": expected a string.`,
            recoveryAction: 'Set description to a string or remove it.',
          },
        ],
      };
    }
    cleanData.description = rawData.description;
  }

  // Block-specific semantic & alias normalization
  switch (canonicalBlockType) {
    case 'start':
    case 'end':
      break;

    case 'input': {
      const varPick = pickFirstString(rawData, [
        'variableName',
        'variable',
        'var',
        'target',
        'targetVariable',
        'identifier',
      ]);
      if (varPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${varPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${varPick.badKey}": expected a string.`,
              recoveryAction: 'Set variableName to a valid identifier string.',
            },
          ],
        };
      }
      if (varPick.value !== undefined) {
        cleanData.variableName = varPick.value;
        if (varPick.usedKey && varPick.usedKey !== 'variableName') {
          conversions.push({
            target: 'node',
            id: nodeId,
            from: `data.${varPick.usedKey}`,
            to: 'data.variableName',
            detail: `Mapped input variable from "${varPick.usedKey}".`,
          });
        }
      }

      const promptPick = pickFirstString(rawData, ['promptMessage', 'prompt', 'message']);
      if (promptPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${promptPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${promptPick.badKey}": expected a string.`,
              recoveryAction: 'Set promptMessage to a string.',
            },
          ],
        };
      }
      if (promptPick.value !== undefined) {
        cleanData.promptMessage = promptPick.value;
      } else if (cleanData.variableName) {
        cleanData.promptMessage = `Enter ${cleanData.variableName}`;
      }

      const defPick = pickFirstScalarString(rawData, ['defaultValue', 'default']);
      if (defPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${defPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${defPick.badKey}": expected a string or scalar.`,
              recoveryAction: 'Set defaultValue to a string or number.',
            },
          ],
        };
      }
      if (defPick.value !== undefined) {
        cleanData.defaultValue = defPick.value;
      }

      const rawInputType = rawData.inputType ?? rawData.dataType ?? rawData.valueType;
      if (rawInputType !== undefined) {
        if (typeof rawInputType !== 'string') {
          return {
            node: null,
            conversions,
            diagnostics: [
              {
                code: 'INVALID_NODE_STRUCTURE',
                severity: 'error',
                category: 'blocking',
                nodeId,
                path: `$.nodes[${index}].data.inputType`,
                message: `Invalid node "${nodeId}": inputType must be auto, number, string, or boolean.`,
                recoveryAction: 'Use auto, number, string, or boolean.',
              },
            ],
          };
        }
        const t = rawInputType.trim().toLowerCase();
        if (t === 'auto' || t === 'number' || t === 'string' || t === 'boolean') {
          cleanData.inputType = t;
        } else if (t === 'num' || t === 'int' || t === 'integer' || t === 'float') {
          cleanData.inputType = 'number';
        } else if (t === 'text' || t === 'str') {
          cleanData.inputType = 'string';
        } else if (t === 'bool') {
          cleanData.inputType = 'boolean';
        } else {
          return {
            node: null,
            conversions,
            diagnostics: [
              {
                code: 'INVALID_NODE_STRUCTURE',
                severity: 'error',
                category: 'blocking',
                nodeId,
                path: `$.nodes[${index}].data.inputType`,
                originalValue: rawInputType,
                message: `Invalid node "${nodeId}": inputType must be auto, number, string, or boolean.`,
                recoveryAction: 'Set inputType to auto, number, string, or boolean.',
              },
            ],
          };
        }
      } else {
        cleanData.inputType = 'auto';
      }
      break;
    }

    case 'output': {
      const outPick = pickFirstScalarString(rawData, [
        'outputExpression',
        'expression',
        'value',
        'message',
        'text',
        'output',
      ]);
      if (outPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${outPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${outPick.badKey}": expected a string.`,
              recoveryAction: 'Set outputExpression to a valid expression string.',
            },
          ],
        };
      }
      if (outPick.value !== undefined) {
        cleanData.outputExpression = outPick.value;
        if (outPick.usedKey && outPick.usedKey !== 'outputExpression') {
          conversions.push({
            target: 'node',
            id: nodeId,
            from: `data.${outPick.usedKey}`,
            to: 'data.outputExpression',
            detail: `Mapped output expression from "${outPick.usedKey}".`,
          });
        }
      }
      break;
    }

    case 'process': {
      const targetPick = pickFirstString(rawData, [
        'assignmentTarget',
        'target',
        'variableName',
        'variable',
        'var',
        'lhs',
      ]);
      if (targetPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${targetPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${targetPick.badKey}": expected a string.`,
              recoveryAction: 'Set assignmentTarget to a valid variable name.',
            },
          ],
        };
      }
      if (targetPick.value !== undefined) {
        cleanData.assignmentTarget = targetPick.value;
        if (targetPick.usedKey && targetPick.usedKey !== 'assignmentTarget') {
          conversions.push({
            target: 'node',
            id: nodeId,
            from: `data.${targetPick.usedKey}`,
            to: 'data.assignmentTarget',
            detail: `Mapped assignment target from "${targetPick.usedKey}".`,
          });
        }
      }

      const exprPick = pickFirstScalarString(rawData, [
        'expression',
        'value',
        'formula',
        'rhs',
        'expr',
      ]);
      if (exprPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${exprPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${exprPick.badKey}": expected a string or scalar.`,
              recoveryAction: 'Set expression to a valid formula string.',
            },
          ],
        };
      }
      if (exprPick.value !== undefined) {
        cleanData.expression = exprPick.value;
      }
      break;
    }

    case 'variable': {
      const varPick = pickFirstString(rawData, [
        'variableName',
        'variable',
        'var',
        'target',
        'identifier',
        'assignmentTarget',
      ]);
      if (varPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${varPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${varPick.badKey}": expected a string.`,
              recoveryAction: 'Set variableName to a valid identifier.',
            },
          ],
        };
      }
      if (varPick.value !== undefined) {
        cleanData.variableName = varPick.value;
      }

      const initPick = pickFirstScalarString(rawData, [
        'initialValue',
        'value',
        'defaultValue',
        'expression',
        'init',
      ]);
      if (initPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${initPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${initPick.badKey}": expected a string or scalar.`,
              recoveryAction: 'Set initialValue to a valid expression string.',
            },
          ],
        };
      }
      cleanData.initialValue = initPick.value ?? '0';
      break;
    }

    case 'if':
    case 'ifElse': {
      const cond = resolveConditionSemantics(
        rawData,
        nodeId,
        index,
        canonicalBlockType,
        isConditionalAlias || normalizedKey === 'if_else' || normalizedKey === 'if-else' || normalizedKey === 'ifelse',
        conversions
      );
      if (!cond.ok) {
        return {
          node: null,
          conversions,
          diagnostics: cond.diagnostic ? [cond.diagnostic] : [],
        };
      }
      if (cond.conditionMode) cleanData.conditionMode = cond.conditionMode;
      if (cond.conditionVariable !== undefined) {
        cleanData.conditionVariable = cond.conditionVariable;
      }
      if (cond.conditionOperator !== undefined) {
        cleanData.conditionOperator = cond.conditionOperator;
      }
      if (cond.conditionValue !== undefined) {
        cleanData.conditionValue = cond.conditionValue;
      }
      if (cond.conditionExpression !== undefined) {
        cleanData.conditionExpression = cond.conditionExpression;
      }
      if (typeof rawData.expression === 'string') {
        cleanData.expression = rawData.expression;
      }
      break;
    }

    case 'switch': {
      const swPick = pickFirstString(rawData, [
        'switchVariable',
        'variable',
        'expression',
        'target',
      ]);
      if (swPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${swPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${swPick.badKey}": expected a string.`,
              recoveryAction: 'Set switchVariable to a variable or expression string.',
            },
          ],
        };
      }
      if (swPick.value !== undefined) {
        cleanData.switchVariable = swPick.value;
      }

      const rawCases = rawData.switchCases ?? rawData.cases;
      if (rawCases !== undefined) {
        if (!Array.isArray(rawCases)) {
          return {
            node: null,
            conversions,
            diagnostics: [
              {
                code: 'INVALID_NODE_STRUCTURE',
                severity: 'error',
                category: 'blocking',
                nodeId,
                path: `$.nodes[${index}].data.switchCases`,
                message: `Invalid node "${nodeId}": switchCases must be an array.`,
                recoveryAction: 'Provide an array of switch cases.',
              },
            ],
          };
        }

        const cleanCases: SwitchCase[] = [];
        for (let cIdx = 0; cIdx < rawCases.length; cIdx++) {
          const c = rawCases[cIdx];
          if (!isPlainObject(c)) {
            return {
              node: null,
              conversions,
              diagnostics: [
                {
                  code: 'INVALID_NODE_STRUCTURE',
                  severity: 'error',
                  category: 'blocking',
                  nodeId,
                  path: `$.nodes[${index}].data.switchCases[${cIdx}]`,
                  message: `Invalid switch case at index ${cIdx} on node "${nodeId}".`,
                  recoveryAction: 'Each switch case must be an object with id and matchValue.',
                },
              ],
            };
          }
          const caseId =
            typeof c.id === 'string' && c.id.trim().length > 0
              ? c.id
              : `case-${cIdx}`;
          const matchScalar = coerceScalarToString(
            c.matchValue ?? c.value ?? c.match ?? c.case
          );
          if (matchScalar.invalidType || matchScalar.value === undefined) {
            return {
              node: null,
              conversions,
              diagnostics: [
                {
                  code: 'INVALID_NODE_STRUCTURE',
                  severity: 'error',
                  category: 'blocking',
                  nodeId,
                  path: `$.nodes[${index}].data.switchCases[${cIdx}].matchValue`,
                  message: `Invalid switch case at index ${cIdx} on node "${nodeId}".`,
                  recoveryAction: 'Set matchValue to a string or number.',
                },
              ],
            };
          }
          if (c.label !== undefined && typeof c.label !== 'string') {
            return {
              node: null,
              conversions,
              diagnostics: [
                {
                  code: 'INVALID_NODE_STRUCTURE',
                  severity: 'error',
                  category: 'blocking',
                  nodeId,
                  path: `$.nodes[${index}].data.switchCases[${cIdx}].label`,
                  message: `Invalid switch case label at index ${cIdx} on node "${nodeId}".`,
                  recoveryAction: 'Set switch case label to a string.',
                },
              ],
            };
          }
          cleanCases.push({
            id: caseId,
            matchValue: matchScalar.value,
            ...(typeof c.label === 'string' ? { label: c.label } : {}),
          });
        }
        cleanData.switchCases = cleanCases;
      }
      break;
    }

    case 'forLoop': {
      const varPick = pickFirstString(rawData, [
        'loopVariable',
        'variable',
        'var',
        'iterator',
        'counter',
        'loopVar',
      ]);
      if (varPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${varPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${varPick.badKey}": expected a string.`,
              recoveryAction: 'Set loopVariable to a valid variable name (e.g. "i").',
            },
          ],
        };
      }
      cleanData.loopVariable = varPick.value ?? 'i';

      const initPick = pickFirstScalarString(rawData, [
        'loopInitialValue',
        'initialValue',
        'start',
        'startValue',
        'from',
        'init',
      ]);
      if (initPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${initPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${initPick.badKey}": expected a string or number.`,
              recoveryAction: 'Set loopInitialValue to a number or numeric expression.',
            },
          ],
        };
      }
      if (initPick.value !== undefined) {
        cleanData.loopInitialValue = initPick.value;
      } else if (trimmedRawType !== 'forLoop') {
        cleanData.loopInitialValue = '0';
      }

      const targetPick = pickFirstScalarString(rawData, [
        'loopTargetValue',
        'targetValue',
        'end',
        'endValue',
        'to',
        'limit',
        'until',
      ]);
      if (targetPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${targetPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${targetPick.badKey}": expected a string or number.`,
              recoveryAction: 'Set loopTargetValue to a number or numeric expression.',
            },
          ],
        };
      }
      if (targetPick.value !== undefined) {
        cleanData.loopTargetValue = targetPick.value;
      }

      const stepPick = pickFirstScalarString(rawData, [
        'loopStep',
        'step',
        'increment',
        'stepValue',
      ]);
      if (stepPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${stepPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${stepPick.badKey}": expected a string or number.`,
              recoveryAction: 'Set loopStep to a non-zero number (e.g. "1" or "-1").',
            },
          ],
        };
      }
      cleanData.loopStep = stepPick.value ?? '1';

      const rawLoopOp = rawData.loopOperator ?? rawData.operator ?? rawData.op ?? rawData.comparison;
      if (rawLoopOp !== undefined) {
        const op = normalizeOperatorAlias(rawLoopOp);
        if (!op) {
          return {
            node: null,
            conversions,
            diagnostics: [
              {
                code: 'INVALID_NODE_STRUCTURE',
                severity: 'error',
                category: 'blocking',
                nodeId,
                path: `$.nodes[${index}].data.loopOperator`,
                originalValue: rawLoopOp,
                message: `Invalid node "${nodeId}": invalid loopOperator "${String(rawLoopOp)}".`,
                recoveryAction: 'Use one of: <=, <, >=, >, ==, !=.',
              },
            ],
          };
        }
        cleanData.loopOperator = op;
      } else {
        const numericStep = Number(cleanData.loopStep);
        cleanData.loopOperator =
          Number.isFinite(numericStep) && numericStep < 0 ? '>=' : '<=';
      }

      const rawMax = rawData.maxIterations ?? rawData.safetyLimit ?? rawData.maxSteps;
      if (rawMax !== undefined) {
        if (typeof rawMax !== 'number' || !Number.isFinite(rawMax) || rawMax < 1) {
          return {
            node: null,
            conversions,
            diagnostics: [
              {
                code: 'INVALID_NODE_STRUCTURE',
                severity: 'error',
                category: 'blocking',
                nodeId,
                path: `$.nodes[${index}].data.maxIterations`,
                originalValue: rawMax,
                message: `Invalid node "${nodeId}": maxIterations must be a positive number.`,
                recoveryAction: 'Set maxIterations to a positive integer (e.g. 100).',
              },
            ],
          };
        }
        cleanData.maxIterations = Math.floor(rawMax);
      } else {
        cleanData.maxIterations = 100;
      }
      break;
    }

    case 'whileLoop':
    case 'doWhileLoop': {
      const cond = resolveConditionSemantics(
        rawData,
        nodeId,
        index,
        canonicalBlockType,
        trimmedRawType !== canonicalBlockType,
        conversions
      );
      if (!cond.ok) {
        return {
          node: null,
          conversions,
          diagnostics: cond.diagnostic ? [cond.diagnostic] : [],
        };
      }
      if (cond.conditionMode) cleanData.conditionMode = cond.conditionMode;
      if (cond.conditionVariable !== undefined) {
        cleanData.conditionVariable = cond.conditionVariable;
      }
      if (cond.conditionOperator !== undefined) {
        cleanData.conditionOperator = cond.conditionOperator;
      }
      if (cond.conditionValue !== undefined) {
        cleanData.conditionValue = cond.conditionValue;
      }
      if (cond.conditionExpression !== undefined) {
        cleanData.conditionExpression = cond.conditionExpression;
      }

      const rawMax = rawData.maxIterations ?? rawData.safetyLimit ?? rawData.maxSteps;
      if (rawMax !== undefined) {
        if (typeof rawMax !== 'number' || !Number.isFinite(rawMax) || rawMax < 1) {
          return {
            node: null,
            conversions,
            diagnostics: [
              {
                code: 'INVALID_NODE_STRUCTURE',
                severity: 'error',
                category: 'blocking',
                nodeId,
                path: `$.nodes[${index}].data.maxIterations`,
                originalValue: rawMax,
                message: `Invalid node "${nodeId}": maxIterations must be a positive number.`,
                recoveryAction: 'Set maxIterations to a positive integer (e.g. 100).',
              },
            ],
          };
        }
        cleanData.maxIterations = Math.floor(rawMax);
      } else {
        cleanData.maxIterations = 100;
      }
      break;
    }

    case 'comment': {
      const textPick = pickFirstString(rawData, [
        'commentText',
        'text',
        'note',
        'comment',
        'description',
        'content',
      ]);
      if (textPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${textPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${textPick.badKey}": expected a string.`,
              recoveryAction: 'Set commentText to a string.',
            },
          ],
        };
      }
      if (textPick.value !== undefined) {
        cleanData.commentText = textPick.value;
      }
      break;
    }

    case 'customFunction': {
      const fnNamePick = pickFirstString(rawData, ['functionName', 'name']);
      if (fnNamePick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${fnNamePick.badKey}`,
              message: `Invalid node "${nodeId}" property "${fnNamePick.badKey}": expected a string.`,
              recoveryAction: 'Set functionName to a valid identifier string.',
            },
          ],
        };
      }
      if (fnNamePick.value !== undefined) {
        cleanData.functionName = fnNamePick.value;
      }

      const rawParams = rawData.functionParams ?? rawData.params ?? rawData.parameters;
      if (rawParams !== undefined) {
        if (typeof rawParams === 'string') {
          cleanData.functionParams = rawParams;
        } else if (
          Array.isArray(rawParams) &&
          rawParams.every((p) => typeof p === 'string')
        ) {
          cleanData.functionParams = rawParams.join(', ');
          conversions.push({
            target: 'node',
            id: nodeId,
            from: 'functionParams[]',
            to: 'functionParams (string)',
            detail: 'Joined array parameters into comma-separated parameter list.',
          });
        } else {
          return {
            node: null,
            conversions,
            diagnostics: [
              {
                code: 'INVALID_NODE_STRUCTURE',
                severity: 'error',
                category: 'blocking',
                nodeId,
                path: `$.nodes[${index}].data.functionParams`,
                message: `Invalid node "${nodeId}" property "functionParams": expected a string or string array.`,
                recoveryAction: 'Provide comma-separated parameter names (e.g. "x, y").',
              },
            ],
          };
        }
      }

      const rawArgs = rawData.functionArgs ?? rawData.args ?? rawData.arguments;
      if (rawArgs !== undefined) {
        if (typeof rawArgs === 'string') {
          cleanData.functionArgs = rawArgs;
        } else if (Array.isArray(rawArgs)) {
          const coercedArgs: string[] = [];
          for (const a of rawArgs) {
            const sc = coerceScalarToString(a);
            if (sc.invalidType || sc.value === undefined) {
              return {
                node: null,
                conversions,
                diagnostics: [
                  {
                    code: 'INVALID_NODE_STRUCTURE',
                    severity: 'error',
                    category: 'blocking',
                    nodeId,
                    path: `$.nodes[${index}].data.functionArgs`,
                    message: `Invalid node "${nodeId}" property "functionArgs": expected a string or scalar array.`,
                    recoveryAction: 'Provide comma-separated argument expressions.',
                  },
                ],
              };
            }
            coercedArgs.push(sc.value);
          }
          cleanData.functionArgs = coercedArgs.join(', ');
        } else {
          return {
            node: null,
            conversions,
            diagnostics: [
              {
                code: 'INVALID_NODE_STRUCTURE',
                severity: 'error',
                category: 'blocking',
                nodeId,
                path: `$.nodes[${index}].data.functionArgs`,
                message: `Invalid node "${nodeId}" property "functionArgs": expected a string.`,
                recoveryAction: 'Set functionArgs to a comma-separated string.',
              },
            ],
          };
        }
      }

      const bodyPick = pickFirstString(rawData, [
        'functionBodyExpr',
        'bodyExpr',
        'body',
        'formula',
        'expression',
      ]);
      if (bodyPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${bodyPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${bodyPick.badKey}": expected a string.`,
              recoveryAction: 'Set functionBodyExpr to a valid single-expression formula.',
            },
          ],
        };
      }
      if (bodyPick.value !== undefined) {
        cleanData.functionBodyExpr = bodyPick.value;
      }

      const retPick = pickFirstString(rawData, [
        'returnVariable',
        'returnVar',
        'outputVariable',
        'resultVar',
        'target',
      ]);
      if (retPick.badKey) {
        return {
          node: null,
          conversions,
          diagnostics: [
            {
              code: 'INVALID_NODE_STRUCTURE',
              severity: 'error',
              category: 'blocking',
              nodeId,
              path: `$.nodes[${index}].data.${retPick.badKey}`,
              message: `Invalid node "${nodeId}" property "${retPick.badKey}": expected a string.`,
              recoveryAction: 'Set returnVariable to a valid variable identifier.',
            },
          ],
        };
      }
      if (retPick.value !== undefined) {
        cleanData.returnVariable = retPick.value;
      }
      break;
    }
  }

  const cleanNode: FlowchartNode = {
    id: nodeId,
    type: 'flowchartNode',
    position: { x: posX, y: posY },
    data: cleanData,
  };

  if (
    typeof rawNode.width === 'number' &&
    Number.isFinite(rawNode.width) &&
    rawNode.width > 0
  ) {
    cleanNode.width = rawNode.width;
  }

  if (
    typeof rawNode.height === 'number' &&
    Number.isFinite(rawNode.height) &&
    rawNode.height > 0
  ) {
    cleanNode.height = rawNode.height;
  }

  if (isPlainObject(rawNode.measured)) {
    const mW =
      typeof rawNode.measured.width === 'number' &&
      Number.isFinite(rawNode.measured.width) &&
      rawNode.measured.width > 0
        ? rawNode.measured.width
        : undefined;
    const mH =
      typeof rawNode.measured.height === 'number' &&
      Number.isFinite(rawNode.measured.height) &&
      rawNode.measured.height > 0
        ? rawNode.measured.height
        : undefined;
    if (mW !== undefined || mH !== undefined) {
      cleanNode.measured = {
        ...(mW !== undefined ? { width: mW } : {}),
        ...(mH !== undefined ? { height: mH } : {}),
      };
    }
  }

  if (isPlainObject(rawNode.style)) {
    const sW =
      typeof rawNode.style.width === 'number' &&
      Number.isFinite(rawNode.style.width) &&
      rawNode.style.width > 0
        ? rawNode.style.width
        : undefined;
    const sH =
      typeof rawNode.style.height === 'number' &&
      Number.isFinite(rawNode.style.height) &&
      rawNode.style.height > 0
        ? rawNode.style.height
        : undefined;
    if (sW !== undefined || sH !== undefined) {
      cleanNode.style = {
        ...(sW !== undefined ? { width: sW } : {}),
        ...(sH !== undefined ? { height: sH } : {}),
      };
    }
  }

  if (typeof rawNode.zIndex === 'number' && Number.isFinite(rawNode.zIndex)) {
    cleanNode.zIndex = rawNode.zIndex;
  }

  return { node: cleanNode, conversions, diagnostics };
}
