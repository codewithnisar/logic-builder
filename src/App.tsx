import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Menu, Plus, X } from 'lucide-react';
import { BrandLogo } from './components/BrandLogo';
import { ErrorBoundary } from './components/ErrorBoundary';

const FlowchartEditor = lazy(() =>
  import('./components/editor/FlowchartEditor').then((m) => ({
    default: m.FlowchartEditor,
  }))
);
const DashboardView = lazy(() =>
  import('./components/views/DashboardView').then((m) => ({
    default: m.DashboardView,
  }))
);
const DiagramsView = lazy(() =>
  import('./components/views/DiagramsView').then((m) => ({
    default: m.DiagramsView,
  }))
);
const HelpView = lazy(() =>
  import('./components/views/HelpView').then((m) => ({
    default: m.HelpView,
  }))
);
const SettingsView = lazy(() =>
  import('./components/views/SettingsView').then((m) => ({
    default: m.SettingsView,
  }))
);
const TemplatesView = lazy(() =>
  import('./components/views/TemplatesView').then((m) => ({
    default: m.TemplatesView,
  }))
);
import type {
  AppSettings,
  AppView,
  FlowchartProject,
  QuickTemplate,
} from './types/flowchart';
import {
  DEFAULT_SETTINGS,
  clearAllStorageData,
  createBlankProject,
  createProjectFromTemplate,
  duplicateProjectRecord,
  loadActiveProjectId,
  loadProjects,
  loadSettings,
  loadTotalExecutions,
  saveActiveProjectId,
  saveProjects,
  saveSettings,
  saveTotalExecutions,
  shouldConfirmUnsavedDiscard,
} from './utils/storage';

const NAV_ITEMS: { id: AppView; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'editor', label: 'Editor' },
  { id: 'diagrams', label: 'My Diagrams' },
  { id: 'templates', label: 'Templates' },
  { id: 'settings', label: 'Settings' },
  { id: 'help', label: 'Help' },
];

