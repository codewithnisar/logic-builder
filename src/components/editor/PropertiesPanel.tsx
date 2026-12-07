import { useId } from 'react';
import { Copy, Plus, Trash2, X } from 'lucide-react';
import { getCatalogItem } from '../../data/blockCatalog';
import type { PropertyEditOptions } from '../../engine/historyManager';
import {
  isBuiltInFunctionName,
  isValidIdentifier,
  parseFunctionParameterList,
  splitArgumentExpressions,
  validateExpressionSyntax,
} from '../../engine/expressionParser';
import type {
  ComparisonOperator,
  FlowchartEdge,
  FlowchartNode,
  FlowchartNodeData,
  SwitchCase,
} from '../../types/flowchart';

interface PropertiesPanelProps {
  selectedNode: FlowchartNode | null;
  selectedEdge: FlowchartEdge | null;
  onUpdateNodeData: (
    nodeId: string,
    patch: Partial<FlowchartNodeData>,
    options?: PropertyEditOptions
  ) => void;
  onDuplicateNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;
  onUpdateEdgeLabel: (
    edgeId: string,
    label: string,
    options?: PropertyEditOptions
  ) => void;
  onCommitPropertyTransaction?: () => void;
}

const OPERATORS: { value: ComparisonOperator; label: string }[] = [
  { value: '==', label: 'Equal (==)' },
  { value: '!=', label: 'Not Equal (!=)' },
  { value: '>', label: 'Greater Than (>)' },
  { value: '<', label: 'Less Than (<)' },
  { value: '>=', label: 'Greater or Equal (>=)' },
  { value: '<=', label: 'Less or Equal (<=)' },
];

function FieldError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" aria-live="polite" className="mt-1 text-[11px] text-red-500 leading-snug">
      {message}
    </p>
  );
}

const inputCls =
  'w-full px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B] text-slate-900 dark:text-[#F8FAFC] focus:outline-none focus:border-[#F97316]';

const monoInputCls = `${inputCls} font-mono`;

const labelCls = 'block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1';

