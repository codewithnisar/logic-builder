import { QUICK_TEMPLATES } from '../src/data/templates';
import {
  createInitialExecutionState,
  initializeExecution,
  stepExecution,
  submitPendingInput,
} from '../src/engine/executionEngine';
import {
  evaluateExpression,
  executeAssignmentStatement,
  isReservedIdentifier,
  isValidIdentifier,
} from '../src/engine/expressionParser';
import { validateFlowchart } from '../src/engine/validator';
import type { FlowchartNode, FlowchartProject } from '../src/types/flowchart';
import { parseImportedProjectJson } from '../src/utils/exportUtils';
import {
  DEFAULT_SETTINGS,
  createBlankProject,
  flushDirtyDraft,
  loadProjects,
  loadSettings,
  saveProjects,
  shouldConfirmUnsavedDiscard,
  type EditorDraftSnapshot,
} from '../src/utils/storage';

// Install deterministic in-memory localStorage for Node test execution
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

// ---------------------------------------------------------------------------
// H1 Regression Tests: Prototype-Chain Variable Leakage & Reserved Identifiers
// ---------------------------------------------------------------------------

runTest('1. toString variable lookup throws while toString() helper still works', () => {
  assertThrows(
    () => evaluateExpression('toString', {}),
    /Variable "toString" is not defined/i,
    'toString variable lookup'
  );
  assertEqual(
    evaluateExpression('toString(42)', {}),
    '42',
    'toString() built-in function should still work'
  );
  assertEqual(
    evaluateExpression('toString(num)', { num: 7 }),
    '7',
    'toString(num) built-in function with variable should work'
  );
});

runTest('2. constructor variable lookup throws clear error', () => {
  assertThrows(
    () => evaluateExpression('constructor', {}),
    /Variable "constructor" is not defined/i,
    'constructor variable lookup'
  );
  assertThrows(
    () => evaluateExpression('constructor', { x: 1 }),
    /Variable "constructor" is not defined/i,
    'constructor lookup with non-empty scope'
  );
});

runTest('3. valueOf variable lookup throws clear error', () => {
  assertThrows(
    () => evaluateExpression('valueOf', {}),
    /Variable "valueOf" is not defined/i,
    'valueOf variable lookup'
  );
  assertThrows(
    () => evaluateExpression('hasOwnProperty', {}),
    /Variable "hasOwnProperty" is not defined/i,
    'hasOwnProperty variable lookup'
  );
});

runTest('4. __proto__ assignment is rejected', () => {
  assertEqual(isValidIdentifier('__proto__'), false, '__proto__ must be invalid identifier');
  assertThrows(
    () => executeAssignmentStatement('__proto__', '123', {}),
    /reserved identifier "__proto__"/i,
    '__proto__ assignment'
  );
  assertThrows(
    () => evaluateExpression('__proto__', {}),
    /Variable "__proto__" is not defined/i,
    '__proto__ lookup'
  );
});

