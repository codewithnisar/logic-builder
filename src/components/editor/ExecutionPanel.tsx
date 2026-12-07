import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Pause,
  Play,
  RotateCcw,
  StepForward,
  Terminal,
  XCircle,
} from 'lucide-react';
import type {
  ExecutionState,
  FlowchartNode,
  ValidationResult,
} from '../../types/flowchart';

interface ExecutionPanelProps {
  execution: ExecutionState;
  nodes: FlowchartNode[];
  validation: ValidationResult;
  speedMs: number;
  showInputPrompt?: boolean;
  inputDraft?: string;
  onInputDraftChange?: (value: string) => void;
  onSpeedChange: (ms: number) => void;
  onRun: () => void;
  onPause: () => void;
  onResume: () => void;
  onStep: () => void;
  onReset: () => void;
  onSubmitInput: (value: string) => void;
  onFocusNode: (nodeId: string) => void;
}

type ConsoleTab = 'console' | 'variables' | 'history' | 'validation';

export function ExecutionPanel({
  execution,
  nodes,
  validation,
  speedMs,
  showInputPrompt = true,
  inputDraft,
  onInputDraftChange,
  onSpeedChange,
  onRun,
  onPause,
  onResume,
  onStep,
  onReset,
  onSubmitInput,
  onFocusNode,
}: ExecutionPanelProps) {
  const [activeTab, setActiveTab] = useState<ConsoleTab>('console');
  const [localDraft, setLocalDraft] = useState('');
  const effectiveDraft = inputDraft !== undefined ? inputDraft : localDraft;
  const setEffectiveDraft = onInputDraftChange ?? setLocalDraft;

  const currentNode = execution.currentNodeId
    ? nodes.find((n) => n.id === execution.currentNodeId)
    : null;

  const variableEntries = Object.entries(execution.variables);
  const issueCount = validation.errors.length + validation.warnings.length;

  const statusLabel = (() => {
    switch (execution.status) {
      case 'idle':
        return { text: 'Ready', color: 'text-slate-500 dark:text-slate-400' };
      case 'running':
        return { text: 'Running', color: 'text-[#22C55E]' };
      case 'paused':
        return { text: 'Paused', color: 'text-[#F59E0B]' };
      case 'waiting_input':
        return { text: 'Awaiting Input', color: 'text-sky-400' };
      case 'completed':
        return { text: 'Completed', color: 'text-[#22C55E]' };
      case 'error':
        return { text: 'Stopped with Error', color: 'text-red-500' };
    }
  })();

  const handleInputSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmitInput(effectiveDraft);
  };

  return (
    <div className="flex flex-col h-full">
      {/* Execution Controls */}
      <div className="p-3 border-b border-slate-200 dark:border-[#26344B] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-900 dark:text-[#F8FAFC]">
            Execution Engine
          </div>
          <div
            role="status"
            aria-live="polite"
            className={`text-[11px] font-medium tabular-nums ${statusLabel.color}`}
          >
            {statusLabel.text} · Step {execution.totalSteps}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {execution.status === 'running' ? (
            <button
              type="button"
              onClick={onPause}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F59E0B] text-[#0B111C] hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Pause className="h-3.5 w-3.5" />
              Pause
            </button>
          ) : execution.status === 'paused' ? (
            <button
              type="button"
              onClick={onResume}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#22C55E] text-[#0B111C] hover:bg-emerald-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              Resume
            </button>
          ) : (
            <button
              type="button"
              onClick={onRun}
              disabled={execution.status === 'waiting_input'}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              Run
            </button>
          )}

          <button
            type="button"
            onClick={onStep}
            disabled={
              execution.status === 'running' ||
              execution.status === 'waiting_input' ||
              execution.status === 'completed' ||
              execution.status === 'error'
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-[#26344B] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
          >
            <StepForward className="h-3.5 w-3.5" />
            Step
          </button>

          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-[#26344B] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <div className="truncate">
            Current:{' '}
            <span className="font-medium text-slate-900 dark:text-slate-200">
              {currentNode ? currentNode.data.label : 'None'}
            </span>
          </div>
          <select
            aria-label="Execution speed"
            value={speedMs}
            onChange={(e) => onSpeedChange(Number(e.target.value))}
            className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B] text-slate-700 dark:text-slate-300 text-[11px]"
          >
            <option value={800}>Slow</option>
            <option value={450}>Normal</option>
            <option value={150}>Fast</option>
          </select>
        </div>
      </div>

      {/* Interactive Input Prompt (only rendered when panel is active prompt target) */}
      {showInputPrompt && execution.status === 'waiting_input' && execution.pendingInput && (
        <form
          onSubmit={handleInputSubmit}
          data-input-prompt="panel"
          className="p-3 bg-amber-50 dark:bg-[#1B2333] border-b border-amber-200 dark:border-[#F97316]/40 space-y-2"
        >
          <div className="text-xs font-semibold text-slate-900 dark:text-white">
            Input Required: <span className="font-mono">{execution.pendingInput.variableName}</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {execution.pendingInput.promptMessage}
          </p>
          {execution.error && (
            <p role="alert" aria-live="assertive" className="text-[11px] text-red-500 font-medium">
              {execution.error}
            </p>
          )}
          <div className="flex items-center gap-2">
            <input
              type="text"
              autoFocus
              aria-label={`Value for ${execution.pendingInput.variableName}`}
              value={effectiveDraft}
              onChange={(e) => setEffectiveDraft(e.target.value)}
              placeholder={`Value (${execution.pendingInput.inputType})`}
              className="flex-1 px-2.5 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-[#0B111C] border border-slate-300 dark:border-[#26344B] text-slate-900 dark:text-white focus:outline-none focus:border-[#F97316]"
            />
            <button
              type="submit"
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C] transition-colors whitespace-nowrap shrink-0"
            >
              Submit
            </button>
          </div>
        </form>
      )}

      {/* Sub-navigation Tabs */}
      <div className="grid grid-cols-4 border-b border-slate-200 dark:border-[#26344B] bg-slate-50/70 dark:bg-[#0F1624]">
        {(
          [
            { id: 'console', label: 'Console' },
            { id: 'variables', label: `Vars (${variableEntries.length})` },
            { id: 'history', label: `Trace (${execution.history.length})` },
            { id: 'validation', label: `Checks (${issueCount})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`py-2 text-[11px] font-medium border-b-2 transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'border-[#F97316] text-[#C2410C] dark:text-white bg-white dark:bg-[#131B29]'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-3">
        {activeTab === 'console' && (
          <div className="space-y-1.5 font-mono text-xs">
            {execution.output.length === 0 ? (
              <div className="py-8 text-center text-slate-500 dark:text-slate-400 font-sans space-y-1.5">
                <Terminal className="h-5 w-5 mx-auto opacity-60" />
                <p className="text-xs">Press Run or Step to execute your flowchart.</p>
              </div>
            ) : (
              execution.output.map((entry) => (
                <div
                  key={entry.id}
                  role={entry.kind === 'error' ? 'alert' : undefined}
                  className={`p-2 rounded-lg border text-[11px] leading-relaxed ${
                    entry.kind === 'error'
                      ? 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-300'
                      : entry.kind === 'info'
                      ? 'bg-slate-100/80 dark:bg-[#0B111C] border-slate-200 dark:border-[#1E293E] text-slate-600 dark:text-slate-400'
                      : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] opacity-75 mb-0.5">
                    <span>{entry.nodeLabel}</span>
                    <span>{entry.timestamp}</span>
                  </div>
                  <div className="break-words whitespace-pre-wrap">{entry.text}</div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'variables' && (
          <div>
            {variableEntries.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No variables assigned yet.
              </p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#26344B] text-slate-500 dark:text-slate-400 text-left">
                    <th className="py-1.5 font-medium">Variable</th>
                    <th className="py-1.5 font-medium">Type</th>
                    <th className="py-1.5 font-medium text-right">Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1E293E] font-mono">
                  {variableEntries.map(([name, val]) => (
                    <tr key={name}>
                      <td className="py-2 text-slate-900 dark:text-[#F8FAFC]">{name}</td>
                      <td className="py-2 text-slate-500 dark:text-slate-400">{typeof val}</td>
                      <td className="py-2 text-right text-[#C2410C] dark:text-[#FBBF24] tabular-nums">
                        {JSON.stringify(val)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {activeTab === 'history' && (
          <div className="space-y-2">
            {execution.history.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Execution trace will appear here step by step.
              </p>
            ) : (
              execution.history.map((item) => (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => onFocusNode(item.nodeId)}
                  className="w-full text-left p-2 rounded-lg border border-slate-200 dark:border-[#26344B] bg-slate-50 dark:bg-[#0B111C] hover:border-[#F97316]/50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {item.step}. {item.nodeLabel}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{item.timestamp}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 mt-1 break-words">
                    {item.summary}
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {activeTab === 'validation' && (
          <div className="space-y-2">
            {validation.errors.length === 0 && validation.warnings.length === 0 ? (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Flowchart structure and expressions look valid.</span>
              </div>
            ) : (
              <>
                {validation.errors.map((err) => (
                  <button
                    key={err.id}
                    type="button"
                    onClick={() => err.nodeId && onFocusNode(err.nodeId)}
                    className="w-full text-left flex items-start gap-2 p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300 text-xs hover:bg-red-500/15 transition-colors"
                  >
                    <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{err.message}</span>
                  </button>
                ))}
                {validation.warnings.map((warn) => (
                  <button
                    key={warn.id}
                    type="button"
                    onClick={() => warn.nodeId && onFocusNode(warn.nodeId)}
                    className="w-full text-left flex items-start gap-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs hover:bg-amber-500/15 transition-colors"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{warn.message}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
