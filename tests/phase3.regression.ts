import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import { createDefaultNodeData } from '../src/data/blockCatalog';
import { QUICK_TEMPLATES } from '../src/data/templates';
import { EditorRuntimeProvider } from '../src/components/editor/EditorRuntimeContext';
import { ExecutionPanel } from '../src/components/editor/ExecutionPanel';
import { FlowchartNodeCard } from '../src/components/editor/FlowchartNodeCard';
import { PropertiesPanel } from '../src/components/editor/PropertiesPanel';
import {
  getActiveInputPromptTarget,
  getNextExportMenuIndex,
  shouldCloseExportMenuOnOutsideTarget,
} from '../src/components/editor/editorUiHelpers';
import {
  createInitialExecutionSession,
  resetSession,
  startRunSession,
  stepSession,
  submitSessionInput,
} from '../src/engine/executionController';
import {
  createInitialExecutionState,
  initializeExecution,
  stepExecution,
  submitPendingInput,
} from '../src/engine/executionEngine';
import {
  evaluateExpression,
  executeCustomFunction,
  parseFunctionParameterList,
  splitArgumentExpressions,
} from '../src/engine/expressionParser';
import { validateFlowchart } from '../src/engine/validator';
import type {
  AppSettings,
  FlowchartEdge,
  FlowchartNode,
  FlowchartProject,
} from '../src/types/flowchart';
import {
  EXPORT_FALLBACK_FONT_FAMILY,
  captureDiagramPngDataUrl,
  parseImportedProjectJson,
  type PngRenderer,
} from '../src/utils/exportUtils';
import { DEFAULT_SETTINGS, validateAndSanitizeProject } from '../src/utils/storage';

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

function makeSimpleNodes(): FlowchartNode[] {
  return [
    {
      id: 'n1',
      type: 'flowchartNode',
      position: { x: 100, y: 40 },
      data: { blockType: 'start', label: 'Start' },
    },
    {
      id: 'n2',
      type: 'flowchartNode',
      position: { x: 100, y: 180 },
      data: { blockType: 'end', label: 'End' },
    },
  ];
}

function runGraph(
  nodes: FlowchartNode[],
  edges: FlowchartEdge[],
  inputs: string[] = []
) {
  let state = initializeExecution(nodes, edges);
  assert(state.status !== 'error', `Initialization failed: ${state.error}`);
  let inputIdx = 0;
  let guard = 0;
  while (
    state.status !== 'completed' &&
    state.status !== 'error' &&
    guard < 500
  ) {
    if (state.status === 'waiting_input') {
      assert(inputIdx < inputs.length, 'Missing simulated input');
      state = submitPendingInput(state, inputs[inputIdx++], nodes, edges, 'paused');
    } else {
      state = stepExecution(state, nodes, edges, 100);
    }
    guard++;
  }
  return state;
}

const ROOT = process.cwd();