runTest('5. Reserved identifier rejection across parser and validator', () => {
  const reserved = [
    '__proto__',
    'constructor',
    'prototype',
    'toString',
    'valueOf',
    'hasOwnProperty',
    'isPrototypeOf',
    'propertyIsEnumerable',
    'toLocaleString',
    'true',
    'false',
    'and',
    'or',
    'not',
  ];
  for (const ident of reserved) {
    assertEqual(isReservedIdentifier(ident), true, `${ident} should be reserved`);
    assertEqual(isValidIdentifier(ident), false, `${ident} should not be valid identifier`);
    assertThrows(
      () => executeAssignmentStatement(ident, '1', {}),
      /reserved identifier/i,
      `Assignment to ${ident}`
    );
  }

  // Validator also rejects reserved identifier used in Variable block
  const nodes: FlowchartNode[] = [
    { id: 's1', type: 'flowchartNode', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
    {
      id: 'v1',
      type: 'flowchartNode',
      position: { x: 0, y: 100 },
      data: { blockType: 'variable', label: 'Bad Var', variableName: 'constructor', initialValue: '1' },
    },
    { id: 'e1', type: 'flowchartNode', position: { x: 0, y: 200 }, data: { blockType: 'end', label: 'End' } },
  ];
  const edges = [
    { id: 'edge1', source: 's1', target: 'v1', sourceHandle: 'out', targetHandle: 'in' },
    { id: 'edge2', source: 'v1', target: 'e1', sourceHandle: 'out', targetHandle: 'in' },
  ];
  const valResult = validateFlowchart(nodes, edges);
  assertEqual(valResult.valid, false, 'Validator must reject reserved variable name');
});

runTest('6. Valid variable lookup and assignment work as expected', () => {
  assertEqual(isValidIdentifier('score_1'), true, 'score_1 should be valid');
  const assigned = executeAssignmentStatement('score_1', '10 + 5', {});
  assertEqual(assigned.variable, 'score_1', 'Assigned variable name matches');
  assertEqual(assigned.value, 15, 'Assigned value matches');
  assertEqual(
    evaluateExpression('score_1 * 2 + bonus', { score_1: 15, bonus: 3 }),
    33,
    'Valid variable arithmetic expression works'
  );
});

// ---------------------------------------------------------------------------
// H3 Regression Tests: Strict Data Validation (Import & LocalStorage)
// ---------------------------------------------------------------------------

function makeValidProjectJson(wrapped = true): string {
  const project = {
    id: 'p_valid',
    name: 'Valid Diagram',
    description: 'Clean test project',
    nodes: [
      { id: 'n1', type: 'flowchartNode', position: { x: 100, y: 50 }, data: { blockType: 'start', label: 'Start' } },
      { id: 'n2', type: 'flowchartNode', position: { x: 100, y: 180 }, data: { blockType: 'output', label: 'Say Hi', outputExpression: '"Hi"' } },
      { id: 'n3', type: 'flowchartNode', position: { x: 100, y: 310 }, data: { blockType: 'end', label: 'End' } },
    ],
    edges: [
      { id: 'e1', source: 'n1', target: 'n2', sourceHandle: 'out', targetHandle: 'in', type: 'smoothstep' },
      { id: 'e2', source: 'n2', target: 'n3', sourceHandle: 'out', targetHandle: 'in', type: 'smoothstep' },
    ],
  };
  return JSON.stringify(wrapped ? { schema: 'logic-builder-project-v1', project } : project);
}

runTest('7. Valid imported diagram parses cleanly', () => {
  const wrapped = parseImportedProjectJson(makeValidProjectJson(true));
  assertEqual(wrapped.name, 'Valid Diagram', 'Wrapped project name preserved');
  assertEqual(wrapped.nodes.length, 3, 'Wrapped project nodes preserved');
  assertEqual(wrapped.edges.length, 2, 'Wrapped project edges preserved');

  const raw = parseImportedProjectJson(makeValidProjectJson(false));
  assertEqual(raw.name, 'Valid Diagram', 'Unwrapped project name preserved');
  assertEqual(raw.nodes.length, 3, 'Unwrapped project nodes preserved');
});

runTest('8. Null node import is rejected safely', () => {
  const payload = JSON.stringify({
    name: 'Null Node Test',
    nodes: [null],
    edges: [],
  });
  assertThrows(
    () => parseImportedProjectJson(payload),
    /Invalid node at index 0: expected an object/i,
    'Null node import'
  );
});

runTest('9. Primitive node import is rejected safely', () => {
  const numPayload = JSON.stringify({
    name: 'Primitive Num Node',
    nodes: [123],
    edges: [],
  });
  assertThrows(
    () => parseImportedProjectJson(numPayload),
    /Invalid node at index 0: expected an object/i,
    'Numeric primitive node import'
  );

  const strPayload = JSON.stringify({
    name: 'Primitive Str Node',
    nodes: ['hello'],
    edges: [],
  });
  assertThrows(
    () => parseImportedProjectJson(strPayload),
    /Invalid node at index 0: expected an object/i,
    'String primitive node import'
  );
});

runTest('10. Invalid block type is rejected', () => {
  const payload = JSON.stringify({
    name: 'Bad Block Type',
    nodes: [
      { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'evalHack', label: 'Evil' } },
    ],
    edges: [],
  });
  assertThrows(
    () => parseImportedProjectJson(payload),
    /unsupported blockType/i,
    'Invalid blockType import'
  );
});

runTest('11. Missing node position is rejected', () => {
  const missingPos = JSON.stringify({
    name: 'Missing Pos',
    nodes: [
      { id: 'n1', data: { blockType: 'start', label: 'Start' } },
    ],
    edges: [],
  });
  assertThrows(
    () => parseImportedProjectJson(missingPos),
    /missing position object/i,
    'Missing position object'
  );

  const badCoord = JSON.stringify({
    name: 'Bad Coords',
    nodes: [
      { id: 'n1', position: { x: '10', y: 20 }, data: { blockType: 'start', label: 'Start' } },
    ],
    edges: [],
  });
  assertThrows(
    () => parseImportedProjectJson(badCoord),
    /position x and y must be finite numbers/i,
    'Non-numeric position coordinate'
  );
});

