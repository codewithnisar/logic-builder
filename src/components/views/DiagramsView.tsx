import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  FolderOpen,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { FlowchartProject } from '../../types/flowchart';
import {
  MAX_IMPORT_FILE_BYTES,
  analyzeImportedProjectJson,
  createOversizedImportReport,
  exportProjectAsJson,
  type ImportAnalysisReport,
} from '../../utils/exportUtils';
import { ImportPreviewModal } from '../ImportPreviewModal';

interface DiagramsViewProps {
  projects: FlowchartProject[];
  activeProjectId: string | null;
  onCreateNew: () => void;
  onOpenProject: (projectId: string) => void;
  onRenameProject: (projectId: string, newName: string) => void;
  onDuplicateProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onImportProject: (imported: FlowchartProject) => void;
}

export function DiagramsView({
  projects,
  activeProjectId,
  onCreateNew,
  onOpenProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onImportProject,
}: DiagramsViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'name' | 'runs'>('updated');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    report: ImportAnalysisReport;
    fileName: string;
  } | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = projects.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
    return list.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'runs') return b.executionCount - a.executionCount;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [projects, query, sortBy]);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setImportError(null);
    if (!file) return;
    try {
      if (file.size > MAX_IMPORT_FILE_BYTES) {
        setPendingImport({
          report: createOversizedImportReport(file.size),
          fileName: file.name,
        });
        return;
      }
      const text = await file.text();
      const report = analyzeImportedProjectJson(text);
      setPendingImport({ report, fileName: file.name });
    } catch {
      setImportError('Unable to read the selected JSON file.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-[#26344B]">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-[#F8FAFC]">
            My Diagrams
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Manage, rename, duplicate, export, or reopen your saved flowcharts.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImport}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-[#26344B] bg-white dark:bg-[#131B29] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#F97316]/60 transition-colors"
          >
            <Upload className="h-3.5 w-3.5" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C] text-xs font-semibold shadow-sm transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            New Diagram
          </button>
        </div>
      </div>

      {importError && (
        <div
          role="alert"
          aria-live="assertive"
          className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-500 flex items-center justify-between"
        >
          <span>{importError}</span>
          <button
            type="button"
            aria-label="Dismiss import error"
            onClick={() => setImportError(null)}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Search & Sort Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter saved diagrams..."
            aria-label="Filter saved diagrams"
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] text-slate-900 dark:text-[#F8FAFC] focus:outline-none focus:border-[#F97316]"
          />
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Sort by:</span>
          <select
            aria-label="Sort saved diagrams"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'updated' | 'name' | 'runs')}
            className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] text-slate-900 dark:text-[#F8FAFC]"
          >
            <option value="updated">Last Modified</option>
            <option value="name">Name (A-Z)</option>
            <option value="runs">Most Executed</option>
          </select>
        </div>
      </div>

      {/* List */}
      {projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-[#26344B] p-12 text-center space-y-3">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            You do not have any saved diagrams yet.
          </p>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C] text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            Create Your First Diagram
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No diagrams matched "{query}".
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-[#26344B] bg-white dark:bg-[#131B29]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-[#26344B] text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Project Name</th>
                <th className="py-3 px-4 font-medium">Blocks</th>
                <th className="py-3 px-4 font-medium">Connections</th>
                <th className="py-3 px-4 font-medium">Runs</th>
                <th className="py-3 px-4 font-medium">Updated</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1E293E]">
              {filtered.map((proj) => {
                const isEditingName = renamingId === proj.id;
                const isConfirmingDelete = confirmDeleteId === proj.id;
                const isActive = proj.id === activeProjectId;

                return (
                  <tr
                    key={proj.id}
                    className="hover:bg-slate-50 dark:hover:bg-[#1A2436] transition-colors"
                  >
                    <td className="py-3 px-4">
                      {isEditingName ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (renameDraft.trim()) {
                              onRenameProject(proj.id, renameDraft.trim());
                            }
                            setRenamingId(null);
                          }}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            autoFocus
                            aria-label="Diagram name"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            className="px-2 py-1 text-xs rounded bg-slate-50 dark:bg-[#0B111C] border border-[#F97316] text-slate-900 dark:text-white focus:outline-none"
                          />
                          <button
                            type="submit"
                            aria-label="Save diagram name"
                            className="p-1 text-[#22C55E] hover:bg-emerald-500/10 rounded"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Cancel rename"
                            onClick={() => setRenamingId(null)}
                            className="p-1 text-slate-400 hover:text-slate-200 rounded"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      ) : (
                        <div>
                          <button
                            type="button"
                            onClick={() => onOpenProject(proj.id)}
                            className="font-semibold text-slate-900 dark:text-[#F8FAFC] hover:text-[#C2410C] dark:hover:text-[#FBBF24] transition-colors text-left"
                          >
                            {proj.name}
                            {isActive && (
                              <span className="ml-2 text-[11px] font-normal text-[#C2410C] dark:text-[#FBBF24]">
                                (Open)
                              </span>
                            )}
                          </button>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-xs">
                            {proj.description}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 tabular-nums text-slate-600 dark:text-slate-300">
                      {proj.nodes.length}
                    </td>
                    <td className="py-3 px-4 tabular-nums text-slate-600 dark:text-slate-300">
                      {proj.edges.length}
                    </td>
                    <td className="py-3 px-4 tabular-nums text-slate-600 dark:text-slate-300">
                      {proj.executionCount}
                    </td>
                    <td className="py-3 px-4 tabular-nums text-slate-500 dark:text-slate-400">
                      {new Date(proj.updatedAt).toLocaleString([], {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        {isConfirmingDelete ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteProject(proj.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-1 rounded bg-red-600 text-white text-[11px] font-medium hover:bg-red-500"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded border border-slate-200 dark:border-[#26344B] text-[11px]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpenProject(proj.id)}
                              title="Open in Editor"
                              aria-label={`Open ${proj.name} in editor`}
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-[#C2410C] dark:hover:text-[#FBBF24]"
                            >
                              <FolderOpen className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(proj.id);
                                setRenameDraft(proj.name);
                              }}
                              title="Rename"
                              aria-label={`Rename ${proj.name}`}
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDuplicateProject(proj.id)}
                              title="Duplicate"
                              aria-label={`Duplicate ${proj.name}`}
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => exportProjectAsJson(proj)}
                              title="Export JSON"
                              aria-label={`Export ${proj.name} as JSON`}
                              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(proj.id)}
                              title="Delete"
                              aria-label={`Delete ${proj.name}`}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-red-500 hover:bg-red-500/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ImportPreviewModal
        report={pendingImport?.report ?? null}
        fileName={pendingImport?.fileName ?? ''}
        onConfirm={(imported) => {
          setPendingImport(null);
          onImportProject(imported);
        }}
        onCancel={() => setPendingImport(null)}
      />
    </div>
  );
}
