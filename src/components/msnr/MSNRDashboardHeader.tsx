import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { getSymbolContractSpec } from '../../ict/risk';
import type { MSNRAnalysisResult, MSNRStorylineDirection } from '../../msnr/types';

interface MSNRDashboardHeaderProps {
  analysis: MSNRAnalysisResult | null;
  isLoading: boolean;
  onRefresh: () => void;
}

function directionColor(dir: MSNRStorylineDirection): string {
  if (dir === 'bullish') return 'text-emerald-600 dark:text-emerald-400';
  if (dir === 'bearish') return 'text-rose-600 dark:text-rose-400';
  return 'text-slate-500 dark:text-slate-400';
}

function formatDir(dir: MSNRStorylineDirection | undefined): string {
  if (!dir) return 'Neutral';
  return dir.charAt(0).toUpperCase() + dir.slice(1);
}

export const MSNRDashboardHeader: React.FC<MSNRDashboardHeaderProps> = ({
  analysis,
  isLoading,
  onRefresh,
}) => {
  const decimals = analysis ? getSymbolContractSpec(analysis.symbol).decimals : 2;
  const sig = analysis?.signal;
  const story = analysis?.storyline;

  const signalColor =
    sig?.action === 'BUY'
      ? 'text-emerald-600 dark:text-emerald-400'
      : sig?.action === 'SELL'
      ? 'text-rose-600 dark:text-rose-400'
      : 'text-amber-600 dark:text-amber-400';

  const lastTimeLabel = analysis
    ? new Date(analysis.analyzedAt).toISOString().slice(11, 19) + ' UTC'
    : '—';

  return (
    <section
      aria-label="MSNR Strategy Summary"
      data-testid="msnr-dashboard-header"
      className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]"
    >
      {/* Top Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            MSNR — Malaysian Support &amp; Resistance
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {analysis?.symbol ?? '—'} · {analysis?.session ?? '—'} · Updated {lastTimeLabel}
          </span>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={isLoading}
          className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-300 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          {isLoading ? 'Syncing MTF...' : 'Refresh MTF'}
        </button>
      </div>

      {/* Primary Unboxed Tabular Metrics Row (13 required metrics cleanly organized) */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-3 sm:grid-cols-3 lg:grid-cols-6">
        <div>
          <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Market Price
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {analysis && analysis.currentPrice > 0
              ? analysis.currentPrice.toFixed(decimals)
              : '—'}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {analysis?.spread !== null && analysis?.spread !== undefined
              ? `Spread ${analysis.spread.toFixed(decimals)}`
              : analysis?.session ?? '—'}
          </div>
        </div>

        <div>
          <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            HTF Direction
          </div>
          <div
            className={`mt-0.5 font-mono text-sm font-semibold uppercase ${directionColor(
              story?.higherTimeframeDirection ?? 'neutral'
            )}`}
          >
            {formatDir(story?.higherTimeframeDirection)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {story?.conflictDetected
              ? 'TF Conflict detected'
              : story?.potentialDirectionChange
              ? 'Potential turn'
              : 'Aligned structure'}
          </div>
        </div>

        <div>
          <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Storyline (1D · 4H · 1H)
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-xs font-semibold">
            <span className={directionColor(story?.dailyStoryline?.direction ?? 'neutral')}>
              1D {formatDir(story?.dailyStoryline?.direction).slice(0, 4)}
            </span>
            <span className="text-slate-400">·</span>
            <span className={directionColor(story?.h4Storyline?.direction ?? 'neutral')}>
              4H {formatDir(story?.h4Storyline?.direction).slice(0, 4)}
            </span>
            <span className="text-slate-400">·</span>
            <span className={directionColor(story?.h1Confirmation?.direction ?? 'neutral')}>
              1H {formatDir(story?.h1Confirmation?.direction).slice(0, 4)}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            H1 Confirm: {story?.h1Confirmation?.ltfConfirmed ? 'Confirmed' : 'Pending'}
          </div>
        </div>

        <div>
          <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Nearest Fresh Support
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {analysis?.nearestFreshSupport
              ? analysis.nearestFreshSupport.price.toFixed(decimals)
              : 'None'}
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
            {analysis?.nearestFreshSupport
              ? `${
                  analysis.nearestFreshSupport.flipType !== 'NONE'
                    ? analysis.nearestFreshSupport.flipType
                    : analysis.nearestFreshSupport.type.replace('_LEVEL', '-Lvl')
                } · ${analysis.nearestFreshSupport.timeframe}`
              : 'No fresh support below'}
          </div>
        </div>

        <div>
          <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Nearest Fresh Resistance
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-rose-600 dark:text-rose-400">
            {analysis?.nearestFreshResistance
              ? analysis.nearestFreshResistance.price.toFixed(decimals)
              : 'None'}
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
            {analysis?.nearestFreshResistance
              ? `${
                  analysis.nearestFreshResistance.flipType !== 'NONE'
                    ? analysis.nearestFreshResistance.flipType
                    : analysis.nearestFreshResistance.type.replace('_LEVEL', '-Lvl')
                } · ${analysis.nearestFreshResistance.timeframe}`
              : 'No fresh resistance above'}
          </div>
        </div>

        <div>
          <div className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Active Signal · Quality
          </div>
          <div className="mt-0.5 flex items-baseline gap-2 font-mono text-sm font-bold tabular-nums">
            <span className={signalColor}>{sig?.action ?? 'WAIT'}</span>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {sig ? `${sig.qualityScore}/100` : '0/100'}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {sig ? `${sig.lifecycleStatus} · ${sig.qualityLabel}` : 'Evaluating'}
          </div>
        </div>
      </div>

      {/* Feed Warnings (graceful degradation for incomplete/missing timeframes) */}
      {analysis && analysis.warnings.length > 0 && (
        <div className="flex items-start gap-2 border-t border-amber-500/30 bg-amber-50 dark:bg-amber-950/25 px-4 py-2 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span className="leading-snug">{analysis.warnings.slice(0, 2).join(' · ')}</span>
        </div>
      )}
    </section>
  );
};
