import { getSymbolContractSpec } from '../ict/risk';
import type { Candle, Timeframe } from '../ict/types';
import { runMSNRAnalysis } from './engine';
import type {
  MSNRBacktestConfig,
  MSNRBacktestReport,
  MSNRBacktestTrade,
  MSNRMultiTfCandles,
  MSNRPerformanceBucket,
  MSNRSettings,
} from './types';

function aggregateBuckets(
  trades: MSNRBacktestTrade[],
  keyFn: (t: MSNRBacktestTrade) => string
): MSNRPerformanceBucket[] {
  const map = new Map<string, MSNRBacktestTrade[]>();
  for (const t of trades) {
    const key = keyFn(t);
    const arr = map.get(key) ?? [];
    arr.push(t);
    map.set(key, arr);
  }
  return Array.from(map.entries()).map(([key, list]) => {
    const wins = list.filter((t) => t.outcome === 'win').length;
    const losses = list.length - wins;
    const winRate = list.length > 0 ? Number(((wins / list.length) * 100).toFixed(1)) : 0;
    const avgR =
      list.length > 0
        ? Number((list.reduce((s, t) => s + t.rMultiple, 0) / list.length).toFixed(2))
        : 0;
    const netPnl = Number(list.reduce((s, t) => s + t.pnlDollar, 0).toFixed(2));
    return {
      key,
      trades: list.length,
      wins,
      losses,
      winRate,
      avgR,
      netPnl,
    };
  });
}

/**
 * Slices a higher/lower timeframe candle series strictly up to `cutoffTime`
 * so the backtester NEVER peeks at any candle that closes after `cutoffTime`.
 */
function sliceStrictlyClosedBefore(candles: Candle[] | undefined, cutoffTime: number): Candle[] {
  if (!candles || candles.length === 0) return [];
  let end = 0;
  while (end < candles.length && candles[end].time <= cutoffTime) {
    end++;
  }
  return candles.slice(0, end);
}

/**
 * Walk-forward zero-look-ahead / zero-repainting historical MSNR backtester.
 * - Evaluates MSNR levels, multi-timeframe storylines, and BUY/SELL signals using ONLY candles <= bar[i].time.
 * - Models realistic spread, slippage, and commission costs.
 * - Tracks total setups, confirmed BUY/SELL, win rate, average R:R, profit factor, max drawdown,
 *   and performance breakdowns by timeframe, trading session, and symbol.
 */
