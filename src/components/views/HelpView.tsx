import { BLOCK_CATALOG, CATEGORY_LABELS } from '../../data/blockCatalog';
import type { BlockCategory } from '../../types/flowchart';

const CATEGORIES: BlockCategory[] = ['basic', 'decision', 'loop', 'utility'];

export function HelpView() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="pb-6 border-b border-slate-200 dark:border-[#26344B]">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-[#F8FAFC]">
          Help & Documentation
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
          Reference guide for building, connecting, and simulating flowcharts in Logic Builder.
        </p>
      </div>

      {/* Getting Started */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-[#F8FAFC]">
          How Logic Builder Works
        </h2>
        <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <li>
            Every executable flowchart begins with a single <strong>Start</strong> block and
            terminates at one or more <strong>End</strong> blocks.
          </li>
          <li>
            Drag blocks from the left Block Library onto the canvas, or click any block card to
            insert it immediately.
          </li>
          <li>
            Drag from a bottom output handle to a top input handle to connect blocks. Drag an
            existing arrow endpoint to reconnect it.
          </li>
          <li>
            Select any block to configure variables, conditions, loop steps, or output
            expressions in the Properties panel.
          </li>
          <li>
            Click <strong>Run</strong> to animate execution automatically, or{' '}
            <strong>Step</strong> to advance one block at a time while inspecting variables.
          </li>
        </ol>
      </section>

      {/* Safe Expression Syntax */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-[#F8FAFC]">
          Expression Syntax & Operators
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          All expressions run inside a sandboxed parser (no arbitrary code execution).
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B] space-y-1.5">
            <div className="font-semibold text-slate-900 dark:text-white">
              Arithmetic & Strings
            </div>
            <div className="font-mono text-slate-600 dark:text-slate-300 space-y-1">
              <div>a + b, a - b, a * b, a / b</div>
              <div>num % 2 (remainder / modulo)</div>
              <div>x ** 2 (exponentiation)</div>
              <div>"Result: " + total</div>
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B] space-y-1.5">
            <div className="font-semibold text-slate-900 dark:text-white">
              Comparisons & Logic
            </div>
            <div className="font-mono text-slate-600 dark:text-slate-300 space-y-1">
              <div>==, !=, &gt;, &lt;, &gt;=, &lt;=</div>
              <div>&amp;&amp; (AND), || (OR), ! (NOT)</div>
              <div>abs(x), sqrt(x), pow(a, b)</div>
              <div>min(a, b), max(a, b), round(x)</div>
            </div>
          </div>
        </div>
      </section>

      {/* Loop Wiring Guide */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] space-y-2">
        <h2 className="text-base font-semibold text-slate-900 dark:text-[#F8FAFC]">
          Simulating Loops
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Loop blocks (<strong>For Loop</strong>, <strong>While Loop</strong>,{' '}
          <strong>Do While Loop</strong>) expose two bottom outputs: <strong>LOOP</strong>{' '}
          (left) and <strong>EXIT</strong> (right). Connect the <strong>LOOP</strong> handle
          through your repeated body blocks and wire the final body block back into the loop
          block&apos;s top input handle. When the loop condition becomes false, execution
          automatically continues along the <strong>EXIT</strong> branch.
        </p>
      </section>

      {/* Block Reference */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-[#F8FAFC]">
          Block Reference
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {CATEGORIES.map((cat) => (
            <div
              key={cat}
              className="p-4 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] space-y-2.5"
            >
              <h3 className="text-xs font-semibold text-[#C2410C] dark:text-[#FBBF24]">
                {CATEGORY_LABELS[cat]}
              </h3>
              <div className="space-y-2">
                {BLOCK_CATALOG.filter((b) => b.category === cat).map((item) => (
                  <div key={item.type} className="text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {item.name}:{' '}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      {item.shortDesc}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Keyboard Shortcuts */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#131B29] border border-slate-200 dark:border-[#26344B] space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-[#F8FAFC]">
          Keyboard Shortcuts
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-[#1E293E]">
            <span className="text-slate-600 dark:text-slate-300">Delete selected items</span>
            <kbd className="font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B]">
              Delete / Backspace
            </kbd>
          </div>
          <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-[#1E293E]">
            <span className="text-slate-600 dark:text-slate-300">Save diagram</span>
            <kbd className="font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B]">
              Ctrl / Cmd + S
            </kbd>
          </div>
          <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-[#1E293E]">
            <span className="text-slate-600 dark:text-slate-300">Undo change</span>
            <kbd className="font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B]">
              Ctrl / Cmd + Z
            </kbd>
          </div>
          <div className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-[#1E293E]">
            <span className="text-slate-600 dark:text-slate-300">Redo change</span>
            <kbd className="font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-[#0B111C] border border-slate-200 dark:border-[#26344B]">
              Ctrl / Cmd + Y
            </kbd>
          </div>
        </div>
      </section>
    </div>
  );
}
