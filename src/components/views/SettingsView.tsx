import { useState } from 'react';
import { AlertTriangle, RotateCcw, Trash2 } from 'lucide-react';
import type { AppSettings, EdgeCurveType } from '../../types/flowchart';

interface SettingsViewProps {
  settings: AppSettings;
  projectCount: number;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetDefaults: () => void;
  onClearAllDiagrams: () => void;
}

export function SettingsView({
  settings,
  projectCount,
  onUpdateSettings,
  onResetDefaults,
  onClearAllDiagrams,
}: SettingsViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="pb-6 border-b border-slate-200 dark:border-[#26344B]">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-[#F8FAFC]">
          Settings
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
          Configure appearance, canvas grid behavior, execution defaults, and local storage.
        </p>
      </div>

      {/* Appearance */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F8FAFC]">
          Appearance
        </h2>
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-slate-900 dark:text-[#F8FAFC]">
              Workspace Theme
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Switch between deep dark developer mode and crisp light mode.
            </div>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B]">
            <button
              type="button"
              aria-pressed={settings.theme === 'dark'}
              onClick={() => onUpdateSettings({ theme: 'dark' })}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                settings.theme === 'dark'
                  ? 'bg-[#F59E0B] text-[#0B111C] font-semibold'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Dark
            </button>
            <button
              type="button"
              aria-pressed={settings.theme === 'light'}
              onClick={() => onUpdateSettings({ theme: 'light' })}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                settings.theme === 'light'
                  ? 'bg-white text-slate-900 shadow-sm font-semibold'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Light
            </button>
          </div>
        </div>
      </section>

      {/* Canvas & Grid */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F8FAFC]">
          Canvas & Grid Controls
        </h2>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-slate-900 dark:text-[#F8FAFC]">
              Show Background Grid
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Display alignment dots across the flowchart canvas.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.showGrid}
            onChange={(e) => onUpdateSettings({ showGrid: e.target.checked })}
            className="h-4 w-4 accent-[#F97316]"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-slate-900 dark:text-[#F8FAFC]">
              Snap Blocks to Grid
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Automatically align dragged blocks to grid increments.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.snapToGrid}
            onChange={(e) => onUpdateSettings({ snapToGrid: e.target.checked })}
            className="h-4 w-4 accent-[#F97316]"
          />
        </label>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-slate-900 dark:text-[#F8FAFC]">
              Show Canvas Minimap
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Display an overview navigator in the bottom-right corner.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.showMinimap}
            onChange={(e) => onUpdateSettings({ showMinimap: e.target.checked })}
            className="h-4 w-4 accent-[#F97316]"
          />
        </label>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-slate-900 dark:text-[#F8FAFC]">
              Grid Spacing
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Pixel increment used for grid display and snapping.
            </div>
          </div>
          <select
            aria-label="Grid spacing"
            value={settings.gridSize}
            onChange={(e) => onUpdateSettings({ gridSize: Number(e.target.value) })}
            className="px-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B] text-slate-900 dark:text-white"
          >
            <option value={16}>16 px</option>
            <option value={20}>20 px</option>
            <option value={24}>24 px</option>
          </select>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-slate-900 dark:text-[#F8FAFC]">
              Connection Arrow Style
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Choose how edges route between blocks.
            </div>
          </div>
          <select
            aria-label="Connection arrow style"
            value={settings.edgeType}
            onChange={(e) =>
              onUpdateSettings({ edgeType: e.target.value as EdgeCurveType })
            }
            className="px-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B] text-slate-900 dark:text-white"
          >
            <option value="smoothstep">Orthogonal (Smooth Step)</option>
            <option value="default">Curved (Bezier)</option>
            <option value="straight">Straight Line</option>
          </select>
        </div>
      </section>

      {/* Execution & Persistence */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-[#F8FAFC]">
          Persistence & Engine Defaults
        </h2>

        <label className="flex items-center justify-between gap-4 cursor-pointer">
          <div>
            <div className="text-xs font-medium text-slate-900 dark:text-[#F8FAFC]">
              Auto-Save Changes
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Automatically persist diagram edits to browser LocalStorage.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.autoSave}
            onChange={(e) => onUpdateSettings({ autoSave: e.target.checked })}
            className="h-4 w-4 accent-[#F97316]"
          />
        </label>

        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-slate-900 dark:text-[#F8FAFC]">
              Default Loop Safety Limit
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Maximum iterations allowed per loop block before halting.
            </div>
          </div>
          <input
            type="number"
            aria-label="Default loop safety limit"
            min={10}
            max={1000}
            value={settings.defaultMaxIterations}
            onChange={(e) =>
              onUpdateSettings({
                defaultMaxIterations: Math.max(
                  10,
                  Math.min(1000, Number(e.target.value) || 100)
                ),
              })
            }
            className="w-24 px-2.5 py-1.5 text-xs font-mono rounded-lg bg-slate-50 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B] text-slate-900 dark:text-white text-right"
          />
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={onResetDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#26344B] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Preferences to Defaults
          </button>
        </div>
      </section>

      {/* Danger Zone */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#131B29] border border-red-500/30 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-red-500">Clear All Diagrams</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Permanently remove all {projectCount} saved diagrams and reset execution
              history from this browser.
            </p>
          </div>

          {!confirmClear ? (
            <button
              type="button"
              disabled={projectCount === 0}
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-45 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear All
            </button>
          ) : (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onClearAllDiagrams();
                  setConfirmClear(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                Yes, Delete Everything
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-[#26344B] text-xs font-medium"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
