import { memo, useEffect } from 'react';
import {
  Handle,
  Position,
  useUpdateNodeInternals,
  type NodeProps,
} from '@xyflow/react';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Box,
  Code2,
  Copy,
  Cpu,
  GitBranch,
  GitFork,
  MessageSquare,
  Play,
  Repeat,
  RotateCw,
  Square,
  Trash2,
} from 'lucide-react';
import { getCatalogItem } from '../../data/blockCatalog';
import type { BlockType, FlowchartNode } from '../../types/flowchart';
import { useEditorRuntime } from './EditorRuntimeContext';

function getBlockIcon(type: BlockType) {
  switch (type) {
    case 'start':
      return Play;
    case 'end':
      return Square;
    case 'input':
      return ArrowDownToLine;
    case 'output':
      return ArrowUpFromLine;
    case 'process':
      return Cpu;
    case 'if':
    case 'ifElse':
      return GitBranch;
    case 'switch':
      return GitFork;
    case 'forLoop':
    case 'whileLoop':
      return Repeat;
    case 'doWhileLoop':
      return RotateCw;
    case 'comment':
      return MessageSquare;
    case 'variable':
      return Box;
    case 'customFunction':
      return Code2;
  }
}

function getSummaryLine(node: FlowchartNode['data']): string {
  switch (node.blockType) {
    case 'start':
      return 'Entry point';
    case 'end':
      return 'Terminate flow';
    case 'input':
      return `read ${node.variableName || '?'}`;
    case 'output':
      return `print ${node.outputExpression || '""'}`;
    case 'process':
      return `${node.assignmentTarget || '?'} = ${node.expression || '0'}`;
    case 'variable':
      return `let ${node.variableName || '?'} = ${node.initialValue || '0'}`;
    case 'if':
    case 'ifElse':
      if (node.conditionMode === 'expression') {
        return node.conditionExpression || 'condition';
      }
      return `${node.conditionVariable || '?'} ${node.conditionOperator || '=='} ${node.conditionValue || '?'}`;
    case 'switch':
      return `switch (${node.switchVariable || '?'})`;
    case 'forLoop':
      return `${node.loopVariable || 'i'} = ${node.loopInitialValue || '0'}; ${node.loopVariable || 'i'} ${node.loopOperator || '<='} ${node.loopTargetValue || '10'}; step ${node.loopStep || '1'}`;
    case 'whileLoop':
      if (node.conditionMode === 'expression') {
        return `while (${node.conditionExpression || 'true'})`;
      }
      return `while (${node.conditionVariable || '?'} ${node.conditionOperator || '<='} ${node.conditionValue || '?'})`;
    case 'doWhileLoop':
      if (node.conditionMode === 'expression') {
        return `do ... while (${node.conditionExpression || 'true'})`;
      }
      return `do ... while (${node.conditionVariable || '?'} ${node.conditionOperator || '<='} ${node.conditionValue || '?'})`;
    case 'comment':
      return node.commentText || 'Annotation note';
    case 'customFunction': {
      const argPreview =
        node.functionArgs !== undefined
          ? node.functionArgs
          : node.functionParams || '';
      return `${node.returnVariable || 'res'} = ${node.functionName || 'fn'}(${argPreview})`;
    }
  }
}

