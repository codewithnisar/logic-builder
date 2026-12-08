import { useEffect } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileCode2,
  GitBranch,
  Info,
  Layers,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { FlowchartProject } from '../types/flowchart';
import { downloadTextFile, type ImportAnalysisReport } from '../utils/exportUtils';

interface ImportPreviewModalProps {
  report: ImportAnalysisReport | null;
  fileName: string;
  onConfirm: (project: FlowchartProject) => void;
  onCancel: () => void;
}

export function buildDiagnosticsExportPayload(
  report: ImportAnalysisReport,
  fileName: string
): string {
  const sanitizedReport = {
    exportedAt: new Date().toISOString(),
    fileName,
    status: report.ok ? 'compatible' : 'blocked',
    detectedFormat: {
      adapterId: report.format.adapterId,
      formatName: report.format.formatName,
      schemaVersion: report.format.schemaVersion,
      confidence: report.format.confidence,
      ...(report.format.migratedFrom
        ? { migratedFrom: report.format.migratedFrom }
        : {}),
    },
    counts: {
      nodes: report.nodeCount,
      edges: report.edgeCount,
      conversions: report.conversions.length,
      warnings: report.warnings.length,
      errors: report.errors.length,
    },
    conversions: report.conversions,
    errors: report.errors.map((d) => ({
      code: d.code,
      category: d.category,
      ...(d.nodeId ? { nodeId: d.nodeId } : {}),
      ...(d.edgeId ? { edgeId: d.edgeId } : {}),
      ...(d.path ? { path: d.path } : {}),
      message: d.message,
      recoveryAction: d.recoveryAction,
    })),
    warnings: report.warnings.map((d) => ({
      code: d.code,
      category: d.category,
      ...(d.nodeId ? { nodeId: d.nodeId } : {}),
      ...(d.edgeId ? { edgeId: d.edgeId } : {}),
      ...(d.path ? { path: d.path } : {}),
      message: d.message,
      recoveryAction: d.recoveryAction,
    })),
    ...(report.validation
      ? {
          graphValidation: {
            valid: report.validation.valid,
            errors: report.validation.errors,
            warnings: report.validation.warnings,
          },
        }
      : {}),
  };

  return JSON.stringify(sanitizedReport, null, 2);
}

