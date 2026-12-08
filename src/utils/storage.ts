import { createFlowchartNode } from '../data/blockCatalog';
import type {
  AppSettings,
  AppView,
  BlockType,
  ComparisonOperator,
  EdgeCurveType,
  FlowchartEdge,
  FlowchartNode,
  FlowchartNodeData,
  FlowchartProject,
  QuickTemplate,
  SwitchCase,
} from '../types/flowchart';
import {
  CANONICAL_BLOCK_TYPE_SET,
  CANONICAL_BLOCK_TYPES,
  VALID_COMPARISON_OPERATORS,
} from './import/blockRegistry';
import { analyzeImportedProjectObject } from './import/importEngine';
import { FORBIDDEN_PROTOTYPE_KEYS } from './import/sanitizer';
import { ImportCompatibilityError } from './import/types';

function assertNoForbiddenPrototypeKeys(
  obj: Record<string, unknown>,
  context: string
): void {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_PROTOTYPE_KEYS.has(key)) {
      throw new Error(`Invalid ${context}: forbidden property "${key}".`);
    }
  }
}

function buildUnsupportedBlockTypeError(
  nodeId: string,
  index: number,
  blockType: unknown
): Error {
  return new Error(
    `Invalid node "${nodeId}" at index ${index}: unsupported blockType "${String(
      blockType
    )}". Supported blockTypes: ${CANONICAL_BLOCK_TYPES.join(
      ', '
    )}. Legacy/external "condition" blocks are also supported when their structure is compatible.`
  );
}

const PROJECTS_KEY = 'logic_builder_projects_v1';
const SETTINGS_KEY = 'logic_builder_settings_v1';
const EXECUTIONS_KEY = 'logic_builder_total_executions_v1';
const ACTIVE_PROJECT_KEY = 'logic_builder_active_project_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  showGrid: true,
  snapToGrid: true,
  gridSize: 20,
  showMinimap: true,
  edgeType: 'smoothstep',
  autoSave: true,
  executionSpeedMs: 450,
  defaultMaxIterations: 100,
};

const VALID_BLOCK_TYPES = CANONICAL_BLOCK_TYPE_SET;
const VALID_OPERATORS = VALID_COMPARISON_OPERATORS;

const VALID_EDGE_TYPES = new Set<EdgeCurveType>([
  'smoothstep',
  'default',
  'straight',
]);