export const FlowchartNodeCard = memo(function FlowchartNodeCard({
  id,
  data,
  selected,
}: NodeProps<FlowchartNode>) {
  const { activeNodeId, visitedNodeIds, errorNodeIds, onDuplicateNode, onDeleteNode } =
    useEditorRuntime();

  const catalog = getCatalogItem(data.blockType);
  const Icon = getBlockIcon(data.blockType);
  const summary = getSummaryLine(data);

  const isActive = activeNodeId === id;
  const isVisited = visitedNodeIds.has(id);
  const hasError = errorNodeIds.has(id);

  const isDecision = data.blockType === 'if' || data.blockType === 'ifElse';
  const isLoop =
    data.blockType === 'forLoop' ||
    data.blockType === 'whileLoop' ||
    data.blockType === 'doWhileLoop';
  const isSwitch = data.blockType === 'switch';
  const isComment = data.blockType === 'comment';

  const switchCases = data.switchCases ?? [];
  const totalSwitchHandles = switchCases.length + 1;
  const switchHandleSignature = isSwitch
    ? switchCases.map((c) => c.id).join('|')
    : '';
  const updateNodeInternals = useUpdateNodeInternals();

  useEffect(() => {
    if (isSwitch) {
      updateNodeInternals(id);
    }
  }, [id, isSwitch, switchHandleSignature, updateNodeInternals]);

  return (
    <div
      className={`group relative min-w-[210px] max-w-[260px] rounded-xl border transition-all duration-150 ${
        isComment
          ? 'bg-slate-100/95 dark:bg-[#182234] border-dashed'
          : 'bg-white dark:bg-[#131B29]'
      } ${
        isActive
          ? 'border-[#22C55E] ring-2 ring-[#22C55E]/40 shadow-lg shadow-[#22C55E]/15'
          : hasError
          ? 'border-red-500 ring-2 ring-red-500/30'
          : selected
          ? 'border-[#F97316] ring-2 ring-[#F97316]/35'
          : isVisited
          ? 'border-[#F59E0B]/70'
          : 'border-slate-200 dark:border-[#26344B] hover:border-slate-300 dark:hover:border-slate-600'
      }`}
    >
      {/* Input Handle */}
      {catalog.hasInput && (
        <Handle
          type="target"
          position={Position.Top}
          id="in"
          className="!w-3 !h-3 !bg-[#F97316] !border-2 !border-white dark:!border-[#0B111C]"
        />
      )}

      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-100 dark:border-[#26344B]">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white"
            style={{ backgroundColor: catalog.accentColor }}
          >
            <Icon className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-none mb-0.5">
              {catalog.name}
            </div>
            <div className="text-xs font-semibold text-slate-900 dark:text-[#F8FAFC] truncate">
              {data.label}
            </div>
          </div>
        </div>

        {/* Action controls (visible on hover, keyboard focus, touch screens, or when selected) */}
        <div
          className={`flex items-center gap-0.5 transition-opacity ${
            selected
              ? 'opacity-100'
              : 'opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100'
          }`}
        >
          {hasError && (
            <span title="Validation issue on this block" className="text-red-500 mr-1">
              <AlertCircle className="h-3.5 w-3.5" />
            </span>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDuplicateNode(id);
            }}
            title="Duplicate block"
            aria-label={`Duplicate ${data.label} block`}
            className="nodrag nopan relative inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[28px] md:min-h-[28px] rounded md:after:content-[''] md:after:absolute md:after:-inset-x-1 md:after:-inset-y-2 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white focus-visible:ring-2 focus-visible:ring-[#F97316] transition-colors"
          >
            <Copy className="h-3.5 w-3.5 md:h-3 md:w-3" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteNode(id);
            }}
            title="Delete block"
            aria-label={`Delete ${data.label} block`}
            className="nodrag nopan relative inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-[28px] md:min-h-[28px] rounded md:after:content-[''] md:after:absolute md:after:-inset-x-1 md:after:-inset-y-2 hover:bg-red-500/15 text-slate-500 dark:text-slate-400 hover:text-red-500 focus-visible:ring-2 focus-visible:ring-[#F97316] transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5 md:h-3 md:w-3" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="px-3 py-2">
        <div
          className={`text-[11px] leading-relaxed break-words ${
            isComment
              ? 'text-slate-600 dark:text-slate-300'
              : 'font-mono text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#0B111C] rounded-md px-2 py-1.5 border border-slate-100 dark:border-[#1E293E]'
          }`}
        >
          {summary}
        </div>

        {/* Branch labels for Decision / Loop / Switch */}
        {isDecision && (
          <div className="flex items-center justify-between text-[10px] font-semibold mt-2 pt-1 text-slate-500 dark:text-slate-400">
            <span className="text-[#22C55E]">TRUE</span>
            <span className="text-[#F59E0B]">FALSE</span>
          </div>
        )}

        {isLoop && (
          <div className="flex items-center justify-between text-[10px] font-semibold mt-2 pt-1 text-slate-500 dark:text-slate-400">
            <span className="text-teal-500">LOOP</span>
            <span className="text-slate-500 dark:text-slate-300">EXIT</span>
          </div>
        )}

        {isSwitch && (
          <div className="flex items-center justify-between gap-1 text-[10px] font-mono mt-2 pt-1 text-slate-500 dark:text-slate-400">
            {switchCases.map((c) => (
              <span key={c.id} className="truncate max-w-[46px] text-amber-500">
                {c.label || c.matchValue}
              </span>
            ))}
            <span className="text-slate-400">Def</span>
          </div>
        )}
      </div>

      {/* Output Handles */}
      {!isDecision && !isLoop && !isSwitch && catalog.outputHandles.length > 0 && (
        <Handle
          type="source"
          position={Position.Bottom}
          id="out"
          className="!w-3 !h-3 !bg-[#F97316] !border-2 !border-white dark:!border-[#0B111C]"
        />
      )}

      {isDecision && (
        <>
          <Handle
            type="source"
            position={Position.Bottom}
            id="true"
            style={{ left: '26%' }}
            className="!w-3 !h-3 !bg-[#22C55E] !border-2 !border-white dark:!border-[#0B111C]"
          />
          <Handle
            type="source"
            position={Position.Bottom}
            id="false"
            style={{ left: '74%' }}
            className="!w-3 !h-3 !bg-[#F59E0B] !border-2 !border-white dark:!border-[#0B111C]"
          />
        </>
      )}

      {isLoop && (
        <>
          <Handle
            type="source"
            position={Position.Bottom}
            id="body"
            style={{ left: '26%' }}
            className="!w-3 !h-3 !bg-teal-500 !border-2 !border-white dark:!border-[#0B111C]"
          />
          <Handle
            type="source"
            position={Position.Bottom}
            id="exit"
            style={{ left: '74%' }}
            className="!w-3 !h-3 !bg-[#52647D] !border-2 !border-white dark:!border-[#0B111C]"
          />
        </>
      )}

      {isSwitch && (
        <>
          {switchCases.map((c, idx) => {
            const pct = ((idx + 1) / (totalSwitchHandles + 1)) * 100;
            return (
              <Handle
                key={c.id}
                type="source"
                position={Position.Bottom}
                id={c.id}
                style={{ left: `${pct}%` }}
                className="!w-3 !h-3 !bg-amber-500 !border-2 !border-white dark:!border-[#0B111C]"
              />
            );
          })}
          <Handle
            type="source"
            position={Position.Bottom}
            id="default"
            style={{
              left: `${(totalSwitchHandles / (totalSwitchHandles + 1)) * 100}%`,
            }}
            className="!w-3 !h-3 !bg-slate-400 !border-2 !border-white dark:!border-[#0B111C]"
          />
        </>
      )}
    </div>
  );
});