async function main() {
  await runTest(
    '1. PNG export falls back to skipFonts and fallback font on cross-origin stylesheet error',
    async () => {
      const fakeViewport = {} as HTMLElement;
      const calls: Array<Record<string, unknown> | undefined> = [];
      const mockRenderer: PngRenderer = async (_el, opts) => {
        calls.push(opts as Record<string, unknown> | undefined);
        if (calls.length === 1) {
          throw new Error(
            "Failed to read the 'cssRules' property from 'CSSStyleSheet': Cannot access rules"
          );
        }
        return 'data:image/png;base64,FALLBACK_OK';
      };

      const dataUrl = await captureDiagramPngDataUrl(
        fakeViewport,
        makeSimpleNodes(),
        '#090D18',
        mockRenderer
      );
      assertEqual(dataUrl, 'data:image/png;base64,FALLBACK_OK', 'Fallback PNG returned');
      assertEqual(calls.length, 2, 'Primary attempt + fallback attempt');
      assertEqual(calls[1]?.skipFonts, true, 'Fallback sets skipFonts=true');
      assertEqual(calls[1]?.fontEmbedCSS, '', 'Fallback clears fontEmbedCSS');
      const fallbackStyle = calls[1]?.style as Record<string, string> | undefined;
      assertEqual(
        fallbackStyle?.fontFamily,
        EXPORT_FALLBACK_FONT_FAMILY,
        'Fallback sets safe system fontFamily'
      );
    }
  );

  await runTest(
    '2. PNG export rejects empty canvas and wraps fatal errors cleanly',
    async () => {
      const fakeViewport = {} as HTMLElement;
      let emptyErr = '';
      try {
        await captureDiagramPngDataUrl(fakeViewport, [], '#090D18');
      } catch (err) {
        emptyErr = err instanceof Error ? err.message : '';
      }
      assert(
        emptyErr.includes('Cannot export an empty flowchart'),
        'Empty canvas error message'
      );

      const alwaysFail: PngRenderer = async () => {
        throw new Error('Canvas tainted');
      };
      let failMsg = '';
      try {
        await captureDiagramPngDataUrl(
          fakeViewport,
          makeSimpleNodes(),
          '#090D18',
          alwaysFail
        );
      } catch (err) {
        failMsg = err instanceof Error ? err.message : '';
      }
      assert(
        failMsg.includes('PNG export failed: Canvas tainted'),
        `Wrapped failure message expected, got "${failMsg}"`
      );
    }
  );

  await runTest(
    '3. PNG export handles large diagrams within clamped dimensions and adaptive pixelRatio',
    async () => {
      const largeNodes: FlowchartNode[] = Array.from({ length: 45 }, (_, idx) => ({
        id: `n_${idx}`,
        type: 'flowchartNode',
        position: { x: idx * 120, y: idx * 90 },
        data: { blockType: 'process', label: `Step ${idx}` },
      }));
      let capturedOptions: Record<string, unknown> | undefined;
      const mockRenderer: PngRenderer = async (_el, opts) => {
        capturedOptions = opts as Record<string, unknown> | undefined;
        return 'data:image/png;base64,LARGE_OK';
      };

      const url = await captureDiagramPngDataUrl(
        {} as HTMLElement,
        largeNodes,
        '#F8FAFC',
        mockRenderer
      );
      assertEqual(url, 'data:image/png;base64,LARGE_OK', 'Large diagram exported');
      assertEqual(capturedOptions?.width, 3200, 'Width clamped at 3200');
      assertEqual(capturedOptions?.height, 2400, 'Height clamped at 2400');
      assertEqual(capturedOptions?.pixelRatio, 1, 'pixelRatio reduces to 1 above 40 nodes');
    }
  );

  await runTest(
    '4. Mobile print stylesheet reveals .print-canvas-only and index.html sets crossorigin',
    () => {
      const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
      const printBlock = css.slice(css.indexOf('@media print'));
      assert(printBlock.length > 0, '@media print block exists');
      assert(
        printBlock.includes('.print-canvas-only') &&
          printBlock.includes('display: block !important'),
        '.print-canvas-only forced visible on print even when mobile tab hides canvas'
      );
      for (const selector of [
        '.no-print',
        '.react-flow__controls',
        '.react-flow__minimap',
        'header',
        'nav',
        'aside',
      ]) {
        assert(printBlock.includes(selector), `Print hides ${selector}`);
      }

      const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
      assert(
        html.includes('fonts.googleapis.com') && html.includes('crossorigin="anonymous"'),
        'Google Fonts link has crossorigin="anonymous"'
      );
    }
  );

  await runTest(
    '5. Only one Input prompt target is active across all desktop and mobile layouts',
    () => {
      const desktops: boolean[] = [true, false];
      const panels: boolean[] = [true, false];
      const rightTabs: Array<'properties' | 'execution'> = ['properties', 'execution'];
      const mobileViews: Array<'canvas' | 'blocks' | 'properties' | 'execution'> = [
        'canvas',
        'blocks',
        'properties',
        'execution',
      ];

      for (const isDesktop of desktops) {
        for (const showRightPanel of panels) {
          for (const rightTab of rightTabs) {
            for (const mobileView of mobileViews) {
              const target = getActiveInputPromptTarget({
                isWaitingInput: true,
                isDesktop,
                showRightPanel,
                rightTab,
                mobileView,
              });
              assert(
                target === 'canvas' || target === 'panel',
                'Exactly one active target when waiting_input'
              );
              const idleTarget = getActiveInputPromptTarget({
                isWaitingInput: false,
                isDesktop,
                showRightPanel,
                rightTab,
                mobileView,
              });
              assertEqual(idleTarget, 'none', 'No prompt target when not waiting_input');
            }
          }
        }
      }

      const waitingState = {
        ...createInitialExecutionState(),
        status: 'waiting_input' as const,
        pendingInput: {
          nodeId: 'in1',
          nodeLabel: 'Read X',
          variableName: 'x',
          promptMessage: 'Enter X',
          inputType: 'number' as const,
        },
      };

      const hiddenHtml = renderToStaticMarkup(
        React.createElement(ExecutionPanel, {
          execution: waitingState,
          nodes: makeSimpleNodes(),
          validation: { valid: true, errors: [], warnings: [] },
          speedMs: 450,
          showInputPrompt: false,
          inputDraft: '42',
          onSpeedChange: () => {},
          onRun: () => {},
          onPause: () => {},
          onResume: () => {},
          onStep: () => {},
          onReset: () => {},
          onSubmitInput: () => {},
          onFocusNode: () => {},
        })
      );
      assert(
        !hiddenHtml.includes('data-input-prompt="panel"'),
        'ExecutionPanel suppresses duplicate prompt when canvas overlay is active'
      );

      const shownHtml = renderToStaticMarkup(
        React.createElement(ExecutionPanel, {
          execution: waitingState,
          nodes: makeSimpleNodes(),
          validation: { valid: true, errors: [], warnings: [] },
          speedMs: 450,
          showInputPrompt: true,
          inputDraft: '42',
          onSpeedChange: () => {},
          onRun: () => {},
          onPause: () => {},
          onResume: () => {},
          onStep: () => {},
          onReset: () => {},
          onSubmitInput: () => {},
          onFocusNode: () => {},
        })
      );
      assert(
        shownHtml.includes('data-input-prompt="panel"'),
        'ExecutionPanel renders prompt when it is the single active target'
      );
      assert(shownHtml.includes('value="42"'), 'ExecutionPanel displays synchronized draft');
    }
  );

  await runTest(
    '6. Input draft state stays synchronized and clears on Reset / completion',
    () => {
      const nodes: FlowchartNode[] = [
        {
          id: 'start1',
          type: 'flowchartNode',
          position: { x: 0, y: 0 },
          data: { blockType: 'start', label: 'Start' },
        },
        {
          id: 'in1',
          type: 'flowchartNode',
          position: { x: 0, y: 100 },
          data: {
            blockType: 'input',
            label: 'Input',
            variableName: 'n',
            promptMessage: 'Enter N',
            inputType: 'number',
          },
        },
        {
          id: 'end1',
          type: 'flowchartNode',
          position: { x: 0, y: 200 },
          data: { blockType: 'end', label: 'End' },
        },
      ];
      const edges: FlowchartEdge[] = [
        { id: 'e1', source: 'start1', target: 'in1', sourceHandle: 'out' },
        { id: 'e2', source: 'in1', target: 'end1', sourceHandle: 'out' },
      ];

      let { session } = startRunSession(nodes, edges);
      session = {
        ...session,
        state: stepExecution(session.state, nodes, edges),
      };
      session = {
        ...session,
        state: stepExecution(session.state, nodes, edges),
      };
      assertEqual(session.state.status, 'waiting_input', 'Paused at Input');
      assert(session.state.pendingInput !== null, 'pendingInput populated');

      const reset = resetSession();
      assertEqual(reset.state.status, 'idle', 'Reset restores idle status');
      assertEqual(reset.state.pendingInput, null, 'Reset clears pendingInput');

      const submitted = submitSessionInput(session, '7', nodes, edges);
      assertEqual(submitted.state.pendingInput, null, 'Submit clears pendingInput');
      assertEqual(submitted.state.variables.n, 7, 'Input value recorded');

      const stepStart = createInitialExecutionSession();
      const stepped = stepSession(stepStart, nodes, edges);
      assertEqual(stepped.session.mode, 'step', 'Step mode preserved');
    }
  );

  await runTest(
    '7. Custom Function binds parameter expressions to local parameter names cleanly',
    () => {
      const nodes: FlowchartNode[] = [
        {
          id: 's1',
          type: 'flowchartNode',
          position: { x: 0, y: 0 },
          data: { blockType: 'start', label: 'Start' },
        },
        {
          id: 'v1',
          type: 'flowchartNode',
          position: { x: 0, y: 80 },
          data: {
            blockType: 'variable',
            label: 'Set a',
            variableName: 'a',
            initialValue: '3',
          },
        },
        {
          id: 'fn1',
          type: 'flowchartNode',
          position: { x: 0, y: 160 },
          data: {
            blockType: 'customFunction',
            label: 'Compute',
            functionName: 'addScaled',
            functionParams: 'x, y',
            functionArgs: 'a + 2, 10',
            functionBodyExpr: 'x * 2 + y',
            returnVariable: 'out',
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
        { id: 'ed1', source: 's1', target: 'v1', sourceHandle: 'out' },
        { id: 'ed2', source: 'v1', target: 'fn1', sourceHandle: 'out' },
        { id: 'ed3', source: 'fn1', target: 'e1', sourceHandle: 'out' },
      ];

      const validation = validateFlowchart(nodes, edges);
      assert(validation.valid, `Expected valid graph, got: ${validation.errors.map((e) => e.message).join('; ')}`);

      const state = runGraph(nodes, edges);
      assertEqual(state.status, 'completed', `Execution failed: ${state.error}`);
      assertEqual(state.variables.out, 20, 'addScaled(3+2, 10) => 5*2+10 = 20');
      assertEqual(state.variables.x, undefined, 'Parameter x did not leak to global scope');
      assertEqual(state.variables.y, undefined, 'Parameter y did not leak to global scope');
    }
  );

  await runTest(
    '8. Custom Function supports nested custom function calls across blocks',
    () => {
      const nodes: FlowchartNode[] = [
        {
          id: 's1',
          type: 'flowchartNode',
          position: { x: 0, y: 0 },
          data: { blockType: 'start', label: 'Start' },
        },
        {
          id: 'fnDouble',
          type: 'flowchartNode',
          position: { x: 0, y: 80 },
          data: {
            blockType: 'customFunction',
            label: 'Double',
            functionName: 'dbl',
            functionParams: 'n',
            functionArgs: '3',
            functionBodyExpr: 'n * 2',
            returnVariable: 'd',
          },
        },
        {
          id: 'fnCompose',
          type: 'flowchartNode',
          position: { x: 0, y: 160 },
          data: {
            blockType: 'customFunction',
            label: 'Compose',
            functionName: 'sumScaled',
            functionParams: 'p, q',
            functionArgs: 'dbl(2), 5',
            functionBodyExpr: 'dbl(p) + q',
            returnVariable: 'total',
          },
        },
        {
          id: 'out1',
          type: 'flowchartNode',
          position: { x: 0, y: 240 },
          data: {
            blockType: 'output',
            label: 'Print Nested',
            outputExpression: 'dbl(dbl(3))',
          },
        },
        {
          id: 'e1',
          type: 'flowchartNode',
          position: { x: 0, y: 320 },
          data: { blockType: 'end', label: 'End' },
        },
      ];
      const edges: FlowchartEdge[] = [
        { id: 'ed1', source: 's1', target: 'fnDouble', sourceHandle: 'out' },
        { id: 'ed2', source: 'fnDouble', target: 'fnCompose', sourceHandle: 'out' },
        { id: 'ed3', source: 'fnCompose', target: 'out1', sourceHandle: 'out' },
        { id: 'ed4', source: 'out1', target: 'e1', sourceHandle: 'out' },
      ];

      const state = runGraph(nodes, edges);
      assertEqual(state.status, 'completed', `Nested call failed: ${state.error}`);
      assertEqual(state.variables.d, 6, 'dbl(3) = 6');
      assertEqual(state.variables.total, 13, 'sumScaled(dbl(2)=4, 5) => dbl(4)+5 = 13');
      const outputLine = state.output.find((o) => o.kind === 'output');
      assertEqual(outputLine?.text, '12', 'Output dbl(dbl(3)) = 12');
    }
  );

  await runTest(
    '9. Global variables remain unchanged when shadowed by local parameters while remaining readable',
    () => {
      const nodes: FlowchartNode[] = [
        {
          id: 's1',
          type: 'flowchartNode',
          position: { x: 0, y: 0 },
          data: { blockType: 'start', label: 'Start' },
        },
        {
          id: 'v1',
          type: 'flowchartNode',
          position: { x: 0, y: 80 },
          data: { blockType: 'variable', label: 'X', variableName: 'x', initialValue: '100' },
        },
        {
          id: 'v2',
          type: 'flowchartNode',
          position: { x: 0, y: 160 },
          data: {
            blockType: 'variable',
            label: 'Factor',
            variableName: 'factor',
            initialValue: '3',
          },
        },
        {
          id: 'fn1',
          type: 'flowchartNode',
          position: { x: 0, y: 240 },
          data: {
            blockType: 'customFunction',
            label: 'Scale',
            functionName: 'scaleVal',
            functionParams: 'x',
            functionArgs: '5',
            functionBodyExpr: 'x * factor',
            returnVariable: 'scaled',
          },
        },
        {
          id: 'e1',
          type: 'flowchartNode',
          position: { x: 0, y: 320 },
          data: { blockType: 'end', label: 'End' },
        },
      ];
      const edges: FlowchartEdge[] = [
        { id: 'ed1', source: 's1', target: 'v1', sourceHandle: 'out' },
        { id: 'ed2', source: 'v1', target: 'v2', sourceHandle: 'out' },
        { id: 'ed3', source: 'v2', target: 'fn1', sourceHandle: 'out' },
        { id: 'ed4', source: 'fn1', target: 'e1', sourceHandle: 'out' },
      ];

      const state = runGraph(nodes, edges);
      assertEqual(state.status, 'completed', `Execution failed: ${state.error}`);
      assertEqual(state.variables.scaled, 15, 'Local x=5 * global factor=3 -> 15');
      assertEqual(state.variables.x, 100, 'Global x remains 100 after function return');
    }
  );

  await runTest(
    '10. Custom Function rejects missing/extra arguments and invalid argument syntax',
    () => {
      const missingSplit = splitArgumentExpressions('5');
      assertEqual(missingSplit.error, null, 'Single arg splits');
      let missingErr = '';
      try {
        executeCustomFunction(
          { name: 'add', params: ['a', 'b'], bodyExpr: 'a + b' },
          [5],
          {}
        );
      } catch (e) {
        missingErr = e instanceof Error ? e.message : '';
      }
      assert(missingErr.includes('expects 2 argument(s), got 1'), 'Missing arg rejected');

      let extraErr = '';
      try {
        executeCustomFunction(
          { name: 'add', params: ['a', 'b'], bodyExpr: 'a + b' },
          [1, 2, 3],
          {}
        );
      } catch (e) {
        extraErr = e instanceof Error ? e.message : '';
      }
      assert(extraErr.includes('expects 2 argument(s), got 3'), 'Extra arg rejected');

      const trailingComma = splitArgumentExpressions('5, ');
      assert(trailingComma.error !== null, 'Trailing comma rejected');

      const unbalanced = splitArgumentExpressions('max(1, 2');
      assert(unbalanced.error !== null, 'Unbalanced parenthesis rejected');
    }
  );

  await runTest(
    '11. Custom Function rejects duplicate params, reserved identifiers, built-ins, and recursion overflow',
    () => {
      const dup = parseFunctionParameterList('x, x');
      assert(dup.error?.includes('Duplicate parameter'), 'Duplicate param rejected');

      const proto = parseFunctionParameterList('__proto__, y');
      assert(proto.error?.includes('reserved'), 'Reserved __proto__ rejected');

      const ctor = parseFunctionParameterList('constructor');
      assert(ctor.error?.includes('reserved'), 'Reserved constructor rejected');

      const badNodes: FlowchartNode[] = [
        {
          id: 's1',
          type: 'flowchartNode',
          position: { x: 0, y: 0 },
          data: { blockType: 'start', label: 'Start' },
        },
        {
          id: 'fn1',
          type: 'flowchartNode',
          position: { x: 0, y: 100 },
          data: {
            blockType: 'customFunction',
            label: 'ShadowSqrt',
            functionName: 'sqrt',
            functionParams: 'x',
            functionArgs: '9',
            functionBodyExpr: 'x + 1',
            returnVariable: 'out',
          },
        },
        {
          id: 'e1',
          type: 'flowchartNode',
          position: { x: 0, y: 200 },
          data: { blockType: 'end', label: 'End' },
        },
      ];
      const badEdges: FlowchartEdge[] = [
        { id: 'ed1', source: 's1', target: 'fn1', sourceHandle: 'out' },
        { id: 'ed2', source: 'fn1', target: 'e1', sourceHandle: 'out' },
      ];
      const val = validateFlowchart(badNodes, badEdges);
      assert(
        val.errors.some((e) => e.message.includes('conflicts with a built-in')),
        'Validator rejects overriding built-in function name'
      );

      let recErr = '';
      try {
        const recMap = {
          boom: { name: 'boom', params: ['n'], bodyExpr: 'boom(n + 1)' },
        };
        evaluateExpression('boom(1)', {}, recMap, 0);
      } catch (e) {
        recErr = e instanceof Error ? e.message : '';
      }
      assert(recErr.includes('Maximum function call depth'), 'Recursion depth guarded');
    }
  );

  await runTest(
    '12. Storage defaults and strict JSON import preserve functionArgs safely',
    () => {
      const def = createDefaultNodeData('customFunction');
      assertEqual(def.functionArgs, 'x', 'Default customFunction includes functionArgs');

      const proj: FlowchartProject = {
        id: 'proj_fn',
        name: 'CustomFn Test',
        description: 'Test',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        executionCount: 0,
        nodes: [
          {
            id: 's1',
            type: 'flowchartNode',
            position: { x: 0, y: 0 },
            data: { blockType: 'start', label: 'Start' },
          },
          {
            id: 'f1',
            type: 'flowchartNode',
            position: { x: 0, y: 120 },
            data: {
              blockType: 'customFunction',
              label: 'Fn',
              functionName: 'sq',
              functionParams: 'x',
              functionArgs: '7',
              functionBodyExpr: 'x * x',
              returnVariable: 'res',
            },
          },
        ],
        edges: [{ id: 'e1', source: 's1', target: 'f1', sourceHandle: 'out' }],
      };
      const sanitized = validateAndSanitizeProject(proj, 'storage');
      assertEqual(sanitized.nodes[1].data.functionArgs, '7', 'Storage keeps functionArgs');

      const imported = parseImportedProjectJson(
        JSON.stringify({ schema: 'logic-builder-project-v1', project: proj })
      );
      assertEqual(imported.nodes[1].data.functionArgs, '7', 'Import keeps functionArgs');
    }
  );

  await runTest(
    '13. Export menu helper closes on outside click/touch and keeps inside target open',
    () => {
      const insideNode = { id: 'menuitem' };
      const outsideNode = { id: 'canvas' };
      const container = {
        contains: (target: unknown) => target === insideNode || target === container,
      };
      assertEqual(
        shouldCloseExportMenuOnOutsideTarget(container, insideNode),
        false,
        'Click inside menu keeps it open'
      );
      assertEqual(
        shouldCloseExportMenuOnOutsideTarget(container, outsideNode),
        true,
        'Click outside menu closes it'
      );
      assertEqual(
        shouldCloseExportMenuOnOutsideTarget(null, outsideNode),
        true,
        'Null container closes'
      );
    }
  );

  await runTest(
    '14. Export menu keyboard navigation wraps cleanly and FlowchartEditor wires ARIA + Escape',
    () => {
      assertEqual(getNextExportMenuIndex(-1, 'ArrowDown', 3), 0, 'ArrowDown starts at 0');
      assertEqual(getNextExportMenuIndex(2, 'ArrowDown', 3), 0, 'ArrowDown wraps');
      assertEqual(getNextExportMenuIndex(0, 'ArrowUp', 3), 2, 'ArrowUp wraps');
      assertEqual(getNextExportMenuIndex(1, 'Home', 3), 0, 'Home jumps to 0');
      assertEqual(getNextExportMenuIndex(0, 'End', 3), 2, 'End jumps to last');
      assertEqual(getNextExportMenuIndex(0, 'Enter', 3), null, 'Other key ignored');

      const editorSrc = fs.readFileSync(
        path.join(ROOT, 'src/components/editor/FlowchartEditor.tsx'),
        'utf8'
      );
      assert(!editorSrc.includes('onMouseLeave'), 'No brittle onMouseLeave on export menu');
      assert(editorSrc.includes('role="menu"'), 'Export menu uses role="menu"');
      assert(editorSrc.includes('role="menuitem"'), 'Export items use role="menuitem"');
      assert(editorSrc.includes("event.key === 'Escape'"), 'Export menu handles Escape');
      assert(editorSrc.includes('pointerdown'), 'Export menu handles pointerdown for touch/mouse');
    }
  );

  await runTest(
    '15. FlowchartNodeCard renders 44px mobile touch targets, nodrag/nopan, and accessible labels',
    () => {
      const nodeProps = {
        id: 'node_fn',
        type: 'flowchartNode' as const,
        positionAbsoluteX: 0,
        positionAbsoluteY: 0,
        zIndex: 0,
        isConnectable: true,
        selectable: true,
        deletable: true,
        draggable: true,
        dragging: false,
        selected: false,
        data: {
          blockType: 'customFunction' as const,
          label: 'Square',
          functionName: 'sq',
          functionParams: 'n',
          functionArgs: '9',
          functionBodyExpr: 'n * n',
          returnVariable: 'out',
        },
      };

      const html = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(
            EditorRuntimeProvider,
            {
              value: {
                activeNodeId: null,
                visitedNodeIds: new Set<string>(),
                errorNodeIds: new Set<string>(),
                onDuplicateNode: () => {},
                onDeleteNode: () => {},
              },
            },
            React.createElement(FlowchartNodeCard, nodeProps)
          )
        )
      );

      assert(html.includes('min-w-[44px] min-h-[44px]'), 'Mobile 44px touch target classes present');
      assert(html.includes('nodrag nopan'), 'React Flow nodrag nopan classes present');
      assert(
        html.includes('md:group-focus-within:opacity-100'),
        'Keyboard focus reveals action buttons'
      );
      assert(html.includes('aria-label="Duplicate Square block"'), 'Duplicate ARIA label present');
      assert(html.includes('aria-label="Delete Square block"'), 'Delete ARIA label present');
      assert(html.includes('out = sq(9)'), 'Summary displays call arguments');
    }
  );

  await runTest(
    '16. Validation notifications and execution errors announce with role=alert / aria-live',
    () => {
      const badFnNode: FlowchartNode = {
        id: 'fn_bad',
        type: 'flowchartNode',
        position: { x: 0, y: 0 },
        data: {
          blockType: 'customFunction',
          label: 'BadFn',
          functionName: 'sqrt',
          functionParams: 'x, x',
          functionArgs: '1',
          functionBodyExpr: '',
          returnVariable: 'out',
        },
      };

      const propHtml = renderToStaticMarkup(
        React.createElement(PropertiesPanel, {
          selectedNode: badFnNode,
          selectedEdge: null,
          onUpdateNodeData: () => {},
          onDuplicateNode: () => {},
          onDeleteNode: () => {},
          onDeleteEdge: () => {},
          onUpdateEdgeLabel: () => {},
        })
      );
      assert(propHtml.includes('role="alert"'), 'PropertiesPanel FieldError renders role="alert"');
      assert(propHtml.includes('aria-label="Function Arguments"'), 'Arguments input labeled');

      const errExecHtml = renderToStaticMarkup(
        React.createElement(ExecutionPanel, {
          execution: {
            ...createInitialExecutionState(),
            status: 'error',
            error: 'Division by zero',
            output: [
              {
                id: 'o1',
                timestamp: '10:00:00',
                nodeId: 'p1',
                nodeLabel: 'Divide',
                text: 'Division by zero',
                kind: 'error',
              },
            ],
          },
          nodes: makeSimpleNodes(),
          validation: { valid: false, errors: [], warnings: [] },
          speedMs: 450,
          onSpeedChange: () => {},
          onRun: () => {},
          onPause: () => {},
          onResume: () => {},
          onStep: () => {},
          onReset: () => {},
          onSubmitInput: () => {},
          onFocusNode: () => {},
        })
      );
      assert(errExecHtml.includes('role="alert"'), 'ExecutionPanel error output uses role="alert"');
      assert(errExecHtml.includes('role="status"'), 'ExecutionPanel status uses role="status"');
    }
  );

  await runTest(
    '17. Global CSS defines :focus-visible outline and views include accessible labels',
    async () => {
      const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
      assert(css.includes(':focus-visible'), 'Global :focus-visible rule defined');

      const { DiagramsView } = await import('../src/components/views/DiagramsView');
      const { SettingsView } = await import('../src/components/views/SettingsView');

      const sampleProject: FlowchartProject = {
        id: 'p1',
        name: 'Demo Graph',
        description: 'Desc',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        executionCount: 1,
        nodes: makeSimpleNodes(),
        edges: [],
      };

      const diagHtml = renderToStaticMarkup(
        React.createElement(DiagramsView, {
          projects: [sampleProject],
          activeProjectId: 'p1',
          onCreateNew: () => {},
          onOpenProject: () => {},
          onRenameProject: () => {},
          onDuplicateProject: () => {},
          onDeleteProject: () => {},
          onImportProject: () => {},
        })
      );
      assert(diagHtml.includes('aria-label="Sort saved diagrams"'), 'Sort select labeled');
      assert(diagHtml.includes('aria-label="Rename Demo Graph"'), 'Rename icon labeled');

      const settingsHtml = renderToStaticMarkup(
        React.createElement(SettingsView, {
          settings: DEFAULT_SETTINGS as AppSettings,
          projectCount: 1,
          onUpdateSettings: () => {},
          onResetDefaults: () => {},
          onClearAllDiagrams: () => {},
        })
      );
      assert(settingsHtml.includes('aria-label="Grid spacing"'), 'Grid spacing select labeled');
      assert(settingsHtml.includes('aria-pressed="true"'), 'Theme button exposes aria-pressed');
    }
  );

  await runTest(
    '18. vite.config.ts uses import.meta.dirname and has no __dirname references',
    () => {
      const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
      assert(viteCfg.includes('import.meta.dirname'), 'Uses ESM import.meta.dirname');
      assert(!viteCfg.includes('__dirname'), 'Does not use CommonJS __dirname');
    }
  );

  await runTest(
    '19. App.tsx lazy-loads application views via React.lazy and Suspense',
    async () => {
      const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
      assert(appSrc.includes('Suspense'), 'App wraps routes in Suspense');
      assert(appSrc.includes('lazy('), 'App uses React.lazy for view modules');

      const [dashMod, tplMod, helpMod] = await Promise.all([
        import('../src/components/views/DashboardView'),
        import('../src/components/views/TemplatesView'),
        import('../src/components/views/HelpView'),
      ]);

      const dashHtml = renderToStaticMarkup(
        React.createElement(dashMod.DashboardView, {
          projects: [],
          totalExecutions: 0,
          onCreateNew: () => {},
          onOpenProject: () => {},
          onUseTemplate: () => {},
          onNavigateTemplates: () => {},
          onNavigateDiagrams: () => {},
        })
      );
      assert(dashHtml.includes('Think Visually. Build Logically.'), 'DashboardView renders');

      const tplHtml = renderToStaticMarkup(
        React.createElement(tplMod.TemplatesView, { onUseTemplate: () => {} })
      );
      assert(tplHtml.includes('Flowchart Templates'), 'TemplatesView renders');

      const helpHtml = renderToStaticMarkup(React.createElement(helpMod.HelpView));
      assert(helpHtml.includes('Help &amp; Documentation'), 'HelpView renders');
    }
  );

  await runTest(
    '20. Unused dependencies removed from package.json and all 8 Quick Start templates succeed',
    () => {
      const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
        dependencies: Record<string, string>;
        devDependencies: Record<string, string>;
      };
      for (const unused of ['@google/genai', 'dotenv', 'express', 'motion']) {
        assert(!pkg.dependencies[unused], `Unused runtime package ${unused} removed`);
      }
      for (const unusedDev of ['@types/express', 'autoprefixer']) {
        assert(!pkg.devDependencies[unusedDev], `Unused dev package ${unusedDev} removed`);
      }

      const templateInputs: Record<string, string[]> = {
        'tpl-hello-world': [],
        'tpl-add-two-numbers': ['7', '5'],
        'tpl-even-odd': ['8'],
        'tpl-find-max': ['4', '11', '9'],
        'tpl-simple-calculator': ['24', '*', '3'],
        'tpl-multiplication-table': ['6'],
        'tpl-factorial': ['5'],
        'tpl-number-counter': [],
      };

      assertEqual(QUICK_TEMPLATES.length, 8, 'All 8 templates present');
      for (const tpl of QUICK_TEMPLATES) {
        const validation = validateFlowchart(tpl.nodes, tpl.edges);
        assert(validation.valid, `Template ${tpl.id} invalid`);
        const finalState = runGraph(tpl.nodes, tpl.edges, templateInputs[tpl.id] ?? []);
        assertEqual(finalState.status, 'completed', `Template ${tpl.id} did not complete`);
      }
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
  console.log(`\nPhase 03 Summary: ${passed}/${results.length} tests passed`);
  if (passed !== results.length) {
    process.exit(1);
  }
}

void main();
