import type {
  BlockCategory,
  BlockType,
  FlowchartNode,
  FlowchartNodeData,
} from '../types/flowchart';

export interface BlockCatalogItem {
  type: BlockType;
  category: BlockCategory;
  name: string;
  shortDesc: string;
  accentColor: string;
  hasInput: boolean;
  outputHandles: { id: string; label: string }[];
}

export const BLOCK_CATALOG: BlockCatalogItem[] = [
  // A. Basic Blocks
  {
    type: 'start',
    category: 'basic',
    name: 'Start',
    shortDesc: 'Entry point of flowchart execution',
    accentColor: '#22C55E',
    hasInput: false,
    outputHandles: [{ id: 'out', label: 'Next' }],
  },
  {
    type: 'end',
    category: 'basic',
    name: 'End',
    shortDesc: 'Terminates flowchart execution',
    accentColor: '#EF4444',
    hasInput: true,
    outputHandles: [],
  },
  {
    type: 'input',
    category: 'basic',
    name: 'Input',
    shortDesc: 'Prompt user for a variable value',
    accentColor: '#38BDF8',
    hasInput: true,
    outputHandles: [{ id: 'out', label: 'Next' }],
  },
  {
    type: 'output',
    category: 'basic',
    name: 'Output',
    shortDesc: 'Print value or message to console',
    accentColor: '#A855F7',
    hasInput: true,
    outputHandles: [{ id: 'out', label: 'Next' }],
  },
  {
    type: 'process',
    category: 'basic',
    name: 'Process',
    shortDesc: 'Compute expression and assign result',
    accentColor: '#52647D',
    hasInput: true,
    outputHandles: [{ id: 'out', label: 'Next' }],
  },

  // B. Decision Blocks
  {
    type: 'if',
    category: 'decision',
    name: 'If',
    shortDesc: 'Branch TRUE or FALSE on condition',
    accentColor: '#F59E0B',
    hasInput: true,
    outputHandles: [
      { id: 'true', label: 'TRUE' },
      { id: 'false', label: 'FALSE' },
    ],
  },
  {
    type: 'ifElse',
    category: 'decision',
    name: 'If / Else',
    shortDesc: 'Two-way decision with explicit branches',
    accentColor: '#F59E0B',
    hasInput: true,
    outputHandles: [
      { id: 'true', label: 'TRUE' },
      { id: 'false', label: 'FALSE' },
    ],
  },
  {
    type: 'switch',
    category: 'decision',
    name: 'Switch',
    shortDesc: 'Multi-branch match on variable value',
    accentColor: '#FB923C',
    hasInput: true,
    outputHandles: [
      { id: 'case-0', label: 'Case 1' },
      { id: 'case-1', label: 'Case 2' },
      { id: 'default', label: 'Default' },
    ],
  },

  // C. Loop Blocks
  {
    type: 'forLoop',
    category: 'loop',
    name: 'For Loop',
    shortDesc: 'Counted loop with init, check, and step',
    accentColor: '#14B8A6',
    hasInput: true,
    outputHandles: [
      { id: 'body', label: 'LOOP' },
      { id: 'exit', label: 'EXIT' },
    ],
  },
  {
    type: 'whileLoop',
    category: 'loop',
    name: 'While Loop',
    shortDesc: 'Repeat body while condition holds true',
    accentColor: '#06B6D4',
    hasInput: true,
    outputHandles: [
      { id: 'body', label: 'LOOP' },
      { id: 'exit', label: 'EXIT' },
    ],
  },
  {
    type: 'doWhileLoop',
    category: 'loop',
    name: 'Do While Loop',
    shortDesc: 'Run body once, then repeat while true',
    accentColor: '#0EA5E9',
    hasInput: true,
    outputHandles: [
      { id: 'body', label: 'LOOP' },
      { id: 'exit', label: 'EXIT' },
    ],
  },

  // D. Utility Blocks
  {
    type: 'comment',
    category: 'utility',
    name: 'Comment',
    shortDesc: 'Document logic with inline notes',
    accentColor: '#94A3B8',
    hasInput: true,
    outputHandles: [{ id: 'out', label: 'Pass' }],
  },
  {
    type: 'variable',
    category: 'utility',
    name: 'Variable',
    shortDesc: 'Initialize or declare a variable',
    accentColor: '#EA580C',
    hasInput: true,
    outputHandles: [{ id: 'out', label: 'Next' }],
  },
  {
    type: 'customFunction',
    category: 'utility',
    name: 'Custom Function',
    shortDesc: 'Evaluate named formula into a variable',
    accentColor: '#EC4899',
    hasInput: true,
    outputHandles: [{ id: 'out', label: 'Next' }],
  },
];

