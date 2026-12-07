import {
  compareValues,
  evaluateExpression,
  evaluateStructuredCondition,
  executeAssignmentStatement,
  executeCustomFunction,
  isBuiltInFunctionName,
  isReservedIdentifier,
  isValidIdentifier,
  looseEqual,
  parseFunctionParameterList,
  parseUserInputValue,
  splitArgumentExpressions,
  type CustomFunctionMap,
} from './expressionParser';
import { validateFlowchart } from './validator';
import type {
  ExecutionState,
  FlowchartEdge,
  FlowchartNode,
  FlowchartNodeData,
  OutputEntry,
  RuntimeValue,
} from '../types/flowchart';

function nowTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function makeOutputEntry(
  nodeId: string,
  nodeLabel: string,
  text: string,
  kind: OutputEntry['kind'] = 'output'
): OutputEntry {
  return {
    id: `out_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowTime(),
    nodeId,
    nodeLabel,
    text,
    kind,
  };
}

export function createInitialExecutionState(): ExecutionState {
  return {
    status: 'idle',
    currentNodeId: null,
    previousNodeId: null,
    activeEdgeId: null,
    visitedNodeIds: [],
    visitedEdgeIds: [],
    variables: {},
    output: [],
    history: [],
    loopStates: {},
    totalSteps: 0,
    maxTotalSteps: 1000,
    pendingInput: null,
    error: null,
  };
}

export function initializeExecution(
  nodes: FlowchartNode[],
  edges: FlowchartEdge[]
): ExecutionState {
  const validation = validateFlowchart(nodes, edges);
  const startNode = nodes.find((n) => n.data.blockType === 'start');

  if (!validation.valid || !startNode) {
    const firstError = validation.errors[0]?.message ?? 'Flowchart is not valid.';
    return {
      ...createInitialExecutionState(),
      status: 'error',
      error: firstError,
      output: [
        makeOutputEntry(
          startNode?.id ?? 'validator',
          'Validation',
          firstError,
          'error'
        ),
      ],
    };
  }

  return {
    ...createInitialExecutionState(),
    status: 'paused',
    currentNodeId: startNode.id,
    visitedNodeIds: [startNode.id],
    output: [
      makeOutputEntry(
        startNode.id,
        startNode.data.label,
        'Execution initialized at Start block.',
        'info'
      ),
    ],
  };
}

function findOutgoingEdge(
  edges: FlowchartEdge[],
  nodeId: string,
  handleId?: string
): FlowchartEdge | undefined {
  if (handleId) {
    return edges.find(
      (e) => e.source === nodeId && (e.sourceHandle ?? 'out') === handleId
    );
  }
  return edges.find((e) => e.source === nodeId);
}

function cloneSafeVariables(
  source: Record<string, RuntimeValue>
): Record<string, RuntimeValue> {
  const safe: Record<string, RuntimeValue> = {};
  for (const key of Object.keys(source)) {
    if (
      Object.hasOwn(source, key) &&
      !isReservedIdentifier(key) &&
      isValidIdentifier(key)
    ) {
      safe[key] = source[key];
    }
  }
  return safe;
}

export function buildCustomFunctionsMap(nodes: FlowchartNode[]): CustomFunctionMap {
  const map = Object.create(null) as CustomFunctionMap;
  const owners = Object.create(null) as Record<string, string>;

  for (const node of nodes) {
    if (node.data.blockType !== 'customFunction') continue;
    const fnName = (node.data.functionName ?? '').trim();
    if (
      !fnName ||
      isReservedIdentifier(fnName) ||
      !isValidIdentifier(fnName) ||
      isBuiltInFunctionName(fnName)
    ) {
      continue;
    }

    if (Object.hasOwn(owners, fnName)) {
      throw new Error(
        `Duplicate custom function name "${fnName}" across blocks "${owners[fnName]}" and "${node.id}". Function names must be unique.`
      );
    }
    owners[fnName] = node.id;

    const { params, error } = parseFunctionParameterList(node.data.functionParams ?? '');
    if (error) continue;
    const bodyExpr = (node.data.functionBodyExpr ?? '').trim();
    if (!bodyExpr) continue;
    map[fnName] = {
      name: fnName,
      params,
      bodyExpr,
    };
  }
  return map;
}

function evaluateNodeCondition(
  data: FlowchartNodeData,
  variables: Record<string, RuntimeValue>,
  customFunctions?: CustomFunctionMap
): boolean {
  if (data.conditionMode === 'expression') {
    return Boolean(
      evaluateExpression(data.conditionExpression ?? 'false', variables, customFunctions)
    );
  }
  return evaluateStructuredCondition(
    data.conditionVariable ?? '0',
    data.conditionOperator ?? '==',
    data.conditionValue ?? '0',
    variables,
    customFunctions
  );
}

function assertLoopNumber(
  val: RuntimeValue,
  fieldLabel: string,
  blockLabel: string
): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new Error(
      `For Loop "${blockLabel}" ${fieldLabel} must be a valid number, got ${typeof val} (${JSON.stringify(val)}).`
    );
  }
  return val;
}

export function stepExecution(
  state: ExecutionState,
  nodes: FlowchartNode[],
  edges: FlowchartEdge[],
  defaultMaxIterations = 100
): ExecutionState {
  if (
    state.status === 'completed' ||
    state.status === 'error' ||
    state.status === 'waiting_input'
  ) {
    return state;
  }

  if (state.totalSteps >= state.maxTotalSteps) {
    const msg = `Global safety limit reached (${state.maxTotalSteps} steps). Execution halted to prevent an infinite cycle.`;
    return {
      ...state,
      status: 'error',
      error: msg,
      output: [...state.output, makeOutputEntry('engine', 'Engine', msg, 'error')],
    };
  }

  if (!state.currentNodeId) {
    return {
      ...state,
      status: 'error',
      error: 'No active block to execute.',
    };
  }

  const currentNode = nodes.find((n) => n.id === state.currentNodeId);
  if (!currentNode) {
    return {
      ...state,
      status: 'error',
      error: `Block "${state.currentNodeId}" was deleted or not found.`,
    };
  }

  const nextVariables = cloneSafeVariables(state.variables);
  const nextOutput: OutputEntry[] = [...state.output];
  const nextLoopStates = { ...state.loopStates };
  const nextStep = state.totalSteps + 1;
  const data = currentNode.data;

  let summary = '';
  let chosenEdge: FlowchartEdge | undefined;

  try {
    const customFunctions = buildCustomFunctionsMap(nodes);
    switch (data.blockType) {
      case 'start': {
        chosenEdge = findOutgoingEdge(edges, currentNode.id, 'out');
        if (!chosenEdge) {
          throw new Error('Start block has no outgoing connection.');
        }
        summary = 'Started flowchart execution';
        break;
      }

      case 'end': {
        summary = 'Reached End block — execution finished';
        nextOutput.push(
          makeOutputEntry(currentNode.id, data.label, 'Program completed.', 'info')
        );
        return {
          ...state,
          status: 'completed',
          previousNodeId: currentNode.id,
          activeEdgeId: null,
          totalSteps: nextStep,
          output: nextOutput,
          history: [
            ...state.history,
            {
              step: nextStep,
              nodeId: currentNode.id,
              nodeLabel: data.label,
              blockType: data.blockType,
              summary,
              variablesSnapshot: { ...nextVariables },
              timestamp: nowTime(),
            },
          ],
        };
      }

      case 'input': {
        const varName = (data.variableName ?? '').trim();
        if (!varName) {
          throw new Error('Input block is missing a target variable name.');
        }
        if (isReservedIdentifier(varName)) {
          throw new Error(
            `Cannot use reserved identifier "${varName}" as an input variable name.`
          );
        }
        if (!isValidIdentifier(varName)) {
          throw new Error(
            `Invalid input variable name "${varName}". Use letters, numbers, or underscores.`
          );
        }
        return {
          ...state,
          status: 'waiting_input',
          pendingInput: {
            nodeId: currentNode.id,
            nodeLabel: data.label,
            variableName: varName,
            promptMessage: data.promptMessage?.trim() || `Enter value for ${varName}`,
            inputType: data.inputType ?? 'auto',
            defaultValue: data.defaultValue,
          },
        };
      }

      case 'output': {
        const val = evaluateExpression(
          data.outputExpression ?? '""',
          nextVariables,
          customFunctions
        );
        const text = String(val);
        nextOutput.push(makeOutputEntry(currentNode.id, data.label, text, 'output'));
        summary = `Printed: ${text}`;
        chosenEdge = findOutgoingEdge(edges, currentNode.id, 'out');
        break;
      }

      case 'variable': {
        const { variable, value } = executeAssignmentStatement(
          data.variableName ?? '',
          data.initialValue ?? '0',
          nextVariables,
          customFunctions
        );
        nextVariables[variable] = value;
        summary = `Set ${variable} = ${JSON.stringify(value)}`;
        chosenEdge = findOutgoingEdge(edges, currentNode.id, 'out');
        break;
      }

      case 'process': {
        const { variable, value } = executeAssignmentStatement(
          data.assignmentTarget ?? '',
          data.expression ?? '0',
          nextVariables,
          customFunctions
        );
        nextVariables[variable] = value;
        summary = `Computed ${variable} = ${JSON.stringify(value)}`;
        chosenEdge = findOutgoingEdge(edges, currentNode.id, 'out');
        break;
      }

      case 'customFunction': {
        const cleanReturnVar = (data.returnVariable ?? '').trim();
        if (isReservedIdentifier(cleanReturnVar)) {
          throw new Error(
            `Cannot use reserved identifier "${cleanReturnVar}" as a return variable name.`
          );
        }
        if (!isValidIdentifier(cleanReturnVar)) {
          throw new Error(
            `Invalid return variable name "${data.returnVariable ?? ''}". Use letters, numbers, or underscores.`
          );
        }

        const fnName = (data.functionName ?? '').trim();
        if (isReservedIdentifier(fnName) || !isValidIdentifier(fnName)) {
          throw new Error(
            `Invalid function name "${data.functionName ?? ''}". Use letters, numbers, or underscores.`
          );
        }
        if (isBuiltInFunctionName(fnName)) {
          throw new Error(
            `Function name "${fnName}" conflicts with a built-in function.`
          );
        }

        const { params, error: paramErr } = parseFunctionParameterList(
          data.functionParams ?? ''
        );
        if (paramErr) {
          throw new Error(paramErr);
        }

        let argValues: RuntimeValue[];
        if (data.functionArgs !== undefined) {
          const { args: argExprs, error: argErr } = splitArgumentExpressions(
            data.functionArgs
          );
          if (argErr) {
            throw new Error(argErr);
          }
          if (argExprs.length !== params.length) {
            throw new Error(
              `Function "${fnName}()" expects ${params.length} argument(s), got ${argExprs.length}.`
            );
          }
          argValues = argExprs.map((expr) =>
            evaluateExpression(expr, nextVariables, customFunctions)
          );
        } else if (params.length === 0) {
          argValues = [];
        } else if (params.every((p) => Object.hasOwn(nextVariables, p))) {
          argValues = params.map((p) => nextVariables[p]);
        } else {
          throw new Error(
            `Function "${fnName}()" expects ${params.length} argument(s) for (${params.join(', ')}).`
          );
        }

        const value = executeCustomFunction(
          {
            name: fnName,
            params,
            bodyExpr: data.functionBodyExpr ?? '',
          },
          argValues,
          nextVariables,
          customFunctions,
          0
        );
        nextVariables[cleanReturnVar] = value;
        summary = `${fnName}(${argValues.map((v) => JSON.stringify(v)).join(', ')}) → ${cleanReturnVar} = ${JSON.stringify(value)}`;
        chosenEdge = findOutgoingEdge(edges, currentNode.id, 'out');
        break;
      }

      case 'comment': {
        summary = `Note: ${data.commentText ?? data.label}`;
        chosenEdge = findOutgoingEdge(edges, currentNode.id, 'out');
        break;
      }

      case 'if':
      case 'ifElse': {
        const result = evaluateNodeCondition(data, nextVariables, customFunctions);
        const branch = result ? 'true' : 'false';
        chosenEdge = findOutgoingEdge(edges, currentNode.id, branch);
        if (!chosenEdge) {
          throw new Error(
            `"${data.label}" evaluated to ${branch.toUpperCase()}, but no "${branch.toUpperCase()}" branch is connected.`
          );
        }
        summary = `Condition evaluated to ${branch.toUpperCase()}`;
        break;
      }

      case 'switch': {
        const switchVal = evaluateExpression(
          data.switchVariable ?? '""',
          nextVariables,
          customFunctions
        );
        const cases = data.switchCases ?? [];
        let matchedHandle = 'default';
        let matchedDesc = 'Default';
        for (const c of cases) {
          const caseVal = evaluateExpression(
            c.matchValue || '""',
            nextVariables,
            customFunctions
          );
          if (looseEqual(switchVal, caseVal)) {
            matchedHandle = c.id;
            matchedDesc = c.label || c.matchValue;
            break;
          }
        }
        chosenEdge = findOutgoingEdge(edges, currentNode.id, matchedHandle);
        if (!chosenEdge && matchedHandle !== 'default') {
          chosenEdge = findOutgoingEdge(edges, currentNode.id, 'default');
          matchedDesc = 'Default';
        }
        if (!chosenEdge) {
          throw new Error(
            `Switch "${data.label}" matched "${matchedDesc}", but that branch is not connected.`
          );
        }
        summary = `Switch(${JSON.stringify(switchVal)}) → ${matchedDesc}`;
        break;
      }

      case 'forLoop': {
        const loopVar = (data.loopVariable ?? 'i').trim();
        if (!isValidIdentifier(loopVar)) {
          throw new Error(`For Loop "${data.label}" has an invalid loop variable "${loopVar}".`);
        }
        const maxIter = Math.max(1, Number(data.maxIterations ?? defaultMaxIterations));
        const existing = nextLoopStates[currentNode.id];
        const loopOp = data.loopOperator ?? '<=';

        if (!existing || !existing.initialized) {
          const initVal = assertLoopNumber(
            evaluateExpression(
              data.loopInitialValue ?? '0',
              nextVariables,
              customFunctions
            ),
            'initial value',
            data.label
          );
          const targetVal = assertLoopNumber(
            evaluateExpression(
              data.loopTargetValue ?? '10',
              nextVariables,
              customFunctions
            ),
            'target value',
            data.label
          );
          const stepVal = assertLoopNumber(
            evaluateExpression(data.loopStep ?? '1', nextVariables, customFunctions),
            'step',
            data.label
          );
          if (stepVal === 0) {
            throw new Error(`For Loop "${data.label}" step cannot be 0.`);
          }

          nextVariables[loopVar] = initVal;
          const passes = compareValues(initVal, loopOp, targetVal);
          if (passes) {
            nextLoopStates[currentNode.id] = { iteration: 1, initialized: true };
            chosenEdge = findOutgoingEdge(edges, currentNode.id, 'body');
            summary = `For Loop init ${loopVar}=${initVal} (iteration 1) → LOOP`;
          } else {
            delete nextLoopStates[currentNode.id];
            chosenEdge = findOutgoingEdge(edges, currentNode.id, 'exit');
            summary = `For Loop init ${loopVar}=${initVal} condition false → EXIT`;
          }
        } else {
          if (existing.iteration >= maxIter) {
            throw new Error(
              `For Loop "${data.label}" exceeded maximum limit (${maxIter} iterations).`
            );
          }
          const targetVal = assertLoopNumber(
            evaluateExpression(
              data.loopTargetValue ?? '10',
              nextVariables,
              customFunctions
            ),
            'target value',
            data.label
          );
          const stepVal = assertLoopNumber(
            evaluateExpression(data.loopStep ?? '1', nextVariables, customFunctions),
            'step',
            data.label
          );
          if (stepVal === 0) {
            throw new Error(`For Loop "${data.label}" step cannot be 0.`);
          }
          const currVal = assertLoopNumber(
            nextVariables[loopVar],
            `variable "${loopVar}"`,
            data.label
          );
          const updatedVal = assertLoopNumber(
            currVal + stepVal,
            `variable "${loopVar}"`,
            data.label
          );
          nextVariables[loopVar] = updatedVal;

          const passes = compareValues(updatedVal, loopOp, targetVal);
          if (passes) {
            const nextIter = existing.iteration + 1;
            nextLoopStates[currentNode.id] = { iteration: nextIter, initialized: true };
            chosenEdge = findOutgoingEdge(edges, currentNode.id, 'body');
            summary = `For Loop ${loopVar}=${updatedVal} (iteration ${nextIter}) → LOOP`;
          } else {
            delete nextLoopStates[currentNode.id];
            chosenEdge = findOutgoingEdge(edges, currentNode.id, 'exit');
            summary = `For Loop ${loopVar}=${updatedVal} condition false → EXIT`;
          }
        }

        if (!chosenEdge) {
          throw new Error(`For Loop "${data.label}" is missing its target branch connection.`);
        }
        break;
      }

      case 'whileLoop': {
        const maxIter = Math.max(1, Number(data.maxIterations ?? defaultMaxIterations));
        const existing = nextLoopStates[currentNode.id];
        const nextIter = existing ? existing.iteration + 1 : 1;

        const passes = evaluateNodeCondition(data, nextVariables, customFunctions);
        if (passes) {
          if (nextIter > maxIter) {
            throw new Error(
              `While Loop "${data.label}" exceeded maximum limit (${maxIter} iterations).`
            );
          }
          nextLoopStates[currentNode.id] = { iteration: nextIter, initialized: true };
          chosenEdge = findOutgoingEdge(edges, currentNode.id, 'body');
          summary = `While condition true (iteration ${nextIter}) → LOOP`;
        } else {
          delete nextLoopStates[currentNode.id];
          chosenEdge = findOutgoingEdge(edges, currentNode.id, 'exit');
          summary = `While condition false → EXIT`;
        }

        if (!chosenEdge) {
          throw new Error(`While Loop "${data.label}" is missing its branch connection.`);
        }
        break;
      }

      case 'doWhileLoop': {
        const maxIter = Math.max(1, Number(data.maxIterations ?? defaultMaxIterations));
        const existing = nextLoopStates[currentNode.id];

        if (!existing || !existing.initialized) {
          nextLoopStates[currentNode.id] = { iteration: 1, initialized: true };
          chosenEdge = findOutgoingEdge(edges, currentNode.id, 'body');
          summary = 'Do-While initial pass (iteration 1) → LOOP';
        } else {
          const passes = evaluateNodeCondition(data, nextVariables, customFunctions);
          if (passes) {
            const nextIter = existing.iteration + 1;
            if (nextIter > maxIter) {
              throw new Error(
                `Do-While Loop "${data.label}" exceeded maximum limit (${maxIter} iterations).`
              );
            }
            nextLoopStates[currentNode.id] = { iteration: nextIter, initialized: true };
            chosenEdge = findOutgoingEdge(edges, currentNode.id, 'body');
            summary = `Do-While condition true (iteration ${nextIter}) → LOOP`;
          } else {
            delete nextLoopStates[currentNode.id];
            chosenEdge = findOutgoingEdge(edges, currentNode.id, 'exit');
            summary = 'Do-While condition false → EXIT';
          }
        }

        if (!chosenEdge) {
          throw new Error(`Do-While Loop "${data.label}" is missing its branch connection.`);
        }
        break;
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Execution error';
    nextOutput.push(makeOutputEntry(currentNode.id, data.label, message, 'error'));
    return {
      ...state,
      status: 'error',
      error: message,
      variables: nextVariables,
      output: nextOutput,
      loopStates: nextLoopStates,
      totalSteps: nextStep,
      history: [
        ...state.history,
        {
          step: nextStep,
          nodeId: currentNode.id,
          nodeLabel: data.label,
          blockType: data.blockType,
          summary: `Error: ${message}`,
          variablesSnapshot: { ...nextVariables },
          timestamp: nowTime(),
        },
      ],
    };
  }

  if (!chosenEdge) {
    const message = `Execution stopped: "${data.label}" has no outgoing connection.`;
    nextOutput.push(makeOutputEntry(currentNode.id, data.label, message, 'error'));
    return {
      ...state,
      status: 'error',
      error: message,
      variables: nextVariables,
      output: nextOutput,
      loopStates: nextLoopStates,
      totalSteps: nextStep,
    };
  }

  const visitedNodes = state.visitedNodeIds.includes(chosenEdge.target)
    ? state.visitedNodeIds
    : [...state.visitedNodeIds, chosenEdge.target];
  const visitedEdges = state.visitedEdgeIds.includes(chosenEdge.id)
    ? state.visitedEdgeIds
    : [...state.visitedEdgeIds, chosenEdge.id];

  return {
    ...state,
    previousNodeId: currentNode.id,
    currentNodeId: chosenEdge.target,
    activeEdgeId: chosenEdge.id,
    visitedNodeIds: visitedNodes,
    visitedEdgeIds: visitedEdges,
    variables: nextVariables,
    output: nextOutput,
    loopStates: nextLoopStates,
    totalSteps: nextStep,
    history: [
      ...state.history,
      {
        step: nextStep,
        nodeId: currentNode.id,
        nodeLabel: data.label,
        blockType: data.blockType,
        summary,
        variablesSnapshot: { ...nextVariables },
        timestamp: nowTime(),
      },
    ],
  };
}

export function submitPendingInput(
  state: ExecutionState,
  rawValue: string,
  nodes: FlowchartNode[],
  edges: FlowchartEdge[],
  resumeStatus: 'running' | 'paused'
): ExecutionState {
  if (state.status !== 'waiting_input' || !state.pendingInput) {
    return state;
  }

  const { nodeId, nodeLabel, variableName, inputType } = state.pendingInput;
  const cleanVarName = variableName.trim();
  if (!cleanVarName) {
    const msg = 'Input block is missing a target variable name.';
    return {
      ...state,
      status: 'error',
      pendingInput: null,
      error: msg,
      output: [...state.output, makeOutputEntry(nodeId, nodeLabel, msg, 'error')],
    };
  }
  if (isReservedIdentifier(cleanVarName)) {
    const msg = `Cannot use reserved identifier "${cleanVarName}" as an input variable name.`;
    return {
      ...state,
      status: 'error',
      pendingInput: null,
      error: msg,
      output: [...state.output, makeOutputEntry(nodeId, nodeLabel, msg, 'error')],
    };
  }
  if (!isValidIdentifier(cleanVarName)) {
    const msg = `Invalid input variable name "${variableName}". Use letters, numbers, or underscores.`;
    return {
      ...state,
      status: 'error',
      pendingInput: null,
      error: msg,
      output: [...state.output, makeOutputEntry(nodeId, nodeLabel, msg, 'error')],
    };
  }

  const currentNode = nodes.find((n) => n.id === nodeId);
  if (!currentNode) {
    return {
      ...state,
      status: 'error',
      pendingInput: null,
      error: 'Input block no longer exists.',
    };
  }

  let parsedValue: RuntimeValue;
  try {
    parsedValue = parseUserInputValue(rawValue, inputType);
  } catch (err) {
    return {
      ...state,
      error: err instanceof Error ? err.message : 'Invalid input value',
    };
  }

  const nextVariables = cloneSafeVariables(state.variables);
  nextVariables[cleanVarName] = parsedValue;

  const chosenEdge = findOutgoingEdge(edges, nodeId, 'out');
  const nextStep = state.totalSteps + 1;
  const summary = `Input ${cleanVarName} = ${JSON.stringify(parsedValue)}`;
  const nextOutput = [
    ...state.output,
    makeOutputEntry(nodeId, nodeLabel, `> ${cleanVarName} = ${String(parsedValue)}`, 'info'),
  ];

  if (!chosenEdge) {
    const msg = `Execution stopped: "${nodeLabel}" has no outgoing connection.`;
    return {
      ...state,
      status: 'error',
      pendingInput: null,
      error: msg,
      variables: nextVariables,
      output: [...nextOutput, makeOutputEntry(nodeId, nodeLabel, msg, 'error')],
      totalSteps: nextStep,
    };
  }

  return {
    ...state,
    status: resumeStatus,
    error: null,
    pendingInput: null,
    previousNodeId: nodeId,
    currentNodeId: chosenEdge.target,
    activeEdgeId: chosenEdge.id,
    visitedNodeIds: state.visitedNodeIds.includes(chosenEdge.target)
      ? state.visitedNodeIds
      : [...state.visitedNodeIds, chosenEdge.target],
    visitedEdgeIds: state.visitedEdgeIds.includes(chosenEdge.id)
      ? state.visitedEdgeIds
      : [...state.visitedEdgeIds, chosenEdge.id],
    variables: nextVariables,
    output: nextOutput,
    totalSteps: nextStep,
    history: [
      ...state.history,
      {
        step: nextStep,
        nodeId,
        nodeLabel,
        blockType: 'input',
        summary,
        variablesSnapshot: { ...nextVariables },
        timestamp: nowTime(),
      },
    ],
  };
}