export function ImportPreviewModal({
  report,
  fileName,
  onConfirm,
  onCancel,
}: ImportPreviewModalProps) {
  useEffect(() => {
    if (!report) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [report, onCancel]);

  if (!report) return null;

  const canImport = report.ok && report.project !== null;
  const hasValidationErrors = Boolean(
    report.validation && !report.validation.valid && report.validation.errors.length > 0
  );
  const hasWarnings =
    report.warnings.length > 0 ||
    hasValidationErrors ||
    Boolean(report.validation && report.validation.warnings.length > 0);

  const handleDownloadDiagnostics = () => {
    const baseName =
      fileName
        .replace(/\.json$/i, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'flowchart';
    downloadTextFile(
      `${baseName}.import-diagnostics.json`,
      buildDiagnosticsExportPayload(report, fileName)
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-preview-title"
      className="no-print fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-[#26344B] bg-slate-50 dark:bg-[#0F1624]">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
                !canImport
                  ? 'bg-red-500/15 text-red-500'
                  : hasWarnings
                  ? 'bg-[#F59E0B]/15 text-[#F59E0B]'
                  : 'bg-[#22C55E]/15 text-[#22C55E]'
              }`}
            >
              {!canImport ? (
                <ShieldAlert className="h-5 w-5" />
              ) : hasWarnings ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <CheckCircle2 className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2
                  id="import-preview-title"
                  className="text-base font-semibold text-slate-900 dark:text-[#F8FAFC]"
                >
                  {!canImport
                    ? 'Import Blocked — Compatibility Issues Found'
                    : hasWarnings
                    ? 'Import Preview — Ready with Notices'
                    : 'Import Preview — Ready to Import'}
                </h2>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                File: <span className="font-mono">{fileName || 'flowchart.json'}</span>
                {report.project ? ` • Project "${report.project.name}"` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Close import preview"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Format & Count Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-slate-200 dark:border-[#26344B] bg-slate-50 dark:bg-[#0B111C] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <FileCode2 className="h-3.5 w-3.5 text-[#F59E0B]" />
                Detected Format
              </div>
              <div className="text-xs font-semibold text-slate-900 dark:text-[#F8FAFC] mt-1 truncate">
                {report.format.formatName}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-[#26344B] bg-slate-50 dark:bg-[#0B111C] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <Info className="h-3.5 w-3.5 text-[#F97316]" />
                Schema Version
              </div>
              <div className="text-xs font-mono font-semibold text-slate-900 dark:text-[#F8FAFC] mt-1 truncate">
                {report.format.schemaVersion}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-[#26344B] bg-slate-50 dark:bg-[#0B111C] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <Layers className="h-3.5 w-3.5 text-[#22C55E]" />
                Blocks
              </div>
              <div className="text-sm font-bold tabular-nums text-slate-900 dark:text-[#F8FAFC] mt-1">
                {report.nodeCount}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-[#26344B] bg-slate-50 dark:bg-[#0B111C] p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <GitBranch className="h-3.5 w-3.5 text-sky-400" />
                Connections
              </div>
              <div className="text-sm font-bold tabular-nums text-slate-900 dark:text-[#F8FAFC] mt-1">
                {report.edgeCount}
              </div>
            </div>
          </div>

          {/* Blocking Errors */}
          {report.errors.length > 0 && (
            <section
              role="alert"
              aria-live="assertive"
              className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 space-y-2.5"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-red-600 dark:text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                Blocking Import Errors ({report.errors.length})
              </div>
              <p className="text-[11px] text-red-700 dark:text-red-200/90">
                Your current workspace remains unchanged. Fix the issues below or download the structured diagnostics report.
              </p>
              <ul className="space-y-2">
                {report.errors.map((err, idx) => (
                  <li
                    key={`${err.code}-${idx}`}
                    className="rounded-lg bg-white/80 dark:bg-[#0B111C]/80 border border-red-500/25 p-2.5 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-mono text-[11px] font-semibold text-red-600 dark:text-red-300">
                        {err.code}
                      </span>
                      {(err.nodeId || err.edgeId || err.path) && (
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {[
                            err.nodeId ? `node:${err.nodeId}` : '',
                            err.edgeId ? `edge:${err.edgeId}` : '',
                            err.path ?? '',
                          ]
                            .filter(Boolean)
                            .join(' • ')}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-800 dark:text-slate-100">{err.message}</p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      <span className="font-medium">How to fix:</span> {err.recoveryAction}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Compatibility Conversions */}
          {report.conversions.length > 0 && (
            <section className="rounded-xl border border-slate-200 dark:border-[#26344B] bg-slate-50 dark:bg-[#0B111C] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-[#F8FAFC]">
                  Compatibility Conversions Applied ({report.conversions.length})
                </h3>
                <span className="text-[11px] text-[#22C55E] font-medium">
                  Preserving logic & connections
                </span>
              </div>
              <ul className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {report.conversions.map((conv, idx) => (
                  <li
                    key={`${conv.target}-${conv.id ?? idx}-${idx}`}
                    className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 rounded-lg bg-white dark:bg-[#131B29] border border-slate-200/80 dark:border-[#26344B]/80 px-2.5 py-1.5"
                  >
                    <span className="font-mono text-[11px] text-[#C2410C] dark:text-[#FBBF24] shrink-0">
                      {conv.id ? `[${conv.id}]` : `[${conv.target}]`}
                    </span>
                    <span className="flex items-center gap-1 flex-wrap text-[11px]">
                      <code className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                        {conv.from}
                      </code>
                      <ArrowRight className="h-3 w-3 text-slate-400" />
                      <code className="px-1 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">
                        {conv.to}
                      </code>
                      <span className="text-slate-500 dark:text-slate-400 ml-1">
                        — {conv.detail}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Recoverable Warnings */}
          {report.warnings.length > 0 && (
            <section className="rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Recoverable Warnings ({report.warnings.length})
              </div>
              <ul className="space-y-1.5">
                {report.warnings.map((warn, idx) => (
                  <li
                    key={`${warn.code}-${idx}`}
                    className="rounded-lg bg-white/80 dark:bg-[#0B111C]/80 border border-[#F59E0B]/25 p-2.5 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                        {warn.code}
                      </span>
                      {warn.nodeId && (
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          node:{warn.nodeId}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-800 dark:text-slate-100">{warn.message}</p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      {warn.recoveryAction}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Post-Import Execution / Graph Validation Notices */}
          {canImport &&
            report.validation &&
            (report.validation.errors.length > 0 || report.validation.warnings.length > 0) && (
              <section className="rounded-xl border border-slate-200 dark:border-[#26344B] bg-slate-50 dark:bg-[#0B111C] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-[#F8FAFC]">
                    Flowchart Execution Checks
                  </h3>
                  {!report.validation.valid && (
                    <span className="text-[11px] font-medium text-amber-600 dark:text-amber-300">
                      Editable on import • Fix before running
                    </span>
                  )}
                </div>
                <ul className="space-y-1 text-xs">
                  {report.validation.errors.map((issue, idx) => (
                    <li
                      key={`val-err-${idx}`}
                      className="text-amber-700 dark:text-amber-300 flex items-start gap-1.5"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{issue.message}</span>
                    </li>
                  ))}
                  {report.validation.warnings.map((issue, idx) => (
                    <li
                      key={`val-warn-${idx}`}
                      className="text-slate-600 dark:text-slate-400 flex items-start gap-1.5"
                    >
                      <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      <span>{issue.message}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-200 dark:border-[#26344B] bg-slate-50 dark:bg-[#0F1624]">
          <button
            type="button"
            onClick={handleDownloadDiagnostics}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#26344B] bg-white dark:bg-[#131B29] text-slate-700 dark:text-slate-200 hover:border-[#F97316]/60 transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Download Diagnostics
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {canImport ? 'Cancel' : 'Close'}
            </button>
            {canImport && report.project && (
              <button
                type="button"
                onClick={() => onConfirm(report.project!)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C] shadow-sm transition-colors"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Import Flowchart
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
