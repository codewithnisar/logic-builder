import { useState, type DragEvent } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Box,
  Code2,
  Cpu,
  GitBranch,
  GitFork,
  MessageSquare,
  Play,
  Plus,
  Repeat,
  RotateCw,
  Search,
  Square,
} from 'lucide-react';
import { BLOCK_CATALOG, CATEGORY_LABELS } from '../../data/blockCatalog';
import type { BlockCategory, BlockType } from '../../types/flowchart';

interface BlockLibrarySidebarProps {
  onAddBlock: (blockType: BlockType) => void;
}

const CATEGORIES: BlockCategory[] = ['basic', 'decision', 'loop', 'utility'];

function renderCategoryIcon(type: BlockType) {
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

export function BlockLibrarySidebar({ onAddBlock }: BlockLibrarySidebarProps) {
  const [query, setQuery] = useState('');

  const handleDragStart = (event: DragEvent<HTMLButtonElement>, blockType: BlockType) => {
    event.dataTransfer.setData('application/logicbuilder-block', blockType);
    event.dataTransfer.effectAllowed = 'move';
  };

  const normalizedQuery = query.trim().toLowerCase();

  return (
    <aside className="flex flex-col h-full bg-white dark:bg-[#131B29] border-r border-slate-200 dark:border-[#26344B] select-none">
      <div className="p-3 border-b border-slate-200 dark:border-[#26344B]">
        <h2 className="text-xs font-semibold text-slate-900 dark:text-[#F8FAFC] mb-2">
          Block Library
        </h2>
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter blocks..."
            aria-label="Filter blocks"
            className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B] text-slate-900 dark:text-[#F8FAFC] placeholder:text-slate-400 focus:outline-none focus:border-[#F97316]"
          />
        </div>
        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          Drag onto canvas or click to insert.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {CATEGORIES.map((category) => {
          const items = BLOCK_CATALOG.filter(
            (b) =>
              b.category === category &&
              (!normalizedQuery ||
                b.name.toLowerCase().includes(normalizedQuery) ||
                b.shortDesc.toLowerCase().includes(normalizedQuery))
          );
          if (items.length === 0) return null;

          return (
            <div key={category}>
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
                {CATEGORY_LABELS[category]}
              </div>
              <div className="space-y-1.5">
                {items.map((item) => {
                  const Icon = renderCategoryIcon(item.type);
                  return (
                    <button
                      key={item.type}
                      type="button"
                      draggable
                      onDragStart={(e) => handleDragStart(e, item.type)}
                      onClick={() => onAddBlock(item.type)}
                      className="w-full flex items-center justify-between gap-2 p-2 rounded-lg border border-slate-200/80 dark:border-[#26344B] bg-slate-50/70 dark:bg-[#0F1624] hover:border-[#F97316]/60 hover:bg-amber-50/50 dark:hover:bg-[#1B2538] text-left transition-colors group cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-7 w-7 shrink-0 rounded-md flex items-center justify-center text-white"
                          style={{ backgroundColor: item.accentColor }}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-[#F8FAFC] truncate">
                            {item.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {item.shortDesc}
                          </div>
                        </div>
                      </div>
                      <Plus className="h-3.5 w-3.5 shrink-0 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
