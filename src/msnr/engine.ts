import type { Candle, MarketSymbol, Timeframe } from '../ict/types';
import { detectMSNRLevels, findNearestFreshLevels } from './levels';
import { detectMarketSession, evaluateMSNRSignal } from './signals';
import { evaluateMultiTimeframeStorylines } from './storyline';
import type {
  MSNRAnalysisResult,
  MSNRLevel,
  MSNRMultiTfCandles,
  MSNRSettings,
  MSNRTimeframeFeedMeta,
} from './types';

export const MSNR_REQUIRED_TIMEFRAMES: readonly Timeframe[] = [
  '1M',
  '1W',
  '1D',
  '4H',
  '1H',
  '30m',
  '15m',
  '5m',
] as const;

/**
 * Orchestrates full independent MSNR analysis across all available timeframes.
 * Gracefully tolerates missing, partial, or delayed timeframe feeds.
 */
export function runMSNRAnalysis(params: {
  symbol: MarketSymbol;
  chartTimeframe: Timeframe;
  candlesByTf: MSNRMultiTfCandles;
  settings: MSNRSettings;
  liveQuote?: { bid: number; ask: number } | null;
  formingCandle?: Candle | null;
  feedHealth?: MSNRTimeframeFeedMeta[];
  nowIso?: string;
}): MSNRAnalysisResult {
  const {
    symbol,
    chartTimeframe,
    candlesByTf,
    settings,
    liveQuote = null,
    formingCandle = null,
    feedHealth = [],
    nowIso = new Date().toISOString(),
  } = params;

  const warnings: string[] = [];
  const levelsByTimeframe: Partial<Record<Timeframe, MSNRLevel[]>> = {};

  // Collect all unique timeframes present in candlesByTf
  const allTfs = Object.keys(candlesByTf) as Timeframe[];
  for (const tf of allTfs) {
    const series = candlesByTf[tf];
    if (!series || series.length < 3) {
      warnings.push(`${tf} candle history incomplete (${series?.length ?? 0} closed bars)`);
      levelsByTimeframe[tf] = [];
      continue;
    }
    levelsByTimeframe[tf] = detectMSNRLevels({
      candles: series,
      timeframe: tf,
      gapStrengthThreshold: settings.gapStrengthThreshold,
      maxRetestsAllowed: settings.maxRetestsAllowed,
      atrPeriod: settings.atrPeriod,
    });
  }

  // Fallback gracefully if selected analysisTimeframe or entryConfirmationTimeframe is missing
  const analysisCandles =
    candlesByTf[settings.analysisTimeframe] ??
    candlesByTf[chartTimeframe] ??
    candlesByTf['1H'] ??
    [];
  const entryCandles =
    candlesByTf[settings.entryConfirmationTimeframe] ??
    candlesByTf[chartTimeframe] ??
    analysisCandles;
  const chartCandles = candlesByTf[chartTimeframe] ?? analysisCandles;

  if (!candlesByTf[settings.analysisTimeframe]?.length) {
    warnings.push(
      `Analysis timeframe ${settings.analysisTimeframe} unavailable; using ${chartTimeframe} fallback.`
    );
  }
  if (!candlesByTf[settings.entryConfirmationTimeframe]?.length) {
    warnings.push(
      `Entry confirmation timeframe ${settings.entryConfirmationTimeframe} unavailable; awaiting closed bars.`
    );
  }

  for (const meta of feedHealth) {
    if (meta.warning) {
      warnings.push(`${meta.timeframe}: ${meta.warning}`);
    }
  }

  const latestClosed =
    chartCandles[chartCandles.length - 1] ??
    analysisCandles[analysisCandles.length - 1];
  const currentPrice = liveQuote
    ? (liveQuote.bid + liveQuote.ask) / 2
    : formingCandle?.close ?? latestClosed?.close ?? 0;
  const spread =
    liveQuote && Number.isFinite(liveQuote.ask - liveQuote.bid)
      ? Math.max(0, liveQuote.ask - liveQuote.bid)
      : null;

  const session = detectMarketSession(
    formingCandle?.time ?? latestClosed?.time ?? Math.floor(Date.now() / 1000)
  );

  // Multi-timeframe storyline evaluation
  const storyline = evaluateMultiTimeframeStorylines({
    candlesByTf,
    levelsByTf: levelsByTimeframe,
    settings,
  });

  // Levels for the currently displayed chart timeframe (plus HTF key levels if chart TF is lower)
  const chartLevels = levelsByTimeframe[chartTimeframe] ?? [];
  const analysisLevels = levelsByTimeframe[settings.analysisTimeframe] ?? chartLevels;

  // Combine all levels for TP target discovery and multi-level confluence scoring
  const allMultiTfLevels: MSNRLevel[] = [];
  for (const tf of allTfs) {
    const lvls = levelsByTimeframe[tf];
    if (lvls && lvls.length > 0) {
      allMultiTfLevels.push(...lvls);
    }
  }

  // Nearest fresh support and resistance relative to current price (prefer analysis TF, fallback to all)
  const primaryNearest = findNearestFreshLevels(
    analysisLevels,
    currentPrice,
    settings.requireFreshLevel
  );
  const fallbackNearest = findNearestFreshLevels(
    allMultiTfLevels,
    currentPrice,
    settings.requireFreshLevel
  );

  const nearestFreshSupport =
    primaryNearest.nearestFreshSupport ?? fallbackNearest.nearestFreshSupport;
  const nearestFreshResistance =
    primaryNearest.nearestFreshResistance ?? fallbackNearest.nearestFreshResistance;

  const signal = evaluateMSNRSignal({
    symbol,
    analysisCandles,
    entryCandles,
    analysisLevels,
    allMultiTfLevels,
    storyline,
    settings,
    currentPrice,
    spread,
    nowIso,
  });

  return {
    symbol,
    currentPrice,
    bid: liveQuote?.bid ?? null,
    ask: liveQuote?.ask ?? null,
    spread,
    session,
    analyzedAt: nowIso,
    analysisTimeframe: settings.analysisTimeframe,
    storylineTimeframe: settings.storylineTimeframe,
    entryConfirmationTimeframe: settings.entryConfirmationTimeframe,
    levelsByTimeframe,
    chartLevels,
    nearestFreshSupport,
    nearestFreshResistance,
    storyline,
    signal,
    feedHealth,
    warnings: Array.from(new Set(warnings)),
  };
}
