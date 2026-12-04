import type { Candle, MarketSymbol, Timeframe } from './types';

export interface DatasetIdentity {
  symbol: MarketSymbol;
  timeframe: Timeframe | string;
  intervalSec: number;
}

export interface CandleDiffResult {
  mode: 'reset' | 'append' | 'update-last' | 'shifted-window' | 'noop';
  shiftCount: number;
  candlesToUpdate: Candle[];
}

/**
 * Infers the median candle spacing in seconds to detect timeframe or dataset swaps.
 */
export function inferIntervalSeconds(candles: Candle[]): number {
  if (candles.length < 2) return 0;
  const delta = candles[candles.length - 1].time - candles[candles.length - 2].time;
  return delta > 0 ? delta : 0;
}

/**
 * Computes a dataset identity key for deciding whether a chart viewport reset is warranted.
 */
export function getDatasetIdentityKey(
  symbol: MarketSymbol,
  timeframe: Timeframe | undefined,
  candles: Candle[]
): string {
  const interval = inferIntervalSeconds(candles);
  return `${symbol}|${timeframe ?? 'auto'}|${interval}`;
}

/**
 * Analyzes how `nextCandles` changed relative to `prevCandles` so the chart can
 * preserve the user's manual zoom and scroll position during live updates, while
 * still resetting cleanly when switching symbols, timeframes, or replay scenarios.
 */
export function classifyCandleUpdate(params: {
  prevKey: string | null;
  nextKey: string;
  prevCandles: Candle[];
  nextCandles: Candle[];
}): CandleDiffResult {
  const { prevKey, nextKey, prevCandles, nextCandles } = params;

  if (!prevKey || prevKey !== nextKey || prevCandles.length === 0 || nextCandles.length === 0) {
    return { mode: 'reset', shiftCount: 0, candlesToUpdate: nextCandles };
  }

  const prevFirst = prevCandles[0];
  const prevLast = prevCandles[prevCandles.length - 1];
  const nextFirst = nextCandles[0];
  const nextLast = nextCandles[nextCandles.length - 1];

  // Identical series boundaries and length
  if (
    prevCandles.length === nextCandles.length &&
    prevFirst.time === nextFirst.time &&
    prevLast.time === nextLast.time
  ) {
    const lastChanged =
      prevLast.open !== nextLast.open ||
      prevLast.high !== nextLast.high ||
      prevLast.low !== nextLast.low ||
      prevLast.close !== nextLast.close;
    return lastChanged
      ? { mode: 'update-last', shiftCount: 0, candlesToUpdate: [nextLast] }
      : { mode: 'noop', shiftCount: 0, candlesToUpdate: [] };
  }

  // Pure append onto the right edge (same start candle, 1..5 new bars added)
  if (
    prevFirst.time === nextFirst.time &&
    nextCandles.length > prevCandles.length &&
    nextCandles.length - prevCandles.length <= 5 &&
    nextCandles[prevCandles.length - 1]?.time === prevLast.time
  ) {
    return {
      mode: 'append',
      shiftCount: 0,
      candlesToUpdate: nextCandles.slice(prevCandles.length - 1),
    };
  }

  // Rolling fixed-length window (e.g. 160-bar live buffer shifted forward by 1..5 bars)
  if (nextLast.time > prevLast.time && nextFirst.time > prevFirst.time) {
    const matchIndex = prevCandles.findIndex((c) => c.time === nextFirst.time);
    if (matchIndex > 0 && matchIndex <= 5) {
      return {
        mode: 'shifted-window',
        shiftCount: matchIndex,
        candlesToUpdate: nextCandles,
      };
    }
  }

  // Otherwise the dataset itself was replaced (e.g., replay scenario switch or CSV import)
  return { mode: 'reset', shiftCount: 0, candlesToUpdate: nextCandles };
}

export interface LogicalRange {
  from: number;
  to: number;
}

/**
 * Adjusts a saved visible logical range after a fixed-size sliding window drops
 * `shiftCount` oldest candles from the left side so the user's viewport stays anchored.
 */
export function shiftVisibleLogicalRange(
  range: LogicalRange | null,
  shiftCount: number
): LogicalRange | null {
  if (!range || shiftCount <= 0) return range;
  return {
    from: range.from - shiftCount,
    to: range.to - shiftCount,
  };
}

/**
 * Computes crisp device-pixel-ratio canvas dimensions.
 */
export function computeCanvasDimensions(
  cssWidth: number,
  cssHeight: number,
  dpr: number
): { width: number; height: number; backingWidth: number; backingHeight: number } {
  const safeW = Math.max(0, Math.floor(cssWidth));
  const safeH = Math.max(0, Math.floor(cssHeight));
  const safeDpr = dpr > 0 ? dpr : 1;
  return {
    width: safeW,
    height: safeH,
    backingWidth: Math.floor(safeW * safeDpr),
    backingHeight: Math.floor(safeH * safeDpr),
  };
}
