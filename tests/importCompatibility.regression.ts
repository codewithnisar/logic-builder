import fs from 'node:fs';
import path from 'node:path';
import {
  initializeExecution,
  stepExecution,
} from '../src/engine/executionEngine';
import { validateFlowchart } from '../src/engine/validator';
import type { FlowchartProject } from '../src/types/flowchart';
import { parseImportedProjectJson } from '../src/utils/exportUtils';
import {
  createBlankProject,
  loadProjects,
  saveProjects,
  validateAndSanitizeProject,
} from '../src/utils/storage';

function installMemoryLocalStorage(): Map<string, string> {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
  return store;
}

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

function assertThrows(fn: () => unknown, pattern: RegExp, message: string): void {
  let thrown: unknown = null;
  let didThrow = false;
  try {
    fn();
  } catch (err) {
    didThrow = true;
    thrown = err;
  }
  assert(didThrow, `${message}: expected function to throw`);
  const errMsg = thrown instanceof Error ? thrown.message : String(thrown);
  assert(
    pattern.test(errMsg),
    `${message}: error "${errMsg}" did not match ${String(pattern)}`
  );
}

function runCompleteGraph(project: FlowchartProject): {
  status: string;
  outputs: string[];
  error: string | null;
} {
  let state = initializeExecution(project.nodes, project.edges);
  let guard = 0;
  while (state.status !== 'completed' && state.status !== 'error' && guard < 200) {
    guard++;
    state = stepExecution(state, project.nodes, project.edges, 100);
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

const storageMap = installMemoryLocalStorage();

runTest(
  '1. Maps compatible "condition" block (expression alias) to "if" and preserves ID, position, dimensions, and connections',
  () => {
    const payload = JSON.stringify({
      name: 'Legacy If Diagram',
      nodes: [
        {
          id: 'n1',
          position: { x: 100, y: 40 },
          data: { blockType: 'start', label: 'Start' },
        },
        {
          id: 'n2',
          position: { x: 100, y: 160 },
          data: {
            blockType: 'variable',
            label: 'Set X',
            variableName: 'x',
            initialValue: '10',
          },
        },
        {
          id: 'n3',
          position: { x: 115, y: 295 },
          width: 245,
          height: 118,
          measured: { width: 245, height: 118 },
          style: { width: 245, height: 118 },
          zIndex: 5,
          data: {
            blockType: 'condition',
            label: 'Positive Check',
            description: 'Checks if x is positive',
            expression: 'x > 0',
          },
        },
        {
          id: 'n4',
          position: { x: 40, y: 460 },
          data: {
            blockType: 'output',
            label: 'Print Positive',
            outputExpression: '"Positive"',
          },
        },
      ],
      edges: [
        { id: 'e1', source: 'n1', target: 'n2' },
        { id: 'e2', source: 'n2', target: 'n3' },
        {
          id: 'e3',
          source: 'n3',
          target: 'n4',
          sourceHandle: 'yes',
          label: 'Yes',
          data: { label: 'Yes', branch: 'yes' },
        },
      ],
    });

    const imported = parseImportedProjectJson(payload);
    const n3 = imported.nodes[2];
    assertEqual(n3.id, 'n3', 'Original node ID preserved');
    assertEqual(n3.position.x, 115, 'Original X position preserved');
    assertEqual(n3.position.y, 295, 'Original Y position preserved');
    assertEqual(n3.width, 245, 'Node width preserved');
    assertEqual(n3.height, 118, 'Node height preserved');
    assertEqual(n3.measured?.width, 245, 'Measured width preserved');
    assertEqual(n3.measured?.height, 118, 'Measured height preserved');
    assertEqual(n3.style?.width, 245, 'Style width preserved');
    assertEqual(n3.zIndex, 5, 'zIndex preserved');
    assertEqual(n3.data.blockType, 'if', 'Single-branch condition maps to if');
    assertEqual(n3.data.label, 'Positive Check', 'Label preserved');
    assertEqual(n3.data.description, 'Checks if x is positive', 'Description preserved');
    assertEqual(n3.data.conditionMode, 'expression', 'conditionMode inferred as expression');
    assertEqual(n3.data.conditionExpression, 'x > 0', 'conditionExpression populated');

    const e3 = imported.edges[2];
    assertEqual(e3.id, 'e3', 'Edge ID preserved');
    assertEqual(e3.sourceHandle, 'true', 'Legacy "yes" handle normalized to "true"');
    assertEqual(e3.label, 'Yes', 'Original edge label preserved');
    assertEqual(e3.data?.label, 'Yes', 'Original edge data label preserved');
  }
);

runTest(
  '2. Maps "condition" block with "condition" string alias and structured comparison cleanly',
  () => {
    const exprPayload = JSON.stringify({
      name: 'Condition String Alias',
      nodes: [
        { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
        {
          id: 'n3',
          position: { x: 0, y: 120 },
          data: { blockType: 'condition', condition: 'score >= 50' },
        },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n3' }],
    });
    const importedExpr = parseImportedProjectJson(exprPayload);
    assertEqual(importedExpr.nodes[1].data.blockType, 'if', 'Maps to if');
    assertEqual(importedExpr.nodes[1].data.label, 'Condition', 'Default label applied when omitted');
    assertEqual(importedExpr.nodes[1].data.conditionMode, 'expression', 'Mode inferred');
    assertEqual(importedExpr.nodes[1].data.conditionExpression, 'score >= 50', 'Condition alias mapped');

    const structPayload = JSON.stringify({
      name: 'Structured Condition',
      nodes: [
        { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
        {
          id: 'n3',
          position: { x: 0, y: 120 },
          data: {
            blockType: 'condition',
            label: 'Check Limit',
            conditionVariable: 'count',
            conditionOperator: '<=',
            conditionValue: '10',
          },
        },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n3' }],
    });
    const importedStruct = parseImportedProjectJson(structPayload);
    assertEqual(importedStruct.nodes[1].data.blockType, 'if', 'Structured condition maps to if');
    assertEqual(importedStruct.nodes[1].data.conditionMode, 'structured', 'Mode inferred as structured');
    assertEqual(importedStruct.nodes[1].data.conditionVariable, 'count', 'Variable preserved');
    assertEqual(importedStruct.nodes[1].data.conditionOperator, '<=', 'Operator preserved');
    assertEqual(importedStruct.nodes[1].data.conditionValue, '10', 'Value preserved');
  }
);

runTest(
  '3. Maps "condition" block with else/false branch to "ifElse", validates, and executes both branches',
  () => {
    const buildPayload = (ageVal: string) =>
      JSON.stringify({
        schema: 'logic-builder-project-v1',
        project: {
          name: 'Adult Checker External',
          nodes: [
            { id: 'n1', position: { x: 200, y: 40 }, data: { blockType: 'start', label: 'Start' } },
            {
              id: 'n2',
              position: { x: 200, y: 150 },
              data: { blockType: 'variable', label: 'Age', variableName: 'age', initialValue: ageVal },
            },
            {
              id: 'n3',
              position: { x: 200, y: 270 },
              width: 230,
              height: 105,
              data: {
                blockType: 'condition',
                label: 'Is Adult?',
                conditionExpression: 'age >= 18',
              },
            },
            {
              id: 'n4',
              position: { x: 60, y: 420 },
              data: { blockType: 'output', label: 'Yes Out', outputExpression: '"Adult"' },
            },
            {
              id: 'n5',
              position: { x: 340, y: 420 },
              data: { blockType: 'output', label: 'No Out', outputExpression: '"Minor"' },
            },
            { id: 'n6', position: { x: 200, y: 560 }, data: { blockType: 'end', label: 'End' } },
          ],
          edges: [
            { id: 'e1', source: 'n1', target: 'n2' },
            { id: 'e2', source: 'n2', target: 'n3' },
            { id: 'e3', source: 'n3', target: 'n4', sourceHandle: 'true', label: 'True' },
            { id: 'e4', source: 'n3', target: 'n5', sourceHandle: 'else', label: 'Else' },
            { id: 'e5', source: 'n4', target: 'n6' },
            { id: 'e6', source: 'n5', target: 'n6' },
          ],
        },
      });

    const adultProject = parseImportedProjectJson(buildPayload('21'));
    const condNode = adultProject.nodes.find((n) => n.id === 'n3');
    assert(condNode !== undefined, 'n3 exists');
    assertEqual(condNode.data.blockType, 'ifElse', 'Outgoing else edge maps condition to ifElse');
    assertEqual(adultProject.edges[3].sourceHandle, 'false', '"else" handle normalized to "false"');
    assertEqual(adultProject.edges[3].label, 'Else', 'Original "Else" edge label preserved');

    const validation = validateFlowchart(adultProject.nodes, adultProject.edges);
    assert(
      validation.valid,
      `Mapped diagram should validate cleanly, got: ${validation.errors.map((e) => e.message).join('; ')}`
    );

    const trueRun = runCompleteGraph(adultProject);
    assertEqual(trueRun.status, 'completed', `True path failed: ${trueRun.error}`);
    assertEqual(trueRun.outputs[0], 'Adult', 'True branch executes Adult output');

    const minorProject = parseImportedProjectJson(buildPayload('14'));
    const falseRun = runCompleteGraph(minorProject);
    assertEqual(falseRun.status, 'completed', `False path failed: ${falseRun.error}`);
    assertEqual(falseRun.outputs[0], 'Minor', 'False branch executes Minor output');
  }
);

runTest(
  '4. Maps explicit hasElse metadata without outgoing false edge to "ifElse" and single unlabeled edge to "if"',
  () => {
    const explicitElse = parseImportedProjectJson(
      JSON.stringify({
        name: 'Explicit Else Metadata',
        nodes: [
          {
            id: 'n3',
            position: { x: 0, y: 0 },
            data: {
              blockType: 'condition',
              label: 'Explicit If/Else',
              expression: 'ready',
              hasElse: true,
            },
          },
          { id: 'n4', position: { x: 0, y: 120 }, data: { blockType: 'end', label: 'End' } },
        ],
        edges: [{ id: 'e1', source: 'n3', target: 'n4', sourceHandle: 'true' }],
      })
    );
    assertEqual(explicitElse.nodes[0].data.blockType, 'ifElse', 'hasElse: true maps to ifElse');

    const singleOut = parseImportedProjectJson(
      JSON.stringify({
        name: 'Single Unlabeled Edge',
        nodes: [
          {
            id: 'n3',
            position: { x: 0, y: 0 },
            data: { blockType: 'condition', label: 'Simple If', expression: 'ok' },
          },
          { id: 'n4', position: { x: 0, y: 120 }, data: { blockType: 'end', label: 'End' } },
        ],
        edges: [{ id: 'e1', source: 'n3', target: 'n4' }],
      })
    );
    assertEqual(singleOut.nodes[0].data.blockType, 'if', 'Single unlabeled edge maps to if');
    assertEqual(singleOut.edges[0].sourceHandle, 'true', 'Single unlabeled edge normalizes to true');
  }
);

runTest(
  '5. Rejects invalid or ambiguous "condition" structures cleanly',
  () => {
    // Missing expression and structured fields
    assertThrows(
      () =>
        parseImportedProjectJson(
          JSON.stringify({
            nodes: [{ id: 'n3', position: { x: 0, y: 0 }, data: { blockType: 'condition', label: 'Empty' } }],
            edges: [],
          })
        ),
      /missing a valid condition/i,
      'Empty condition block'
    );

    // Non-string condition expression
    assertThrows(
      () =>
        parseImportedProjectJson(
          JSON.stringify({
            nodes: [
              {
                id: 'n3',
                position: { x: 0, y: 0 },
                data: { blockType: 'condition', label: 'Bad Expr', condition: { nested: true } },
              },
            ],
            edges: [],
          })
        ),
      /must be a string/i,
      'Non-string condition property'
    );

    // Conflicting expression and conditionExpression
    assertThrows(
      () =>
        parseImportedProjectJson(
          JSON.stringify({
            nodes: [
              {
                id: 'n3',
                position: { x: 0, y: 0 },
                data: {
                  blockType: 'condition',
                  label: 'Conflict',
                  expression: 'x > 0',
                  conditionExpression: 'x < 0',
                },
              },
            ],
            edges: [],
          })
        ),
      /conflicting/i,
      'Conflicting expression aliases'
    );

    // Switch cases inside condition node
    assertThrows(
      () =>
        parseImportedProjectJson(
          JSON.stringify({
            nodes: [
              {
                id: 'n3',
                position: { x: 0, y: 0 },
                data: {
                  blockType: 'condition',
                  label: 'Switchy',
                  expression: 'x == 1',
                  switchCases: [{ id: 'case-0', matchValue: '1' }],
                },
              },
            ],
            edges: [],
          })
        ),
      /incompatible "switchCases"/i,
      'Incompatible switchCases on condition'
    );

    // >2 outgoing edges
    assertThrows(
      () =>
        parseImportedProjectJson(
          JSON.stringify({
            nodes: [
              { id: 'n3', position: { x: 0, y: 0 }, data: { blockType: 'condition', label: 'Too Many', expression: 'x > 0' } },
              { id: 'n4', position: { x: 0, y: 100 }, data: { blockType: 'end', label: 'E1' } },
              { id: 'n5', position: { x: 100, y: 100 }, data: { blockType: 'end', label: 'E2' } },
              { id: 'n6', position: { x: 200, y: 100 }, data: { blockType: 'end', label: 'E3' } },
            ],
            edges: [
              { id: 'e1', source: 'n3', target: 'n4', sourceHandle: 'true' },
              { id: 'e2', source: 'n3', target: 'n5', sourceHandle: 'false' },
              { id: 'e3', source: 'n3', target: 'n6', sourceHandle: 'else' },
            ],
          })
        ),
      /at most 2 branches/i,
      'More than 2 outgoing edges on condition'
    );

    // 2 ambiguous unlabeled outgoing edges
    assertThrows(
      () =>
        parseImportedProjectJson(
          JSON.stringify({
            nodes: [
              { id: 'n3', position: { x: 0, y: 0 }, data: { blockType: 'condition', label: 'Ambiguous', expression: 'x > 0' } },
              { id: 'n4', position: { x: 0, y: 100 }, data: { blockType: 'end', label: 'E1' } },
              { id: 'n5', position: { x: 100, y: 100 }, data: { blockType: 'end', label: 'E2' } },
            ],
            edges: [
              { id: 'e1', source: 'n3', target: 'n4' },
              { id: 'e2', source: 'n3', target: 'n5' },
            ],
          })
        ),
      /ambiguous handles/i,
      'Ambiguous unlabeled multi-branch edges'
    );

    // Contradictory hasElse: false with outgoing false edge
    assertThrows(
      () =>
        parseImportedProjectJson(
          JSON.stringify({
            nodes: [
              {
                id: 'n3',
                position: { x: 0, y: 0 },
                data: { blockType: 'condition', label: 'Contradiction', expression: 'x > 0', hasElse: false },
              },
              { id: 'n4', position: { x: 0, y: 100 }, data: { blockType: 'end', label: 'E1' } },
            ],
            edges: [{ id: 'e1', source: 'n3', target: 'n4', sourceHandle: 'else' }],
          })
        ),
      /hasElse=false/i,
      'Contradictory hasElse=false with else edge'
    );
  }
);

runTest(
  '6. Rejects genuinely unsupported blockTypes with node ID, index, type, and compatibility guidance',
  () => {
    const payload = JSON.stringify({
      name: 'Unsupported Block',
      nodes: [
        { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
        { id: 'n2', position: { x: 0, y: 100 }, data: { blockType: 'output', label: 'Out', outputExpression: '"Hi"' } },
        { id: 'n3', position: { x: 0, y: 200 }, data: { blockType: 'magicLoop', label: 'Mystery' } },
      ],
      edges: [],
    });

    assertThrows(
      () => parseImportedProjectJson(payload),
      /Invalid node "n3" at index 2: unsupported blockType "magicLoop".*Supported blockTypes:.*forLoop.*"condition"/s,
      'Unsupported blockType error details'
    );
  }
);

runTest(
  '7. Keeps imports atomic, rejects prototype-pollution keys, and avoids eval/Function',
  () => {
    storageMap.clear();
    const existing = createBlankProject('Existing Diagram');
    saveProjects([existing]);

    // Simulated UI atomic import handler: parses first, only saves if parse succeeds
    const tryImport = (rawJson: string) => {
      const imported = parseImportedProjectJson(rawJson);
      saveProjects([imported, ...loadProjects()]);
    };

    assertThrows(
      () =>
        tryImport(
          JSON.stringify({
            name: 'Partial Failure',
            nodes: [
              { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
              { id: 'n2', position: { x: 0, y: 100 }, data: { blockType: 'unknownNode', label: 'Bad' } },
            ],
            edges: [],
          })
        ),
      /unsupported blockType "unknownNode"/,
      'Failed import throws'
    );

    const storedAfterFail = loadProjects();
    assertEqual(storedAfterFail.length, 1, 'Existing stored projects remain untouched after failed import');
    assertEqual(storedAfterFail[0].name, 'Existing Diagram', 'Existing project intact');

    // Raw JSON containing "__proto__" key is rejected cleanly
    assertThrows(
      () =>
        parseImportedProjectJson(
          '{"name":"Proto","nodes":[{"id":"n1","position":{"x":0,"y":0},"data":{"blockType":"start","label":"S","__proto__":{"x":1}}}],"edges":[]}'
        ),
      /forbidden property "__proto__"/i,
      'Reject __proto__ key in imported JSON'
    );

    // Ensure no dynamic code execution constructs exist in import/storage files
    const root = process.cwd();
    for (const rel of [
      'src/utils/import/types.ts',
      'src/utils/import/sanitizer.ts',
      'src/utils/import/adapters.ts',
      'src/utils/import/blockRegistry.ts',
      'src/utils/import/edgeNormalizer.ts',
      'src/utils/import/importEngine.ts',
      'src/utils/storage.ts',
      'src/utils/exportUtils.ts',
    ]) {
      const content = fs.readFileSync(path.join(root, rel), 'utf8');
      assert(!/\beval\s*\(/.test(content), `${rel} must not use eval()`);
      assert(!/\bnew\s+Function\b/.test(content), `${rel} must not use new Function`);
    }
  }
);

runTest(
  '8. Existing valid native imports (wrapped, unwrapped, validateAndSanitizeProject) preserve behavior',
  () => {
    const rawProject = {
      id: 'p_native',
      name: 'Native Conditional',
      description: 'Already valid',
      nodes: [
        { id: 's1', type: 'flowchartNode', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
        {
          id: 'i1',
          type: 'flowchartNode',
          position: { x: 0, y: 120 },
          data: {
            blockType: 'ifElse',
            label: 'Check',
            conditionMode: 'structured',
            conditionVariable: 'x',
            conditionOperator: '>',
            conditionValue: '5',
          },
        },
        { id: 'e1', type: 'flowchartNode', position: { x: -80, y: 260 }, data: { blockType: 'end', label: 'End T' } },
        { id: 'e2', type: 'flowchartNode', position: { x: 80, y: 260 }, data: { blockType: 'end', label: 'End F' } },
      ],
      edges: [
        { id: 'ed1', source: 's1', target: 'i1', sourceHandle: 'out', targetHandle: 'in', type: 'smoothstep' },
        { id: 'ed2', source: 'i1', target: 'e1', sourceHandle: 'true', targetHandle: 'in', label: 'TRUE', type: 'smoothstep' },
        { id: 'ed3', source: 'i1', target: 'e2', sourceHandle: 'false', targetHandle: 'in', label: 'FALSE', type: 'smoothstep' },
      ],
    };

    const imported = parseImportedProjectJson(
      JSON.stringify({ schema: 'logic-builder-project-v1', project: rawProject })
    );
    assertEqual(imported.nodes[1].data.blockType, 'ifElse', 'Native ifElse preserved');
    assertEqual(imported.edges[1].label, 'TRUE', 'Native edge label preserved');

    const directSanitized = validateAndSanitizeProject(rawProject, 'import');
    assertEqual(directSanitized.nodes.length, 4, 'Direct validateAndSanitizeProject works');
  }
);

const passedCount = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed);

for (const r of results) {
  if (r.passed) {
    console.log(`PASS  ${r.name}`);
  } else {
    console.error(`FAIL  ${r.name}: ${r.error}`);
  }
}

console.log(`\nImport Compatibility Summary: ${passedCount}/${results.length} passed, ${failed.length} failed.`);
if (failed.length > 0) {
  throw new Error(`${failed.length} import compatibility test(s) failed.`);
}
