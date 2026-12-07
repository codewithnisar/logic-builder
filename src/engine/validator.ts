import type { Connection } from '@xyflow/react';
import {
  evaluateExpression,
  isBuiltInFunctionName,
  isValidIdentifier,
  parseFunctionParameterList,
  splitArgumentExpressions,
  validateExpressionSyntax,
} from './expressionParser';
import type {
  FlowchartEdge,
  FlowchartNode,
  ValidationIssue,
  ValidationResult,
} from '../types/flowchart';

export function validateConnectionCompatibility(
  connection: Connection | { source: string | null; target: string | null; sourceHandle?: string | null; targetHandle?: string | null },
  nodes: FlowchartNode[],
  edges: FlowchartEdge[],
  ignoreEdgeId?: string
): { valid: boolean; reason?: string } {
  const { source, target, sourceHandle } = connection;
  if (!source || !target) {
    return { valid: false, reason: 'Connection must have both a source and target block.' };
  }

  if (source === target) {
    return { valid: false, reason: 'A block cannot connect directly to itself.' };
  }

  const sourceNode = nodes.find((n) => n.id === source);
  const targetNode = nodes.find((n) => n.id === target);
  if (!sourceNode || !targetNode) {
    return { valid: false, reason: 'Target or source block no longer exists.' };
  }

  if (sourceNode.data.blockType === 'end') {
    return { valid: false, reason: 'An End block cannot have outgoing connections.' };
  }

  if (targetNode.data.blockType === 'start') {
    return { valid: false, reason: 'A Start block cannot have incoming connections.' };
  }

  const handleKey = sourceHandle ?? 'out';
  const duplicateSourceBranch = edges.find(
    (e) =>
      e.id !== ignoreEdgeId &&
      e.source === source &&
      (e.sourceHandle ?? 'out') === handleKey
  );

  if (duplicateSourceBranch) {
    return {
      valid: false,
      reason: `The "${handleKey.toUpperCase()}" output on "${sourceNode.data.label}" already has a connection. Delete or reconnect the existing arrow first.`,
    };
  }

  const exactDuplicate = edges.find(
    (e) =>
      e.id !== ignoreEdgeId &&
      e.source === source &&
      e.target === target &&
      (e.sourceHandle ?? 'out') === handleKey
  );
  if (exactDuplicate) {
    return { valid: false, reason: 'This connection already exists.' };
  }

  return { valid: true };
}