export const CATEGORY_LABELS: Record<BlockCategory, string> = {
  basic: 'Basic Blocks',
  decision: 'Decision Blocks',
  loop: 'Loop Blocks',
  utility: 'Utility Blocks',
};

export function getCatalogItem(type: BlockType): BlockCatalogItem {
  return BLOCK_CATALOG.find((item) => item.type === type) ?? BLOCK_CATALOG[0];
}

export function createDefaultNodeData(
  type: BlockType,
  defaultMaxIterations = 100
): FlowchartNodeData {
  switch (type) {
    case 'start':
      return {
        blockType: 'start',
        label: 'Start',
        description: 'Program entry point',
      };
    case 'end':
      return {
        blockType: 'end',
        label: 'End',
        description: 'Program termination',
      };
    case 'input':
      return {
        blockType: 'input',
        label: 'Read Input',
        variableName: 'x',
        promptMessage: 'Enter a value for x',
        inputType: 'auto',
        defaultValue: '10',
      };
    case 'output':
      return {
        blockType: 'output',
        label: 'Print Output',
        outputExpression: '"Result: " + x',
      };
    case 'process':
      return {
        blockType: 'process',
        label: 'Process',
        assignmentTarget: 'result',
        expression: 'x + 1',
      };
    case 'if':
      return {
        blockType: 'if',
        label: 'If Condition',
        conditionMode: 'structured',
        conditionVariable: 'x',
        conditionOperator: '>',
        conditionValue: '0',
        conditionExpression: 'x > 0',
      };
    case 'ifElse':
      return {
        blockType: 'ifElse',
        label: 'If / Else',
        conditionMode: 'structured',
        conditionVariable: 'x',
        conditionOperator: '==',
        conditionValue: '0',
        conditionExpression: 'x == 0',
      };
    case 'switch':
      return {
        blockType: 'switch',
        label: 'Switch',
        switchVariable: 'choice',
        switchCases: [
          { id: 'case-0', matchValue: '"+"', label: 'Add' },
          { id: 'case-1', matchValue: '"-"', label: 'Subtract' },
        ],
      };
    case 'forLoop':
      return {
        blockType: 'forLoop',
        label: 'For Loop',
        loopVariable: 'i',
        loopInitialValue: '1',
        loopOperator: '<=',
        loopTargetValue: '5',
        loopStep: '1',
        maxIterations: defaultMaxIterations,
      };
    case 'whileLoop':
      return {
        blockType: 'whileLoop',
        label: 'While Loop',
        conditionMode: 'structured',
        conditionVariable: 'count',
        conditionOperator: '<=',
        conditionValue: '5',
        conditionExpression: 'count <= 5',
        maxIterations: defaultMaxIterations,
      };
    case 'doWhileLoop':
      return {
        blockType: 'doWhileLoop',
        label: 'Do While Loop',
        conditionMode: 'structured',
        conditionVariable: 'count',
        conditionOperator: '<=',
        conditionValue: '5',
        conditionExpression: 'count <= 5',
        maxIterations: defaultMaxIterations,
      };
    case 'comment':
      return {
        blockType: 'comment',
        label: 'Note',
        commentText: 'Explain this section of your algorithm here.',
      };
    case 'variable':
      return {
        blockType: 'variable',
        label: 'Set Variable',
        variableName: 'count',
        initialValue: '0',
      };
    case 'customFunction':
      return {
        blockType: 'customFunction',
        label: 'Custom Function',
        functionName: 'computeValue',
        functionParams: 'x',
        functionArgs: 'x',
        functionBodyExpr: 'x * 2',
        returnVariable: 'outputVal',
      };
  }
}

export function createFlowchartNode(
  type: BlockType,
  position: { x: number; y: number },
  defaultMaxIterations = 100
): FlowchartNode {
  const id = `node_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id,
    type: 'flowchartNode',
    position,
    data: createDefaultNodeData(type, defaultMaxIterations),
  };
}
