import { useMemo, useState } from 'react';
import {
  ArrowRight,
  FolderOpen,
  LayoutTemplate,
  Play,
  Plus,
  Search,
  Workflow,
} from 'lucide-react';
import { QUICK_TEMPLATES } from '../../data/templates';
import type { FlowchartProject, QuickTemplate } from '../../types/flowchart';
import { BrandLogo } from '../BrandLogo';

interface DashboardViewProps {
  projects: FlowchartProject[];
  totalExecutions: number;
  onCreateNew: () => void;
  onOpenProject: (projectId: string) => void;
  onUseTemplate: (template: QuickTemplate) => void;
  onNavigateTemplates: () => void;
  onNavigateDiagrams: () => void;
}

export function DashboardView({
  projects,
  totalExecutions,
  onCreateNew,
  onOpenProject,
  onUseTemplate,
  onNavigateTemplates,
  onNavigateDiagrams,
}: DashboardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const sortedProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...projects]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q)
      );
  }, [projects, searchQuery]);

  const recentProjects = sortedProjects.slice(0, 6);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
      {/* Welcome Hero + Primary Metrics */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-8 border-b border-slate-200 dark:border-[#26344B]">
        <div className="space-y-3 max-w-2xl">
          <BrandLogo variant="hero" />
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-[#F8FAFC] text-balance">
            Think Visually. Build Logically.
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
            Design structured flowcharts, wire conditions and loops, and step through live
            variable execution block by block.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C] text-sm font-semibold shadow-sm transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Create New Diagram
          </button>
          <button
            type="button"
            onClick={onNavigateTemplates}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#26344B] bg-white dark:bg-[#131B29] hover:border-[#F97316]/60 text-slate-900 dark:text-[#F8FAFC] text-sm font-medium transition-colors whitespace-nowrap"
          >
            <LayoutTemplate className="h-4 w-4 text-[#EA580C] dark:text-[#F59E0B]" />
            Browse Templates
          </button>
        </div>
      </section>

      {/* Real Workspace Metrics */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Projects
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900 dark:text-[#F8FAFC] tabular-nums">
            {projects.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Saved in browser storage
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Executions
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900 dark:text-[#F8FAFC] tabular-nums">
            {totalExecutions}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Completed or stepped runs
          </div>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Quick Templates
          </div>
          <div className="mt-2 text-3xl font-bold text-slate-900 dark:text-[#F8FAFC] tabular-nums">
            {QUICK_TEMPLATES.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Ready-to-run algorithms
          </div>
        </div>
      </section>

      {/* Recent Diagrams + Search */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-[#F8FAFC]">
              Recent Diagrams
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Reopen your saved flowcharts or search by project title.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative w-full sm:w-64">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search projects..."
                aria-label="Search projects"
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] text-slate-900 dark:text-[#F8FAFC] placeholder:text-slate-400 focus:outline-none focus:border-[#F97316]"
              />
            </div>

            {projects.length > 0 && (
              <button
                type="button"
                onClick={onNavigateDiagrams}
                className="text-xs font-medium text-[#C2410C] dark:text-[#FBBF24] hover:underline whitespace-nowrap shrink-0"
              >
                View all
              </button>
            )}
          </div>
        </div>

        {projects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-[#26344B] bg-white/60 dark:bg-[#131B29]/60 p-10 text-center space-y-4">
            <div className="h-11 w-11 mx-auto rounded-xl bg-[#F59E0B]/15 text-[#EA580C] dark:text-[#F59E0B] flex items-center justify-center">
              <Workflow className="h-5 w-5" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="text-base font-semibold text-slate-900 dark:text-[#F8FAFC]">
                No saved diagrams yet
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Start from a blank canvas or launch one of the ready-made templates below to
                explore variables, conditionals, and loops.
              </p>
            </div>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={onCreateNew}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C] text-xs font-semibold transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                Create New Diagram
              </button>
            </div>
          </div>
        ) : recentProjects.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-[#26344B] bg-white dark:bg-[#131B29] p-8 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              No projects match "{searchQuery}".
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {recentProjects.map((proj) => (
              <button
                key={proj.id}
                type="button"
                onClick={() => onOpenProject(proj.id)}
                className="group text-left p-4 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] hover:border-[#F97316]/70 transition-colors flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F8FAFC] truncate group-hover:text-[#C2410C] dark:group-hover:text-[#FBBF24] transition-colors">
                      {proj.name}
                    </h3>
                    <FolderOpen className="h-4 w-4 text-slate-400 group-hover:text-[#EA580C] dark:group-hover:text-[#F59E0B] shrink-0" />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                    {proj.description || 'Custom visual flowchart'}
                  </p>
                </div>

                <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums pt-2 border-t border-slate-100 dark:border-[#1E293E]">
                  <span>{proj.nodes.length} blocks</span>
                  <span aria-hidden="true">·</span>
                  <span>{proj.executionCount} runs</span>
                  <span aria-hidden="true">·</span>
                  <span>{new Date(proj.updatedAt).toLocaleDateString()}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Quick Start Templates */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-[#F8FAFC]">
              Quick Start Templates
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Load an interactive working flowchart into the editor with one click.
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateTemplates}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#C2410C] dark:text-[#FBBF24] hover:underline whitespace-nowrap"
          >
            All templates
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {QUICK_TEMPLATES.map((tpl) => (
            <div
              key={tpl.id}
              className="p-4 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] flex flex-col justify-between gap-4"
            >
              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tpl.category} · {tpl.difficulty}
                </div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-[#F8FAFC]">
                  {tpl.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2">
                  {tpl.description}
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-[#1E293E]">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {tpl.nodes.length} blocks
                </span>
                <button
                  type="button"
                  onClick={() => onUseTemplate(tpl)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F59E0B]/15 hover:bg-[#F59E0B] text-[#C2410C] dark:text-[#FBBF24] hover:text-[#0B111C] text-xs font-medium transition-colors"
                >
                  <Play className="h-3 w-3" />
                  Use Template
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
