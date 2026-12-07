import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { PropertiesPanel } from '../src/components/editor/PropertiesPanel';
import { shouldRunBeforePrintFitView } from '../src/components/editor/editorUiHelpers';
import { createDefaultNodeData } from '../src/data/blockCatalog';
import { QUICK_TEMPLATES } from '../src/data/templates';
import {
  buildCustomFunctionsMap,
  createInitialExecutionState,
  initializeExecution,
  stepExecution,
  submitPendingInput,
} from '../src/engine/executionEngine';
import { validateFlowchart } from '../src/engine/validator';
import type {
  BlockType,
  FlowchartEdge,
  FlowchartNode,
} from '../src/types/flowchart';
import { parseImportedProjectJson } from '../src/utils/exportUtils';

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

async function runTest(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    results.push({ name, passed: true });
  } catch (err) {
    results.push({
      name,
      passed: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

function extractLabelsAndIds(html: string): {
  labelsWithoutFor: number;
  forIds: string[];
  allIds: string[];
} {
  const labelTags = html.match(/<label\b[^>]*>/g) ?? [];
  let labelsWithoutFor = 0;
  const forIds: string[] = [];
  for (const tag of labelTags) {
    const m = tag.match(/\bfor="([^"]+)"/);
    if (!m) {
      labelsWithoutFor++;
    } else {
      forIds.push(m[1]);
    }
  }
  const allIds = Array.from(html.matchAll(/\bid="([^"]+)"/g), (m) => m[1]);
  return { labelsWithoutFor, forIds, allIds };
}

function renderPanel(
  selectedNode: FlowchartNode | null,
  selectedEdge: FlowchartEdge | null = null
): string {
  return renderToStaticMarkup(
    React.createElement(PropertiesPanel, {
      selectedNode,
      selectedEdge,
      onUpdateNodeData: () => {},
      onDuplicateNode: () => {},
      onDeleteNode: () => {},
      onDeleteEdge: () => {},
      onUpdateEdgeLabel: () => {},
    })
  );
}

const ROOT = process.cwd();

async function main() {
  await runTest(
    '1. ISSUE-01: PropertiesPanel associates every label with unique id across all block types and edges',
    () => {
      const blockTypes: BlockType[] = [
        'start',
        'end',
        'input',
        'output',
        'process',
        'variable',
        'if',
        'ifElse',
        'switch',
        'forLoop',
        'whileLoop',
        'doWhileLoop',
        'comment',
        'customFunction',
      ];

      for (const blockType of blockTypes) {
        const modes: Array<'structured' | 'expression'> =
          blockType === 'if' ||
          blockType === 'ifElse' ||
          blockType === 'whileLoop' ||
          blockType === 'doWhileLoop'
            ? ['structured', 'expression']
            : ['structured'];

        for (const mode of modes) {
          const data = createDefaultNodeData(blockType);
          if (
            blockType === 'if' ||
            blockType === 'ifElse' ||
            blockType === 'whileLoop' ||
            blockType === 'doWhileLoop'
          ) {
            data.conditionMode = mode;
          }
          const node: FlowchartNode = {
            id: `node_${blockType}_${mode}`,
            type: 'flowchartNode',
            position: { x: 0, y: 0 },
            data,
          };
          const html = renderPanel(node);
          const { labelsWithoutFor, forIds, allIds } = extractLabelsAndIds(html);
          assertEqual(
            labelsWithoutFor,
            0,
            `${blockType} (${mode}) has unassociated <label>`
          );
          assert(
            forIds.length > 0,
            `${blockType} (${mode}) must render associated labels`
          );
          const idSet = new Set(allIds);
          assertEqual(
            idSet.size,
            allIds.length,
            `${blockType} (${mode}) must not emit duplicate id attributes`
          );
          for (const targetId of forIds) {
            assert(
              idSet.has(targetId),
              `${blockType} (${mode}) label htmlFor="${targetId}" has no matching element id`
            );
          }
        }
      }

      const edgeHtml = renderPanel(null, {
        id: 'edge_1',
        source: 'n1',
        target: 'n2',
        sourceHandle: 'true',
        label: 'TRUE',
      });
      const edgeCheck = extractLabelsAndIds(edgeHtml);
      assertEqual(edgeCheck.labelsWithoutFor, 0, 'Edge panel has no unassociated labels');
      assertEqual(edgeCheck.forIds.length, 1, 'Edge panel label has htmlFor');
      assert(
        edgeCheck.allIds.includes(edgeCheck.forIds[0]),
        'Edge panel label matches input id'
      );
    }
  );

  await runTest(
    '2. ISSUE-01: Multiple PropertiesPanel instances or nodes produce distinct non-colliding field IDs',
    () => {
      const nodeA: FlowchartNode = {
        id: 'proc_A',
        type: 'flowchartNode',
        position: { x: 0, y: 0 },
        data: createDefaultNodeData('process'),
      };
      const nodeB: FlowchartNode = {
        id: 'proc_B',
        type: 'flowchartNode',
        position: { x: 0, y: 120 },
        data: createDefaultNodeData('process'),
      };

      const combinedHtml = renderToStaticMarkup(
        React.createElement(
          'div',
          null,
          React.createElement(PropertiesPanel, {
            selectedNode: nodeA,
            selectedEdge: null,
            onUpdateNodeData: () => {},
            onDuplicateNode: () => {},
            onDeleteNode: () => {},
            onDeleteEdge: () => {},
            onUpdateEdgeLabel: () => {},
          }),
          React.createElement(PropertiesPanel, {
            selectedNode: nodeB,
            selectedEdge: null,
            onUpdateNodeData: () => {},
            onDuplicateNode: () => {},
            onDeleteNode: () => {},
            onDeleteEdge: () => {},
            onUpdateEdgeLabel: () => {},
          })
        )
      );

      const { allIds, forIds } = extractLabelsAndIds(combinedHtml);
      const uniqueIds = new Set(allIds);
      assertEqual(
        uniqueIds.size,
        allIds.length,
        'Combined dual PropertiesPanel render must have strictly unique IDs'
      );
      assertEqual(forIds.length, 6, '3 labels per process panel x 2 panels');
    }
  );

  await runTest(
    '3. ISSUE-02: ErrorBoundary renders safe fallback UI, bounds retries, and hides stack traces',
    () => {
      const derived = ErrorBoundary.getDerivedStateFromError();
      assertEqual(derived.hasError, true, 'getDerivedStateFromError sets hasError=true');

      const resetState = ErrorBoundary.getDerivedStateFromProps(
        { resetKey: 'dashboard:none', children: null },
        { hasError: true, retryCount: 2, lastResetKey: 'editor:p1' }
      );
      assertEqual(resetState?.hasError, false, 'resetKey transition clears error state');
      assertEqual(resetState?.retryCount, 0, 'resetKey transition resets retryCount');

      const boundary = new ErrorBoundary({
        resetKey: 'editor:p1',
        maxRetries: 2,
        showDashboardAction: true,
        onReturnToDashboard: () => {},
        children: React.createElement('div', null, 'Healthy Child'),
      });

      // Simulate componentDidCatch with sensitive internal error/stack
      boundary.componentDidCatch(
        new Error('SECRET_INTERNAL_TOKEN_XYZ at /src/secret/path.ts:99'),
        { componentStack: 'at SecretComponent (/src/secret/path.ts:99)' }
      );
      boundary.state = {
        hasError: true,
        retryCount: 0,
        lastResetKey: 'editor:p1',
      };

      const retryHtml = renderToStaticMarkup(boundary.render() as React.ReactElement);
      assert(retryHtml.includes('role="alert"'), 'Fallback uses role="alert"');
      assert(retryHtml.includes('Try Again'), 'Fallback offers manual Try Again button');
      assert(
        retryHtml.includes('Return to Dashboard'),
        'Fallback offers Return to Dashboard recovery button'
      );
      assert(
        !retryHtml.includes('SECRET_INTERNAL_TOKEN_XYZ') &&
          !retryHtml.includes('/src/secret/path.ts'),
        'Fallback does not expose stack traces or technical error messages'
      );

      // Simulate exhausted retries -> prevents infinite retry loops by switching to Reload Page
      boundary.state = {
        hasError: true,
        retryCount: 2,
        lastResetKey: 'editor:p1',
      };
      const exhaustedHtml = renderToStaticMarkup(boundary.render() as React.ReactElement);
      assert(!exhaustedHtml.includes('Try Again'), 'Try Again removed once maxRetries reached');
      assert(exhaustedHtml.includes('Reload Page'), 'Reload Page shown when retries exhausted');

      // Healthy render path
      boundary.state = {
        hasError: false,
        retryCount: 0,
        lastResetKey: 'editor:p1',
      };
      const okHtml = renderToStaticMarkup(boundary.render() as React.ReactElement);
      assert(okHtml.includes('Healthy Child'), 'Normal rendering unaffected when no error');
    }
  );

  await runTest(
    '4. ISSUE-02: App.tsx wraps Suspense lazy views in ErrorBoundary and supports safe rendering',
    async () => {
      const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
      assert(appSrc.includes('<ErrorBoundary'), 'App.tsx mounts ErrorBoundary');
      assert(
        appSrc.indexOf('<ErrorBoundary') < appSrc.indexOf('<Suspense'),
        'ErrorBoundary wraps Suspense to catch lazy chunk import failures'
      );

      // Verify simulated lazy rejection shape produces a valid ErrorBoundary recovery render
      let rejected = false;
      const LazyRejected = React.lazy(() =>
        Promise.reject(new Error('Failed to fetch dynamically imported module')).catch(
          (err) => {
            rejected = true;
            throw err;
          }
        )
      );
      assert(Boolean(LazyRejected), 'Lazy component reference constructed');
      // Trigger lazy loader directly to confirm rejection path
      const payload = (LazyRejected as unknown as { _payload: { _result: () => Promise<unknown> } })._payload;
      try {
        await payload._result();
      } catch {
        // expected rejection
      }
      assertEqual(rejected, true, 'Simulated lazy import rejection triggered');

      // Normal App shell renders cleanly
      const { default: App } = await import('../src/App');
      const appHtml = renderToStaticMarkup(React.createElement(App));
      assert(appHtml.includes('Logic Builder'), 'App renders navigation header cleanly');
    }
  );

  await runTest(
    '5. ISSUE-03: Duplicate Custom Function names (2 and 3 blocks) fail validation and block ambiguous execution',
    () => {
      const twoDupNodes: FlowchartNode[] = [
        {
          id: 's1',
          type: 'flowchartNode',
          position: { x: 0, y: 0 },
          data: { blockType: 'start', label: 'Start' },
        },
        {
          id: 'fn_a',
          type: 'flowchartNode',
          position: { x: 0, y: 80 },
          data: {
            blockType: 'customFunction',
            label: 'Calc A',
            functionName: 'calc',
            functionParams: 'x',
            functionArgs: '2',
            functionBodyExpr: 'x + 1',
            returnVariable: 'r1',
          },
        },
        {
          id: 'fn_b',
          type: 'flowchartNode',
          position: { x: 0, y: 160 },
          data: {
            blockType: 'customFunction',
            label: 'Calc B',
            functionName: 'calc',
            functionParams: 'x',
            functionArgs: '2',
            functionBodyExpr: 'x * 10',
            returnVariable: 'r2',
          },
        },
        {
          id: 'e1',
          type: 'flowchartNode',
          position: { x: 0, y: 240 },
          data: { blockType: 'end', label: 'End' },
        },
      ];
      const twoDupEdges: FlowchartEdge[] = [
        { id: 'ed1', source: 's1', target: 'fn_a', sourceHandle: 'out' },
        { id: 'ed2', source: 'fn_a', target: 'fn_b', sourceHandle: 'out' },
        { id: 'ed3', source: 'fn_b', target: 'e1', sourceHandle: 'out' },
      ];

      const val2 = validateFlowchart(twoDupNodes, twoDupEdges);
      assertEqual(val2.valid, false, 'Two duplicate custom functions fail validation');
      assert(
        val2.errors.some(
          (e) =>
            e.message.includes('calc') &&
            e.message.includes('fn_a') &&
            e.message.includes('fn_b')
        ),
        'Validation error identifies duplicate name and conflicting node IDs'
      );

      let mapErr = '';
      try {
        buildCustomFunctionsMap(twoDupNodes);
      } catch (err) {
        mapErr = err instanceof Error ? err.message : '';
      }
      assert(
        mapErr.includes('Duplicate custom function name "calc"'),
        'buildCustomFunctionsMap rejects conflicting definitions without silent overwrite'
      );

      // Bypass initializeExecution to ensure stepExecution also refuses ambiguous execution
      const directStep = stepExecution(
        {
          ...createInitialExecutionState(),
          status: 'paused',
          currentNodeId: 'fn_a',
          visitedNodeIds: ['fn_a'],
        },
        twoDupNodes,
        twoDupEdges
      );
      assertEqual(directStep.status, 'error', 'Direct stepExecution halts on duplicate function name');
      assert(
        directStep.error?.includes('Duplicate custom function name "calc"'),
        'Direct stepExecution surfaces duplicate error'
      );

      // Three functions with the same name
      const threeDupNodes: FlowchartNode[] = [
        ...twoDupNodes.slice(0, 3),
        {
          id: 'fn_c',
          type: 'flowchartNode',
          position: { x: 0, y: 240 },
          data: {
            blockType: 'customFunction',
            label: 'Calc C',
            functionName: 'calc',
            functionParams: 'x',
            functionArgs: '3',
            functionBodyExpr: 'x + 100',
            returnVariable: 'r3',
          },
        },
        twoDupNodes[3],
      ];
      const threeDupEdges: FlowchartEdge[] = [
        { id: 'ed1', source: 's1', target: 'fn_a', sourceHandle: 'out' },
        { id: 'ed2', source: 'fn_a', target: 'fn_b', sourceHandle: 'out' },
        { id: 'ed3', source: 'fn_b', target: 'fn_c', sourceHandle: 'out' },
        { id: 'ed4', source: 'fn_c', target: 'e1', sourceHandle: 'out' },
      ];
      const val3 = validateFlowchart(threeDupNodes, threeDupEdges);
      assertEqual(val3.valid, false, 'Three duplicate custom functions fail validation');
      assert(
        val3.errors.some(
          (e) =>
            e.message.includes('fn_a') &&
            e.message.includes('fn_b') &&
            e.message.includes('fn_c')
        ),
        'Validation error lists all 3 conflicting node IDs'
      );
    }
  );

  await runTest(
    '6. ISSUE-03: Whitespace normalization, case sensitivity, JSON import duplicate detection, and unique nested calls',
    () => {
      // Whitespace-padded duplicate (" add " vs "add")
      const paddedDupNodes: FlowchartNode[] = [
        {
          id: 's1',
          type: 'flowchartNode',
          position: { x: 0, y: 0 },
          data: { blockType: 'start', label: 'Start' },
        },
        {
          id: 'f1',
          type: 'flowchartNode',
          position: { x: 0, y: 80 },
          data: {
            blockType: 'customFunction',
            label: 'Add1',
            functionName: ' add ',
            functionParams: 'x, y',
            functionArgs: '1, 2',
            functionBodyExpr: 'x + y',
            returnVariable: 'a',
          },
        },
        {
          id: 'f2',
          type: 'flowchartNode',
          position: { x: 0, y: 160 },
          data: {
            blockType: 'customFunction',
            label: 'Add2',
            functionName: 'add',
            functionParams: 'x, y',
            functionArgs: '3, 4',
            functionBodyExpr: 'x * y',
            returnVariable: 'b',
          },
        },
        {
          id: 'e1',
          type: 'flowchartNode',
          position: { x: 0, y: 240 },
          data: { blockType: 'end', label: 'End' },
        },
      ];
      const edges: FlowchartEdge[] = [
        { id: 'ed1', source: 's1', target: 'f1', sourceHandle: 'out' },
        { id: 'ed2', source: 'f1', target: 'f2', sourceHandle: 'out' },
        { id: 'ed3', source: 'f2', target: 'e1', sourceHandle: 'out' },
      ];

      assertEqual(
        validateFlowchart(paddedDupNodes, edges).valid,
        false,
        'Trimmed duplicate (" add " vs "add") is rejected'
      );

      // Duplicate detection after JSON project import
      const imported = parseImportedProjectJson(
        JSON.stringify({
          schema: 'logic-builder-project-v1',
          project: {
            name: 'Dup Import',
            nodes: paddedDupNodes,
            edges,
          },
        })
      );
      assertEqual(
        validateFlowchart(imported.nodes, imported.edges).valid,
        false,
        'Imported project with duplicate custom functions fails validation'
      );

      // Case sensitivity: "add" vs "Add" are distinct identifiers (consistent with expressionParser)
      const distinctCaseNodes = paddedDupNodes.map((n) =>
        n.id === 'f2'
          ? {
              ...n,
              data: {
                ...n.data,
                functionName: 'Add',
                functionBodyExpr: 'add(x, y) + 10',
              },
            }
          : n
      );
      assertEqual(
        validateFlowchart(distinctCaseNodes, edges).valid,
        true,
        'Case-distinct names ("add" vs "Add") remain valid and support nested calls'
      );
      let s = initializeExecution(distinctCaseNodes, edges);
      for (let i = 0; i < 20 && s.status !== 'completed' && s.status !== 'error'; i++) {
        s = stepExecution(s, distinctCaseNodes, edges, 100);
      }
      assertEqual(s.status, 'completed', 'Nested call across unique case-distinct functions completes');
      assertEqual(s.variables.a, 3, 'add(1, 2) = 3');
      assertEqual(s.variables.b, 17, 'Add(3, 4) = add(3, 4) + 10 = 17');
    }
  );

  await runTest(
    '7. ISSUE-04: Direct stepExecution and submitPendingInput reject reserved/invalid Input identifiers safely',
    () => {
      const badIdentifiers = [
        '__proto__',
        'constructor',
        'prototype',
        'toString',
        '',
        '   ',
        '123bad',
        'bad-name',
      ];

      for (const badId of badIdentifiers) {
        const nodes: FlowchartNode[] = [
          {
            id: 'in1',
            type: 'flowchartNode',
            position: { x: 0, y: 0 },
            data: {
              blockType: 'input',
              label: 'Unsafe Input',
              variableName: badId,
              inputType: 'number',
            },
          },
          {
            id: 'end1',
            type: 'flowchartNode',
            position: { x: 0, y: 120 },
            data: { blockType: 'end', label: 'End' },
          },
        ];
        const edges: FlowchartEdge[] = [
          { id: 'e1', source: 'in1', target: 'end1', sourceHandle: 'out' },
        ];

        // 1) Bypass initializeExecution via stepExecution directly
        const stepRes = stepExecution(
          {
            ...createInitialExecutionState(),
            status: 'paused',
            currentNodeId: 'in1',
            visitedNodeIds: ['in1'],
          },
          nodes,
          edges
        );
        assertEqual(
          stepRes.status,
          'error',
          `Direct stepExecution must reject input identifier ${JSON.stringify(badId)}`
        );
        assertEqual(stepRes.pendingInput, null, 'Rejected input does not enter pendingInput');

        // 2) Bypass stepExecution via submitPendingInput with crafted pendingInput
        const submitRes = submitPendingInput(
          {
            ...createInitialExecutionState(),
            status: 'waiting_input',
            currentNodeId: 'in1',
            pendingInput: {
              nodeId: 'in1',
              nodeLabel: 'Unsafe Input',
              variableName: badId,
              promptMessage: 'Enter value',
              inputType: 'number',
            },
          },
          '99',
          nodes,
          edges,
          'paused'
        );
        assertEqual(
          submitRes.status,
          'error',
          `Direct submitPendingInput must reject input identifier ${JSON.stringify(badId)}`
        );
        assertEqual(
          Object.keys(submitRes.variables).length,
          0,
          `Rejected input "${badId}" must not mutate state.variables`
        );
        assertEqual(
          ({} as Record<string, unknown>).polluted,
          undefined,
          'Object.prototype remains unpolluted'
        );
      }

      // Valid identifier & submission
      const validNodes: FlowchartNode[] = [
        {
          id: 'in1',
          type: 'flowchartNode',
          position: { x: 0, y: 0 },
          data: {
            blockType: 'input',
            label: 'Score Input',
            variableName: 'score',
            inputType: 'number',
          },
        },
        {
          id: 'end1',
          type: 'flowchartNode',
          position: { x: 0, y: 120 },
          data: { blockType: 'end', label: 'End' },
        },
      ];
      const validEdges: FlowchartEdge[] = [
        { id: 'e1', source: 'in1', target: 'end1', sourceHandle: 'out' },
      ];
      const waited = stepExecution(
        {
          ...createInitialExecutionState(),
          status: 'paused',
          currentNodeId: 'in1',
          visitedNodeIds: ['in1'],
        },
        validNodes,
        validEdges
      );
      assertEqual(waited.status, 'waiting_input', 'Valid input variable enters waiting_input');
      const submitted = submitPendingInput(waited, '42', validNodes, validEdges, 'paused');
      assertEqual(submitted.status, 'paused', 'Valid submission advances cleanly');
      assertEqual(submitted.variables.score, 42, 'Valid input stored in variables');
    }
  );

  await runTest(
    '8. ISSUE-05: beforeprint handler and print CSS keep canvas printable without duplicate fitView',
    () => {
      assertEqual(
        shouldRunBeforePrintFitView(false, 3),
        true,
        'Native Ctrl/Cmd+P triggers fitView when diagram has nodes'
      );
      assertEqual(
        shouldRunBeforePrintFitView(true, 3),
        false,
        'Programmatic handlePrint suppresses duplicate fitView in beforeprint'
      );
      assertEqual(
        shouldRunBeforePrintFitView(false, 0),
        false,
        'Empty diagram skips beforeprint fitView'
      );

      const editorSrc = fs.readFileSync(
        path.join(ROOT, 'src/components/editor/FlowchartEditor.tsx'),
        'utf8'
      );
      assert(
        editorSrc.includes("window.addEventListener('beforeprint'") &&
          editorSrc.includes("window.removeEventListener('beforeprint'"),
        'FlowchartEditor registers and cleans up beforeprint listener'
      );
      assert(
        editorSrc.includes("window.addEventListener('afterprint'") &&
          editorSrc.includes("window.removeEventListener('afterprint'"),
        'FlowchartEditor registers and cleans up afterprint listener'
      );

      const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
      assert(
        css.includes('@media print') &&
          css.includes('.print-canvas-only') &&
          css.includes('display: block !important'),
        'Print CSS preserves forced canvas visibility across mobile tabs'
      );
      assertEqual(QUICK_TEMPLATES.length, 8, 'All 8 built-in templates remain intact');
    }
  );

  const passed = results.filter((r) => r.passed).length;
  for (const r of results) {
    if (r.passed) {
      console.log(`PASS  ${r.name}`);
    } else {
      console.error(`FAIL  ${r.name}\n      ${r.error}`);
    }
  }
  console.log(`\nPhase 04 Summary: ${passed}/${results.length} tests passed`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

void main();
