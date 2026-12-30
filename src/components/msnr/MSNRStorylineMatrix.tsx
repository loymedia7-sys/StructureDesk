import React from 'react';
import { AlertTriangle, Check, Clock, Crosshair } from 'lucide-react';
import { getSymbolContractSpec } from '../../ict/risk';
import type { MarketSymbol } from '../../ict/types';
import type { MSNRAnalysisResult, MSNRLevel } from '../../msnr/types';

interface MSNRStorylineMatrixProps {
  symbol: MarketSymbol;
  analysis: MSNRAnalysisResult | null;
  selectedLevel: MSNRLevel | null;
  onSelectLevel: (level: MSNRLevel | null) => void;
}

export const MSNRStorylineMatrix: React.FC<MSNRStorylineMatrixProps> = ({
  symbol,
  analysis,
  selectedLevel,
  onSelectLevel,
}) => {
  const decimals = getSymbolContractSpec(symbol).decimals;
  const pairs = analysis?.storyline.pairs ?? [];
  const levels = analysis?.chartLevels.slice(-18).reverse() ?? [];

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      {/* Multi-Timeframe Storyline Matrix */}
      <section
        aria-label="Multi-Timeframe Storyline Matrix"
        className="xl:col-span-7 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Multi-Timeframe Storyline Engine
          </h3>
          {analysis?.storyline.conflictDetected && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5" />
              {analysis.storyline.conflictSummary}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">Pair</th>
                <th className="px-3 py-2 font-medium">Direction</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium text-right">HTF Level</th>
                <th className="px-3 py-2 font-medium text-center">LTF Confirm</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
              {pairs.map((p) => {
                const dirCls =
                  p.direction === 'bullish'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : p.direction === 'bearish'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-500 dark:text-slate-400';
                const statusLabel =
                  p.status === 'confirmed_direction'
                    ? 'Confirmed'
                    : p.status === 'potential_change'
                    ? 'Potential Turn'
                    : p.status === 'conflicting'
                    ? 'Conflicting'
                    : 'Neutral';

                return (
                  <tr
                    key={p.pairId}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {p.htf} → {p.ltf}
                    </td>
                    <td className={`px-3 py-2 font-semibold uppercase ${dirCls}`}>
                      {p.direction}
                    </td>
                    <td className="px-3 py-2 font-sans text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {statusLabel}
                      {p.dataStatus !== 'ok' && (
                        <span className="ml-1 text-[10px] text-amber-500">({p.dataStatus})</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-300">
                      {p.htfLevel ? p.htfLevel.price.toFixed(decimals) : '—'}
                    </td>
                    <td className="px-3 py-2 text-center">
                      {p.ltfConfirmed ? (
                        <Check className="inline h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Clock className="inline h-3.5 w-3.5 text-slate-400" />
                      )}
                    </td>
                  </tr>
                );
              })}
              {pairs.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center font-sans text-slate-500">
                    No multi-timeframe storyline pairs enabled. Enable pairs in MSNR Settings.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Active Chart MSNR Levels Directory (clickable to highlight & inspect on chart) */}
      <section
        aria-label="Detected MSNR Levels"
        className="xl:col-span-5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            Detected Levels ({levels.length}) · Click to Inspect
          </h3>
          {selectedLevel && (
            <button
              type="button"
              onClick={() => onSelectLevel(null)}
              className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline"
            >
              Clear selection
            </button>
          )}
        </div>

        <div className="max-h-64 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {levels.map((lvl) => {
            const isSelected = selectedLevel?.id === lvl.id;
            const isFreshVisual = lvl.fresh || (lvl.flipType !== 'NONE' && lvl.freshSinceFlip);
            const label =
              lvl.flipType !== 'NONE'
                ? `${lvl.flipType} (${lvl.type.replace('_LEVEL', '')})`
                : lvl.type === 'A_LEVEL'
                ? 'A-Level'
                : lvl.type === 'V_LEVEL'
                ? 'V-Level'
                : lvl.type === 'GAP_BULL'
                ? 'Bull Gap'
                : 'Bear Gap';

            return (
              <button
                key={lvl.id}
                type="button"
                onClick={() => onSelectLevel(isSelected ? null : lvl)}
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors ${
                  isSelected
                    ? 'bg-sky-50 dark:bg-sky-500/15'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Crosshair
                    className={`h-3.5 w-3.5 shrink-0 ${
                      lvl.currentRole === 'support' ? 'text-emerald-500' : 'text-rose-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {label} · {lvl.currentRole.toUpperCase()}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isFreshVisual ? 'Fresh' : `Unfresh (${lvl.retestCount}x)`} ·{' '}
                      {new Date(lvl.formedTime * 1000).toISOString().slice(5, 16).replace('T', ' ')}
                    </div>
                  </div>
                </div>
                <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 pl-2">
                  {lvl.price.toFixed(decimals)}
                </div>
              </button>
            );
          })}
          {levels.length === 0 && (
            <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No MSNR levels detected on current timeframe candles yet.
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