export function validateFlowchart(
  nodes: FlowchartNode[],
  edges: FlowchartEdge[]
): ValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (nodes.length === 0) {
    errors.push({
      id: 'empty-canvas',
      severity: 'error',
      message: 'Flowchart is empty. Add a Start block to begin.',
    });
    return { valid: false, errors, warnings };
  }

  const startNodes = nodes.filter((n) => n.data.blockType === 'start');
  const endNodes = nodes.filter((n) => n.data.blockType === 'end');

  if (startNodes.length === 0) {
    errors.push({
      id: 'no-start',
      severity: 'error',
      message: 'Flowchart must contain a Start block.',
    });
  } else if (startNodes.length > 1) {
    errors.push({
      id: 'multi-start',
      severity: 'error',
      nodeId: startNodes[1].id,
      message: `Flowchart has ${startNodes.length} Start blocks. Only one Start block is allowed.`,
    });
  }

  if (endNodes.length === 0) {
    warnings.push({
      id: 'no-end',
      severity: 'warning',
      message: 'No End block found. Add an End block so execution terminates cleanly.',
    });
  }

  // Reachability from Start
  const reachable = new Set<string>();
  if (startNodes.length === 1) {
    const queue: string[] = [startNodes[0].id];
    reachable.add(startNodes[0].id);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const edge of edges) {
        if (edge.source === curr && !reachable.has(edge.target)) {
          reachable.add(edge.target);
          queue.push(edge.target);
        }
      }
    }
  }

  // Detect duplicate custom function names across blocks (trimmed, case-sensitive per identifier rules)
  const customFnOwners = new Map<string, string[]>();
  for (const node of nodes) {
    if (node.data.blockType !== 'customFunction') continue;
    const fnName = (node.data.functionName ?? '').trim();
    if (!isValidIdentifier(fnName) || isBuiltInFunctionName(fnName)) {
      continue;
    }
    const owners = customFnOwners.get(fnName) ?? [];
    owners.push(node.id);
    customFnOwners.set(fnName, owners);
  }

  for (const node of nodes) {
    const { blockType, label } = node.data;
    const outgoing = edges.filter((e) => e.source === node.id);
    const incoming = edges.filter((e) => e.target === node.id);

    // Reachability check (ignore standalone comments)
    if (
      startNodes.length === 1 &&
      blockType !== 'comment' &&
      !reachable.has(node.id)
    ) {
      warnings.push({
        id: `unreachable-${node.id}`,
        severity: 'warning',
        nodeId: node.id,
        message: `"${label}" is not reachable from Start.`,
      });
    }

    if (blockType === 'start' && outgoing.length === 0) {
      errors.push({
        id: `start-disconnected-${node.id}`,
        severity: 'error',
        nodeId: node.id,
        message: 'Start block has no outgoing connection.',
      });
    }

    if (blockType === 'end' && incoming.length === 0) {
      warnings.push({
        id: `end-disconnected-${node.id}`,
        severity: 'warning',
        nodeId: node.id,
        message: 'End block has no incoming connection.',
      });
    }

    if (
      ['input', 'output', 'process', 'variable', 'customFunction'].includes(blockType) &&
      outgoing.length === 0
    ) {
      warnings.push({
        id: `dangling-${node.id}`,
        severity: 'warning',
        nodeId: node.id,
        message: `"${label}" has no outgoing connection.`,
      });
    }

    if (blockType === 'if' || blockType === 'ifElse') {
      const hasTrue = outgoing.some((e) => e.sourceHandle === 'true');
      const hasFalse = outgoing.some((e) => e.sourceHandle === 'false');
      if (!hasTrue || !hasFalse) {
        errors.push({
          id: `branch-missing-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" is missing its ${!hasTrue && !hasFalse ? 'TRUE and FALSE' : !hasTrue ? 'TRUE' : 'FALSE'} branch connection.`,
        });
      }
      if (node.data.conditionMode === 'expression') {
        const syntaxErr = validateExpressionSyntax(node.data.conditionExpression ?? '');
        if (syntaxErr) {
          errors.push({
            id: `cond-syntax-${node.id}`,
            severity: 'error',
            nodeId: node.id,
            message: `"${label}" condition error: ${syntaxErr}`,
          });
        }
      } else {
        const leftErr = validateExpressionSyntax(node.data.conditionVariable ?? '');
        const rightErr = validateExpressionSyntax(node.data.conditionValue ?? '');
        if (leftErr || rightErr) {
          errors.push({
            id: `cond-struct-${node.id}`,
            severity: 'error',
            nodeId: node.id,
            message: `"${label}" condition error: ${leftErr ?? rightErr}`,
          });
        }
      }
    }

    if (blockType === 'switch') {
      const hasAnyOut = outgoing.length > 0;
      if (!hasAnyOut) {
        errors.push({
          id: `switch-empty-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" has no connected case or default branches.`,
        });
      }
      const validCaseIds = new Set((node.data.switchCases ?? []).map((c) => c.id));
      for (const outEdge of outgoing) {
        const handle = outEdge.sourceHandle ?? 'out';
        if (handle !== 'default' && !validCaseIds.has(handle)) {
          errors.push({
            id: `switch-stale-handle-${outEdge.id}`,
            severity: 'error',
            nodeId: node.id,
            message: `"${label}" has a stale branch connection ("${handle}").`,
          });
        }
      }
      const switchErr = validateExpressionSyntax(node.data.switchVariable ?? '');
      if (switchErr) {
        errors.push({
          id: `switch-var-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" switch expression error: ${switchErr}`,
        });
      }
    }

    if (blockType === 'forLoop' || blockType === 'whileLoop' || blockType === 'doWhileLoop') {
      const hasBody = outgoing.some((e) => e.sourceHandle === 'body');
      const hasExit = outgoing.some((e) => e.sourceHandle === 'exit');
      if (!hasBody || !hasExit) {
        errors.push({
          id: `loop-branch-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" must connect both LOOP and EXIT branches.`,
        });
      }
      if (blockType === 'forLoop') {
        if (!isValidIdentifier(node.data.loopVariable ?? '')) {
          errors.push({
            id: `for-var-${node.id}`,
            severity: 'error',
            nodeId: node.id,
            message: `"${label}" has an invalid loop variable name.`,
          });
        }
        const initRaw = node.data.loopInitialValue ?? '';
        const targetRaw = node.data.loopTargetValue ?? '';
        const stepRaw = node.data.loopStep ?? '';
        const initErr = validateExpressionSyntax(initRaw);
        const targetErr = validateExpressionSyntax(targetRaw);
        const stepErr = validateExpressionSyntax(stepRaw);
        if (initErr || targetErr || stepErr) {
          errors.push({
            id: `for-expr-${node.id}`,
            severity: 'error',
            nodeId: node.id,
            message: `"${label}" loop expression error: ${initErr ?? targetErr ?? stepErr}`,
          });
        } else {
          const checkStaticLoopNum = (
            expr: string,
            fieldLabel: string,
            allowZero: boolean
          ): string | null => {
            try {
              const val = evaluateExpression(expr, {});
              if (typeof val !== 'number' || !Number.isFinite(val)) {
                return `${fieldLabel} must evaluate to a number (got ${typeof val}).`;
              }
              if (!allowZero && val === 0) {
                return `${fieldLabel} cannot be 0.`;
              }
              return null;
            } catch (err) {
              const msg = err instanceof Error ? err.message : '';
              if (/^Variable ".*" is not defined$/i.test(msg)) {
                return null;
              }
              return msg || `Invalid ${fieldLabel}`;
            }
          };

          const initNumErr = checkStaticLoopNum(initRaw, 'Initial value', true);
          const targetNumErr = checkStaticLoopNum(targetRaw, 'Target value', true);
          const stepNumErr = checkStaticLoopNum(stepRaw, 'Step', false);
          if (initNumErr || targetNumErr || stepNumErr) {
            errors.push({
              id: `for-num-${node.id}`,
              severity: 'error',
              nodeId: node.id,
              message: `"${label}": ${initNumErr ?? targetNumErr ?? stepNumErr}`,
            });
          }
        }
      } else {
        if (node.data.conditionMode === 'expression') {
          const err = validateExpressionSyntax(node.data.conditionExpression ?? '');
          if (err) {
            errors.push({
              id: `while-expr-${node.id}`,
              severity: 'error',
              nodeId: node.id,
              message: `"${label}" condition error: ${err}`,
            });
          }
        } else {
          const lErr = validateExpressionSyntax(node.data.conditionVariable ?? '');
          const rErr = validateExpressionSyntax(node.data.conditionValue ?? '');
          if (lErr || rErr) {
            errors.push({
              id: `while-struct-${node.id}`,
              severity: 'error',
              nodeId: node.id,
              message: `"${label}" condition error: ${lErr ?? rErr}`,
            });
          }
        }
      }
    }

    if (blockType === 'input') {
      if (!isValidIdentifier(node.data.variableName ?? '')) {
        errors.push({
          id: `input-var-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" requires a valid target variable name.`,
        });
      }
    }

    if (blockType === 'variable') {
      if (!isValidIdentifier(node.data.variableName ?? '')) {
        errors.push({
          id: `var-name-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" requires a valid variable name.`,
        });
      }
      const valErr = validateExpressionSyntax(node.data.initialValue ?? '');
      if (valErr) {
        errors.push({
          id: `var-init-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" initial value error: ${valErr}`,
        });
      }
    }

    if (blockType === 'process') {
      if (!isValidIdentifier(node.data.assignmentTarget ?? '')) {
        errors.push({
          id: `proc-target-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" requires a valid target variable name.`,
        });
      }
      const exprErr = validateExpressionSyntax(node.data.expression ?? '');
      if (exprErr) {
        errors.push({
          id: `proc-expr-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" expression error: ${exprErr}`,
        });
      }
    }

    if (blockType === 'output') {
      const outErr = validateExpressionSyntax(node.data.outputExpression ?? '');
      if (outErr) {
        errors.push({
          id: `out-expr-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" output expression error: ${outErr}`,
        });
      }
    }

    if (blockType === 'customFunction') {
      const fnName = (node.data.functionName ?? '').trim();
      if (!isValidIdentifier(fnName)) {
        errors.push({
          id: `fn-name-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" requires a valid function name.`,
        });
      } else if (isBuiltInFunctionName(fnName)) {
        errors.push({
          id: `fn-builtin-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" function name "${fnName}" conflicts with a built-in function.`,
        });
      } else {
        const owners = customFnOwners.get(fnName);
        if (owners && owners.length > 1) {
          errors.push({
            id: `fn-duplicate-${fnName}-${node.id}`,
            severity: 'error',
            nodeId: node.id,
            message: `"${label}" defines duplicate custom function name "${fnName}" (blocks: ${owners.join(', ')}). Function names must be unique.`,
          });
        }
      }

      const { params, error: paramErr } = parseFunctionParameterList(
        node.data.functionParams ?? ''
      );
      if (paramErr) {
        errors.push({
          id: `fn-params-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" parameters error: ${paramErr}`,
        });
      }

      if (node.data.functionArgs !== undefined) {
        const { args, error: argsErr } = splitArgumentExpressions(
          node.data.functionArgs
        );
        if (argsErr) {
          errors.push({
            id: `fn-args-${node.id}`,
            severity: 'error',
            nodeId: node.id,
            message: `"${label}" arguments error: ${argsErr}`,
          });
        } else {
          for (const argExpr of args) {
            const argSyntaxErr = validateExpressionSyntax(argExpr);
            if (argSyntaxErr) {
              errors.push({
                id: `fn-arg-syntax-${node.id}-${argExpr}`,
                severity: 'error',
                nodeId: node.id,
                message: `"${label}" argument "${argExpr}" error: ${argSyntaxErr}`,
              });
            }
          }
          if (!paramErr && args.length !== params.length) {
            errors.push({
              id: `fn-arg-count-${node.id}`,
              severity: 'error',
              nodeId: node.id,
              message: `"${label}" expects ${params.length} argument(s), got ${args.length}.`,
            });
          }
        }
      }

      if (!isValidIdentifier(node.data.returnVariable ?? '')) {
        errors.push({
          id: `fn-ret-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" requires a valid return variable name.`,
        });
      }
      const bodyErr = validateExpressionSyntax(node.data.functionBodyExpr ?? '');
      if (bodyErr) {
        errors.push({
          id: `fn-body-${node.id}`,
          severity: 'error',
          nodeId: node.id,
          message: `"${label}" function expression error: ${bodyErr}`,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