const OPTIONAL_STRING_DATA_FIELDS: (keyof FlowchartNodeData)[] = [
  'description',
  'variableName',
  'promptMessage',
  'defaultValue',
  'outputExpression',
  'assignmentTarget',
  'expression',
  'initialValue',
  'conditionVariable',
  'conditionValue',
  'conditionExpression',
  'switchVariable',
  'loopVariable',
  'loopInitialValue',
  'loopTargetValue',
  'loopStep',
  'commentText',
  'functionName',
  'functionParams',
  'functionArgs',
  'functionBodyExpr',
  'returnVariable',
];

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validateAndSanitizeNode(
  rawNode: unknown,
  index: number
): FlowchartNode {
  if (!isPlainObject(rawNode)) {
    throw new Error(`Invalid node at index ${index}: expected an object.`);
  }

  if (typeof rawNode.id !== 'string' || rawNode.id.trim().length === 0) {
    throw new Error(`Invalid node at index ${index}: missing or invalid node ID.`);
  }

  if (!isPlainObject(rawNode.position)) {
    throw new Error(
      `Invalid node "${rawNode.id}" at index ${index}: missing position object.`
    );
  }

  const { x, y } = rawNode.position;
  if (
    typeof x !== 'number' ||
    !Number.isFinite(x) ||
    typeof y !== 'number' ||
    !Number.isFinite(y)
  ) {
    throw new Error(
      `Invalid node "${rawNode.id}" at index ${index}: position x and y must be finite numbers.`
    );
  }

  if (!isPlainObject(rawNode.data)) {
    throw new Error(
      `Invalid node "${rawNode.id}" at index ${index}: missing node data.`
    );
  }

  assertNoForbiddenPrototypeKeys(rawNode, `node "${rawNode.id}" at index ${index}`);
  assertNoForbiddenPrototypeKeys(rawNode.position, `node "${rawNode.id}" position at index ${index}`);
  assertNoForbiddenPrototypeKeys(rawNode.data, `node "${rawNode.id}" data at index ${index}`);

  const rawData = rawNode.data;
  if (
    typeof rawData.blockType !== 'string' ||
    !VALID_BLOCK_TYPES.has(rawData.blockType as BlockType)
  ) {
    throw buildUnsupportedBlockTypeError(rawNode.id, index, rawData.blockType);
  }

  if (typeof rawData.label !== 'string') {
    throw new Error(
      `Invalid node "${rawNode.id}" at index ${index}: label must be a string.`
    );
  }

  const cleanData: FlowchartNodeData = {
    blockType: rawData.blockType as BlockType,
    label: rawData.label.trim() || rawData.blockType,
  };

  for (const field of OPTIONAL_STRING_DATA_FIELDS) {
    const val = rawData[field];
    if (val !== undefined) {
      if (typeof val !== 'string') {
        throw new Error(
          `Invalid node "${rawNode.id}" property "${String(field)}": expected a string.`
        );
      }
      (cleanData as Record<string, unknown>)[field] = val;
    }
  }

  if (rawData.inputType !== undefined) {
    if (
      rawData.inputType !== 'auto' &&
      rawData.inputType !== 'number' &&
      rawData.inputType !== 'string' &&
      rawData.inputType !== 'boolean'
    ) {
      throw new Error(
        `Invalid node "${rawNode.id}": inputType must be auto, number, string, or boolean.`
      );
    }
    cleanData.inputType = rawData.inputType;
  }

  if (rawData.conditionMode !== undefined) {
    if (
      rawData.conditionMode !== 'structured' &&
      rawData.conditionMode !== 'expression'
    ) {
      throw new Error(
        `Invalid node "${rawNode.id}": conditionMode must be structured or expression.`
      );
    }
    cleanData.conditionMode = rawData.conditionMode;
  }

  if (rawData.conditionOperator !== undefined) {
    if (
      typeof rawData.conditionOperator !== 'string' ||
      !VALID_OPERATORS.has(rawData.conditionOperator as ComparisonOperator)
    ) {
      throw new Error(
        `Invalid node "${rawNode.id}": invalid conditionOperator "${String(rawData.conditionOperator)}".`
      );
    }
    cleanData.conditionOperator = rawData.conditionOperator as ComparisonOperator;
  }

  if (rawData.loopOperator !== undefined) {
    if (
      typeof rawData.loopOperator !== 'string' ||
      !VALID_OPERATORS.has(rawData.loopOperator as ComparisonOperator)
    ) {
      throw new Error(
        `Invalid node "${rawNode.id}": invalid loopOperator "${String(rawData.loopOperator)}".`
      );
    }
    cleanData.loopOperator = rawData.loopOperator as ComparisonOperator;
  }

  if (rawData.maxIterations !== undefined) {
    if (
      typeof rawData.maxIterations !== 'number' ||
      !Number.isFinite(rawData.maxIterations) ||
      rawData.maxIterations < 1
    ) {
      throw new Error(
        `Invalid node "${rawNode.id}": maxIterations must be a positive number.`
      );
    }
    cleanData.maxIterations = Math.floor(rawData.maxIterations);
  }

  if (rawData.switchCases !== undefined) {
    if (!Array.isArray(rawData.switchCases)) {
      throw new Error(
        `Invalid node "${rawNode.id}": switchCases must be an array.`
      );
    }
    const cleanCases: SwitchCase[] = [];
    for (let cIdx = 0; cIdx < rawData.switchCases.length; cIdx++) {
      const c = rawData.switchCases[cIdx];
      if (
        !isPlainObject(c) ||
        typeof c.id !== 'string' ||
        c.id.trim().length === 0 ||
        typeof c.matchValue !== 'string'
      ) {
        throw new Error(
          `Invalid switch case at index ${cIdx} on node "${rawNode.id}".`
        );
      }
      if (c.label !== undefined && typeof c.label !== 'string') {
        throw new Error(
          `Invalid switch case label at index ${cIdx} on node "${rawNode.id}".`
        );
      }
      cleanCases.push({
        id: c.id,
        matchValue: c.matchValue,
        ...(typeof c.label === 'string' ? { label: c.label } : {}),
      });
    }
    cleanData.switchCases = cleanCases;
  }

  const cleanNode: FlowchartNode = {
    id: rawNode.id,
    type: 'flowchartNode',
    position: { x, y },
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
    const mWidth =
      typeof rawNode.measured.width === 'number' &&
      Number.isFinite(rawNode.measured.width) &&
      rawNode.measured.width > 0
        ? rawNode.measured.width
        : undefined;
    const mHeight =
      typeof rawNode.measured.height === 'number' &&
      Number.isFinite(rawNode.measured.height) &&
      rawNode.measured.height > 0
        ? rawNode.measured.height
        : undefined;
    if (mWidth !== undefined || mHeight !== undefined) {
      cleanNode.measured = {
        ...(mWidth !== undefined ? { width: mWidth } : {}),
        ...(mHeight !== undefined ? { height: mHeight } : {}),
      };
    }
  }

  if (isPlainObject(rawNode.style)) {
    const sWidth =
      typeof rawNode.style.width === 'number' &&
      Number.isFinite(rawNode.style.width) &&
      rawNode.style.width > 0
        ? rawNode.style.width
        : undefined;
    const sHeight =
      typeof rawNode.style.height === 'number' &&
      Number.isFinite(rawNode.style.height) &&
      rawNode.style.height > 0
        ? rawNode.style.height
        : undefined;
    if (sWidth !== undefined || sHeight !== undefined) {
      cleanNode.style = {
        ...(sWidth !== undefined ? { width: sWidth } : {}),
        ...(sHeight !== undefined ? { height: sHeight } : {}),
      };
    }
  }

  if (typeof rawNode.zIndex === 'number' && Number.isFinite(rawNode.zIndex)) {
    cleanNode.zIndex = rawNode.zIndex;
  }

  return cleanNode;
}

