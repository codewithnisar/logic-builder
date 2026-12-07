import { useState } from 'react';
import { Play } from 'lucide-react';
import { QUICK_TEMPLATES } from '../../data/templates';
import type { QuickTemplate } from '../../types/flowchart';

interface TemplatesViewProps {
  onUseTemplate: (template: QuickTemplate) => void;
}

const CATEGORIES = ['All', 'Basics', 'Conditionals', 'Loops', 'Algorithms'] as const;

export function TemplatesView({ onUseTemplate }: TemplatesViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<(typeof CATEGORIES)[number]>('All');

  const filtered = QUICK_TEMPLATES.filter(
    (t) => selectedCategory === 'All' || t.category === selectedCategory
  );

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-[#26344B]">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-[#F8FAFC]">
            Flowchart Templates
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Launch complete, runnable algorithms to study or customize in the visual editor.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                selectedCategory === cat
                  ? 'bg-white dark:bg-[#F59E0B] text-slate-900 dark:text-[#0B111C] shadow-sm font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((tpl) => (
          <div
            key={tpl.id}
            className="p-5 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] flex flex-col justify-between gap-5"
          >
            <div className="space-y-2">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {tpl.category} · {tpl.difficulty} · {tpl.nodes.length} blocks · {tpl.edges.length} connections
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-[#F8FAFC]">
                {tpl.name}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {tpl.description}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-[#1E293E] flex items-center justify-end">
              <button
                type="button"
                onClick={() => onUseTemplate(tpl)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-[#F59E0B] to-[#F97316] hover:from-[#FBBF24] hover:to-[#FB923C] text-[#0B111C] text-xs font-semibold shadow-sm transition-colors"
              >
                <Play className="h-3.5 w-3.5" />
                Open Template
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
