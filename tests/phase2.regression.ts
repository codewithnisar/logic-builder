import { QUICK_TEMPLATES } from '../src/data/templates';
import {
  autoStepSession,
  createInitialExecutionSession,
  pauseSession,
  resetSession,
  resumeSession,
  startRunSession,
  stepSession,
  submitSessionInput,
} from '../src/engine/executionController';
import {
  initializeExecution,
  stepExecution,
} from '../src/engine/executionEngine';
import {
  applyEdgeLabelPatch,
  applyNodeDataPatch,
  applyPropertyEditWithHistory,
  clearActiveEditTransaction,
  createInitialHistoryState,
  recordGraphSnapshot,
  redoHistory,
  undoHistory,
} from '../src/engine/historyManager';
import { validateFlowchart } from '../src/engine/validator';
import type { FlowchartEdge, FlowchartNode } from '../src/types/flowchart';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(
      `${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`
    );
  }
}

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function runTest(name: string, fn: () => void): void {
  try {
    fn();
    results.push({ name, passed: true });
  } catch (err) {
    results.push({
      name,
      passed: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function makeSwitchGraph(): { nodes: FlowchartNode[]; edges: FlowchartEdge[] } {
  const nodes: FlowchartNode[] = [
    {
      id: 'start1',
      type: 'flowchartNode',
      position: { x: 200, y: 20 },
      data: { blockType: 'start', label: 'Start' },
    },
    {
      id: 'var1',
      type: 'flowchartNode',
      position: { x: 200, y: 120 },
      data: {
        blockType: 'variable',
        label: 'Set x',
        variableName: 'x',
        initialValue: '2',
      },
    },
    {
      id: 'sw1',
      type: 'flowchartNode',
      position: { x: 200, y: 240 },
      data: {
        blockType: 'switch',
        label: 'Switch X',
        switchVariable: 'x',
        switchCases: [
          { id: 'case-a', matchValue: '1', label: 'One' },
          { id: 'case-b', matchValue: '2', label: 'Two' },
          { id: 'case-c', matchValue: '3', label: 'Three' },
        ],
      },
    },
    {
      id: 'outA',
      type: 'flowchartNode',
      position: { x: 40, y: 400 },
      data: { blockType: 'output', label: 'Out A', outputExpression: '"A"' },
    },
    {
      id: 'outB',
      type: 'flowchartNode',
      position: { x: 200, y: 400 },
      data: { blockType: 'output', label: 'Out B', outputExpression: '"B"' },
    },
    {
      id: 'outC',
      type: 'flowchartNode',
      position: { x: 360, y: 400 },
      data: { blockType: 'output', label: 'Out C', outputExpression: '"C"' },
    },
    {
      id: 'outDef',
      type: 'flowchartNode',
      position: { x: 520, y: 400 },
      data: { blockType: 'output', label: 'Out Def', outputExpression: '"Def"' },
    },
    {
      id: 'end1',
      type: 'flowchartNode',
      position: { x: 250, y: 540 },
      data: { blockType: 'end', label: 'End' },
    },
  ];
  const edges: FlowchartEdge[] = [
    { id: 'e_s', source: 'start1', target: 'var1', sourceHandle: 'out', targetHandle: 'in' },
    { id: 'e_v', source: 'var1', target: 'sw1', sourceHandle: 'out', targetHandle: 'in' },
    { id: 'e_case_a', source: 'sw1', target: 'outA', sourceHandle: 'case-a', targetHandle: 'in', label: 'One' },
    { id: 'e_case_b', source: 'sw1', target: 'outB', sourceHandle: 'case-b', targetHandle: 'in', label: 'Two' },
    { id: 'e_case_c', source: 'sw1', target: 'outC', sourceHandle: 'case-c', targetHandle: 'in', label: 'Three' },
    { id: 'e_def', source: 'sw1', target: 'outDef', sourceHandle: 'default', targetHandle: 'in', label: 'Default' },
    { id: 'e_ea', source: 'outA', target: 'end1', sourceHandle: 'out', targetHandle: 'in' },
    { id: 'e_eb', source: 'outB', target: 'end1', sourceHandle: 'out', targetHandle: 'in' },
    { id: 'e_ec', source: 'outC', target: 'end1', sourceHandle: 'out', targetHandle: 'in' },
    { id: 'e_ed', source: 'outDef', target: 'end1', sourceHandle: 'out', targetHandle: 'in' },
  ];
  return { nodes, edges };
}

function makeInputGraph(): { nodes: FlowchartNode[]; edges: FlowchartEdge[] } {
  const nodes: FlowchartNode[] = [
    { id: 's1', type: 'flowchartNode', position: { x: 100, y: 20 }, data: { blockType: 'start', label: 'Start' } },
    {
      id: 'in1',
      type: 'flowchartNode',
      position: { x: 100, y: 120 },
      data: {
        blockType: 'input',
        label: 'Read Val',
        variableName: 'val',
        promptMessage: 'Enter value',
        inputType: 'number',
        defaultValue: '10',
      },
    },
    {
      id: 'p1',
      type: 'flowchartNode',
      position: { x: 100, y: 240 },
      data: {
        blockType: 'process',
        label: 'Double',
        assignmentTarget: 'res',
        expression: 'val * 2',
      },
    },
    {
      id: 'o1',
      type: 'flowchartNode',
      position: { x: 100, y: 360 },
      data: {
        blockType: 'output',
        label: 'Print Res',
        outputExpression: '"Result=" + res',
      },
    },
    { id: 'e1', type: 'flowchartNode', position: { x: 100, y: 480 }, data: { blockType: 'end', label: 'End' } },
  ];
  const edges: FlowchartEdge[] = [
    { id: 'edge1', source: 's1', target: 'in1', sourceHandle: 'out', targetHandle: 'in' },
    { id: 'edge2', source: 'in1', target: 'p1', sourceHandle: 'out', targetHandle: 'in' },
    { id: 'edge3', source: 'p1', target: 'o1', sourceHandle: 'out', targetHandle: 'in' },
    { id: 'edge4', source: 'o1', target: 'e1', sourceHandle: 'out', targetHandle: 'in' },
  ];
  return { nodes, edges };
}

function makeForLoopGraph(opts: {
  init: string;
  op: '<=' | '<' | '>=' | '>' | '==' | '!=';
  target: string;
  step: string;
  setupVar?: { name: string; expr: string };
}): { nodes: FlowchartNode[]; edges: FlowchartEdge[] } {
  const nodes: FlowchartNode[] = [
    { id: 's1', type: 'flowchartNode', position: { x: 100, y: 20 }, data: { blockType: 'start', label: 'Start' } },
  ];
  const edges: FlowchartEdge[] = [];
  let prevId = 's1';
  if (opts.setupVar) {
    nodes.push({
      id: 'v1',
      type: 'flowchartNode',
      position: { x: 100, y: 100 },
      data: {
        blockType: 'variable',
        label: 'Setup',
        variableName: opts.setupVar.name,
        initialValue: opts.setupVar.expr,
      },
    });
    edges.push({ id: 'e_sv', source: 's1', target: 'v1', sourceHandle: 'out', targetHandle: 'in' });
    prevId = 'v1';
  }
  nodes.push(
    {
      id: 'fl1',
      type: 'flowchartNode',
      position: { x: 100, y: 200 },
      data: {
        blockType: 'forLoop',
        label: 'Loop',
        loopVariable: 'i',
        loopInitialValue: opts.init,
        loopOperator: opts.op,
        loopTargetValue: opts.target,
        loopStep: opts.step,
        maxIterations: 25,
      },
    },
    {
      id: 'o1',
      type: 'flowchartNode',
      position: { x: 20, y: 340 },
      data: { blockType: 'output', label: 'Print i', outputExpression: 'i' },
    },
    {
      id: 'end1',
      type: 'flowchartNode',
      position: { x: 220, y: 340 },
      data: { blockType: 'end', label: 'End' },
    }
  );
  edges.push(
    { id: 'e_loop_in', source: prevId, target: 'fl1', sourceHandle: 'out', targetHandle: 'in' },
    { id: 'e_body', source: 'fl1', target: 'o1', sourceHandle: 'body', targetHandle: 'in' },
    { id: 'e_back', source: 'o1', target: 'fl1', sourceHandle: 'out', targetHandle: 'in' },
    { id: 'e_exit', source: 'fl1', target: 'end1', sourceHandle: 'exit', targetHandle: 'in' }
  );
  return { nodes, edges };
}

// ---------------------------------------------------------------------------
// H4 Regression Tests: Switch Case Orphan Edge Cleanup
// ---------------------------------------------------------------------------

runTest('1. Switch case deletion removes corresponding edges and leaves no stale handles', () => {
  const { nodes, edges } = makeSwitchGraph();
  const remainingCases = [
    { id: 'case-a', matchValue: '1', label: 'One' },
    { id: 'case-c', matchValue: '3', label: 'Three' },
  ];
  const updated = applyNodeDataPatch(nodes, edges, 'sw1', {
    switchCases: remainingCases,
  });

  assertEqual(
    updated.edges.some((e) => e.id === 'e_case_b'),
    false,
    'Deleted case edge e_case_b must be removed'
  );
  const validation = validateFlowchart(updated.nodes, updated.edges);
  const staleErrors = validation.errors.filter((e) =>
    e.id.startsWith('switch-stale-handle-')
  );
  assertEqual(staleErrors.length, 0, 'Validator must report zero stale handles');
  assertEqual(validation.valid, true, 'Graph remains valid after orphan edge removal');
});

runTest('2. Remaining Switch case edges stay connected (including after reordering)', () => {
  const { nodes, edges } = makeSwitchGraph();
  const reorderedWithoutB = [
    { id: 'case-c', matchValue: '3', label: 'Three' },
    { id: 'case-a', matchValue: '1', label: 'One' },
  ];
  const updated = applyNodeDataPatch(nodes, edges, 'sw1', {
    switchCases: reorderedWithoutB,
  });

  assert(
    updated.edges.some((e) => e.id === 'e_case_a' && e.sourceHandle === 'case-a'),
    'Remaining case-a edge stays connected'
  );
  assert(
    updated.edges.some((e) => e.id === 'e_case_c' && e.sourceHandle === 'case-c'),
    'Remaining case-c edge stays connected'
  );
});

runTest('3. Default Switch branch remains intact when cases are deleted or changed', () => {
  const { nodes, edges } = makeSwitchGraph();
  const updated = applyNodeDataPatch(nodes, edges, 'sw1', {
    switchCases: [{ id: 'case-renamed', matchValue: '9', label: 'Nine' }],
  });

  assert(
    updated.edges.some(
      (e) => e.id === 'e_def' && e.source === 'sw1' && e.sourceHandle === 'default'
    ),
    'Default branch edge e_def must remain intact'
  );
  assertEqual(
    updated.edges.some((e) => e.source === 'sw1' && e.sourceHandle === 'case-a'),
    false,
    'Obsolete case-a edge removed'
  );
});

runTest('4. Switch undo/redo restores both case data and edges', () => {
  const { nodes, edges } = makeSwitchGraph();
  let history = createInitialHistoryState();

  const swNode = nodes.find((n) => n.id === 'sw1')!;
  const afterRemoveCases = (swNode.data.switchCases ?? []).filter(
    (c) => c.id !== 'case-b'
  );
  history = applyPropertyEditWithHistory(history, nodes, edges, { discrete: true });
  const patched = applyNodeDataPatch(nodes, edges, 'sw1', {
    switchCases: afterRemoveCases,
  });

  assertEqual(
    patched.edges.some((e) => e.id === 'e_case_b'),
    false,
    'Edge e_case_b removed after deletion'
  );

  const undone = undoHistory(history, patched.nodes, patched.edges);
  assert(undone.snapshot !== null, 'Undo returns snapshot');
  const restoredSwitch = undone.snapshot.nodes.find((n) => n.id === 'sw1')!;
  assertEqual(restoredSwitch.data.switchCases?.length, 3, 'Undo restores all 3 cases');
  assert(
    undone.snapshot.edges.some((e) => e.id === 'e_case_b'),
    'Undo restores removed edge e_case_b'
  );

  const redone = redoHistory(
    undone.history,
    undone.snapshot.nodes,
    undone.snapshot.edges
  );
  assert(redone.snapshot !== null, 'Redo returns snapshot');
  const redoneSwitch = redone.snapshot.nodes.find((n) => n.id === 'sw1')!;
  assertEqual(redoneSwitch.data.switchCases?.length, 2, 'Redo removes case-b again');
  assertEqual(
    redone.snapshot.edges.some((e) => e.id === 'e_case_b'),
    false,
    'Redo removes edge e_case_b again'
  );
});

// ---------------------------------------------------------------------------
// H5 Regression Tests: Consecutive Execution Counter
// ---------------------------------------------------------------------------

runTest('5. Consecutive Run executions increment counters properly', () => {
  const hello = QUICK_TEMPLATES.find((t) => t.id === 'tpl-hello-world')!;
  let executions = 0;

  // First Run -> completes
  const r1 = startRunSession(hello.nodes, hello.edges);
  assertEqual(r1.shouldRecordExecution, true, 'First Run should record');
  if (r1.shouldRecordExecution) executions++;
  let session = r1.session;
  while (session.state.status === 'running') {
    session = autoStepSession(session, hello.nodes, hello.edges, 100);
  }
  assertEqual(session.state.status, 'completed', 'First run completed');
  assertEqual(executions, 1, 'Execution count after run 1');

  // Second consecutive Run on completed flowchart -> counts again
  const r2 = startRunSession(hello.nodes, hello.edges);
  assertEqual(r2.shouldRecordExecution, true, 'Consecutive Run should record');
  if (r2.shouldRecordExecution) executions++;
  session = r2.session;
  while (session.state.status === 'running') {
    session = autoStepSession(session, hello.nodes, hello.edges, 100);
  }
  assertEqual(session.state.status, 'completed', 'Second run completed');
  assertEqual(executions, 2, 'Execution count after consecutive run 2');

  // Invalid graph Run -> does not increment
  const bad = startRunSession([], []);
  assertEqual(bad.shouldRecordExecution, false, 'Invalid flowchart run must not count');
});

runTest('6. Run followed by Pause and Resume counts exactly once', () => {
  const hello = QUICK_TEMPLATES.find((t) => t.id === 'tpl-hello-world')!;
  let executions = 0;

  const r1 = startRunSession(hello.nodes, hello.edges);
  if (r1.shouldRecordExecution) executions++;
  let session = autoStepSession(r1.session, hello.nodes, hello.edges, 100);

  session = pauseSession(session);
  assertEqual(session.state.status, 'paused', 'Pause sets status to paused');
  assertEqual(executions, 1, 'Pause does not increment');

  session = resumeSession(session);
  assertEqual(session.state.status, 'running', 'Resume sets status to running');
  assertEqual(executions, 1, 'Resume does not increment');

  while (session.state.status === 'running') {
    session = autoStepSession(session, hello.nodes, hello.edges, 100);
  }
  assertEqual(session.state.status, 'completed', 'Resumed run completes');
  assertEqual(executions, 1, 'Total count remains 1');
});

runTest('7. Starting a new Step execution counts once', () => {
  const hello = QUICK_TEMPLATES.find((t) => t.id === 'tpl-hello-world')!;
  let executions = 0;

  const res = stepSession(
    createInitialExecutionSession(),
    hello.nodes,
    hello.edges,
    100
  );
  assertEqual(res.shouldRecordExecution, true, 'Initial step from idle counts');
  if (res.shouldRecordExecution) executions++;
  assertEqual(res.session.state.status, 'paused', 'Step mode keeps status paused');
  assertEqual(executions, 1, 'Count is 1 after starting step execution');
});

runTest('8. Multiple Step clicks in one run count only once', () => {
  const hello = QUICK_TEMPLATES.find((t) => t.id === 'tpl-hello-world')!;
  let executions = 0;
  let session = createInitialExecutionSession();

  for (let click = 0; click < 5; click++) {
    const res = stepSession(session, hello.nodes, hello.edges, 100);
    if (res.shouldRecordExecution) executions++;
    session = res.session;
  }

  assertEqual(session.state.status, 'completed', 'Stepped through to completion');
  assertEqual(executions, 1, 'Multiple Step clicks count as exactly 1 execution');
});

runTest('9. Reset does not increment execution counters', () => {
  const hello = QUICK_TEMPLATES.find((t) => t.id === 'tpl-hello-world')!;
  let executions = 0;

  const r1 = startRunSession(hello.nodes, hello.edges);
  if (r1.shouldRecordExecution) executions++;
  let session = resetSession();
  assertEqual(session.state.status, 'idle', 'Reset returns idle state');
  assertEqual(executions, 1, 'Reset does not increment');

  // Reset from idle also does nothing to counter
  session = resetSession();
  assertEqual(executions, 1, 'Repeated reset does not increment');

  // New run after reset counts once more
  const r2 = startRunSession(hello.nodes, hello.edges);
  if (r2.shouldRecordExecution) executions++;
  assertEqual(executions, 2, 'New execution after reset increments');
});

// ---------------------------------------------------------------------------
// M1 Regression Tests: Preserve Step-by-Step Input Mode
// ---------------------------------------------------------------------------

runTest('10. Input submission during Step mode preserves paused mode', () => {
  const { nodes, edges } = makeInputGraph();
  let session = createInitialExecutionSession();

  // Step 1: Start -> Input
  session = stepSession(session, nodes, edges, 100).session;
  assertEqual(session.mode, 'step', 'Mode is step');
  // Step 2: Input enters waiting_input
  session = stepSession(session, nodes, edges, 100).session;
  assertEqual(session.state.status, 'waiting_input', 'Entered waiting_input');

  // Submit input
  session = submitSessionInput(session, '15', nodes, edges);
  assertEqual(
    session.state.status,
    'paused',
    'Submitting input during Step mode must remain paused (not auto-running)'
  );
  assertEqual(session.mode, 'step', 'Execution mode remains step');
  assertEqual(session.state.variables.val, 15, 'Input variable stored');

  // User must still be able to step manually through Process -> Output -> End
  session = stepSession(session, nodes, edges, 100).session;
  assertEqual(session.state.variables.res, 30, 'Process executed on next manual Step');
  assertEqual(session.state.status, 'paused', 'Still paused before Output');

  session = stepSession(session, nodes, edges, 100).session;
  session = stepSession(session, nodes, edges, 100).session;
  assertEqual(session.state.status, 'completed', 'Completed via manual Steps');
  assertEqual(
    session.state.output.find((o) => o.kind === 'output')?.text,
    'Result=30',
    'Expected output produced'
  );
});

runTest('11. Input submission during Run mode continues automatically', () => {
  const { nodes, edges } = makeInputGraph();
  let session = startRunSession(nodes, edges).session;
  assertEqual(session.mode, 'run', 'Mode is run');

  // Auto-step until waiting_input
  let guard = 0;
  while (session.state.status === 'running' && guard < 20) {
    guard++;
    session = autoStepSession(session, nodes, edges, 100);
  }
  assertEqual(session.state.status, 'waiting_input', 'Run paused for input');

  // Submit input
  session = submitSessionInput(session, '21', nodes, edges);
  assertEqual(
    session.state.status,
    'running',
    'Submitting input during Run mode must resume running automatically'
  );

  guard = 0;
  while (session.state.status === 'running' && guard < 20) {
    guard++;
    session = autoStepSession(session, nodes, edges, 100);
  }
  assertEqual(session.state.status, 'completed', 'Run completed automatically');
  assertEqual(
    session.state.output.find((o) => o.kind === 'output')?.text,
    'Result=42',
    'Expected output produced'
  );
});

// ---------------------------------------------------------------------------
// M2 Regression Tests: Property Edit Undo / Redo
// ---------------------------------------------------------------------------

runTest('12. Undo restores Process expression (with grouped typing & intact layout)', () => {
  const { nodes, edges } = makeInputGraph();
  const origPos = { ...nodes.find((n) => n.id === 'p1')!.position };
  let history = createInitialHistoryState();
  let curNodes = nodes;
  let curEdges = edges;

  // Simulate consecutive typing keystrokes within 800ms
  const edits = ['val * 2 ', 'val * 2 +', 'val * 2 + 5'];
  edits.forEach((expr, i) => {
    history = applyPropertyEditWithHistory(history, curNodes, curEdges, {
      transactionKey: 'node:p1:expression',
      now: 1000 + i * 120,
    });
    const res = applyNodeDataPatch(curNodes, curEdges, 'p1', { expression: expr });
    curNodes = res.nodes;
    curEdges = res.edges;
  });

  assertEqual(history.past.length, 1, 'Consecutive typing grouped into 1 transaction');
  assertEqual(
    curNodes.find((n) => n.id === 'p1')?.data.expression,
    'val * 2 + 5',
    'Updated expression applied'
  );

  const undone = undoHistory(history, curNodes, curEdges);
  assert(undone.snapshot !== null, 'Undo succeeds');
  const restoredNode = undone.snapshot.nodes.find((n) => n.id === 'p1')!;
  assertEqual(restoredNode.data.expression, 'val * 2', 'Undo restores previous expression');
  assertEqual(restoredNode.position.x, origPos.x, 'Node X position intact');
  assertEqual(restoredNode.position.y, origPos.y, 'Node Y position intact');
  assertEqual(undone.snapshot.edges.length, edges.length, 'Edges intact');
});

runTest('13. Redo restores Process expression', () => {
  const { nodes, edges } = makeInputGraph();
  let history = createInitialHistoryState();
  let curNodes = nodes;
  let curEdges = edges;

  history = applyPropertyEditWithHistory(history, curNodes, curEdges, {
    transactionKey: 'node:p1:expression',
    now: 2000,
  });
  const res = applyNodeDataPatch(curNodes, curEdges, 'p1', {
    expression: 'val * 10',
  });
  curNodes = res.nodes;
  curEdges = res.edges;

  const undone = undoHistory(history, curNodes, curEdges);
  assert(undone.snapshot !== null, 'Undo succeeds');
  const redone = redoHistory(
    undone.history,
    undone.snapshot.nodes,
    undone.snapshot.edges
  );
  assert(redone.snapshot !== null, 'Redo succeeds');
  assertEqual(
    redone.snapshot.nodes.find((n) => n.id === 'p1')?.data.expression,
    'val * 10',
    'Redo restores updated expression'
  );
});

runTest('14. Undo/Redo restores If conditions (structured & expression modes)', () => {
  const nodes: FlowchartNode[] = [
    {
      id: 'if1',
      type: 'flowchartNode',
      position: { x: 150, y: 150 },
      data: {
        blockType: 'ifElse',
        label: 'Check Score',
        conditionMode: 'structured',
        conditionVariable: 'score',
        conditionOperator: '>=',
        conditionValue: '60',
      },
    },
  ];
  const edges: FlowchartEdge[] = [];
  let history = createInitialHistoryState();
  let curNodes = nodes;

  // Step 1: change operator (discrete)
  history = applyPropertyEditWithHistory(history, curNodes, edges, { discrete: true });
  curNodes = applyNodeDataPatch(curNodes, edges, 'if1', {
    conditionOperator: '>',
  }).nodes;

  // Step 2: change conditionValue (typing)
  history = applyPropertyEditWithHistory(history, curNodes, edges, {
    transactionKey: 'node:if1:conditionValue',
    now: 3000,
  });
  curNodes = applyNodeDataPatch(curNodes, edges, 'if1', {
    conditionValue: '80',
  }).nodes;

  // Step 3: switch to expression mode (discrete) + type expression
  history = clearActiveEditTransaction(history);
  history = applyPropertyEditWithHistory(history, curNodes, edges, { discrete: true });
  curNodes = applyNodeDataPatch(curNodes, edges, 'if1', {
    conditionMode: 'expression',
    conditionExpression: 'score > 80 && passed == true',
  }).nodes;

  // Undo step 3 -> back to structured > 80
  const u1 = undoHistory(history, curNodes, edges);
  assert(u1.snapshot !== null, 'Undo 1 succeeds');
  assertEqual(u1.snapshot.nodes[0].data.conditionMode, 'structured', 'Mode restored');
  assertEqual(u1.snapshot.nodes[0].data.conditionValue, '80', 'Value 80 restored');

  // Undo step 2 -> back to > 60
  const u2 = undoHistory(u1.history, u1.snapshot.nodes, edges);
  assert(u2.snapshot !== null, 'Undo 2 succeeds');
  assertEqual(u2.snapshot.nodes[0].data.conditionValue, '60', 'Value 60 restored');

  // Undo step 1 -> back to >= 60
  const u3 = undoHistory(u2.history, u2.snapshot.nodes, edges);
  assert(u3.snapshot !== null, 'Undo 3 succeeds');
  assertEqual(u3.snapshot.nodes[0].data.conditionOperator, '>=', 'Operator >= restored');

  // Redo step 1 -> >
  const r1 = redoHistory(u3.history, u3.snapshot.nodes, edges);
  assertEqual(r1.snapshot?.nodes[0].data.conditionOperator, '>', 'Redo restores >');
});

runTest('15. Undo/Redo restores loop properties', () => {
  const { nodes, edges } = makeForLoopGraph({
    init: '1',
    op: '<=',
    target: '10',
    step: '1',
  });
  let history = createInitialHistoryState();
  let curNodes = nodes;

  history = applyPropertyEditWithHistory(history, curNodes, edges, {
    transactionKey: 'node:fl1:loopTargetValue',
    now: 1000,
  });
  curNodes = applyNodeDataPatch(curNodes, edges, 'fl1', {
    loopTargetValue: '20',
  }).nodes;

  history = applyPropertyEditWithHistory(history, curNodes, edges, {
    transactionKey: 'node:fl1:loopStep',
    now: 1100,
  });
  curNodes = applyNodeDataPatch(curNodes, edges, 'fl1', {
    loopStep: '2',
  }).nodes;

  const u1 = undoHistory(history, curNodes, edges);
  assertEqual(u1.snapshot?.nodes.find((n) => n.id === 'fl1')?.data.loopStep, '1', 'Undo restores loopStep');
  const u2 = undoHistory(u1.history, u1.snapshot!.nodes, u1.snapshot!.edges);
  assertEqual(u2.snapshot?.nodes.find((n) => n.id === 'fl1')?.data.loopTargetValue, '10', 'Undo restores loopTargetValue');

  const r1 = redoHistory(u2.history, u2.snapshot!.nodes, u2.snapshot!.edges);
  assertEqual(r1.snapshot?.nodes.find((n) => n.id === 'fl1')?.data.loopTargetValue, '20', 'Redo restores loopTargetValue');
});

runTest('16. Undo/Redo restores Switch cases (edits & additions)', () => {
  const { nodes, edges } = makeSwitchGraph();
  let history = createInitialHistoryState();
  let curNodes = nodes;
  let curEdges = edges;

  const sw = curNodes.find((n) => n.id === 'sw1')!;
  const modifiedCases = (sw.data.switchCases ?? []).map((c) =>
    c.id === 'case-a' ? { ...c, matchValue: '100', label: 'Hundred' } : c
  );
  history = applyPropertyEditWithHistory(history, curNodes, curEdges, {
    transactionKey: 'node:sw1:switchCase:case-a:matchValue',
    now: 5000,
  });
  const p1 = applyNodeDataPatch(curNodes, curEdges, 'sw1', {
    switchCases: modifiedCases,
  });
  curNodes = p1.nodes;
  curEdges = p1.edges;

  const undone = undoHistory(history, curNodes, curEdges);
  const restoredCase = undone.snapshot?.nodes
    .find((n) => n.id === 'sw1')
    ?.data.switchCases?.find((c) => c.id === 'case-a');
  assertEqual(restoredCase?.matchValue, '1', 'Undo restores Switch case matchValue');

  const redone = redoHistory(
    undone.history,
    undone.snapshot!.nodes,
    undone.snapshot!.edges
  );
  const redoneCase = redone.snapshot?.nodes
    .find((n) => n.id === 'sw1')
    ?.data.switchCases?.find((c) => c.id === 'case-a');
  assertEqual(redoneCase?.matchValue, '100', 'Redo restores Switch case matchValue');
});

runTest('17. Undo/Redo restores edge labels cleanly', () => {
  const { nodes, edges } = makeSwitchGraph();
  let history = createInitialHistoryState();
  let curEdges = edges;

  // Coalesced typing on edge label
  for (const [idx, lbl] of ['Y', 'Ye', 'Yes Branch'].entries()) {
    history = applyPropertyEditWithHistory(history, nodes, curEdges, {
      transactionKey: 'edge:e_case_a:label',
      now: 1000 + idx * 100,
    });
    curEdges = applyEdgeLabelPatch(curEdges, 'e_case_a', lbl).edges;
  }

  assertEqual(history.past.length, 1, 'Edge label typing grouped into 1 transaction');
  assertEqual(
    curEdges.find((e) => e.id === 'e_case_a')?.label,
    'Yes Branch',
    'Updated edge label applied'
  );

  const undone = undoHistory(history, nodes, curEdges);
  const restoredEdge = undone.snapshot?.edges.find((e) => e.id === 'e_case_a');
  assertEqual(restoredEdge?.label, 'One', 'Undo restores original edge label');
  assertEqual(restoredEdge?.source, 'sw1', 'Edge source preserved');
  assertEqual(restoredEdge?.target, 'outA', 'Edge target preserved');

  const redone = redoHistory(
    undone.history,
    undone.snapshot!.nodes,
    undone.snapshot!.edges
  );
  assertEqual(
    redone.snapshot?.edges.find((e) => e.id === 'e_case_a')?.label,
    'Yes Branch',
    'Redo restores updated edge label'
  );

  // Also ensure recordGraphSnapshot clears active typing transaction
  const afterSnap = recordGraphSnapshot(redone.history, nodes, redone.snapshot!.edges);
  assertEqual(afterSnap.activeTxKey, null, 'Discrete snapshot clears active tx key');
});

// ---------------------------------------------------------------------------
// M3 Regression Tests: For Loop Numeric Validation
// ---------------------------------------------------------------------------

function runGraphToEnd(
  nodes: FlowchartNode[],
  edges: FlowchartEdge[]
): { status: string; outputs: string[]; error: string | null } {
  let state = initializeExecution(nodes, edges);
  if (state.status === 'error') {
    return { status: state.status, outputs: [], error: state.error };
  }
  let guard = 0;
  while (state.status === 'paused' && guard < 200) {
    guard++;
    state = stepExecution(state, nodes, edges, 100);
  }
  return {
    status: state.status,
    outputs: state.output.filter((o) => o.kind === 'output').map((o) => o.text),
    error: state.error,
  };
}

runTest('18. For Loop rejects string initial values without silent coercion', () => {
  // Literal string initial value caught by validator AND runtime
  const strGraph = makeForLoopGraph({
    init: '"abc"',
    op: '<=',
    target: '5',
    step: '1',
  });
  const valBad = validateFlowchart(strGraph.nodes, strGraph.edges);
  assertEqual(valBad.valid, false, 'Validator rejects literal string initial value');

  // Numeric string '"1"' must NOT be silently coerced to 1
  const numericStrGraph = makeForLoopGraph({
    init: '"1"',
    op: '<=',
    target: '5',
    step: '1',
  });
  const valNumStr = validateFlowchart(numericStrGraph.nodes, numericStrGraph.edges);
  assertEqual(valNumStr.valid, false, 'Validator rejects string literal "1" without coercion');

  // Dynamic variable holding string initial value caught at runtime before iteration
  const dynStrGraph = makeForLoopGraph({
    init: 'startStr',
    op: '<=',
    target: '5',
    step: '1',
    setupVar: { name: 'startStr', expr: '"5"' },
  });
  const valDyn = validateFlowchart(dynStrGraph.nodes, dynStrGraph.edges);
  assertEqual(valDyn.valid, true, 'Static syntax is valid for variable-backed init');
  const res = runGraphToEnd(dynStrGraph.nodes, dynStrGraph.edges);
  assertEqual(res.status, 'error', 'Runtime rejects string variable initial value');
  assert(
    /initial value must be a valid number/i.test(res.error ?? ''),
    `Clear error expected, got "${res.error}"`
  );
  assertEqual(res.outputs.length, 0, 'Loop body must not run when initial value is invalid');
});

runTest('19. For Loop rejects zero step safely', () => {
  const zeroLiteralGraph = makeForLoopGraph({
    init: '1',
    op: '<=',
    target: '5',
    step: '0',
  });
  const valZero = validateFlowchart(zeroLiteralGraph.nodes, zeroLiteralGraph.edges);
  assertEqual(valZero.valid, false, 'Validator rejects 0 step');
  assert(
    valZero.errors.some((e) => /cannot be 0/i.test(e.message)),
    'Validator provides clear zero-step error message'
  );

  // Runtime check with variable holding 0 step (even before iteration 1!)
  const dynZeroGraph = makeForLoopGraph({
    init: '1',
    op: '<=',
    target: '5',
    step: 'stepVar',
    setupVar: { name: 'stepVar', expr: '0' },
  });
  const res = runGraphToEnd(dynZeroGraph.nodes, dynZeroGraph.edges);
  assertEqual(res.status, 'error', 'Runtime rejects dynamic 0 step');
  assert(/step cannot be 0/i.test(res.error ?? ''), `Got error: ${res.error}`);
  assertEqual(res.outputs.length, 0, 'Zero step halts before any loop body execution');
});

runTest('20. Positive and negative numeric loops work correctly', () => {
  const posGraph = makeForLoopGraph({
    init: '1',
    op: '<=',
    target: '5',
    step: '2',
  });
  const posRes = runGraphToEnd(posGraph.nodes, posGraph.edges);
  assertEqual(posRes.status, 'completed', 'Positive step loop completes');
  assertEqual(posRes.outputs.join(','), '1,3,5', 'Positive step outputs 1,3,5');

  const negGraph = makeForLoopGraph({
    init: '5',
    op: '>=',
    target: '1',
    step: '-2',
  });
  const negRes = runGraphToEnd(negGraph.nodes, negGraph.edges);
  assertEqual(negRes.status, 'completed', 'Negative step loop completes');
  assertEqual(negRes.outputs.join(','), '5,3,1', 'Negative step outputs 5,3,1');

  const negBoundsGraph = makeForLoopGraph({
    init: '-1',
    op: '>=',
    target: '-3',
    step: '-1',
  });
  const negBoundsRes = runGraphToEnd(negBoundsGraph.nodes, negBoundsGraph.edges);
  assertEqual(negBoundsRes.status, 'completed', 'Negative bounds loop completes');
  assertEqual(negBoundsRes.outputs.join(','), '-1,-2,-3', 'Negative bounds outputs -1,-2,-3');
});

// Print summary
const passedCount = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed);

for (const r of results) {
  if (r.passed) {
    console.log(`PASS  ${r.name}`);
  } else {
    console.error(`FAIL  ${r.name}: ${r.error}`);
  }
}

console.log(`\nSummary: ${passedCount}/${results.length} passed, ${failed.length} failed.`);
if (failed.length > 0) {
  throw new Error(`${failed.length} Phase 02 regression test(s) failed.`);
}