export function validateAndSanitizeEdge(
  rawEdge: unknown,
  index: number,
  nodeIds: Set<string>
): FlowchartEdge {
  if (!isPlainObject(rawEdge)) {
    throw new Error(`Invalid edge at index ${index}: expected an object.`);
  }

  if (typeof rawEdge.id !== 'string' || rawEdge.id.trim().length === 0) {
    throw new Error(`Invalid edge at index ${index}: missing or invalid edge ID.`);
  }

  if (typeof rawEdge.source !== 'string' || rawEdge.source.trim().length === 0) {
    throw new Error(
      `Invalid edge "${rawEdge.id}" at index ${index}: missing source node ID.`
    );
  }

  if (typeof rawEdge.target !== 'string' || rawEdge.target.trim().length === 0) {
    throw new Error(
      `Invalid edge "${rawEdge.id}" at index ${index}: missing target node ID.`
    );
  }

  if (!nodeIds.has(rawEdge.source)) {
    throw new Error(
      `Invalid edge "${rawEdge.id}" at index ${index}: source node "${rawEdge.source}" does not exist.`
    );
  }

  if (!nodeIds.has(rawEdge.target)) {
    throw new Error(
      `Invalid edge "${rawEdge.id}" at index ${index}: target node "${rawEdge.target}" does not exist.`
    );
  }

  if (
    rawEdge.sourceHandle !== undefined &&
    rawEdge.sourceHandle !== null &&
    typeof rawEdge.sourceHandle !== 'string'
  ) {
    throw new Error(
      `Invalid edge "${rawEdge.id}" at index ${index}: sourceHandle must be a string.`
    );
  }

  if (
    rawEdge.targetHandle !== undefined &&
    rawEdge.targetHandle !== null &&
    typeof rawEdge.targetHandle !== 'string'
  ) {
    throw new Error(
      `Invalid edge "${rawEdge.id}" at index ${index}: targetHandle must be a string.`
    );
  }

  if (
    rawEdge.label !== undefined &&
    rawEdge.label !== null &&
    typeof rawEdge.label !== 'string'
  ) {
    throw new Error(
      `Invalid edge "${rawEdge.id}" at index ${index}: label must be a string.`
    );
  }

  const edgeType =
    typeof rawEdge.type === 'string' &&
    VALID_EDGE_TYPES.has(rawEdge.type as EdgeCurveType)
      ? (rawEdge.type as EdgeCurveType)
      : 'smoothstep';

  const cleanEdge: FlowchartEdge = {
    id: rawEdge.id,
    source: rawEdge.source,
    target: rawEdge.target,
    sourceHandle:
      typeof rawEdge.sourceHandle === 'string' ? rawEdge.sourceHandle : 'out',
    targetHandle:
      typeof rawEdge.targetHandle === 'string' ? rawEdge.targetHandle : 'in',
    type: edgeType,
  };

  if (typeof rawEdge.label === 'string' && rawEdge.label.length > 0) {
    cleanEdge.label = rawEdge.label;
  }

  if (isPlainObject(rawEdge.data)) {
    cleanEdge.data = {
      ...(typeof rawEdge.data.label === 'string'
        ? { label: rawEdge.data.label }
        : {}),
      ...(typeof rawEdge.data.branch === 'string'
        ? { branch: rawEdge.data.branch }
        : {}),
    };
  }

  return cleanEdge;
}

