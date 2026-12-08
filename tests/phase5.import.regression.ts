import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ImportPreviewModal,
  buildDiagnosticsExportPayload,
} from '../src/components/ImportPreviewModal';
import { createDefaultNodeData } from '../src/data/blockCatalog';
import {
  initializeExecution,
  stepExecution,
  submitPendingInput,
} from '../src/engine/executionEngine';
import { validateFlowchart } from '../src/engine/validator';
import type { BlockType, FlowchartProject } from '../src/types/flowchart';
import {
  analyzeImportedProjectJson,
  createOversizedImportReport,
  parseImportedProjectJson,
  serializeProjectAsJson,
} from '../src/utils/exportUtils';
import {
  CURRENT_CANONICAL_SCHEMA,
} from '../src/utils/import/adapters';
import { MAX_IMPORT_FILE_BYTES } from '../src/utils/import/sanitizer';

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

function runProjectWithInputs(
  project: FlowchartProject,
  inputs: string[] = []
): { status: string; outputs: string[]; error: string | null } {
  let state = initializeExecution(project.nodes, project.edges);
  let inputIdx = 0;
  let guard = 0;

  while (state.status !== 'completed' && state.status !== 'error' && guard < 400) {
    guard++;
    if (state.status === 'waiting_input') {
      assert(
        inputIdx < inputs.length,
        `Unexpected waiting_input with no remaining test input at step ${guard}`
      );
      state = submitPendingInput(
        state,
        inputs[inputIdx++],
        project.nodes,
        project.edges,
        'running'
      );
    } else {
      state = stepExecution(state, project.nodes, project.edges, 100);
    }
  }

  return {
    status: state.status,
    outputs: state.output.filter((o) => o.kind === 'output').map((o) => o.text),
    error: state.error,
  };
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

runTest('A. Native canonical v1 JSON supports all 14 block types', () => {
  const allTypes: BlockType[] = [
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

  const payload = {
    schema: CURRENT_CANONICAL_SCHEMA,
    project: {
      name: 'All 14 Canonical Blocks',
      description: 'Canonical schema coverage',
      nodes: allTypes.map((bt, idx) => ({
        id: `n_${idx}`,
        type: 'flowchartNode',
        position: { x: 100, y: idx * 120 },
        data: createDefaultNodeData(bt),
      })),
      edges: [
        {
          id: 'e1',
          source: 'n_0',
          target: 'n_1',
          sourceHandle: 'out',
          targetHandle: 'in',
          type: 'smoothstep',
        },
      ],
    },
  };

  const report = analyzeImportedProjectJson(JSON.stringify(payload));
  assert(report.ok, `Expected canonical import to succeed: ${report.errors[0]?.message ?? ''}`);
  assertEqual(report.format.adapterId, 'logic-builder-canonical-v1', 'Exact canonical adapter');
  assertEqual(report.format.schemaVersion, CURRENT_CANONICAL_SCHEMA, 'Canonical schema version');
  assertEqual(report.nodeCount, 14, 'All 14 nodes imported');
  assertEqual(report.conversions.length, 0, 'Canonical project needs zero conversions');
});

runTest(
  'B. Exact Even or Odd JSON (condition block num % 2 === 0) imports cleanly and executes Even(10)/Odd(7)',
  () => {
    const evenOddJson = JSON.stringify({
      name: 'Even or Odd Checker',
      nodes: [
        {
          id: 'n1',
          position: { x: 250, y: 40 },
          data: { blockType: 'start', label: 'Start' },
        },
        {
          id: 'n2',
          position: { x: 250, y: 150 },
          data: {
            blockType: 'input',
            label: 'Read Number',
            variableName: 'num',
            promptMessage: 'Enter a number',
            inputType: 'number',
          },
        },
        {
          id: 'n3',
          position: { x: 250, y: 270 },
          width: 240,
          height: 112,
          data: {
            blockType: 'condition',
            label: 'Is Even?',
            condition: 'num % 2 === 0',
          },
        },
        {
          id: 'n4',
          position: { x: 90, y: 420 },
          data: {
            blockType: 'output',
            label: 'Print Even',
            outputExpression: '"Even"',
          },
        },
        {
          id: 'n5',
          position: { x: 410, y: 420 },
          data: {
            blockType: 'output',
            label: 'Print Odd',
            outputExpression: '"Odd"',
          },
        },
        {
          id: 'n6',
          position: { x: 250, y: 560 },
          data: { blockType: 'end', label: 'End' },
        },
      ],
      edges: [
        { id: 'e1', source: 'n1', target: 'n2' },
        { id: 'e2', source: 'n2', target: 'n3' },
        { id: 'e3', source: 'n3', target: 'n4', sourceHandle: 'TRUE', label: 'TRUE' },
        { id: 'e4', source: 'n3', target: 'n5', sourceHandle: 'FALSE', label: 'FALSE' },
        { id: 'e5', source: 'n4', target: 'n6' },
        { id: 'e6', source: 'n5', target: 'n6' },
      ],
    });

    const report = analyzeImportedProjectJson(evenOddJson);
    assert(report.ok && report.project, 'Even/Odd import must succeed');
    const condNode = report.project.nodes.find((n) => n.id === 'n3');
    assert(condNode, 'Condition node n3 preserved');
    assertEqual(condNode.data.blockType, 'ifElse', 'condition with TRUE/FALSE mapped to ifElse');
    assertEqual(condNode.data.conditionExpression, 'num % 2 === 0', 'Condition expression preserved');
    assertEqual(condNode.position.x, 250, 'x preserved');
    assertEqual(condNode.position.y, 270, 'y preserved');
    assertEqual(condNode.width, 240, 'width preserved');
    assertEqual(condNode.height, 112, 'height preserved');
    assertEqual(condNode.data.label, 'Is Even?', 'label preserved');

    const validation = validateFlowchart(report.project.nodes, report.project.edges);
    assert(validation.valid, `Even/Odd must validate: ${validation.errors.map((e) => e.message).join('; ')}`);

    const evenRun = runProjectWithInputs(report.project, ['10']);
    assertEqual(evenRun.status, 'completed', 'Even run completes');
    assertEqual(evenRun.outputs.join(','), 'Even', '10 outputs Even');

    const oddRun = runProjectWithInputs(report.project, ['7']);
    assertEqual(oddRun.status, 'completed', 'Odd run completes');
    assertEqual(oddRun.outputs.join(','), 'Odd', '7 outputs Odd');
  }
);

runTest(
  'C-D. Conditional aliases (conditional/decision/if_else), YES/NO/THEN/ELSE, and structured objects preserve exact branches',
  () => {
    const singleEdgeDecisionJson = JSON.stringify({
      name: 'Single Edge Decision',
      nodes: [
        { id: 's', position: { x: 0, y: 0 }, data: { blockType: 'begin', label: 'Begin' } },
        { id: 'v', position: { x: 0, y: 100 }, data: { blockType: 'declare', variableName: 'x', initialValue: 5 } },
        {
          id: 'c',
          position: { x: 0, y: 200 },
          data: {
            blockType: 'decision',
            label: 'Positive?',
            condition: { variable: 'x', operator: '>', value: 0 },
          },
        },
        { id: 'o', position: { x: 0, y: 320 }, data: { blockType: 'print', expression: '"Yes"' } },
        { id: 'e', position: { x: 0, y: 440 }, data: { blockType: 'stop', label: 'Stop' } },
      ],
      edges: [
        { id: 'e1', from: 's', to: 'v' },
        { id: 'e2', from: 'v', to: 'c' },
        { id: 'e3', from: 'c', to: 'o', sourceHandle: 'YES', label: 'THEN' },
        { id: 'e4', from: 'o', to: 'e' },
      ],
    });

    const p1 = parseImportedProjectJson(singleEdgeDecisionJson);
    const cNode = p1.nodes.find((n) => n.id === 'c')!;
    assertEqual(cNode.data.blockType, 'if', 'Single-branch decision maps to if (not ifElse)');

    // Complete IF block with YES -> Print and NO -> End executes matching branch only
    const completeIfJson = JSON.stringify({
      name: 'Complete Conditional',
      nodes: [
        { id: 's', position: { x: 0, y: 0 }, data: { blockType: 'begin', label: 'Begin' } },
        { id: 'i', position: { x: 0, y: 100 }, data: { blockType: 'read', variableName: 'x', inputType: 'number' } },
        {
          id: 'c',
          position: { x: 0, y: 200 },
          data: {
            blockType: 'if',
            label: 'Positive?',
            condition: { variable: 'x', operator: '>', value: 0 },
          },
        },
        { id: 'o', position: { x: -100, y: 320 }, data: { blockType: 'print', expression: '"Yes"' } },
        { id: 'e', position: { x: 0, y: 440 }, data: { blockType: 'stop', label: 'Stop' } },
      ],
      edges: [
        { id: 'e1', from: 's', to: 'i' },
        { id: 'e2', from: 'i', to: 'c' },
        { id: 'e3', from: 'c', to: 'o', sourceHandle: 'YES', label: 'THEN' },
        { id: 'e4', from: 'o', to: 'e' },
        { id: 'e5', from: 'c', to: 'e', sourceHandle: 'NO', label: 'FALSE' },
      ],
    });

    const pComplete = parseImportedProjectJson(completeIfJson);
    assertEqual(runProjectWithInputs(pComplete, ['5']).outputs.join(','), 'Yes', 'YES/THEN branch executes when true');
    assertEqual(runProjectWithInputs(pComplete, ['-2']).outputs.join(','), '', 'NO branch skips TRUE block when false');

    // Also test if-else alias with === operator
    const ifElseJson = JSON.stringify({
      name: 'Strict Equal Else',
      nodes: [
        { id: 's', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
        { id: 'v', position: { x: 0, y: 100 }, data: { blockType: 'variable', label: 'V', variableName: 'code', initialValue: '2' } },
        {
          id: 'c',
          position: { x: 0, y: 200 },
          data: {
            blockType: 'if-else',
            label: 'Match 1',
            left: 'code',
            op: '===',
            right: 1,
          },
        },
        { id: 't', position: { x: -100, y: 320 }, data: { blockType: 'output', label: 'T', outputExpression: '"One"' } },
        { id: 'f', position: { x: 100, y: 320 }, data: { blockType: 'output', label: 'F', outputExpression: '"Other"' } },
        { id: 'e', position: { x: 0, y: 440 }, data: { blockType: 'end', label: 'End' } },
      ],
      edges: [
        { id: 'e1', sourceId: 's', targetId: 'v' },
        { id: 'e2', sourceId: 'v', targetId: 'c' },
        { id: 'e3', sourceId: 'c', targetId: 't', label: 'YES' },
        { id: 'e4', sourceId: 'c', targetId: 'f', label: 'ELSE' },
        { id: 'e5', sourceId: 't', targetId: 'e' },
        { id: 'e6', sourceId: 'f', targetId: 'e' },
      ],
    });
    const p2 = parseImportedProjectJson(ifElseJson);
    assertEqual(p2.nodes.find((n) => n.id === 'c')?.data.blockType, 'ifElse', 'if-else maps to ifElse');
    assertEqual(p2.nodes.find((n) => n.id === 'c')?.data.conditionOperator, '==', '=== maps to ==');
    const run2 = runProjectWithInputs(p2);
    assertEqual(run2.outputs.join(','), 'Other', 'ELSE branch executes when false');
  }
);

runTest('E. Switch / switch_case legacy block maps cases/default and executes matching & default branches', () => {
  const switchJson = JSON.stringify({
    name: 'Legacy Switch',
    nodes: [
      { id: 's', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
      { id: 'i', position: { x: 0, y: 100 }, data: { blockType: 'read', variable: 'choice', inputType: 'number' } },
      {
        id: 'sw',
        position: { x: 0, y: 220 },
        data: {
          blockType: 'switch_case',
          label: 'Menu',
          variable: 'choice',
          cases: [
            { id: 'case_0', value: 1, label: 'One' },
            { value: 2, label: 'Two' },
          ],
        },
      },
      { id: 'o1', position: { x: -120, y: 360 }, data: { blockType: 'print', text: '"First"' } },
      { id: 'o2', position: { x: 0, y: 360 }, data: { blockType: 'print', text: '"Second"' } },
      { id: 'od', position: { x: 120, y: 360 }, data: { blockType: 'print', text: '"Default"' } },
      { id: 'e', position: { x: 0, y: 500 }, data: { blockType: 'end', label: 'End' } },
    ],
    edges: [
      { source: 's', target: 'i' },
      { source: 'i', target: 'sw' },
      { source: 'sw', target: 'o1', sourceHandle: 'case_0' },
      { source: 'sw', target: 'o2', label: '2' },
      { source: 'sw', target: 'od', sourceHandle: 'otherwise' },
      { source: 'o1', target: 'e' },
      { source: 'o2', target: 'e' },
      { source: 'od', target: 'e' },
    ],
  });

  const proj = parseImportedProjectJson(switchJson);
  assertEqual(proj.nodes.find((n) => n.id === 'sw')?.data.blockType, 'switch', 'switch_case -> switch');
  assertEqual(runProjectWithInputs(proj, ['1']).outputs.join(','), 'First', 'Case 1 matches');
  assertEqual(runProjectWithInputs(proj, ['2']).outputs.join(','), 'Second', 'Case 2 matches via label');
  assertEqual(runProjectWithInputs(proj, ['99']).outputs.join(','), 'Default', 'Default branch matches');
});

runTest('F. Legacy "for" loop (positive and negative step) imports and executes exact iterations', () => {
  const forUpJson = JSON.stringify({
    name: 'For Up',
    nodes: [
      { id: 's', x: 0, y: 0, data: { type: 'start', label: 'Start' } },
      {
        id: 'fl',
        x: 0,
        y: 120,
        data: { type: 'for', label: '1 to 3', loopVar: 'k', start: 1, end: 3, step: 1 },
      },
      { id: 'out', x: -120, y: 240, data: { type: 'output', outputExpression: 'k' } },
      { id: 'end', x: 120, y: 240, data: { type: 'end', label: 'End' } },
    ],
    edges: [
      { source: 's', target: 'fl' },
      { source: 'fl', target: 'out', sourceHandle: 'loop' },
      { source: 'out', target: 'fl' },
      { source: 'fl', target: 'end', sourceHandle: 'done' },
    ],
  });

  const projUp = parseImportedProjectJson(forUpJson);
  assertEqual(projUp.nodes.find((n) => n.id === 'fl')?.data.blockType, 'forLoop', 'for -> forLoop');
  assertEqual(runProjectWithInputs(projUp).outputs.join(','), '1,2,3', 'For loop prints 1,2,3');

  const forDownJson = JSON.stringify({
    name: 'For Down',
    nodes: [
      { id: 's', x: 0, y: 0, data: { type: 'start', label: 'Start' } },
      {
        id: 'fl',
        x: 0,
        y: 120,
        data: { type: 'for', label: 'Countdown', loopVar: 'k', start: 3, end: 1, step: -1 },
      },
      { id: 'out', x: -120, y: 240, data: { type: 'output', outputExpression: 'k' } },
      { id: 'end', x: 120, y: 240, data: { type: 'end', label: 'End' } },
    ],
    edges: [
      { source: 's', target: 'fl' },
      { source: 'fl', target: 'out', sourceHandle: 'body' },
      { source: 'out', target: 'fl' },
      { source: 'fl', target: 'end', sourceHandle: 'exit' },
    ],
  });

  const projDown = parseImportedProjectJson(forDownJson);
  assertEqual(runProjectWithInputs(projDown).outputs.join(','), '3,2,1', 'Negative step for loop prints 3,2,1');
});

runTest('G. Legacy "while" loop imports and executes exact iterations', () => {
  const whileJson = JSON.stringify({
    name: 'Legacy While',
    nodes: [
      { id: 's', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
      { id: 'v', position: { x: 0, y: 100 }, data: { blockType: 'variable', variableName: 'n', initialValue: 0 } },
      { id: 'w', position: { x: 0, y: 200 }, data: { blockType: 'while', label: 'n < 3', whileCondition: 'n < 3' } },
      { id: 'o', position: { x: -120, y: 320 }, data: { blockType: 'output', outputExpression: 'n' } },
      { id: 'p', position: { x: -120, y: 420 }, data: { blockType: 'assignment', target: 'n', expression: 'n + 1' } },
      { id: 'e', position: { x: 120, y: 320 }, data: { blockType: 'end', label: 'End' } },
    ],
    edges: [
      { source: 's', target: 'v' },
      { source: 'v', target: 'w' },
      { source: 'w', target: 'o', sourceHandle: 'body' },
      { source: 'o', target: 'p' },
      { source: 'p', target: 'w' },
      { source: 'w', target: 'e', sourceHandle: 'exit' },
    ],
  });

  const proj = parseImportedProjectJson(whileJson);
  assertEqual(proj.nodes.find((n) => n.id === 'w')?.data.blockType, 'whileLoop', 'while -> whileLoop');
  assertEqual(runProjectWithInputs(proj).outputs.join(','), '0,1,2', 'While loop prints 0,1,2');
});

runTest('H. Legacy "do-while" loop imports and runs body at least once when condition starts false', () => {
  const doWhileJson = JSON.stringify({
    name: 'Legacy DoWhile',
    nodes: [
      { id: 's', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
      { id: 'v', position: { x: 0, y: 100 }, data: { blockType: 'variable', variableName: 'n', initialValue: 5 } },
      { id: 'dw', position: { x: 0, y: 200 }, data: { blockType: 'do-while', label: 'n < 3', condition: 'n < 3' } },
      { id: 'o', position: { x: -120, y: 320 }, data: { blockType: 'output', outputExpression: 'n' } },
      { id: 'e', position: { x: 120, y: 320 }, data: { blockType: 'end', label: 'End' } },
    ],
    edges: [
      { source: 's', target: 'v' },
      { source: 'v', target: 'dw' },
      { source: 'dw', target: 'o', sourceHandle: 'body' },
      { source: 'o', target: 'dw' },
      { source: 'dw', target: 'e', sourceHandle: 'exit' },
    ],
  });

  const proj = parseImportedProjectJson(doWhileJson);
  assertEqual(proj.nodes.find((n) => n.id === 'dw')?.data.blockType, 'doWhileLoop', 'do-while -> doWhileLoop');
  assertEqual(runProjectWithInputs(proj).outputs.join(','), '5', 'doWhile executes body once before false check');
});

runTest('I. Legacy "function" block with array params/args maps to customFunction and executes', () => {
  const fnJson = JSON.stringify({
    name: 'Legacy Custom Function',
    nodes: [
      { id: 's', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
      {
        id: 'fn',
        position: { x: 0, y: 120 },
        data: {
          blockType: 'function',
          label: 'Square',
          functionName: 'square',
          params: ['x'],
          args: [6],
          bodyExpr: 'x * x',
          returnVar: 'ans',
        },
      },
      { id: 'o', position: { x: 0, y: 240 }, data: { blockType: 'output', outputExpression: 'ans' } },
      { id: 'e', position: { x: 0, y: 360 }, data: { blockType: 'end', label: 'End' } },
    ],
    edges: [
      { source: 's', target: 'fn' },
      { source: 'fn', target: 'o' },
      { source: 'o', target: 'e' },
    ],
  });

  const proj = parseImportedProjectJson(fnJson);
  const fnNode = proj.nodes.find((n) => n.id === 'fn')!;
  assertEqual(fnNode.data.blockType, 'customFunction', 'function -> customFunction');
  assertEqual(fnNode.data.functionParams, 'x', 'Array params normalized');
  assertEqual(fnNode.data.functionArgs, '6', 'Array args normalized');
  assertEqual(runProjectWithInputs(proj).outputs.join(','), '36', 'Custom function computes 6*6=36');
});

runTest('J. Legacy envelopes (flowchart/diagram) and React Flow toObject() / elements[] formats import cleanly', () => {
  const rfToObject = JSON.stringify({
    name: 'RF Export',
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [
      { id: '1', type: 'flowchartNode', position: { x: 10, y: 20 }, data: { blockType: 'start', label: 'Start' } },
      { id: '2', type: 'flowchartNode', position: { x: 10, y: 120 }, data: { blockType: 'end', label: 'End' } },
    ],
    edges: [{ id: 'e1', source: '1', target: '2' }],
  });
  const r1 = analyzeImportedProjectJson(rfToObject);
  assert(r1.ok, 'React Flow toObject() succeeds');
  assertEqual(r1.format.adapterId, 'react-flow-json', 'Detects react-flow-json adapter');

  const rfElements = JSON.stringify({
    name: 'RF Legacy Elements',
    elements: [
      { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
      { id: 'n2', position: { x: 0, y: 120 }, data: { blockType: 'end', label: 'End' } },
      { id: 'e1', source: 'n1', target: 'n2' },
    ],
  });
  const r2 = analyzeImportedProjectJson(rfElements);
  assert(r2.ok, 'React Flow elements[] succeeds');
  assertEqual(r2.nodeCount, 2, 'Extracted 2 nodes');
  assertEqual(r2.edgeCount, 1, 'Extracted 1 edge');

  const flowchartEnvelope = JSON.stringify({
    version: '0.9',
    flowchart: {
      name: 'Wrapped Legacy',
      nodes: [
        { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', name: 'Go' } },
        { id: 'n2', position: { x: 0, y: 120 }, data: { blockType: 'note', text: 'Hi' } },
      ],
      edges: [{ source: 'n1', target: 'n2' }],
    },
  });
  const r3 = analyzeImportedProjectJson(flowchartEnvelope);
  assert(r3.ok && r3.project, 'Legacy flowchart envelope succeeds');
  assertEqual(r3.project.nodes[1].data.blockType, 'comment', 'note -> comment');
  assertEqual(r3.project.nodes[1].data.commentText, 'Hi', 'comment text preserved');
});

runTest(
  'K. Duplicate node IDs, duplicate edge IDs (deduplicated), dangling edges, and unknown block types report accurate diagnostics',
  () => {
    const dupNode = analyzeImportedProjectJson(
      JSON.stringify({
        nodes: [
          { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'A' } },
          { id: 'n1', position: { x: 0, y: 100 }, data: { blockType: 'end', label: 'B' } },
        ],
        edges: [],
      })
    );
    assert(!dupNode.ok, 'Duplicate node ID blocks import');
    assertEqual(dupNode.errors[0].code, 'DUPLICATE_NODE_ID', 'Reports DUPLICATE_NODE_ID');

    const dupEdge = analyzeImportedProjectJson(
      JSON.stringify({
        nodes: [
          { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'S' } },
          { id: 'n2', position: { x: 0, y: 100 }, data: { blockType: 'process', label: 'P' } },
          { id: 'n3', position: { x: 0, y: 200 }, data: { blockType: 'end', label: 'E' } },
        ],
        edges: [
          { id: 'dup', source: 'n1', target: 'n2' },
          { id: 'dup', source: 'n2', target: 'n3' },
        ],
      })
    );
    assert(dupEdge.ok && dupEdge.project, 'Duplicate edge IDs deduplicated safely');
    assert(
      dupEdge.warnings.some((w) => w.code === 'DUPLICATE_EDGE_ID'),
      'Emits DUPLICATE_EDGE_ID warning'
    );
    assert(
      dupEdge.project.edges[0].id !== dupEdge.project.edges[1].id,
      'Deduplicated edges have distinct IDs'
    );

    const dangling = analyzeImportedProjectJson(
      JSON.stringify({
        nodes: [{ id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'S' } }],
        edges: [{ id: 'e1', source: 'n1', target: 'missing' }],
      })
    );
    assert(!dangling.ok, 'Dangling edge fails');
    assertEqual(dangling.errors[0].code, 'INVALID_EDGE_REFERENCE', 'Reports INVALID_EDGE_REFERENCE');

    const unknownBlock = analyzeImportedProjectJson(
      JSON.stringify({
        nodes: [{ id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'mysteryBlock', label: 'X' } }],
        edges: [],
      })
    );
    assert(!unknownBlock.ok, 'Unknown block fails');
    assertEqual(unknownBlock.errors[0].code, 'UNSUPPORTED_BLOCK_TYPE', 'Reports UNSUPPORTED_BLOCK_TYPE');
  }
);

runTest(
  'L. Unsupported external formats (Draw.io, Cytoscape, GoJS, Drawflow, keyed node-map) fail cleanly with diagnostics',
  () => {
    const drawio = analyzeImportedProjectJson(JSON.stringify({ mxGraphModel: { root: {} } }));
    assert(!drawio.ok, 'Draw.io rejected');
    assertEqual(drawio.errors[0].code, 'UNSUPPORTED_EXTERNAL_FORMAT', 'Draw.io flagged');

    const cytoscape = analyzeImportedProjectJson(
      JSON.stringify({ elements: { nodes: [{ data: { id: 'a' } }], edges: [] } })
    );
    assert(!cytoscape.ok, 'Cytoscape rejected');
    assertEqual(cytoscape.errors[0].code, 'UNSUPPORTED_EXTERNAL_FORMAT', 'Cytoscape flagged');

    const gojs = analyzeImportedProjectJson(
      JSON.stringify({ class: 'GraphLinksModel', nodeDataArray: [{ key: 1 }], linkDataArray: [] })
    );
    assert(!gojs.ok, 'GoJS rejected');
    assertEqual(gojs.errors[0].code, 'UNSUPPORTED_EXTERNAL_FORMAT', 'GoJS flagged');

    const drawflow = analyzeImportedProjectJson(JSON.stringify({ drawflow: { Home: { data: {} } } }));
    assert(!drawflow.ok, 'Drawflow rejected');
    assertEqual(drawflow.errors[0].code, 'UNSUPPORTED_EXTERNAL_FORMAT', 'Drawflow flagged');

    const nodeMap = analyzeImportedProjectJson(JSON.stringify({ nodes: { a: {} }, edges: [] }));
    assert(!nodeMap.ok, 'Object-map nodes rejected');
    assertEqual(nodeMap.errors[0].code, 'INVALID_NODE_STRUCTURE', 'Keyed node-map flagged');
  }
);

runTest(
  'M. Security & safety: malformed JSON, empty project, size/node limits, prototype pollution, and excessive nesting',
  () => {
    const badJson = analyzeImportedProjectJson('{ broken json');
    assert(!badJson.ok, 'Malformed JSON fails');
    assertEqual(badJson.errors[0].code, 'INVALID_JSON_SYNTAX', 'Reports INVALID_JSON_SYNTAX');

    const emptyProj = analyzeImportedProjectJson(JSON.stringify({ name: 'Empty', nodes: [], edges: [] }));
    assert(emptyProj.ok, 'Empty project succeeds with warning');
    assert(emptyProj.warnings.some((w) => w.code === 'EMPTY_PROJECT'), 'Emits EMPTY_PROJECT warning');

    const oversized = createOversizedImportReport(MAX_IMPORT_FILE_BYTES + 1024);
    assert(!oversized.ok, 'Oversized file rejected');
    assertEqual(oversized.errors[0].code, 'FILE_TOO_LARGE', 'Reports FILE_TOO_LARGE');

    const tooManyNodes = analyzeImportedProjectJson(
      JSON.stringify({
        nodes: Array.from({ length: 1001 }, (_, i) => ({
          id: `n${i}`,
          position: { x: 0, y: 0 },
          data: { blockType: 'comment', label: 'c' },
        })),
        edges: [],
      })
    );
    assert(!tooManyNodes.ok, '>1000 nodes rejected');
    assertEqual(tooManyNodes.errors[0].code, 'RESOURCE_LIMIT_EXCEEDED', 'Reports RESOURCE_LIMIT_EXCEEDED');

    for (const badKey of ['__proto__', 'constructor', 'prototype']) {
      const payload = `{"nodes":[{"id":"n1","position":{"x":0,"y":0},"data":{"blockType":"start","label":"S","${badKey}":{"polluted":true}}}],"edges":[]}`;
      const res = analyzeImportedProjectJson(payload);
      assert(!res.ok, `Rejects ${badKey}`);
      assertEqual(res.errors[0].code, 'PROTOTYPE_POLLUTION_RISK', `Reports PROTOTYPE_POLLUTION_RISK for ${badKey}`);
    }

    // Deep nesting (>32 levels)
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let d = 0; d < 40; d++) {
      deep = { nested: deep };
    }
    const deepRes = analyzeImportedProjectJson(
      JSON.stringify({
        nodes: [{ id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'S' }, extra: deep }],
        edges: [],
      })
    );
    assert(!deepRes.ok, 'Deeply nested payload rejected');
    assertEqual(deepRes.errors[0].code, 'EXCESSIVE_NESTING', 'Reports EXCESSIVE_NESTING');
  }
);

runTest(
  'N. Semantic & branch safety: invalid expression warnings, bad handles, Start incoming, End outgoing, self-loop, and ambiguous repeat_until',
  () => {
    const badExpr = analyzeImportedProjectJson(
      JSON.stringify({
        nodes: [
          { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
          { id: 'n2', position: { x: 0, y: 120 }, data: { blockType: 'process', label: 'Calc', assignmentTarget: 'x', expression: '1 + * 2' } },
          { id: 'n3', position: { x: 0, y: 240 }, data: { blockType: 'end', label: 'End' } },
        ],
        edges: [
          { source: 'n1', target: 'n2' },
          { source: 'n2', target: 'n3' },
        ],
      })
    );
    assert(badExpr.ok, 'Editor-fixable expression warning still normalizes project');
    assert(badExpr.warnings.some((w) => w.code === 'INVALID_EXPRESSION'), 'Emits INVALID_EXPRESSION warning');
    assert(badExpr.validation && !badExpr.validation.valid, 'Execution validation flags invalid expression');

    const badBranch = analyzeImportedProjectJson(
      JSON.stringify({
        nodes: [
          { id: 's', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
          { id: 'c', position: { x: 0, y: 100 }, data: { blockType: 'if', label: 'If', conditionMode: 'expression', conditionExpression: 'x > 0' } },
          { id: 'e', position: { x: 0, y: 200 }, data: { blockType: 'end', label: 'End' } },
        ],
        edges: [
          { source: 's', target: 'c' },
          { source: 'c', target: 'e', sourceHandle: 'maybe' },
        ],
      })
    );
    assert(!badBranch.ok, 'Invalid branch handle blocks import');
    assertEqual(badBranch.errors[0].code, 'INVALID_BRANCH_HANDLE', 'Reports INVALID_BRANCH_HANDLE');

    const startIncoming = analyzeImportedProjectJson(
      JSON.stringify({
        nodes: [
          { id: 's', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
          { id: 'p', position: { x: 0, y: 100 }, data: { blockType: 'process', label: 'P' } },
        ],
        edges: [{ source: 'p', target: 's' }],
      })
    );
    assert(!startIncoming.ok, 'Incoming edge to Start blocked');
    assertEqual(startIncoming.errors[0].code, 'INVALID_BRANCH_HANDLE', 'Reports Start incoming error');

    const endOutgoing = analyzeImportedProjectJson(
      JSON.stringify({
        nodes: [
          { id: 'e', position: { x: 0, y: 0 }, data: { blockType: 'end', label: 'End' } },
          { id: 'p', position: { x: 0, y: 100 }, data: { blockType: 'process', label: 'P' } },
        ],
        edges: [{ source: 'e', target: 'p' }],
      })
    );
    assert(!endOutgoing.ok, 'Outgoing edge from End blocked');
    assertEqual(endOutgoing.errors[0].code, 'INVALID_BRANCH_HANDLE', 'Reports End outgoing error');

    const selfLoop = analyzeImportedProjectJson(
      JSON.stringify({
        nodes: [{ id: 'p', position: { x: 0, y: 0 }, data: { blockType: 'process', label: 'P' } }],
        edges: [{ source: 'p', target: 'p' }],
      })
    );
    assert(!selfLoop.ok, 'Self-loop blocked');
    assertEqual(selfLoop.errors[0].code, 'INVALID_EDGE_REFERENCE', 'Reports self-loop error');

    const repeatUntil = analyzeImportedProjectJson(
      JSON.stringify({
        nodes: [
          { id: 'r', position: { x: 0, y: 0 }, data: { blockType: 'repeat_until', label: 'Until', condition: 'x == 0' } },
        ],
        edges: [],
      })
    );
    assert(!repeatUntil.ok, 'Semantic-inverting repeat_until is NOT silently mapped to doWhileLoop');
    assertEqual(repeatUntil.errors[0].code, 'UNSUPPORTED_BLOCK_TYPE', 'Rejects repeat_until cleanly');
  }
);

runTest(
  'O. Round-trip compatibility (Import -> Export -> Import) preserves exact execution behavior',
  () => {
    const legacyEvenOdd = JSON.stringify({
      name: 'RoundTrip EvenOdd',
      nodes: [
        { id: 'n1', position: { x: 100, y: 40 }, data: { blockType: 'start', label: 'Start' } },
        { id: 'n2', position: { x: 100, y: 140 }, data: { blockType: 'input', label: 'Read', variableName: 'num', inputType: 'number' } },
        { id: 'n3', position: { x: 100, y: 240 }, data: { blockType: 'condition', label: 'Even?', condition: 'num % 2 === 0' } },
        { id: 'n4', position: { x: 0, y: 360 }, data: { blockType: 'output', label: 'Even', outputExpression: '"Even"' } },
        { id: 'n5', position: { x: 200, y: 360 }, data: { blockType: 'output', label: 'Odd', outputExpression: '"Odd"' } },
        { id: 'n6', position: { x: 100, y: 480 }, data: { blockType: 'end', label: 'End' } },
      ],
      edges: [
        { id: 'e1', source: 'n1', target: 'n2' },
        { id: 'e2', source: 'n2', target: 'n3' },
        { id: 'e3', source: 'n3', target: 'n4', sourceHandle: 'TRUE', label: 'TRUE' },
        { id: 'e4', source: 'n3', target: 'n5', sourceHandle: 'FALSE', label: 'FALSE' },
        { id: 'e5', source: 'n4', target: 'n6' },
        { id: 'e6', source: 'n5', target: 'n6' },
      ],
    });

    const firstImport = parseImportedProjectJson(legacyEvenOdd);
    const exportedJson = serializeProjectAsJson(firstImport);
    const secondReport = analyzeImportedProjectJson(exportedJson);
    assert(secondReport.ok && secondReport.project, 'Re-importing canonical export succeeds');
    assertEqual(secondReport.format.adapterId, 'logic-builder-canonical-v1', 'Round-trip uses canonical v1 adapter');
    assertEqual(secondReport.conversions.length, 0, 'Round-trip canonical JSON needs zero conversions');

    assertEqual(runProjectWithInputs(secondReport.project, ['10']).outputs.join(','), 'Even', 'Round-trip 10 -> Even');
    assertEqual(runProjectWithInputs(secondReport.project, ['7']).outputs.join(','), 'Odd', 'Round-trip 7 -> Odd');
  }
);

runTest(
  'P. ImportPreviewModal & diagnostics JSON render safely without stack traces and gate commit action accurately',
  () => {
    const compatReport = analyzeImportedProjectJson(
      JSON.stringify({
        name: 'Preview Test',
        nodes: [
          { id: 's', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
          { id: 'c', position: { x: 0, y: 120 }, data: { blockType: 'condition', label: 'Check', condition: '1 == 1' } },
          { id: 'e', position: { x: 0, y: 240 }, data: { blockType: 'end', label: 'End' } },
        ],
        edges: [
          { source: 's', target: 'c' },
          { source: 'c', target: 'e', sourceHandle: 'TRUE' },
        ],
      })
    );
    const compatHtml = renderToStaticMarkup(
      React.createElement(ImportPreviewModal, {
        report: compatReport,
        fileName: 'preview-test.json',
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    assert(compatHtml.includes('Import Preview'), 'Renders Import Preview title');
    assert(compatHtml.includes('Compatibility Conversions Applied'), 'Renders conversion summary');
    assert(compatHtml.includes('Import Flowchart'), 'Shows Import Flowchart commit button when compatible');
    assert(compatHtml.includes('Download Diagnostics'), 'Includes Download Diagnostics action');

    const blockedReport = analyzeImportedProjectJson(JSON.stringify({ mxGraphModel: {} }));
    const blockedHtml = renderToStaticMarkup(
      React.createElement(ImportPreviewModal, {
        report: blockedReport,
        fileName: 'drawio.json',
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    assert(blockedHtml.includes('Import Blocked'), 'Renders Import Blocked title');
    assert(blockedHtml.includes('UNSUPPORTED_EXTERNAL_FORMAT'), 'Shows diagnostic error code');
    assert(!blockedHtml.includes('Import Flowchart'), 'Hides Import Flowchart commit button when blocked');

    const diagJson = buildDiagnosticsExportPayload(blockedReport, 'drawio.json');
    const parsedDiag = JSON.parse(diagJson) as Record<string, unknown>;
    assertEqual(parsedDiag.status, 'blocked', 'Diagnostics payload records blocked status');
    assert(!diagJson.includes('at analyzeImportedProjectJson'), 'Diagnostics payload contains no raw stack trace');
  }
);

const failed = results.filter((r) => !r.passed);
for (const r of results) {
  console.log(`${r.passed ? 'PASS' : 'FAIL'}  ${r.name}${r.error ? `\n      -> ${r.error}` : ''}`);
}
console.log(`\nPhase 05 Universal Import Summary: ${results.length - failed.length}/${results.length} passed, ${failed.length} failed.`);
if (failed.length > 0) {
  process.exit(1);
}