export function runMSNRBacktest(params: {
  candlesByTf: MSNRMultiTfCandles;
  settings: MSNRSettings;
  config: MSNRBacktestConfig;
}): MSNRBacktestReport {
  const { candlesByTf, settings, config } = params;
  const spec = getSymbolContractSpec(config.symbol);
  const entrySeries = candlesByTf[config.entryConfirmationTimeframe] ?? [];
  const analysisSeries = candlesByTf[config.analysisTimeframe] ?? entrySeries;

  const btSettings: MSNRSettings = {
    ...settings,
    analysisTimeframe: config.analysisTimeframe,
    storylineTimeframe: config.storylineTimeframe,
    entryConfirmationTimeframe: config.entryConfirmationTimeframe,
  };

  const trades: MSNRBacktestTrade[] = [];
  const equityCurve: { time: number; balance: number }[] = [];
  const seenSetupIds = new Set<string>();

  let balance = config.startingBalance;
  let peakBalance = balance;
  let maxDrawdownPct = 0;
  let totalSetupsEvaluated = 0;
  let confirmedSignals = 0;
  let confirmedBuySignals = 0;
  let confirmedSellSignals = 0;

  const minWarmup = Math.min(28, Math.max(12, Math.floor(entrySeries.length * 0.25)));
  const costPoints = Math.max(0, config.spreadPoints) * spec.pipSize + Math.max(0, config.slippagePoints) * spec.pipSize;

  if (entrySeries.length > minWarmup + 3) {
    equityCurve.push({ time: entrySeries[minWarmup].time, balance });
  }

  let i = minWarmup;
  while (i < entrySeries.length - 2) {
    const currentBar = entrySeries[i];
    const cutoff = currentBar.time;

    // Build strictly historical multi-TF snapshot up to `cutoff` (zero look-ahead)
    const historicalSnapshot: MSNRMultiTfCandles = {};
    for (const tf of Object.keys(candlesByTf) as Timeframe[]) {
      const sliced = sliceStrictlyClosedBefore(candlesByTf[tf], cutoff);
      if (sliced.length > 0) {
        historicalSnapshot[tf] = sliced.slice(-160);
      }
    }

    // Ensure analysis series is aligned strictly <= cutoff
    if (!historicalSnapshot[config.analysisTimeframe] && analysisSeries.length > 0) {
      historicalSnapshot[config.analysisTimeframe] = sliceStrictlyClosedBefore(
        analysisSeries,
        cutoff
      ).slice(-160);
    }

    totalSetupsEvaluated++;
    const result = runMSNRAnalysis({
      symbol: config.symbol,
      chartTimeframe: config.entryConfirmationTimeframe,
      candlesByTf: historicalSnapshot,
      settings: btSettings,
      nowIso: new Date(cutoff * 1000).toISOString(),
    });

    const sig = result.signal;
    if (
      (sig.action === 'BUY' || sig.action === 'SELL') &&
      sig.entryPrice !== null &&
      sig.stopLoss !== null &&
      sig.tp1 !== null &&
      sig.tp2 !== null &&
      sig.tp3 !== null &&
      sig.level !== null &&
      !seenSetupIds.has(sig.setupId)
    ) {
      seenSetupIds.add(sig.setupId);
      confirmedSignals++;
      if (sig.action === 'BUY') confirmedBuySignals++;
      else confirmedSellSignals++;

      // Entry occurs at next bar open (or current close + adverse spread/slippage) to avoid fill look-ahead
      const fillBar = entrySeries[i + 1];
      const rawEntry = fillBar ? fillBar.open : sig.entryPrice;
      const effectiveEntry =
        sig.action === 'BUY' ? rawEntry + costPoints : rawEntry - costPoints;

      const targetPrice =
        config.targetTp === 'tp3'
          ? sig.tp3
          : config.targetTp === 'tp2'
          ? sig.tp2
          : sig.tp1;
      const stopLoss = sig.stopLoss;
      const riskDist =
        sig.action === 'BUY'
          ? effectiveEntry - stopLoss
          : stopLoss - effectiveEntry;
      const rewardDist =
        sig.action === 'BUY'
          ? targetPrice - effectiveEntry
          : effectiveEntry - targetPrice;

      if (riskDist <= 0 || rewardDist <= 0) {
        i += 1;
        continue;
      }

      // Walk forward from i + 1 to find conservative SL-first exit
      let exitIndex = -1;
      let outcome: 'win' | 'loss' | null = null;
      let exitPrice = effectiveEntry;

      for (let j = i + 1; j < entrySeries.length; j++) {
        const bar = entrySeries[j];
        if (sig.action === 'BUY') {
          if (bar.low <= stopLoss) {
            outcome = 'loss';
            exitIndex = j;
            exitPrice = stopLoss - Math.max(0, config.slippagePoints) * spec.pipSize;
            break;
          }
          if (bar.high >= targetPrice) {
            outcome = 'win';
            exitIndex = j;
            exitPrice = targetPrice;
            break;
          }
        } else {
          if (bar.high >= stopLoss) {
            outcome = 'loss';
            exitIndex = j;
            exitPrice = stopLoss + Math.max(0, config.slippagePoints) * spec.pipSize;
            break;
          }
          if (bar.low <= targetPrice) {
            outcome = 'win';
            exitIndex = j;
            exitPrice = targetPrice;
            break;
          }
        }
      }

      if (outcome && exitIndex !== -1) {
        const plannedRR = Number((rewardDist / riskDist).toFixed(2));
        const riskDollar = balance * (config.riskPercent / 100);
        const commissionDollar =
          riskDollar * (Math.max(0, config.commissionPerTradePct) / 100) * 2;
        const grossR =
          outcome === 'win'
            ? rewardDist / riskDist
            : -Math.abs(effectiveEntry - exitPrice) / riskDist;
        const grossPnl = riskDollar * grossR;
        const netPnl = grossPnl - commissionDollar;
        const netR = riskDollar > 0 ? Number((netPnl / riskDollar).toFixed(2)) : 0;

        balance = Number(Math.max(0, balance + netPnl).toFixed(2));
        if (balance > peakBalance) peakBalance = balance;
        const dd = peakBalance > 0 ? ((peakBalance - balance) / peakBalance) * 100 : 0;
        if (dd > maxDrawdownPct) maxDrawdownPct = dd;

        trades.push({
          id: `msnr-bt-${trades.length + 1}-${cutoff}`,
          setupId: sig.setupId,
          symbol: config.symbol,
          timeframe: config.entryConfirmationTimeframe,
          action: sig.action,
          session: sig.session,
          levelType: sig.level.type,
          levelFlip: sig.level.flipType,
          entryTime: fillBar.time,
          exitTime: entrySeries[exitIndex].time,
          entryPrice: sig.entryPrice,
          effectiveEntryPrice: Number(effectiveEntry.toFixed(spec.decimals)),
          stopLoss,
          targetPrice,
          exitPrice: Number(exitPrice.toFixed(spec.decimals)),
          qualityScore: sig.qualityScore,
          plannedRR,
          outcome,
          rMultiple: netR,
          pnlDollar: Number(netPnl.toFixed(2)),
          costsDollar: Number(commissionDollar.toFixed(2)),
          balanceAfter: balance,
        });

        equityCurve.push({ time: entrySeries[exitIndex].time, balance });
        i = exitIndex + Math.max(1, config.cooldownBars);
        continue;
      }
    }

    i += 1;
  }

  const wins = trades.filter((t) => t.outcome === 'win').length;
  const losses = trades.length - wins;
  const winRate =
    trades.length > 0 ? Number(((wins / trades.length) * 100).toFixed(1)) : 0;
  const averageRR =
    trades.length > 0
      ? Number((trades.reduce((s, t) => s + t.plannedRR, 0) / trades.length).toFixed(2))
      : 0;
  const expectancyR =
    trades.length > 0
      ? Number((trades.reduce((s, t) => s + t.rMultiple, 0) / trades.length).toFixed(2))
      : 0;
  const grossProfit = trades
    .filter((t) => t.pnlDollar > 0)
    .reduce((s, t) => s + t.pnlDollar, 0);
  const grossLoss = Math.abs(
    trades.filter((t) => t.pnlDollar < 0).reduce((s, t) => s + t.pnlDollar, 0)
  );
  const profitFactor =
    grossLoss > 0
      ? Number((grossProfit / grossLoss).toFixed(2))
      : grossProfit > 0
      ? 9.99
      : 0;
  const netReturnPct =
    config.startingBalance > 0
      ? Number((((balance - config.startingBalance) / config.startingBalance) * 100).toFixed(2))
      : 0;

  return {
    source: 'historical_backtest',
    disclaimer:
      'Historical walk-forward simulation using closed OHLCV bars only (zero look-ahead). Past simulated performance does not guarantee future live trading outcomes.',
    config,
    totalSetupsEvaluated,
    confirmedSignals,
    confirmedBuySignals,
    confirmedSellSignals,
    wins,
    losses,
    winRate,
    averageRR,
    expectancyR,
    profitFactor,
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    netReturnPct,
    finalBalance: balance,
    byTimeframe: aggregateBuckets(trades, (t) => t.timeframe),
    bySession: aggregateBuckets(trades, (t) => t.session),
    bySymbol: aggregateBuckets(trades, (t) => t.symbol),
    equityCurve,
    trades,
  };
}