export function PropertiesPanel({
  selectedNode,
  selectedEdge,
  onUpdateNodeData,
  onDuplicateNode,
  onDeleteNode,
  onDeleteEdge,
  onUpdateEdgeLabel,
  onCommitPropertyTransaction,
}: PropertiesPanelProps) {
  const instanceId = useId();

  if (!selectedNode && selectedEdge) {
    const safeEdgeKey = selectedEdge.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const edgeLabelId = `${instanceId}-edge-${safeEdgeKey}-label`;
    return (
      <div className="p-4 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-[#26344B]">
          <div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Connection</div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F8FAFC]">
              Selected Arrow
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onDeleteEdge(selectedEdge.id)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg text-red-500 hover:bg-red-500/10 border border-red-500/30 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>

        <div>
          <label htmlFor={edgeLabelId} className={labelCls}>
            Branch / Arrow Label
          </label>
          <input
            id={edgeLabelId}
            type="text"
            value={typeof selectedEdge.label === 'string' ? selectedEdge.label : ''}
            onChange={(e) =>
              onUpdateEdgeLabel(selectedEdge.id, e.target.value, {
                transactionKey: `edge:${selectedEdge.id}:label`,
              })
            }
            onBlur={() => onCommitPropertyTransaction?.()}
            placeholder="Optional arrow label"
            className={inputCls}
          />
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <div>
            Source handle:{' '}
            <span className="font-mono text-slate-700 dark:text-slate-200">
              {selectedEdge.sourceHandle || 'out'}
            </span>
          </div>
          <div>
            Tip: Drag either endpoint of a selected arrow on the canvas to reconnect it, or press
            Delete to remove it.
          </div>
        </div>
      </div>
    );
  }

  if (!selectedNode) {
    return (
      <div className="p-6 text-center space-y-2">
        <div className="text-sm font-medium text-slate-900 dark:text-[#F8FAFC]">
          No Block Selected
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Click any block or connection arrow on the canvas to inspect and edit its logic
          properties.
        </p>
      </div>
    );
  }

  const data = selectedNode.data;
  const catalog = getCatalogItem(data.blockType);
  const safeNodeKey = selectedNode.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fid = (field: string) => `${instanceId}-node-${safeNodeKey}-${field}`;

  const update = (
    patch: Partial<FlowchartNodeData>,
    options?: PropertyEditOptions
  ) => {
    onUpdateNodeData(selectedNode.id, patch, options);
  };

  const commitTx = () => {
    onCommitPropertyTransaction?.();
  };

  const handleSwitchCaseUpdate = (
    idx: number,
    patch: Partial<SwitchCase>,
    fieldKey: string
  ) => {
    const cases = [...(data.switchCases ?? [])];
    const targetCase = cases[idx];
    if (!targetCase) return;
    cases[idx] = { ...targetCase, ...patch };
    update(
      { switchCases: cases },
      { transactionKey: `node:${selectedNode.id}:switchCase:${targetCase.id}:${fieldKey}` }
    );
  };

  const handleAddSwitchCase = () => {
    const cases = [...(data.switchCases ?? [])];
    const nextIdx = cases.length;
    cases.push({
      id: `case-${Date.now().toString(36)}_${nextIdx}`,
      matchValue: `"${nextIdx + 1}"`,
      label: `Case ${nextIdx + 1}`,
    });
    update({ switchCases: cases }, { discrete: true });
  };

  const handleRemoveSwitchCase = (idx: number) => {
    const cases = [...(data.switchCases ?? [])];
    if (cases.length <= 1) return;
    cases.splice(idx, 1);
    update({ switchCases: cases }, { discrete: true });
  };

  return (
    <div className="p-4 space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200 dark:border-[#26344B]">
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {catalog.name} · <span className="font-mono">{selectedNode.id.slice(0, 10)}</span>
          </div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F8FAFC] truncate">
            {data.label}
          </h3>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onDuplicateNode(selectedNode.id)}
            title="Duplicate block"
            aria-label={`Duplicate ${data.label} block`}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDeleteNode(selectedNode.id)}
            title="Delete block"
            aria-label={`Delete ${data.label} block`}
            className="p-1.5 rounded-lg border border-red-500/30 text-red-500 hover:bg-red-500/10 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Block Label */}
      <div>
        <label htmlFor={fid('label')} className={labelCls}>
          Block Title
        </label>
        <input
          id={fid('label')}
          type="text"
          value={data.label}
          onChange={(e) =>
            update({ label: e.target.value }, { transactionKey: `node:${selectedNode.id}:label` })
          }
          onBlur={commitTx}
          className={inputCls}
        />
      </div>

      {/* Input Block Fields */}
      {data.blockType === 'input' && (
        <>
          <div>
            <label htmlFor={fid('variableName')} className={labelCls}>
              Target Variable Name
            </label>
            <input
              id={fid('variableName')}
              type="text"
              value={data.variableName ?? ''}
              onChange={(e) =>
                update(
                  { variableName: e.target.value },
                  { transactionKey: `node:${selectedNode.id}:variableName` }
                )
              }
              onBlur={commitTx}
              placeholder="e.g. num"
              className={monoInputCls}
            />
            <FieldError
              message={
                data.variableName && !isValidIdentifier(data.variableName)
                  ? 'Use letters, numbers, or underscores (must start with a letter).'
                  : null
              }
            />
          </div>
          <div>
            <label htmlFor={fid('promptMessage')} className={labelCls}>
              Prompt Message
            </label>
            <input
              id={fid('promptMessage')}
              type="text"
              value={data.promptMessage ?? ''}
              onChange={(e) =>
                update(
                  { promptMessage: e.target.value },
                  { transactionKey: `node:${selectedNode.id}:promptMessage` }
                )
              }
              onBlur={commitTx}
              placeholder="Enter a number"
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={fid('inputType')} className={labelCls}>
                Expected Type
              </label>
              <select
                id={fid('inputType')}
                value={data.inputType ?? 'auto'}
                onChange={(e) =>
                  update(
                    {
                      inputType: e.target.value as 'auto' | 'number' | 'string' | 'boolean',
                    },
                    { discrete: true }
                  )
                }
                className={inputCls}
              >
                <option value="auto">Auto Detect</option>
                <option value="number">Number</option>
                <option value="string">Text / String</option>
                <option value="boolean">Boolean</option>
              </select>
            </div>
            <div>
              <label htmlFor={fid('defaultValue')} className={labelCls}>
                Suggested Default
              </label>
              <input
                id={fid('defaultValue')}
                type="text"
                value={data.defaultValue ?? ''}
                onChange={(e) =>
                  update(
                    { defaultValue: e.target.value },
                    { transactionKey: `node:${selectedNode.id}:defaultValue` }
                  )
                }
                onBlur={commitTx}
                placeholder="Optional"
                className={monoInputCls}
              />
            </div>
          </div>
        </>
      )}

      {/* Output Block Fields */}
      {data.blockType === 'output' && (
        <div>
          <label htmlFor={fid('outputExpression')} className={labelCls}>
            Output Expression
          </label>
          <input
            id={fid('outputExpression')}
            type="text"
            value={data.outputExpression ?? ''}
            onChange={(e) =>
              update(
                { outputExpression: e.target.value },
                { transactionKey: `node:${selectedNode.id}:outputExpression` }
              )
            }
            onBlur={commitTx}
            placeholder='"Sum is: " + sum'
            className={monoInputCls}
          />
          <FieldError
            message={validateExpressionSyntax(data.outputExpression ?? '')}
          />
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Wrap literal text in quotes, or reference variables directly.
          </p>
        </div>
      )}

      {/* Process Block Fields */}
      {data.blockType === 'process' && (
        <>
          <div>
            <label htmlFor={fid('assignmentTarget')} className={labelCls}>
              Assign To Variable
            </label>
            <input
              id={fid('assignmentTarget')}
              type="text"
              value={data.assignmentTarget ?? ''}
              onChange={(e) =>
                update(
                  { assignmentTarget: e.target.value },
                  { transactionKey: `node:${selectedNode.id}:assignmentTarget` }
                )
              }
              onBlur={commitTx}
              placeholder="result"
              className={monoInputCls}
            />
            <FieldError
              message={
                data.assignmentTarget && !isValidIdentifier(data.assignmentTarget)
                  ? 'Invalid variable identifier.'
                  : null
              }
            />
          </div>
          <div>
            <label htmlFor={fid('expression')} className={labelCls}>
              Expression
            </label>
            <input
              id={fid('expression')}
              type="text"
              value={data.expression ?? ''}
              onChange={(e) =>
                update(
                  { expression: e.target.value },
                  { transactionKey: `node:${selectedNode.id}:expression` }
                )
              }
              onBlur={commitTx}
              placeholder="a + b * 2"
              className={monoInputCls}
            />
            <FieldError message={validateExpressionSyntax(data.expression ?? '')} />
          </div>
        </>
      )}

      {/* Variable Block Fields */}
      {data.blockType === 'variable' && (
        <>
          <div>
            <label htmlFor={fid('variableName')} className={labelCls}>
              Variable Name
            </label>
            <input
              id={fid('variableName')}
              type="text"
              value={data.variableName ?? ''}
              onChange={(e) =>
                update(
                  { variableName: e.target.value },
                  { transactionKey: `node:${selectedNode.id}:variableName` }
                )
              }
              onBlur={commitTx}
              placeholder="count"
              className={monoInputCls}
            />
            <FieldError
              message={
                data.variableName && !isValidIdentifier(data.variableName)
                  ? 'Invalid variable identifier.'
                  : null
              }
            />
          </div>
          <div>
            <label htmlFor={fid('initialValue')} className={labelCls}>
              Initial Value Expression
            </label>
            <input
              id={fid('initialValue')}
              type="text"
              value={data.initialValue ?? ''}
              onChange={(e) =>
                update(
                  { initialValue: e.target.value },
                  { transactionKey: `node:${selectedNode.id}:initialValue` }
                )
              }
              onBlur={commitTx}
              placeholder="0"
              className={monoInputCls}
            />
            <FieldError message={validateExpressionSyntax(data.initialValue ?? '')} />
          </div>
        </>
      )}

      {/* If / If-Else / While / Do-While Condition Fields */}
      {(data.blockType === 'if' ||
        data.blockType === 'ifElse' ||
        data.blockType === 'whileLoop' ||
        data.blockType === 'doWhileLoop') && (
        <div className="space-y-3">
          <div>
            <span id={fid('conditionModeLabel')} className={labelCls}>
              Condition Mode
            </span>
            <div
              role="group"
              aria-labelledby={fid('conditionModeLabel')}
              className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B]"
            >
              <button
                type="button"
                onClick={() => update({ conditionMode: 'structured' }, { discrete: true })}
                className={`py-1 text-xs font-medium rounded-md transition-colors ${
                  (data.conditionMode ?? 'structured') === 'structured'
                    ? 'bg-white dark:bg-[#131B29] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Builder
              </button>
              <button
                type="button"
                onClick={() => update({ conditionMode: 'expression' }, { discrete: true })}
                className={`py-1 text-xs font-medium rounded-md transition-colors ${
                  data.conditionMode === 'expression'
                    ? 'bg-white dark:bg-[#131B29] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Expression
              </button>
            </div>
          </div>

          {(data.conditionMode ?? 'structured') === 'structured' ? (
            <>
              <div>
                <label htmlFor={fid('conditionVariable')} className={labelCls}>
                  Variable or Left Expression
                </label>
                <input
                  id={fid('conditionVariable')}
                  type="text"
                  value={data.conditionVariable ?? ''}
                  onChange={(e) =>
                    update(
                      { conditionVariable: e.target.value },
                      { transactionKey: `node:${selectedNode.id}:conditionVariable` }
                    )
                  }
                  onBlur={commitTx}
                  placeholder="x or num % 2"
                  className={monoInputCls}
                />
                <FieldError
                  message={validateExpressionSyntax(data.conditionVariable ?? '')}
                />
              </div>
              <div>
                <label htmlFor={fid('conditionOperator')} className={labelCls}>
                  Comparison Operator
                </label>
                <select
                  id={fid('conditionOperator')}
                  value={data.conditionOperator ?? '=='}
                  onChange={(e) =>
                    update(
                      { conditionOperator: e.target.value as ComparisonOperator },
                      { discrete: true }
                    )
                  }
                  className={inputCls}
                >
                  {OPERATORS.map((op) => (
                    <option key={op.value} value={op.value}>
                      {op.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={fid('conditionValue')} className={labelCls}>
                  Comparison Value
                </label>
                <input
                  id={fid('conditionValue')}
                  type="text"
                  value={data.conditionValue ?? ''}
                  onChange={(e) =>
                    update(
                      { conditionValue: e.target.value },
                      { transactionKey: `node:${selectedNode.id}:conditionValue` }
                    )
                  }
                  onBlur={commitTx}
                  placeholder="0 or maxVal"
                  className={monoInputCls}
                />
                <FieldError
                  message={validateExpressionSyntax(data.conditionValue ?? '')}
                />
              </div>
            </>
          ) : (
            <div>
              <label htmlFor={fid('conditionExpression')} className={labelCls}>
                Boolean Expression
              </label>
              <input
                id={fid('conditionExpression')}
                type="text"
                value={data.conditionExpression ?? ''}
                onChange={(e) =>
                  update(
                    { conditionExpression: e.target.value },
                    { transactionKey: `node:${selectedNode.id}:conditionExpression` }
                  )
                }
                onBlur={commitTx}
                placeholder="a > 0 && a < 100"
                className={monoInputCls}
              />
              <FieldError
                message={validateExpressionSyntax(data.conditionExpression ?? '')}
              />
            </div>
          )}

          {(data.blockType === 'whileLoop' || data.blockType === 'doWhileLoop') && (
            <div>
              <label htmlFor={fid('maxIterations')} className={labelCls}>
                Maximum Iterations (Safety Limit)
              </label>
              <input
                id={fid('maxIterations')}
                type="number"
                min={1}
                max={1000}
                value={data.maxIterations ?? 100}
                onChange={(e) =>
                  update(
                    { maxIterations: Math.max(1, Number(e.target.value) || 100) },
                    { transactionKey: `node:${selectedNode.id}:maxIterations` }
                  )
                }
                onBlur={commitTx}
                className={monoInputCls}
              />
            </div>
          )}
        </div>
      )}

      {/* For Loop Fields */}
      {data.blockType === 'forLoop' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={fid('loopVariable')} className={labelCls}>
                Loop Variable
              </label>
              <input
                id={fid('loopVariable')}
                type="text"
                value={data.loopVariable ?? 'i'}
                onChange={(e) =>
                  update(
                    { loopVariable: e.target.value },
                    { transactionKey: `node:${selectedNode.id}:loopVariable` }
                  )
                }
                onBlur={commitTx}
                className={monoInputCls}
              />
              <FieldError
                message={
                  data.loopVariable && !isValidIdentifier(data.loopVariable)
                    ? 'Invalid name'
                    : null
                }
              />
            </div>
            <div>
              <label htmlFor={fid('loopInitialValue')} className={labelCls}>
                Initial Value
              </label>
              <input
                id={fid('loopInitialValue')}
                type="text"
                value={data.loopInitialValue ?? '1'}
                onChange={(e) =>
                  update(
                    { loopInitialValue: e.target.value },
                    { transactionKey: `node:${selectedNode.id}:loopInitialValue` }
                  )
                }
                onBlur={commitTx}
                className={monoInputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={fid('loopOperator')} className={labelCls}>
                Condition
              </label>
              <select
                id={fid('loopOperator')}
                value={data.loopOperator ?? '<='}
                onChange={(e) =>
                  update(
                    { loopOperator: e.target.value as ComparisonOperator },
                    { discrete: true }
                  )
                }
                className={inputCls}
              >
                {OPERATORS.map((op) => (
                  <option key={op.value} value={op.value}>
                    {op.value}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={fid('loopTargetValue')} className={labelCls}>
                Target Value
              </label>
              <input
                id={fid('loopTargetValue')}
                type="text"
                value={data.loopTargetValue ?? '10'}
                onChange={(e) =>
                  update(
                    { loopTargetValue: e.target.value },
                    { transactionKey: `node:${selectedNode.id}:loopTargetValue` }
                  )
                }
                onBlur={commitTx}
                className={monoInputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor={fid('loopStep')} className={labelCls}>
                Increment / Step
              </label>
              <input
                id={fid('loopStep')}
                type="text"
                value={data.loopStep ?? '1'}
                onChange={(e) =>
                  update(
                    { loopStep: e.target.value },
                    { transactionKey: `node:${selectedNode.id}:loopStep` }
                  )
                }
                onBlur={commitTx}
                placeholder="1 or -1"
                className={monoInputCls}
              />
            </div>
            <div>
              <label htmlFor={fid('maxIterations')} className={labelCls}>
                Max Iterations
              </label>
              <input
                id={fid('maxIterations')}
                type="number"
                min={1}
                max={1000}
                value={data.maxIterations ?? 100}
                onChange={(e) =>
                  update(
                    { maxIterations: Math.max(1, Number(e.target.value) || 100) },
                    { transactionKey: `node:${selectedNode.id}:maxIterations` }
                  )
                }
                onBlur={commitTx}
                className={monoInputCls}
              />
            </div>
          </div>
        </div>
      )}

      {/* Switch Block Fields */}
      {data.blockType === 'switch' && (
        <div className="space-y-3">
          <div>
            <label htmlFor={fid('switchVariable')} className={labelCls}>
              Switch Variable / Expression
            </label>
            <input
              id={fid('switchVariable')}
              type="text"
              value={data.switchVariable ?? ''}
              onChange={(e) =>
                update(
                  { switchVariable: e.target.value },
                  { transactionKey: `node:${selectedNode.id}:switchVariable` }
                )
              }
              onBlur={commitTx}
              className={monoInputCls}
            />
            <FieldError
              message={validateExpressionSyntax(data.switchVariable ?? '')}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span
                id={fid('switchCasesLabel')}
                className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
              >
                Cases
              </span>
              <button
                type="button"
                onClick={handleAddSwitchCase}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C2410C] dark:text-[#FBBF24] hover:underline"
              >
                <Plus className="h-3 w-3" />
                Add Case
              </button>
            </div>
            <div role="group" aria-labelledby={fid('switchCasesLabel')} className="space-y-2">
              {(data.switchCases ?? []).map((c, idx) => (
                <div key={c.id} className="flex items-center gap-1.5">
                  <input
                    id={fid(`switchCase-${c.id}-matchValue`)}
                    type="text"
                    aria-label={`Case ${idx + 1} match expression`}
                    value={c.matchValue}
                    onChange={(e) =>
                      handleSwitchCaseUpdate(
                        idx,
                        { matchValue: e.target.value },
                        'matchValue'
                      )
                    }
                    onBlur={commitTx}
                    placeholder='e.g. "+" or 1'
                    className={`${monoInputCls} flex-1`}
                  />
                  <input
                    id={fid(`switchCase-${c.id}-label`)}
                    type="text"
                    aria-label={`Case ${idx + 1} label`}
                    value={c.label ?? ''}
                    onChange={(e) =>
                      handleSwitchCaseUpdate(idx, { label: e.target.value }, 'label')
                    }
                    onBlur={commitTx}
                    placeholder="Label"
                    className={`${inputCls} w-20`}
                  />
                  {(data.switchCases?.length ?? 0) > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveSwitchCase(idx)}
                      aria-label={`Remove case ${idx + 1}`}
                      className="p-1.5 rounded text-slate-400 hover:text-red-500"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Comment Block Fields */}
      {data.blockType === 'comment' && (
        <div>
          <label htmlFor={fid('commentText')} className={labelCls}>
            Annotation Text
          </label>
          <textarea
            id={fid('commentText')}
            rows={4}
            value={data.commentText ?? ''}
            onChange={(e) =>
              update(
                { commentText: e.target.value },
                { transactionKey: `node:${selectedNode.id}:commentText` }
              )
            }
            onBlur={commitTx}
            className={inputCls}
          />
        </div>
      )}

      {/* Custom Function Block Fields */}
      {data.blockType === 'customFunction' && (() => {
        const fnName = (data.functionName ?? '').trim();
        const fnNameError = !isValidIdentifier(fnName)
          ? 'Invalid function identifier.'
          : isBuiltInFunctionName(fnName)
          ? `"${fnName}" conflicts with a built-in function.`
          : null;

        const { params, error: paramErr } = parseFunctionParameterList(
          data.functionParams ?? ''
        );

        let argsErr: string | null = null;
        if (data.functionArgs !== undefined) {
          const split = splitArgumentExpressions(data.functionArgs);
          if (split.error) {
            argsErr = split.error;
          } else {
            for (const argExpr of split.args) {
              const synErr = validateExpressionSyntax(argExpr);
              if (synErr) {
                argsErr = `Argument "${argExpr}": ${synErr}`;
                break;
              }
            }
            if (!argsErr && !paramErr && split.args.length !== params.length) {
              argsErr = `Expected ${params.length} argument(s), got ${split.args.length}.`;
            }
          }
        }

        return (
          <div className="space-y-3">
            <div>
              <label htmlFor={fid('functionName')} className={labelCls}>
                Function Name
              </label>
              <input
                id={fid('functionName')}
                type="text"
                value={data.functionName ?? ''}
                onChange={(e) =>
                  update(
                    { functionName: e.target.value },
                    { transactionKey: `node:${selectedNode.id}:functionName` }
                  )
                }
                onBlur={commitTx}
                className={monoInputCls}
              />
              <FieldError message={fnNameError} />
            </div>
            <div>
              <label htmlFor={fid('functionParams')} className={labelCls}>
                Parameters (Comma-Separated)
              </label>
              <input
                id={fid('functionParams')}
                type="text"
                value={data.functionParams ?? ''}
                onChange={(e) =>
                  update(
                    { functionParams: e.target.value },
                    { transactionKey: `node:${selectedNode.id}:functionParams` }
                  )
                }
                onBlur={commitTx}
                placeholder="x, y"
                className={monoInputCls}
              />
              <FieldError message={paramErr} />
            </div>
            <div>
              <label htmlFor={fid('functionArgs')} className={labelCls}>
                Arguments (Call Values)
              </label>
              <input
                id={fid('functionArgs')}
                type="text"
                aria-label="Function Arguments"
                value={data.functionArgs ?? ''}
                onChange={(e) =>
                  update(
                    { functionArgs: e.target.value },
                    { transactionKey: `node:${selectedNode.id}:functionArgs` }
                  )
                }
                onBlur={commitTx}
                placeholder="e.g. 5, 10"
                className={monoInputCls}
              />
              <FieldError message={argsErr} />
            </div>
            <div>
              <label htmlFor={fid('functionBodyExpr')} className={labelCls}>
                Formula Expression
              </label>
              <input
                id={fid('functionBodyExpr')}
                type="text"
                value={data.functionBodyExpr ?? ''}
                onChange={(e) =>
                  update(
                    { functionBodyExpr: e.target.value },
                    { transactionKey: `node:${selectedNode.id}:functionBodyExpr` }
                  )
                }
                onBlur={commitTx}
                placeholder="sqrt(x * x + y * y)"
                className={monoInputCls}
              />
              <FieldError
                message={validateExpressionSyntax(data.functionBodyExpr ?? '')}
              />
            </div>
            <div>
              <label htmlFor={fid('returnVariable')} className={labelCls}>
                Store Result In Variable
              </label>
              <input
                id={fid('returnVariable')}
                type="text"
                value={data.returnVariable ?? ''}
                onChange={(e) =>
                  update(
                    { returnVariable: e.target.value },
                    { transactionKey: `node:${selectedNode.id}:returnVariable` }
                  )
                }
                onBlur={commitTx}
                className={monoInputCls}
              />
              <FieldError
                message={
                  data.returnVariable && !isValidIdentifier(data.returnVariable)
                    ? 'Invalid variable identifier.'
                    : null
                }
              />
            </div>
          </div>
        );
      })()}

      {/* Description for Start/End */}
      {(data.blockType === 'start' || data.blockType === 'end') && (
        <div>
          <label htmlFor={fid('description')} className={labelCls}>
            Notes
          </label>
          <input
            id={fid('description')}
            type="text"
            value={data.description ?? ''}
            onChange={(e) =>
              update(
                { description: e.target.value },
                { transactionKey: `node:${selectedNode.id}:description` }
              )
            }
            onBlur={commitTx}
            className={inputCls}
          />
        </div>
      )}
    </div>
  );
}