runTest('12. Missing edge source/target or unknown node reference is rejected', () => {
  const missingSource = JSON.stringify({
    name: 'Missing Edge Source',
    nodes: [
      { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
    ],
    edges: [{ id: 'e1', target: 'n1' }],
  });
  assertThrows(
    () => parseImportedProjectJson(missingSource),
    /missing source node ID/i,
    'Missing edge source'
  );

  const missingTarget = JSON.stringify({
    name: 'Missing Edge Target',
    nodes: [
      { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
    ],
    edges: [{ id: 'e1', source: 'n1' }],
  });
  assertThrows(
    () => parseImportedProjectJson(missingTarget),
    /missing target node ID/i,
    'Missing edge target'
  );

  const danglingTarget = JSON.stringify({
    name: 'Dangling Edge Target',
    nodes: [
      { id: 'n1', position: { x: 0, y: 0 }, data: { blockType: 'start', label: 'Start' } },
    ],
    edges: [{ id: 'e1', source: 'n1', target: 'nonexistent' }],
  });
  assertThrows(
    () => parseImportedProjectJson(danglingTarget),
    /does not exist/i,
    'Unknown target node reference'
  );
});

runTest('13. Malformed LocalStorage projects safely degrade without crashing', () => {
  storageMap.clear();
  storageMap.set('logic_builder_projects_v1', '{not valid json');
  assertEqual(loadProjects().length, 0, 'Corrupted JSON string returns empty array');

  storageMap.set('logic_builder_projects_v1', '"just-a-string"');
  assertEqual(loadProjects().length, 0, 'Non-array JSON returns empty array');

  const validProj = createBlankProject('Surviving Project');
  storageMap.set(
    'logic_builder_projects_v1',
    JSON.stringify([
      null,
      42,
      { id: 'bad', name: 'Bad', nodes: [null], edges: [] },
      validProj,
    ])
  );
  const loaded = loadProjects();
  assertEqual(loaded.length, 1, 'Valid project preserved while malformed entries skipped');
  assertEqual(loaded[0].name, 'Surviving Project', 'Preserved project name matches');
});

runTest('14. Malformed LocalStorage settings return safe defaults without spreading string keys', () => {
  storageMap.clear();
  storageMap.set('logic_builder_settings_v1', '{broken-json');
  assertEqual(JSON.stringify(loadSettings()), JSON.stringify(DEFAULT_SETTINGS), 'Invalid JSON falls back to defaults');

  storageMap.set('logic_builder_settings_v1', '"corrupted"');
  const fromStr = loadSettings();
  assertEqual('0' in (fromStr as unknown as Record<string, unknown>), false, 'String indices must NOT be spread into settings');
  assertEqual(JSON.stringify(fromStr), JSON.stringify(DEFAULT_SETTINGS), 'Primitive string settings falls back to defaults');

  storageMap.set('logic_builder_settings_v1', '["light", true]');
  assertEqual(JSON.stringify(loadSettings()), JSON.stringify(DEFAULT_SETTINGS), 'Array settings falls back to defaults');

  storageMap.set(
    'logic_builder_settings_v1',
    JSON.stringify({ theme: 'light', gridSize: 'invalid', autoSave: false, executionSpeedMs: 999999 })
  );
  const partial = loadSettings();
  assertEqual(partial.theme, 'light', 'Valid field preserved');
  assertEqual(partial.autoSave, false, 'Valid boolean field preserved');
  assertEqual(partial.gridSize, DEFAULT_SETTINGS.gridSize, 'Invalid gridSize falls back to default');
  assertEqual(partial.executionSpeedMs, DEFAULT_SETTINGS.executionSpeedMs, 'Out-of-range executionSpeedMs falls back to default');
});

// ---------------------------------------------------------------------------
// H2 Regression Tests: Unsaved Edit Data Loss Prevention
// ---------------------------------------------------------------------------

runTest('15. Autosave flushes pending dirty edits before switching views without duplicate saves', () => {
  storageMap.clear();
  const initial = createBlankProject('Before View Switch');
  let stored: FlowchartProject[] = [initial];
  saveProjects(stored);

  const editedNodes = initial.nodes.map((n, idx) =>
    idx === 0 ? { ...n, position: { x: 420, y: 120 } } : n
  );
  const draft: EditorDraftSnapshot = {
    project: initial,
    projectName: 'Edited Before Switch',
    nodes: editedNodes,
    edges: initial.edges,
    isDirty: true,
  };

  let saveCalls = 0;
  const onSaveProject = (updated: FlowchartProject) => {
    saveCalls++;
    stored = stored.map((p) => (p.id === updated.id ? updated : p));
    saveProjects(stored);
  };

  // Simulates unmount cleanup when navigating from Editor -> Dashboard
  const flushedFirst = flushDirtyDraft(draft, true, onSaveProject);
  assertEqual(flushedFirst, true, 'First flush should save dirty draft');
  assertEqual(draft.isDirty, false, 'isDirty cleared after flush');
  assertEqual(saveCalls, 1, 'Exactly one save call performed');

  // Second flush (e.g. cleanup/debounce race) must not trigger duplicate save
  const flushedSecond = flushDirtyDraft(draft, true, onSaveProject);
  assertEqual(flushedSecond, false, 'Clean draft should not flush again');
  assertEqual(saveCalls, 1, 'Duplicate save avoided');

  const reloaded = loadProjects();
  assertEqual(reloaded[0].name, 'Edited Before Switch', 'Edited name persisted across view switch');
  assertEqual(reloaded[0].nodes[0].position.x, 420, 'Edited node position persisted across view switch');
});

runTest('16. Autosave preserves outgoing edits before creating a new diagram', () => {
  storageMap.clear();
  const projectA = createBlankProject('Project A');
  let stored: FlowchartProject[] = [projectA];
  saveProjects(stored);

  const draftA: EditorDraftSnapshot = {
    project: projectA,
    projectName: 'Project A Edited',
    nodes: [
      ...projectA.nodes,
      {
        id: 'extra_node',
        type: 'flowchartNode',
        position: { x: 280, y: 180 },
        data: { blockType: 'output', label: 'New Output', outputExpression: '"Saved"' },
      },
    ],
    edges: projectA.edges,
    isDirty: true,
  };

  // Simulates clicking "New Diagram" while Project A has unsaved edits in Editor:
  // 1) App prepends projectB; 2) FlowchartEditor project.id effect flushes outgoing draftA
  const projectB = createBlankProject('Flowchart 2');
  stored = [projectB, ...stored];

  const flushed = flushDirtyDraft(draftA, true, (updated) => {
    stored = stored.map((p) => (p.id === updated.id ? updated : p));
    saveProjects(stored);
  });
  assertEqual(flushed, true, 'Outgoing Project A edits flushed on project ID switch');

  const reloaded = loadProjects();
  assertEqual(reloaded.length, 2, 'Both Project B and Project A exist');
  const savedA = reloaded.find((p) => p.id === projectA.id);
  assert(savedA !== undefined, 'Project A still exists');
  assertEqual(savedA.name, 'Project A Edited', 'Project A edited name preserved');
  assertEqual(savedA.nodes.length, 3, 'Project A added block preserved');
});

runTest('17. Unsaved changes confirmation required when autosave is disabled', () => {
  assertEqual(
    shouldConfirmUnsavedDiscard({
      currentView: 'editor',
      autoSave: false,
      hasUnsavedChanges: true,
    }),
    true,
    'Should confirm discard when in editor, autoSave=false, and dirty'
  );

  assertEqual(
    shouldConfirmUnsavedDiscard({
      currentView: 'editor',
      autoSave: true,
      hasUnsavedChanges: true,
    }),
    false,
    'Should NOT confirm when autoSave=true'
  );

  assertEqual(
    shouldConfirmUnsavedDiscard({
      currentView: 'editor',
      autoSave: false,
      hasUnsavedChanges: false,
    }),
    false,
    'Should NOT confirm when no unsaved changes exist'
  );

  assertEqual(
    shouldConfirmUnsavedDiscard({
      currentView: 'dashboard',
      autoSave: false,
      hasUnsavedChanges: true,
    }),
    false,
    'Should NOT confirm outside editor view'
  );

  // Verify flushDirtyDraft does NOT silently auto-save when autoSave=false
  const proj = createBlankProject('Manual Save Only');
  const draft: EditorDraftSnapshot = {
    project: proj,
    projectName: 'Should Wait For Confirmation',
    nodes: proj.nodes,
    edges: proj.edges,
    isDirty: true,
  };
  let saved = false;
  const didFlush = flushDirtyDraft(draft, false, () => {
    saved = true;
  });
  assertEqual(didFlush, false, 'flushDirtyDraft must not auto-save when autoSave=false');
  assertEqual(saved, false, 'onSaveProject must not be called when autoSave=false');
});

// ---------------------------------------------------------------------------
// All 8 Quick Templates Verification (zero regressions)
// ---------------------------------------------------------------------------

function executeTemplate(
  templateId: string,
  inputs: string[]
): { status: string; outputs: string[]; error: string | null } {
  const tpl = QUICK_TEMPLATES.find((t) => t.id === templateId);
  assert(tpl !== undefined, `Template "${templateId}" should exist`);
  const validation = validateFlowchart(tpl.nodes, tpl.edges);
  assert(validation.valid, `Template "${tpl.name}" failed validation: ${validation.errors.map((e) => e.message).join('; ')}`);

  let state = initializeExecution(tpl.nodes, tpl.edges);
  assertEqual(state.status, 'paused', `Template "${tpl.name}" should initialize to paused`);

  let inputIdx = 0;
  let guard = 0;
  while (state.status !== 'completed' && state.status !== 'error' && guard < 500) {
    guard++;
    if (state.status === 'waiting_input') {
      const val = inputs[inputIdx++] ?? state.pendingInput?.defaultValue ?? '0';
      state = submitPendingInput(state, val, tpl.nodes, tpl.edges, 'paused');
    } else {
      state = stepExecution(state, tpl.nodes, tpl.edges, 100);
    }
  }

  return {
    status: state.status,
    outputs: state.output.filter((o) => o.kind === 'output').map((o) => o.text),
    error: state.error,
  };
}

runTest('Templates: All 8 built-in templates validate and execute cleanly', () => {
  assertEqual(QUICK_TEMPLATES.length, 8, 'Expected 8 templates');

  const t1 = executeTemplate('tpl-hello-world', []);
  assertEqual(t1.status, 'completed', 'Hello World status');
  assertEqual(t1.outputs[0], 'Hello, World!', 'Hello World output');

  const t2 = executeTemplate('tpl-add-two-numbers', ['12', '8']);
  assertEqual(t2.status, 'completed', 'Add Two Numbers status');
  assertEqual(t2.outputs[0], 'Sum = 20', 'Add Two Numbers output');

  const t3 = executeTemplate('tpl-even-odd', ['7']);
  assertEqual(t3.status, 'completed', 'Even or Odd status');
  assertEqual(t3.outputs[0], '7 is Odd', 'Even or Odd output');

  const t4 = executeTemplate('tpl-find-max', ['15', '42', '27']);
  assertEqual(t4.status, 'completed', 'Find Max status');
  assertEqual(t4.outputs[0], 'Maximum number is: 42', 'Find Max output');

  const t5 = executeTemplate('tpl-simple-calculator', ['24', '*', '3']);
  assertEqual(t5.status, 'completed', 'Simple Calculator status');
  assertEqual(t5.outputs[0], '24 * 3 = 72', 'Simple Calculator output');

  const t6 = executeTemplate('tpl-multiplication-table', ['5']);
  assertEqual(t6.status, 'completed', 'Multiplication Table status');
  assertEqual(t6.outputs.length, 10, 'Multiplication Table 10 rows');
  assertEqual(t6.outputs[9], '5 x 10 = 50', 'Multiplication Table last row');

  const t7 = executeTemplate('tpl-factorial', ['5']);
  assertEqual(t7.status, 'completed', 'Factorial status');
  assertEqual(t7.outputs[0], '5! = 120', 'Factorial output');

  const t8 = executeTemplate('tpl-number-counter', []);
  assertEqual(t8.status, 'completed', 'Number Counter status');
  assertEqual(t8.outputs.length, 6, 'Number Counter outputs');
  assertEqual(t8.outputs[5], 'Finished counting!', 'Number Counter final output');
});

// Keep createInitialExecutionState referenced cleanly
assertEqual(createInitialExecutionState().status, 'idle', 'Initial execution state is idle');

// Print summary and exit with non-zero code on any failure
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
  throw new Error(`${failed.length} regression test(s) failed.`);
}
