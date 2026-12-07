import type { Edge, Node } from '@xyflow/react';

export type BlockCategory = 'basic' | 'decision' | 'loop' | 'utility';

export type BlockType =
  | 'start'
  | 'end'
  | 'input'
  | 'output'
  | 'process'
  | 'if'
  | 'ifElse'
  | 'switch'
  | 'forLoop'
  | 'whileLoop'
  | 'doWhileLoop'
  | 'comment'
  | 'variable'
  | 'customFunction';

export type ComparisonOperator = '==' | '!=' | '>' | '<' | '>=' | '<=';

export interface SwitchCase {
  id: string;
  matchValue: string;
  label?: string;
}

export interface FlowchartNodeData extends Record<string, unknown> {
  blockType: BlockType;
  label: string;
  description?: string;

  // Input block
  variableName?: string;
  promptMessage?: string;
  inputType?: 'auto' | 'number' | 'string' | 'boolean';
  defaultValue?: string;

  // Output block
  outputExpression?: string;

  // Process block
  assignmentTarget?: string;
  expression?: string;

  // Variable block
  initialValue?: string;

  // Decision blocks (If / If-Else)
  conditionMode?: 'structured' | 'expression';
  conditionVariable?: string;
  conditionOperator?: ComparisonOperator;
  conditionValue?: string;
  conditionExpression?: string;

  // Switch block
  switchVariable?: string;
  switchCases?: SwitchCase[];

  // Loop blocks
  loopVariable?: string;
  loopInitialValue?: string;
  loopOperator?: ComparisonOperator;
  loopTargetValue?: string;
  loopStep?: string;
  maxIterations?: number;

  // Comment block
  commentText?: string;

  // Custom function block
  functionName?: string;
  functionParams?: string;
  functionArgs?: string;
  functionBodyExpr?: string;
  returnVariable?: string;
}

export type FlowchartNode = Node<FlowchartNodeData, 'flowchartNode'>;
export type FlowchartEdge = Edge<{ label?: string; branch?: string }>;

export interface FlowchartProject {
  id: string;
  name: string;
  description: string;
  nodes: FlowchartNode[];
  edges: FlowchartEdge[];
  createdAt: string;
  updatedAt: string;
  executionCount: number;
  lastExecutedAt?: string;
  templateId?: string;
}

export type AppView =
  | 'dashboard'
  | 'editor'
  | 'diagrams'
  | 'templates'
  | 'settings'
  | 'help';

export type EdgeCurveType = 'smoothstep' | 'default' | 'straight';

export interface AppSettings {
  theme: 'dark' | 'light';
  showGrid: boolean;
  snapToGrid: boolean;
  gridSize: number;
  showMinimap: boolean;
  edgeType: EdgeCurveType;
  autoSave: boolean;
  executionSpeedMs: number;
  defaultMaxIterations: number;
}

export type RuntimeValue = string | number | boolean;

export interface OutputEntry {
  id: string;
  timestamp: string;
  nodeId: string;
  nodeLabel: string;
  text: string;
  kind: 'output' | 'info' | 'error';
}

export interface ExecutionStepLog {
  step: number;
  nodeId: string;
  nodeLabel: string;
  blockType: BlockType;
  summary: string;
  variablesSnapshot: Record<string, RuntimeValue>;
  timestamp: string;
}

export interface LoopRuntimeState {
  iteration: number;
  initialized: boolean;
}

export type ExecutionStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'waiting_input'
  | 'completed'
  | 'error';

export interface PendingInputRequest {
  nodeId: string;
  nodeLabel: string;
  variableName: string;
  promptMessage: string;
  inputType: 'auto' | 'number' | 'string' | 'boolean';
  defaultValue?: string;
}

export interface ExecutionState {
  status: ExecutionStatus;
  currentNodeId: string | null;
  previousNodeId: string | null;
  activeEdgeId: string | null;
  visitedNodeIds: string[];
  visitedEdgeIds: string[];
  variables: Record<string, RuntimeValue>;
  output: OutputEntry[];
  history: ExecutionStepLog[];
  loopStates: Record<string, LoopRuntimeState>;
  totalSteps: number;
  maxTotalSteps: number;
  pendingInput: PendingInputRequest | null;
  error: string | null;
}

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning';
  nodeId?: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface QuickTemplate {
  id: string;
  name: string;
  description: string;
  category: 'Basics' | 'Conditionals' | 'Loops' | 'Algorithms';
  difficulty: 'Beginner' | 'Intermediate';
  nodes: FlowchartNode[];
  edges: FlowchartEdge[];
}
