import React, { useState } from 'react';
import { History, Play, Trash2 } from 'lucide-react';
import { getSymbolContractSpec } from '../../ict/risk';
import { ALL_SYMBOLS, ALL_TIMEFRAMES, type MarketSymbol, type Timeframe } from '../../ict/types';
import { runMSNRBacktest } from '../../msnr/backtest';
import type {
  MSNRBacktestConfig,
  MSNRBacktestReport,
  MSNRHistoricalSignalRecord,
  MSNRMultiTfCandles,
  MSNRSettings,
} from '../../msnr/types';

interface MSNRBacktestPanelProps {
  initialSymbol: MarketSymbol;
  settings: MSNRSettings;
  liveRecords: MSNRHistoricalSignalRecord[];
  onDeleteLiveRecord: (setupId: string) => void;
}

export const MSNRBacktestPanel: React.FC<MSNRBacktestPanelProps> = ({
  initialSymbol,
  settings,
  liveRecords,
  onDeleteLiveRecord,
}) => {
  const [subTab, setSubTab] = useState<'backtest' | 'live_ledger'>('backtest');
  const [symbol, setSymbol] = useState<MarketSymbol>(initialSymbol);
  const [dataSource, setDataSource] = useState<'live' | 'replay'>('replay');
  const [analysisTf, setAnalysisTf] = useState<Timeframe>(settings.analysisTimeframe);
  const [storylineTf, setStorylineTf] = useState<Timeframe>(settings.storylineTimeframe);
  const [entryTf, setEntryTf] = useState<Timeframe>(settings.entryConfirmationTimeframe);
  const [startingBalance, setStartingBalance] = useState(10000);
  const [riskPercent, setRiskPercent] = useState(1);
  const [spreadPoints, setSpreadPoints] = useState(2);
  const [slippagePoints, setSlippagePoints] = useState(0.5);
  const [commissionPct, setCommissionPct] = useState(0.05);
  const [targetTp, setTargetTp] = useState<'tp1' | 'tp2' | 'tp3'>('tp1');

  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<MSNRBacktestReport | null>(null);

  const handleRunBacktest = async () => {
    setIsRunning(true);
    setError(null);
    try {
      const tfs = Array.from(
        new Set<Timeframe>(['1D', '4H', '1H', '30m', '15m', '5m', storylineTf, analysisTf, entryTf])
      );
      const params = new URLSearchParams({
        symbol,
        source: dataSource,
        timeframes: tfs.join(','),
      });
      const res = await fetch(`/api/msnr/candles?${params.toString()}`);
      if (!res.ok) {
        throw new Error(`Failed to fetch historical candles (${res.status})`);
      }
      const data = await res.json();
      const candlesByTf = (data.timeframes ?? {}) as MSNRMultiTfCandles;
      const entryBars = candlesByTf[entryTf] ?? [];
      if (entryBars.length < 30) {
        throw new Error(
          `Insufficient closed ${entryTf} candles (${entryBars.length}) returned for ${symbol}. Try Replay or another timeframe.`
        );
      }

      const config: MSNRBacktestConfig = {
        symbol,
        analysisTimeframe: analysisTf,
        storylineTimeframe: storylineTf,
        entryConfirmationTimeframe: entryTf,
        startingBalance,
        riskPercent,
        spreadPoints,
        commissionPerTradePct: commissionPct,
        slippagePoints,
        targetTp,
        cooldownBars: 4,
      };

      const result = runMSNRBacktest({
        candlesByTf,
        settings,
        config,
      });
      setReport(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backtest execution failed.');
    } finally {
      setIsRunning(false);
    }
  };

  const decimals = getSymbolContractSpec(symbol).decimals;

  return (
    <div className="space-y-4">
      {/* Segmented Switch: Strictly Distinguish Historical Backtest vs Live Recorded Signals */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-1">
          <button
            type="button"
            onClick={() => setSubTab('backtest')}
            className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
              subTab === 'backtest'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Historical OHLCV Backtest (Simulation)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('live_ledger')}
            className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold transition-colors ${
              subTab === 'live_ledger'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Recorded Live Signals ({liveRecords.length})
          </button>
        </div>

        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          Backtest simulations and live recorded signals are tracked strictly separately.
        </span>
      </div>

      {subTab === 'backtest' ? (
        <div className="space-y-4">
          {/* Configuration Form */}
          <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6 text-xs">
              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">Symbol</span>
                <select
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value as MarketSymbol)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 font-mono text-slate-900 dark:text-slate-100"
                >
                  {ALL_SYMBOLS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">OHLCV Dataset</span>
                <select
                  value={dataSource}
                  onChange={(e) => setDataSource(e.target.value as 'live' | 'replay')}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 text-slate-900 dark:text-slate-100"
                >
                  <option value="replay">Closed-Candle Replay</option>
                  <option value="live">Live Historical Feed</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">Storyline TF</span>
                <select
                  value={storylineTf}
                  onChange={(e) => setStorylineTf(e.target.value as Timeframe)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 font-mono text-slate-900 dark:text-slate-100"
                >
                  {ALL_TIMEFRAMES.map((tf) => (
                    <option key={tf} value={tf}>
                      {tf}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">Analysis TF</span>
                <select
                  value={analysisTf}
                  onChange={(e) => setAnalysisTf(e.target.value as Timeframe)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 font-mono text-slate-900 dark:text-slate-100"
                >
                  {ALL_TIMEFRAMES.map((tf) => (
                    <option key={tf} value={tf}>
                      {tf}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">Entry Confirm TF</span>
                <select
                  value={entryTf}
                  onChange={(e) => setEntryTf(e.target.value as Timeframe)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 font-mono text-slate-900 dark:text-slate-100"
                >
                  {ALL_TIMEFRAMES.map((tf) => (
                    <option key={tf} value={tf}>
                      {tf}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">Target Exit</span>
                <select
                  value={targetTp}
                  onChange={(e) => setTargetTp(e.target.value as 'tp1' | 'tp2' | 'tp3')}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 font-mono text-slate-900 dark:text-slate-100"
                >
                  <option value="tp1">TP1 (Nearest Fresh)</option>
                  <option value="tp2">TP2 (Mid Target)</option>
                  <option value="tp3">TP3 (Extended)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">Balance ($)</span>
                <input
                  type="number"
                  min={100}
                  step={500}
                  value={startingBalance}
                  onChange={(e) => setStartingBalance(Number(e.target.value) || 10000)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">Risk / Trade (%)</span>
                <input
                  type="number"
                  min={0.1}
                  max={5}
                  step={0.25}
                  value={riskPercent}
                  onChange={(e) => setRiskPercent(Number(e.target.value) || 1)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">Spread (pips)</span>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={spreadPoints}
                  onChange={(e) => setSpreadPoints(Math.max(0, Number(e.target.value)))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">Slippage (pips)</span>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={slippagePoints}
                  onChange={(e) => setSlippagePoints(Math.max(0, Number(e.target.value)))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-500 dark:text-slate-400">Commission (%)</span>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={commissionPct}
                  onChange={(e) => setCommissionPct(Math.max(0, Number(e.target.value)))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </label>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleRunBacktest}
                  disabled={isRunning}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {isRunning ? 'Running...' : 'Run Backtest'}
                </button>
              </div>
            </div>

            {error && (
              <div className="mt-3 rounded border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}
          </div>

          {/* Backtest Results */}
          {report && (
            <div className="space-y-4">
              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                    Historical Backtest Summary · {report.config.symbol} ({report.config.storylineTimeframe} → {report.config.analysisTimeframe} → {report.config.entryConfirmationTimeframe})
                  </div>
                  <span className="text-[11px] font-mono text-amber-600 dark:text-amber-400">
                    SIMULATED HISTORICAL RESULTS (NON-LIVE)
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-8 font-mono tabular-nums">
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Bars Scanned</div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {report.totalSetupsEvaluated}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Confirmed BUY/SELL</div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {report.confirmedSignals} ({report.confirmedBuySignals}B / {report.confirmedSellSignals}S)
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Wins / Losses</div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {report.wins}W / {report.losses}L
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Win Rate</div>
                    <div className="text-sm font-semibold text-sky-600 dark:text-sky-400">
                      {report.winRate}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Avg Planned R:R</div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      1:{report.averageRR}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Profit Factor</div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {report.profitFactor}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Max Drawdown</div>
                    <div className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                      {report.maxDrawdownPct}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-500">Ending Balance</div>
                    <div
                      className={`text-sm font-semibold ${
                        report.netReturnPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      ${report.finalBalance.toLocaleString()} ({report.netReturnPct >= 0 ? '+' : ''}
                      {report.netReturnPct}%)
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500 dark:text-slate-400">{report.disclaimer}</p>
              </div>

              {/* Breakdown by Session, Timeframe, Symbol */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {[
                  { title: 'Performance by Trading Session', rows: report.bySession },
                  { title: 'Performance by Timeframe', rows: report.byTimeframe },
                  { title: 'Performance by Symbol', rows: report.bySymbol },
                ].map((group) => (
                  <div
                    key={group.title}
                    className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden"
                  >
                    <div className="border-b border-slate-200 dark:border-slate-800 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      {group.title}
                    </div>
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead className="bg-slate-50 dark:bg-[#0B1120] text-[10px] text-slate-500">
                        <tr>
                          <th className="px-3 py-1.5 text-left font-medium">Bucket</th>
                          <th className="px-2 py-1.5 text-right font-medium">Trades</th>
                          <th className="px-2 py-1.5 text-right font-medium">WR%</th>
                          <th className="px-3 py-1.5 text-right font-medium">Net $</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {group.rows.map((r) => (
                          <tr key={r.key}>
                            <td className="px-3 py-1.5 font-sans text-slate-800 dark:text-slate-200">
                              {r.key}
                            </td>
                            <td className="px-2 py-1.5 text-right text-slate-600 dark:text-slate-300">
                              {r.trades}
                            </td>
                            <td className="px-2 py-1.5 text-right text-slate-600 dark:text-slate-300">
                              {r.winRate}%
                            </td>
                            <td
                              className={`px-3 py-1.5 text-right font-semibold ${
                                r.netPnl >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {r.netPnl >= 0 ? '+' : ''}
                              {r.netPnl.toFixed(0)}
                            </td>
                          </tr>
                        ))}
                        {group.rows.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-3 py-4 text-center font-sans text-slate-500">
                              No completed historical trades under current strict MSNR rules.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>

              {/* Historical Simulated Trade Ledger */}
              <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
                <div className="border-b border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Simulated Trade Log ({report.trades.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs font-mono tabular-nums">
                    <thead className="bg-slate-50 dark:bg-[#0B1120] text-[10.5px] uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Entry UTC</th>
                        <th className="px-3 py-2">Action</th>
                        <th className="px-3 py-2">Level</th>
                        <th className="px-3 py-2 text-right">Entry (net)</th>
                        <th className="px-3 py-2 text-right">SL</th>
                        <th className="px-3 py-2 text-right">Target</th>
                        <th className="px-3 py-2 text-right">Score</th>
                        <th className="px-3 py-2 text-right">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {report.trades.map((t) => (
                        <tr key={t.id}>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {new Date(t.entryTime * 1000).toISOString().slice(5, 16).replace('T', ' ')}
                          </td>
                          <td
                            className={`px-3 py-2 font-semibold ${
                              t.action === 'BUY'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {t.action}
                          </td>
                          <td className="px-3 py-2 text-slate-700 dark:text-slate-300">
                            {t.levelFlip !== 'NONE' ? t.levelFlip : t.levelType.replace('_LEVEL', '')}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-800 dark:text-slate-200">
                            {t.effectiveEntryPrice.toFixed(decimals)}
                          </td>
                          <td className="px-3 py-2 text-right text-rose-600 dark:text-rose-400">
                            {t.stopLoss.toFixed(decimals)}
                          </td>
                          <td className="px-3 py-2 text-right text-emerald-600 dark:text-emerald-400">
                            {t.targetPrice.toFixed(decimals)}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-300">
                            {t.qualityScore}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-semibold ${
                              t.outcome === 'win'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {t.outcome.toUpperCase()} ({t.rMultiple >= 0 ? '+' : ''}
                            {t.rMultiple}R)
                          </td>
                        </tr>
                      ))}
                      {report.trades.length === 0 && (
                        <tr>
                          <td colSpan={8} className="px-4 py-6 text-center font-sans text-slate-500">
                            0 trades triggered in this window (strict MSNR confirmation prevented
                            low-quality entries). Adjust min score or test another symbol/timeframe.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Live Recorded MSNR Signals Database */
        <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Recorded Live MSNR Signals ({liveRecords.length})
            </div>
            <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
              LIVE CONFIRMED RECORDS ONLY
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#0B1120] text-[10.5px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Time UTC</th>
                  <th className="px-3 py-2">Symbol</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">TFs</th>
                  <th className="px-3 py-2 text-right">Entry</th>
                  <th className="px-3 py-2 text-right">SL</th>
                  <th className="px-3 py-2 text-right">TP1</th>
                  <th className="px-3 py-2 text-right">R:R</th>
                  <th className="px-3 py-2 text-right">Score</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Delete</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {liveRecords.map((rec) => {
                  const dec = getSymbolContractSpec(rec.symbol).decimals;
                  return (
                    <tr key={rec.setupId}>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {new Date(rec.confirmationTime * 1000)
                          .toISOString()
                          .slice(5, 16)
                          .replace('T', ' ')}
                      </td>
                      <td className="px-3 py-2 font-semibold text-slate-900 dark:text-slate-100">
                        {rec.symbol}
                      </td>
                      <td
                        className={`px-3 py-2 font-semibold ${
                          rec.action === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {rec.action}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                        {rec.analysisTimeframe}/{rec.entryConfirmationTimeframe}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-800 dark:text-slate-200">
                        {rec.entryPrice.toFixed(dec)}
                      </td>
                      <td className="px-3 py-2 text-right text-rose-600 dark:text-rose-400">
                        {rec.stopLoss.toFixed(dec)}
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-600 dark:text-emerald-400">
                        {rec.tp1.toFixed(dec)}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-300">
                        1:{rec.rrRatio.toFixed(2)}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-300">
                        {rec.qualityScore}
                      </td>
                      <td className="px-3 py-2 font-sans text-slate-600 dark:text-slate-300">
                        {rec.lifecycleStatus}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          aria-label={`Delete signal ${rec.setupId}`}
                          onClick={() => onDeleteLiveRecord(rec.setupId)}
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {liveRecords.length === 0 && (
                  <tr>
                    <td colSpan={11} className="px-4 py-8 text-center font-sans text-slate-500">
                      No confirmed live MSNR signals saved yet. Confirmed BUY/SELL signals appear
                      here with deduplicated setup IDs.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
