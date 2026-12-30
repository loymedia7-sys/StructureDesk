import React, { useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { getSymbolContractSpec } from '../../ict/risk';
import type { MSNRSignal } from '../../msnr/types';

interface MSNRLiveSignalPanelProps {
  signal: MSNRSignal | null;
  isSaved: boolean;
  onSaveSignal: (signal: MSNRSignal) => void;
}

export const MSNRLiveSignalPanel: React.FC<MSNRLiveSignalPanelProps> = ({
  signal,
  isSaved,
  onSaveSignal,
}) => {
  const [showBreakdown, setShowBreakdown] = useState(true);

  if (!signal) {
    return (
      <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 text-xs text-slate-500 dark:text-slate-400">
        Loading multi-timeframe MSNR candle analysis...
      </div>
    );
  }

  const decimals = getSymbolContractSpec(signal.symbol).decimals;
  const isActionable = signal.action === 'BUY' || signal.action === 'SELL';
  const actionColor =
    signal.action === 'BUY'
      ? 'text-emerald-600 dark:text-emerald-400'
      : signal.action === 'SELL'
      ? 'text-rose-600 dark:text-rose-400'
      : 'text-amber-600 dark:text-amber-400';

  const fmt = (v: number | null) => (v !== null ? v.toFixed(decimals) : '—');

  return (
    <section
      aria-label="MSNR Live Signal Panel"
      data-testid="msnr-live-signal-panel"
      className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] divide-y divide-slate-200 dark:divide-slate-800"
    >
      {/* Signal Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Live Signal · {signal.strategy}
          </div>
          <div className="mt-0.5 flex items-baseline gap-2.5 font-mono">
            <span className={`text-lg font-bold ${actionColor}`}>{signal.action}</span>
            <span className="text-xs text-slate-700 dark:text-slate-300">{signal.symbol}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              · {signal.lifecycleStatus}
            </span>
          </div>
        </div>

        <div className="text-right font-mono tabular-nums">
          <div className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Quality Score
          </div>
          <div className="text-base font-bold text-slate-900 dark:text-slate-100">
            {signal.qualityScore}
            <span className="text-xs font-normal text-slate-500">/100</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {signal.qualityLabel}
          </div>
        </div>
      </div>

      {/* Structured Signal Metadata Table */}
      <div className="px-4 py-3 space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400">Storyline</span>
          <span className="font-mono font-medium text-right text-slate-800 dark:text-slate-200 truncate max-w-[240px]">
            {signal.storylineDirection.toUpperCase()} ({signal.storylineTimeframe})
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400">MSNR Level</span>
          <span className="font-mono font-medium text-right text-slate-800 dark:text-slate-200">
            {signal.levelSummary}
            {signal.level ? ` @ ${signal.level.price.toFixed(decimals)}` : ''}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400">Analysis / Confirm TF</span>
          <span className="font-mono text-slate-800 dark:text-slate-200">
            {signal.analysisTimeframe} / {signal.entryConfirmationTimeframe}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400">Session · ATR</span>
          <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
            {signal.session} · {fmt(signal.atrValue)}
          </span>
        </div>
      </div>

      {/* Entry / Stop Loss / TP1 / TP2 / TP3 (strictly shown only after confirmation) */}
      <div className="px-4 py-3">
        {isActionable ? (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular-nums">
              <div className="border-b border-slate-100 dark:border-slate-800/80 pb-1.5">
                <div className="text-[10px] uppercase text-slate-500">Entry</div>
                <div className="font-semibold text-sky-600 dark:text-sky-400">
                  {fmt(signal.entryPrice)}
                </div>
              </div>
              <div className="border-b border-slate-100 dark:border-slate-800/80 pb-1.5 text-right">
                <div className="text-[10px] uppercase text-slate-500">Stop Loss</div>
                <div className="font-semibold text-rose-600 dark:text-rose-400">
                  {fmt(signal.stopLoss)}
                </div>
              </div>
            </div>

            <div className="space-y-1 font-mono text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  TP1 (1:{signal.rrRatio?.toFixed(2) ?? '—'})
                </span>
                <span className="text-slate-800 dark:text-slate-200">{fmt(signal.tp1)}</span>
              </div>
              <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                {signal.tp1Source}
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-emerald-600 dark:text-emerald-400">
                  TP2 (1:{signal.rrToTp2?.toFixed(2) ?? '—'})
                </span>
                <span className="text-slate-800 dark:text-slate-200">{fmt(signal.tp2)}</span>
              </div>
              <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                {signal.tp2Source}
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-emerald-600 dark:text-emerald-400">
                  TP3 (1:{signal.rrToTp3?.toFixed(2) ?? '—'})
                </span>
                <span className="text-slate-800 dark:text-slate-200">{fmt(signal.tp3)}</span>
              </div>
              <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                {signal.tp3Source}
              </div>
            </div>

            <div className="flex items-start gap-1.5 pt-2 text-[11px] text-slate-600 dark:text-slate-400">
              <ShieldAlert className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-500" />
              <span>{signal.invalidationReason}</span>
            </div>

            <button
              type="button"
              onClick={() => onSaveSignal(signal)}
              disabled={isSaved}
              className={`mt-2 w-full inline-flex items-center justify-center gap-1.5 rounded px-3 py-2 text-xs font-semibold transition-colors ${
                isSaved
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 cursor-default'
                  : 'bg-sky-600 hover:bg-sky-500 text-white'
              }`}
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              {isSaved ? 'Recorded in MSNR Historical Ledger' : 'Save Confirmed Signal to Ledger'}
            </button>
          </div>
        ) : (
          <div className="space-y-1.5 text-xs">
            <div className="font-medium text-amber-700 dark:text-amber-300">
              WAIT — Confirmation Incomplete
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              {signal.invalidationReason}
            </p>
          </div>
        )}
      </div>

      {/* 7-Step MSNR Rule Gates Checklist */}
      <div className="px-4 py-3 space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          MSNR Confirmation Checklist
        </div>
        <div className="space-y-1.5">
          {signal.gates.map((gate) => (
            <div key={gate.id} className="flex items-start gap-2 text-xs">
              {gate.passed ? (
                <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0 text-emerald-500" />
              ) : (
                <XCircle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-slate-400 dark:text-slate-500" />
              )}
              <div className="min-w-0">
                <div className="font-medium text-slate-800 dark:text-slate-200">{gate.label}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                  {gate.detail}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Transparent 8-Component Quality Score Breakdown */}
      {signal.scoreBreakdown.length > 0 && (
        <div className="px-4 py-3">
          <button
            type="button"
            onClick={() => setShowBreakdown((v) => !v)}
            className="flex w-full items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
          >
            <span>Quality Score Breakdown (8 Factors)</span>
            {showBreakdown ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {showBreakdown && (
            <div className="mt-2.5 space-y-2">
              {signal.scoreBreakdown.map((item) => (
                <div key={item.key} className="space-y-0.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-700 dark:text-slate-300">{item.label}</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {item.score}/{item.maxScore}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-sky-500"
                      style={{ width: `${Math.round((item.score / item.maxScore) * 100)}%` }}
                    />
                  </div>
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                    {item.reason}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Analytical Disclaimer */}
      <div className="flex items-start gap-2 px-4 py-2.5 text-[10.5px] text-slate-500 dark:text-slate-400 leading-snug">
        <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />
        <span>
          Quality scores are internal MSNR rule classifications, not proven win probabilities or
          financial advice. Always verify risk and execution independently.
        </span>
      </div>
    </section>
  );
};