export function validateAndSanitizeProject(
  candidate: unknown,
  mode: 'import' | 'storage'
): FlowchartProject {
  if (!isPlainObject(candidate)) {
    throw new Error('Invalid project payload: expected a JSON object.');
  }

  if (mode === 'import') {
    const report = analyzeImportedProjectObject(candidate);
    if (!report.ok || !report.project) {
      const msg = report.errors[0]?.message ?? 'Invalid project payload.';
      throw new ImportCompatibilityError(msg, report);
    }
    return report.project;
  }

  if (candidate.name !== undefined && typeof candidate.name !== 'string') {
    throw new Error('Invalid project metadata: "name" must be a string.');
  }

  if (
    candidate.description !== undefined &&
    typeof candidate.description !== 'string'
  ) {
    throw new Error('Invalid project metadata: "description" must be a string.');
  }

  if (!Array.isArray(candidate.nodes)) {
    throw new Error('Invalid project: "nodes" must be an array.');
  }

  if (!Array.isArray(candidate.edges)) {
    throw new Error('Invalid project: "edges" must be an array.');
  }

  const cleanNodes: FlowchartNode[] = [];
  const nodeIds = new Set<string>();
  for (let i = 0; i < candidate.nodes.length; i++) {
    const node = validateAndSanitizeNode(candidate.nodes[i], i);
    if (nodeIds.has(node.id)) {
      throw new Error(`Duplicate node ID "${node.id}" at index ${i}.`);
    }
    nodeIds.add(node.id);
    cleanNodes.push(node);
  }

  const cleanEdges: FlowchartEdge[] = [];
  const edgeIds = new Set<string>();
  for (let i = 0; i < candidate.edges.length; i++) {
    const edge = validateAndSanitizeEdge(candidate.edges[i], i, nodeIds);
    if (edgeIds.has(edge.id)) {
      throw new Error(`Duplicate edge ID "${edge.id}" at index ${i}.`);
    }
    edgeIds.add(edge.id);
    cleanEdges.push(edge);
  }

  const now = new Date().toISOString();
  const id =
    typeof candidate.id === 'string' && candidate.id.trim().length > 0
      ? candidate.id
      : `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  const name =
    typeof candidate.name === 'string' && candidate.name.trim().length > 0
      ? candidate.name.trim()
      : 'Untitled Flowchart';

  const description =
    typeof candidate.description === 'string' ? candidate.description : '';

  const createdAt =
    typeof candidate.createdAt === 'string' &&
    !Number.isNaN(Date.parse(candidate.createdAt))
      ? candidate.createdAt
      : now;

  const updatedAt =
    typeof candidate.updatedAt === 'string' &&
    !Number.isNaN(Date.parse(candidate.updatedAt))
      ? candidate.updatedAt
      : now;

  const executionCount =
    typeof candidate.executionCount === 'number' &&
    Number.isFinite(candidate.executionCount) &&
    candidate.executionCount >= 0
      ? Math.floor(candidate.executionCount)
      : 0;

  return {
    id,
    name,
    description,
    nodes: cleanNodes,
    edges: cleanEdges,
    createdAt,
    updatedAt,
    executionCount,
    ...(typeof candidate.lastExecutedAt === 'string'
      ? { lastExecutedAt: candidate.lastExecutedAt }
      : {}),
    ...(typeof candidate.templateId === 'string'
      ? { templateId: candidate.templateId }
      : {}),
  };
}

export function validateAndSanitizeSettings(raw: unknown): AppSettings {
  if (!isPlainObject(raw)) {
    return { ...DEFAULT_SETTINGS };
  }

  return {
    theme:
      raw.theme === 'dark' || raw.theme === 'light'
        ? raw.theme
        : DEFAULT_SETTINGS.theme,
    showGrid:
      typeof raw.showGrid === 'boolean'
        ? raw.showGrid
        : DEFAULT_SETTINGS.showGrid,
    snapToGrid:
      typeof raw.snapToGrid === 'boolean'
        ? raw.snapToGrid
        : DEFAULT_SETTINGS.snapToGrid,
    gridSize:
      typeof raw.gridSize === 'number' &&
      Number.isFinite(raw.gridSize) &&
      raw.gridSize >= 8 &&
      raw.gridSize <= 64
        ? Math.round(raw.gridSize)
        : DEFAULT_SETTINGS.gridSize,
    showMinimap:
      typeof raw.showMinimap === 'boolean'
        ? raw.showMinimap
        : DEFAULT_SETTINGS.showMinimap,
    edgeType:
      typeof raw.edgeType === 'string' &&
      VALID_EDGE_TYPES.has(raw.edgeType as EdgeCurveType)
        ? (raw.edgeType as EdgeCurveType)
        : DEFAULT_SETTINGS.edgeType,
    autoSave:
      typeof raw.autoSave === 'boolean'
        ? raw.autoSave
        : DEFAULT_SETTINGS.autoSave,
    executionSpeedMs:
      typeof raw.executionSpeedMs === 'number' &&
      Number.isFinite(raw.executionSpeedMs) &&
      raw.executionSpeedMs >= 50 &&
      raw.executionSpeedMs <= 5000
        ? Math.round(raw.executionSpeedMs)
        : DEFAULT_SETTINGS.executionSpeedMs,
    defaultMaxIterations:
      typeof raw.defaultMaxIterations === 'number' &&
      Number.isFinite(raw.defaultMaxIterations) &&
      raw.defaultMaxIterations >= 1 &&
      raw.defaultMaxIterations <= 5000
        ? Math.floor(raw.defaultMaxIterations)
        : DEFAULT_SETTINGS.defaultMaxIterations,
  };
}

export function loadProjects(): FlowchartProject[] {
  try {
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const validProjects: FlowchartProject[] = [];
    for (const item of parsed) {
      try {
        validProjects.push(validateAndSanitizeProject(item, 'storage'));
      } catch {
        // Skip corrupted stored project entry without crashing the application
      }
    }
    return validProjects;
  } catch {
    return [];
  }
}

export function saveProjects(projects: FlowchartProject[]): void {
  localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed: unknown = JSON.parse(raw);
    return validateAndSanitizeSettings(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadTotalExecutions(): number {
  try {
    const raw = localStorage.getItem(EXECUTIONS_KEY);
    if (!raw) return 0;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function saveTotalExecutions(count: number): void {
  localStorage.setItem(EXECUTIONS_KEY, String(Math.max(0, count)));
}

export function loadActiveProjectId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_PROJECT_KEY);
  } catch {
    return null;
  }
}

export function saveActiveProjectId(id: string | null): void {
  if (id) {
    localStorage.setItem(ACTIVE_PROJECT_KEY, id);
  } else {
    localStorage.removeItem(ACTIVE_PROJECT_KEY);
  }
}

export function createBlankProject(
  name = 'Untitled Flowchart',
  defaultMaxIterations = 100
): FlowchartProject {
  const now = new Date().toISOString();
  const startNode = createFlowchartNode(
    'start',
    { x: 280, y: 80 },
    defaultMaxIterations
  );
  const endNode = createFlowchartNode(
    'end',
    { x: 280, y: 280 },
    defaultMaxIterations
  );
  return {
    id: `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    description: 'Custom visual flowchart',
    nodes: [startNode, endNode],
    edges: [
      {
        id: `edge_${Date.now().toString(36)}`,
        source: startNode.id,
        target: endNode.id,
        sourceHandle: 'out',
        targetHandle: 'in',
        type: 'smoothstep',
      },
    ],
    createdAt: now,
    updatedAt: now,
    executionCount: 0,
  };
}