export default function App() {
  const [projects, setProjects] = useState<FlowchartProject[]>(() => loadProjects());
  const [activeProjectId, setActiveProjectId] = useState<string | null>(() =>
    loadActiveProjectId()
  );
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [totalExecutions, setTotalExecutions] = useState<number>(() =>
    loadTotalExecutions()
  );
  const [currentView, setCurrentView] = useState<AppView>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const editorSaveHandlerRef = useRef<(() => void) | null>(null);

  const registerSaveHandler = useCallback((handler: (() => void) | null) => {
    editorSaveHandlerRef.current = handler;
  }, []);

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  // Persist projects
  useEffect(() => {
    saveProjects(projects);
  }, [projects]);

  useEffect(() => {
    saveActiveProjectId(activeProjectId);
  }, [activeProjectId]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    saveTotalExecutions(totalExecutions);
  }, [totalExecutions]);

  const activeProject = useMemo(() => {
    if (activeProjectId) {
      const found = projects.find((p) => p.id === activeProjectId);
      if (found) return found;
    }
    return projects[0] ?? null;
  }, [activeProjectId, projects]);

  const runWithUnsavedGuard = useCallback(
    (action: () => void) => {
      if (
        shouldConfirmUnsavedDiscard({
          currentView,
          autoSave: settings.autoSave,
          hasUnsavedChanges,
        })
      ) {
        setPendingAction(() => action);
        setMobileMenuOpen(false);
        return;
      }
      action();
    },
    [currentView, hasUnsavedChanges, settings.autoSave]
  );

  const handleCreateNewDiagram = useCallback(() => {
    runWithUnsavedGuard(() => {
      const nextNumber = projects.length + 1;
      const created = createBlankProject(
        `Flowchart ${nextNumber}`,
        settings.defaultMaxIterations
      );
      setProjects((prev) => [created, ...prev]);
      setActiveProjectId(created.id);
      setCurrentView('editor');
      setMobileMenuOpen(false);
    });
  }, [projects.length, runWithUnsavedGuard, settings.defaultMaxIterations]);

  const handleOpenProject = useCallback((projectId: string) => {
    runWithUnsavedGuard(() => {
      setActiveProjectId(projectId);
      setCurrentView('editor');
      setMobileMenuOpen(false);
    });
  }, [runWithUnsavedGuard]);

  const handleUseTemplate = useCallback((template: QuickTemplate) => {
    runWithUnsavedGuard(() => {
      const created = createProjectFromTemplate(template);
      setProjects((prev) => [created, ...prev]);
      setActiveProjectId(created.id);
      setCurrentView('editor');
      setMobileMenuOpen(false);
    });
  }, [runWithUnsavedGuard]);

  const handleSaveProject = useCallback((updated: FlowchartProject) => {
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((p) =>
        p.id === updated.id
          ? {
              ...updated,
              executionCount: Math.max(p.executionCount, updated.executionCount),
              lastExecutedAt: p.lastExecutedAt ?? updated.lastExecutedAt,
            }
          : p
      );
    });
  }, []);

  const handleRecordExecution = useCallback((projectId: string) => {
    setTotalExecutions((prev) => prev + 1);
    const now = new Date().toISOString();
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? { ...p, executionCount: p.executionCount + 1, lastExecutedAt: now }
          : p
      )
    );
  }, []);

  const handleRenameProject = useCallback((projectId: string, newName: string) => {
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? { ...p, name: newName, updatedAt: new Date().toISOString() }
          : p
      )
    );
  }, []);

  const handleDuplicateProject = useCallback(
    (projectId: string) => {
      const target = projects.find((p) => p.id === projectId);
      if (!target) return;
      const copy = duplicateProjectRecord(target);
      setProjects((prev) => [copy, ...prev]);
    },
    [projects]
  );

  const handleDeleteProject = useCallback(
    (projectId: string) => {
      setProjects((prev) => {
        const remaining = prev.filter((p) => p.id !== projectId);
        if (activeProjectId === projectId) {
          setActiveProjectId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
    },
    [activeProjectId]
  );

  const handleImportProject = useCallback(
    (imported: FlowchartProject) => {
      runWithUnsavedGuard(() => {
        setProjects((prev) => [imported, ...prev]);
        setActiveProjectId(imported.id);
        setCurrentView('editor');
      });
    },
    [runWithUnsavedGuard]
  );

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleClearAllDiagrams = useCallback(() => {
    clearAllStorageData();
    setProjects([]);
    setActiveProjectId(null);
    setTotalExecutions(0);
    setCurrentView('dashboard');
  }, []);

  const handleNavigate = (view: AppView) => {
    if (view === currentView) {
      setMobileMenuOpen(false);
      return;
    }
    if (view === 'editor' && !activeProject) {
      handleCreateNewDiagram();
      return;
    }
    runWithUnsavedGuard(() => {
      setCurrentView(view);
      setMobileMenuOpen(false);
    });
  };

  return (
    <div className="min-h-screen h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#0B111C] text-slate-900 dark:text-[#F8FAFC]">
      {/* Top Navigation Bar (3-zone contract) */}
      <header className="no-print h-14 shrink-0 flex items-center justify-between gap-8 px-4 sm:px-6 bg-white dark:bg-[#131B29] border-b border-slate-200 dark:border-[#26344B]">
        {/* Zone 1: Brand Logo */}
        <button
          type="button"
          onClick={() => handleNavigate('dashboard')}
          className="inline-flex items-center whitespace-nowrap shrink-0 rounded-lg focus-visible:outline-none"
        >
          <BrandLogo variant="header" />
        </button>

        {/* Zone 2: Single-line Navigation Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                currentView === item.id
                  ? 'border-[#F97316] text-slate-900 dark:text-[#F8FAFC]'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-[#F8FAFC]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Primary Action + Mobile Menu Trigger */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCreateNewDiagram}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C] text-xs font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            New Diagram
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="md:hidden p-2 rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-600 dark:text-slate-300"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="no-print md:hidden bg-white dark:bg-[#131B29] border-b border-slate-200 dark:border-[#26344B] px-4 py-2 space-y-1">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium ${
                currentView === item.id
                  ? 'bg-[#F59E0B]/15 text-[#C2410C] dark:text-[#FBBF24]'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 overflow-y-auto">
        <ErrorBoundary
          resetKey={`${currentView}:${activeProject?.id ?? 'none'}`}
          showDashboardAction={currentView !== 'dashboard'}
          onReturnToDashboard={() => {
            setHasUnsavedChanges(false);
            setPendingAction(null);
            setCurrentView('dashboard');
            setMobileMenuOpen(false);
          }}
        >
          <Suspense
            fallback={
              <div
                role="status"
                aria-live="polite"
                className="flex h-full min-h-[240px] items-center justify-center p-8 text-xs text-slate-500 dark:text-slate-400"
              >
                Loading workspace...
              </div>
            }
          >
            {currentView === 'dashboard' && (
              <DashboardView
                projects={projects}
                totalExecutions={totalExecutions}
                onCreateNew={handleCreateNewDiagram}
                onOpenProject={handleOpenProject}
                onUseTemplate={handleUseTemplate}
                onNavigateTemplates={() => setCurrentView('templates')}
                onNavigateDiagrams={() => setCurrentView('diagrams')}
              />
            )}

            {currentView === 'editor' && activeProject && (
              <div className="h-full">
                <FlowchartEditor
                  project={activeProject}
                  settings={settings}
                  onSaveProject={handleSaveProject}
                  onRecordExecution={handleRecordExecution}
                  onImportProject={handleImportProject}
                  onUpdateSettings={handleUpdateSettings}
                  onDirtyChange={setHasUnsavedChanges}
                  registerSaveHandler={registerSaveHandler}
                />
              </div>
            )}

            {currentView === 'diagrams' && (
              <DiagramsView
                projects={projects}
                activeProjectId={activeProject?.id ?? null}
                onCreateNew={handleCreateNewDiagram}
                onOpenProject={handleOpenProject}
                onRenameProject={handleRenameProject}
                onDuplicateProject={handleDuplicateProject}
                onDeleteProject={handleDeleteProject}
                onImportProject={handleImportProject}
              />
            )}

            {currentView === 'templates' && (
              <TemplatesView onUseTemplate={handleUseTemplate} />
            )}

            {currentView === 'settings' && (
              <SettingsView
                settings={settings}
                projectCount={projects.length}
                onUpdateSettings={handleUpdateSettings}
                onResetDefaults={() => setSettings(DEFAULT_SETTINGS)}
                onClearAllDiagrams={handleClearAllDiagrams}
              />
            )}

            {currentView === 'help' && <HelpView />}
          </Suspense>
        </ErrorBoundary>
      </main>

      {/* Unsaved Changes Confirmation Modal (when auto-save is disabled) */}
      {pendingAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-dialog-title"
          className="no-print fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] shadow-2xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-lg bg-[#F59E0B]/15 text-[#F59E0B] flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h2
                  id="unsaved-dialog-title"
                  className="text-base font-semibold text-slate-900 dark:text-[#F8FAFC]"
                >
                  Unsaved Changes
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Auto-save is currently disabled and your active diagram has unsaved
                  changes. Save your work before leaving?
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const act = pendingAction;
                  setPendingAction(null);
                  setHasUnsavedChanges(false);
                  act();
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-500/30 text-red-500 hover:bg-red-500/10"
              >
                Discard Changes
              </button>
              <button
                type="button"
                onClick={() => {
                  const act = pendingAction;
                  editorSaveHandlerRef.current?.();
                  setPendingAction(null);
                  setHasUnsavedChanges(false);
                  act();
                }}
                className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C]"
              >
                Save & Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