export function createProjectFromTemplate(
  template: QuickTemplate
): FlowchartProject {
  const now = new Date().toISOString();
  return {
    id: `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: template.name,
    description: template.description,
    nodes: JSON.parse(JSON.stringify(template.nodes)),
    edges: JSON.parse(JSON.stringify(template.edges)),
    createdAt: now,
    updatedAt: now,
    executionCount: 0,
    templateId: template.id,
  };
}

export function duplicateProjectRecord(
  project: FlowchartProject
): FlowchartProject {
  const now = new Date().toISOString();
  return {
    ...JSON.parse(JSON.stringify(project)),
    id: `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: `${project.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
    executionCount: 0,
    lastExecutedAt: undefined,
  };
}

export function clearAllStorageData(): void {
  localStorage.removeItem(PROJECTS_KEY);
  localStorage.removeItem(ACTIVE_PROJECT_KEY);
  localStorage.removeItem(EXECUTIONS_KEY);
}

export interface EditorDraftSnapshot {
  project: FlowchartProject;
  projectName: string;
  nodes: FlowchartNode[];
  edges: FlowchartEdge[];
  isDirty: boolean;
}

export function buildSavedProjectSnapshot(
  project: FlowchartProject,
  projectName: string,
  nodes: FlowchartNode[],
  edges: FlowchartEdge[]
): FlowchartProject {
  const trimmedName = projectName.trim() || 'Untitled Flowchart';
  return {
    ...project,
    name: trimmedName,
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
  };
}

export function flushDirtyDraft(
  draft: EditorDraftSnapshot,
  autoSave: boolean,
  onSaveProject: (updated: FlowchartProject) => void
): boolean {
  if (!autoSave || !draft.isDirty) {
    return false;
  }
  const updated = buildSavedProjectSnapshot(
    draft.project,
    draft.projectName,
    draft.nodes,
    draft.edges
  );
  draft.isDirty = false;
  onSaveProject(updated);
  return true;
}

export function shouldConfirmUnsavedDiscard(params: {
  currentView: AppView;
  autoSave: boolean;
  hasUnsavedChanges: boolean;
}): boolean {
  return (
    params.currentView === 'editor' &&
    !params.autoSave &&
    params.hasUnsavedChanges
  );
}
