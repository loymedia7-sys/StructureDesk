import type { Candle, ICTEngineAnalysis, TrendBias } from '../ict/types';
import type { MSNRAnalysisResult } from '../msnr/types';
import type {
  CandleLotBubble,
  CandleLotBubblesResult,
  CVDDivergence,
  CVDPoint,
  CVDResult,
  CVDSessionReset,
  FootprintCandle,
  FootprintPriceRow,
  FootprintResult,
  OrderBookSnapshot,
  OrderFlowDataQuality,
  OrderFlowMSNRConfluence,
  OrderFlowMSNRConfluenceItem,
  OrderFlowSettings,
  OrderFlowSignal,
  TradeTick,
  VolumeProfileResult,
  VolumeProfileRow,
} from './types';

function roundToDecimals(value: number, decimals: number): number {
  const f = Math.pow(10, decimals);
  return Math.round(value * f) / f;
}

function alignBucket(unixSec: number, intervalSec: number): number {
  if (intervalSec >= 2592000) {
    const d = new Date(unixSec * 1000);
    return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000);
  }
  return Math.floor(unixSec / intervalSec) * intervalSec;
}

/**
 * Choose a clean, readable footprint price step based on average candle range and symbol decimals.
 */
export function computeFootprintPriceStep(candles: Candle[], decimals: number): number {
  const minTick = Math.pow(10, -decimals);
  if (candles.length === 0) return minTick * 10;

  const recent = candles.slice(-30);
  const avgRange =
    recent.reduce((sum, c) => sum + Math.max(0, c.high - c.low), 0) / recent.length;
  if (!Number.isFinite(avgRange) || avgRange <= 0) {
    return minTick * 10;
  }

  // Target ~7-10 price levels per average candle for readable footprint cells
  const rawStep = avgRange / 8;
  const magnitude = Math.pow(10, Math.floor(Math.log10(Math.max(rawStep, minTick))));
  const normalized = rawStep / magnitude;
  const nice =
    normalized <= 1.2 ? 1 : normalized <= 2.5 ? 2 : normalized <= 6 ? 5 : 10;
  return Math.max(minTick, roundToDecimals(nice * magnitude, decimals));
}

function getSessionKey(unixSec: number, mode: CVDSessionReset): string {
  const d = new Date(unixSec * 1000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();
  const hour = d.getUTCHours();

  if (mode === 'daily_utc') {
    return `${y}-${m}-${day}`;
  }
  if (mode === 'london') {
    // London session boundary at 07:00 UTC
    const shifted = new Date((unixSec - 7 * 3600) * 1000);
    return `LDN-${shifted.getUTCFullYear()}-${shifted.getUTCMonth()}-${shifted.getUTCDate()}`;
  }
  if (mode === 'new_york') {
    // New York session boundary at 12:00 UTC
    const shifted = new Date((unixSec - 12 * 3600) * 1000);
    return `NY-${shifted.getUTCFullYear()}-${shifted.getUTCMonth()}-${shifted.getUTCDate()}`;
  }
  return `ALL-${y}-${hour >= 0 ? '0' : '0'}`;
}

/**
 * Build Footprint candles strictly from real aggressor-classified trade ticks.
 * NEVER fabricates random bid/ask volume from OHLCV candles.
 */
export function buildFootprintCandles(params: {
  candles: Candle[];
  trades: TradeTick[];
  tradesQuality: OrderFlowDataQuality;
  tradesProvider: string;
  tradesUnavailableReason?: string;
  intervalSec: number;
  decimals: number;
  settings: OrderFlowSettings;
}): FootprintResult {
  const {
    candles,
    trades,
    tradesQuality,
    tradesProvider,
    tradesUnavailableReason,
    intervalSec,
    decimals,
    settings,
  } = params;

  const priceStep = computeFootprintPriceStep(candles, decimals);

  if (
    tradesQuality === 'unavailable' ||
    tradesQuality === 'estimated_ohlcv' ||
    trades.length === 0
  ) {
    return {
      quality: 'unavailable',
      provider: tradesProvider,
      unavailableReason:
        tradesUnavailableReason ??
        'Trade-level bid/ask aggressor volume is required for Footprint charts and is unavailable from the active feed.',
      priceStep,
      candles: [],
      coveredTradeCount: 0,
    };
  }

  // Group trades by candle open bucket
  const tradesByBucket = new Map<number, TradeTick[]>();
  for (const t of trades) {
    const bucket = alignBucket(t.time, intervalSec);
    const list = tradesByBucket.get(bucket);
    if (list) {
      list.push(t);
    } else {
      tradesByBucket.set(bucket, [t]);
    }
  }

  const candleByTime = new Map<number, Candle>();
  for (const c of candles) {
    candleByTime.set(c.time, c);
  }

  const ratioThreshold = Math.max(1.1, settings.imbalancePercent / 100);
  const minVol = Math.max(0, settings.minImbalanceVolume);
  const stackMin = Math.max(2, Math.round(settings.stackedImbalanceCount));

  const footprintCandles: FootprintCandle[] = [];
  let coveredTrades = 0;

  const sortedBuckets = Array.from(tradesByBucket.keys()).sort((a, b) => a - b);

  for (const bucketTime of sortedBuckets) {
    const bucketTrades = tradesByBucket.get(bucketTime);
    if (!bucketTrades || bucketTrades.length === 0) continue;

    coveredTrades += bucketTrades.length;
    const baseCandle = candleByTime.get(bucketTime);

    const rowMap = new Map<number, { bid: number; ask: number }>();
    let totalBuy = 0;
    let totalSell = 0;
    let open = baseCandle?.open ?? bucketTrades[0].price;
    let high = baseCandle?.high ?? bucketTrades[0].price;
    let low = baseCandle?.low ?? bucketTrades[0].price;
    let close = baseCandle?.close ?? bucketTrades[bucketTrades.length - 1].price;

    for (const tr of bucketTrades) {
      const snapped = roundToDecimals(
        Math.round(tr.price / priceStep) * priceStep,
        decimals
      );
      const cell = rowMap.get(snapped) ?? { bid: 0, ask: 0 };
      if (tr.side === 'buy') {
        cell.ask += tr.qty;
        totalBuy += tr.qty;
      } else {
        cell.bid += tr.qty;
        totalSell += tr.qty;
      }
      rowMap.set(snapped, cell);
      if (!baseCandle) {
        if (tr.price > high) high = tr.price;
        if (tr.price < low) low = tr.price;
      }
    }

    // Sort price rows ascending (low -> high)
    const sortedPrices = Array.from(rowMap.keys()).sort((a, b) => a - b);
    let pocPrice = sortedPrices[0] ?? close;
    let maxRowVol = -1;

    const rows: FootprintPriceRow[] = sortedPrices.map((price) => {
      const cell = rowMap.get(price)!;
      const tot = cell.bid + cell.ask;
      if (tot > maxRowVol) {
        maxRowVol = tot;
        pocPrice = price;
      }
      return {
        price,
        bidVolume: Number(cell.bid.toFixed(4)),
        askVolume: Number(cell.ask.toFixed(4)),
        totalVolume: Number(tot.toFixed(4)),
        delta: Number((cell.ask - cell.bid).toFixed(4)),
        buyImbalance: false,
        sellImbalance: false,
        isPoc: false,
      };
    });

    // Mark POC & diagonal imbalances (Ask at price P vs Bid at P - 1 row; Bid at P vs Ask at P + 1 row)
    let buyImbCount = 0;
    let sellImbCount = 0;
    let maxBuyRun = 0;
    let curBuyRun = 0;
    let maxSellRun = 0;
    let curSellRun = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.price === pocPrice && maxRowVol > 0) {
        row.isPoc = true;
      }

      const lowerRow = i > 0 ? rows[i - 1] : null;
      const upperRow = i < rows.length - 1 ? rows[i + 1] : null;

      if (
        lowerRow &&
        row.askVolume >= minVol &&
        (lowerRow.bidVolume === 0 || row.askVolume >= lowerRow.bidVolume * ratioThreshold)
      ) {
        row.buyImbalance = true;
        buyImbCount += 1;
        curBuyRun += 1;
        if (curBuyRun > maxBuyRun) maxBuyRun = curBuyRun;
      } else {
        curBuyRun = 0;
      }

      if (
        upperRow &&
        row.bidVolume >= minVol &&
        (upperRow.askVolume === 0 || row.bidVolume >= upperRow.askVolume * ratioThreshold)
      ) {
        row.sellImbalance = true;
        sellImbCount += 1;
        curSellRun += 1;
        if (curSellRun > maxSellRun) maxSellRun = curSellRun;
      } else {
        curSellRun = 0;
      }
    }

    const totalVolume = totalBuy + totalSell;
    const delta = totalBuy - totalSell;
    const bodyMove = close - open;
    const deltaRatio = totalVolume > 0 ? Math.abs(delta) / totalVolume : 0;

    // Absorption: aggressive selling (strong negative delta) absorbed by passive bids -> bullish close
    // OR aggressive buying (strong positive delta) absorbed by passive asks -> bearish close
    let hasAbsorption = false;
    let absorptionSide: 'bullish' | 'bearish' | undefined;
    if (totalVolume > 0 && deltaRatio >= 0.22) {
      if (delta < 0 && bodyMove > 0) {
        hasAbsorption = true;
        absorptionSide = 'bullish';
      } else if (delta > 0 && bodyMove < 0) {
        hasAbsorption = true;
        absorptionSide = 'bearish';
      }
    }

    // Exhaustion: extreme candle edge prints tiny continuation volume vs POC row
    let hasExhaustion = false;
    let exhaustionSide: 'bullish' | 'bearish' | undefined;
    if (rows.length >= 3 && maxRowVol > 0) {
      const topRow = rows[rows.length - 1];
      const botRow = rows[0];
      if (bodyMove >= 0 && topRow.askVolume < maxRowVol * 0.12 && topRow.totalVolume < maxRowVol * 0.2) {
        hasExhaustion = true;
        exhaustionSide = 'bearish'; // Buying exhaustion at high
      } else if (
        bodyMove <= 0 &&
        botRow.bidVolume < maxRowVol * 0.12 &&
        botRow.totalVolume < maxRowVol * 0.2
      ) {
        hasExhaustion = true;
        exhaustionSide = 'bullish'; // Selling exhaustion at low
      }
    }

    footprintCandles.push({
      time: bucketTime,
      open,
      high,
      low,
      close,
      totalVolume: Number(totalVolume.toFixed(4)),
      buyVolume: Number(totalBuy.toFixed(4)),
      sellVolume: Number(totalSell.toFixed(4)),
      delta: Number(delta.toFixed(4)),
      pocPrice,
      rows,
      buyImbalanceCount: buyImbCount,
      sellImbalanceCount: sellImbCount,
      hasStackedBuyImbalance: maxBuyRun >= stackMin,
      hasStackedSellImbalance: maxSellRun >= stackMin,
      hasAbsorption,
      absorptionSide,
      hasExhaustion,
      exhaustionSide,
      quality: tradesQuality,
    });
  }

  return {
    quality: footprintCandles.length > 0 ? tradesQuality : 'unavailable',
    provider: tradesProvider,
    ...(footprintCandles.length === 0
      ? { unavailableReason: 'No trades overlapped the active chart candles.' }
      : {}),
    priceStep,
    candles: footprintCandles,
    coveredTradeCount: coveredTrades,
  };
}

/**
 * Compute Cumulative Volume Delta (CVD) with strict data provenance.
 * Priority:
 *   1. Real exchange kline taker-buy volume (e.g. Binance BTCUSDT / PAXGUSDT)
 *   2. Real aggressor trades bucketed per candle (e.g. OKX XAUT-USDT live trades)
 *   3. Deterministic OHLCV close-location estimate ONLY if settings.allowOhlcvEstimates is true AND volume > 0
 *   4. Otherwise returns explicit 'unavailable' state (zero fake data).
 */
export function computeCVDSeries(params: {
  candles: Candle[];
  klineBuyVolumes: Array<{ time: number; totalVolume: number; buyVolume: number }>;
  klineBuyVolQuality: OrderFlowDataQuality;
  klineBuyVolProvider: string;
  trades: TradeTick[];
  tradesQuality: OrderFlowDataQuality;
  tradesProvider: string;
  intervalSec: number;
  settings: OrderFlowSettings;
  manualResetTime?: number | null;
}): CVDResult {
  const {
    candles,
    klineBuyVolumes,
    klineBuyVolQuality,
    klineBuyVolProvider,
    trades,
    tradesQuality,
    tradesProvider,
    intervalSec,
    settings,
    manualResetTime = null,
  } = params;

  if (candles.length === 0) {
    return {
      quality: 'unavailable',
      provider: klineBuyVolProvider || tradesProvider || 'No Data',
      unavailableReason: 'No candles loaded for CVD computation.',
      points: [],
      divergences: [],
      latestDelta: 0,
      latestCvd: 0,
      sessionTotalBuy: 0,
      sessionTotalSell: 0,
    };
  }

  // Index real kline buy volumes by timestamp
  const realBuyMap = new Map<number, { total: number; buy: number }>();
  for (const k of klineBuyVolumes) {
    realBuyMap.set(k.time, { total: k.totalVolume, buy: k.buyVolume });
  }
  for (const c of candles) {
    if (typeof c.buyVolume === 'number' && Number.isFinite(c.buyVolume) && !realBuyMap.has(c.time)) {
      realBuyMap.set(c.time, { total: c.volume, buy: c.buyVolume });
    }
  }

  // Index real trade ticks by candle bucket
  const tradeDeltaMap = new Map<number, { buy: number; sell: number }>();
  for (const tr of trades) {
    const b = alignBucket(tr.time, intervalSec);
    const cur = tradeDeltaMap.get(b) ?? { buy: 0, sell: 0 };
    if (tr.side === 'buy') cur.buy += tr.qty;
    else cur.sell += tr.qty;
    tradeDeltaMap.set(b, cur);
  }

  const hasRealKlineBuy =
    realBuyMap.size >= Math.min(5, candles.length) && klineBuyVolQuality !== 'unavailable';
  const hasRealTradesOnly =
    !hasRealKlineBuy && tradeDeltaMap.size > 0 && tradesQuality !== 'unavailable';
  const totalCandleVol = candles.reduce((sum, c) => sum + (Number(c.volume) || 0), 0);

  let quality: OrderFlowDataQuality;
  let provider: string;

  if (hasRealKlineBuy) {
    quality = klineBuyVolQuality;
    provider = klineBuyVolProvider;
  } else if (hasRealTradesOnly && !settings.allowOhlcvEstimates) {
    quality = tradesQuality;
    provider = `${tradesProvider} (Recent Live Trades)`;
  } else if (settings.allowOhlcvEstimates && totalCandleVol > 0) {
    quality = 'estimated_ohlcv';
    provider =
      hasRealTradesOnly
        ? `Estimated OHLCV + ${tradesProvider} Live Trades`
        : 'OHLCV Intrabar Delta Estimate (Not Trade-Level)';
  } else {
    return {
      quality: 'unavailable',
      provider: klineBuyVolProvider || tradesProvider || 'OHLCV Feed',
      unavailableReason:
        totalCandleVol <= 0
          ? 'Active provider returned zero volume for these candles; CVD cannot be calculated.'
          : 'True classified buy/sell trade volume is unavailable from this provider. Enable "OHLCV-Estimated Analytics" in Order Flow Settings to view clearly labeled estimated delta.',
      points: [],
      divergences: [],
      latestDelta: 0,
      latestCvd: 0,
      sessionTotalBuy: 0,
      sessionTotalSell: 0,
    };
  }

  const points: CVDPoint[] = [];
  let runningCvd = 0;
  let sessionBuy = 0;
  let sessionSell = 0;
  let prevSessionKey: string | null = null;

  for (const c of candles) {
    if (manualResetTime !== null && c.time < manualResetTime) {
      continue;
    }

    let buyVol = 0;
    let sellVol = 0;
    let hasBarData = false;

    const realK = realBuyMap.get(c.time);
    const realTr = tradeDeltaMap.get(c.time);

    if (realK) {
      buyVol = Math.max(0, realK.buy);
      sellVol = Math.max(0, realK.total - buyVol);
      hasBarData = true;
    } else if (realTr) {
      buyVol = realTr.buy;
      sellVol = realTr.sell;
      hasBarData = true;
    } else if (quality === 'estimated_ohlcv') {
      const vol = Math.max(0, Number(c.volume) || 0);
      const range = c.high - c.low;
      // Deterministic Close Location Value (CLV) in [0, 1]
      const buyRatio =
        range > 0
          ? Math.max(0, Math.min(1, (c.close - c.low) / range))
          : c.close >= c.open
          ? 0.55
          : 0.45;
      buyVol = vol * buyRatio;
      sellVol = vol * (1 - buyRatio);
      hasBarData = true;
    }

    if (!hasBarData) continue;

    let sessionReset = false;
    if (settings.cvdSessionReset !== 'none') {
      const sk = getSessionKey(c.time, settings.cvdSessionReset);
      if (prevSessionKey !== null && sk !== prevSessionKey) {
        runningCvd = 0;
        sessionBuy = 0;
        sessionSell = 0;
        sessionReset = true;
      }
      prevSessionKey = sk;
    }

    const delta = buyVol - sellVol;
    runningCvd += delta;
    sessionBuy += buyVol;
    sessionSell += sellVol;

    points.push({
      time: c.time,
      buyVolume: Number(buyVol.toFixed(4)),
      sellVolume: Number(sellVol.toFixed(4)),
      delta: Number(delta.toFixed(4)),
      cvd: Number(runningCvd.toFixed(4)),
      sessionReset,
    });
  }

  // Detect Price vs CVD divergences on swing highs/lows
  const divergences: CVDDivergence[] = [];
  const candleLookup = new Map(candles.map((c) => [c.time, c]));
  const swingWindow = 3;

  const swingLows: Array<{ idx: number; time: number; price: number; cvd: number }> = [];
  const swingHighs: Array<{ idx: number; time: number; price: number; cvd: number }> = [];

  for (let i = swingWindow; i < points.length - swingWindow; i++) {
    const pt = points[i];
    const bar = candleLookup.get(pt.time);
    if (!bar) continue;

    let isLow = true;
    let isHigh = true;
    for (let k = -swingWindow; k <= swingWindow; k++) {
      if (k === 0) continue;
      const nb = candleLookup.get(points[i + k].time);
      if (!nb) continue;
      if (nb.low <= bar.low) isLow = false;
      if (nb.high >= bar.high) isHigh = false;
    }

    if (isLow) {
      swingLows.push({ idx: i, time: pt.time, price: bar.low, cvd: pt.cvd });
    }
    if (isHigh) {
      swingHighs.push({ idx: i, time: pt.time, price: bar.high, cvd: pt.cvd });
    }
  }

  for (let i = 1; i < swingLows.length; i++) {
    const prev = swingLows[i - 1];
    const curr = swingLows[i];
    if (curr.price < prev.price && curr.cvd > prev.cvd) {
      divergences.push({
        id: `div-bull-${curr.time}`,
        time: curr.time,
        price: curr.price,
        cvd: curr.cvd,
        direction: 'bullish',
        summary: 'Bullish CVD Divergence (Lower price low with higher CVD low — passive absorption)',
      });
    }
  }

  for (let i = 1; i < swingHighs.length; i++) {
    const prev = swingHighs[i - 1];
    const curr = swingHighs[i];
    if (curr.price > prev.price && curr.cvd < prev.cvd) {
      divergences.push({
        id: `div-bear-${curr.time}`,
        time: curr.time,
        price: curr.price,
        cvd: curr.cvd,
        direction: 'bearish',
        summary: 'Bearish CVD Divergence (Higher price high with lower CVD high — buying exhaustion)',
      });
    }
  }

  const last = points[points.length - 1];
  return {
    quality,
    provider,
    points,
    divergences: divergences.slice(-8),
    latestDelta: last?.delta ?? 0,
    latestCvd: last?.cvd ?? 0,
    sessionTotalBuy: Number(sessionBuy.toFixed(4)),
    sessionTotalSell: Number(sessionSell.toFixed(4)),
  };
}

/**
 * Compute Horizontal Volume Profile (Visible Range, Session, or Fixed Range)
 * with POC, VAH, VAL, Developing POC, High-Volume Nodes (HVN), and Low-Volume Nodes (LVN).
 */
export function computeVolumeProfile(params: {
  candles: Candle[];
  visibleRange?: { fromTime: number; toTime: number } | null;
  trades: TradeTick[];
  tradesQuality: OrderFlowDataQuality;
  tradesProvider: string;
  decimals: number;
  settings: OrderFlowSettings;
}): VolumeProfileResult {
  const { candles, visibleRange, trades, tradesQuality, tradesProvider, decimals, settings } =
    params;

  const empty = (reason: string): VolumeProfileResult => ({
    quality: 'unavailable',
    provider: tradesProvider || 'OHLCV Feed',
    unavailableReason: reason,
    mode: settings.volumeProfileMode,
    rows: [],
    totalVolume: 0,
    pocPrice: null,
    vahPrice: null,
    valPrice: null,
    developingPoc: [],
    hvnPrices: [],
    lvnPrices: [],
  });

  if (candles.length === 0) {
    return empty('No candles available for Volume Profile.');
  }

  // Select slice of candles according to Volume Profile mode
  let scopedCandles: Candle[] = candles;
  if (settings.volumeProfileMode === 'visible' && visibleRange) {
    const filtered = candles.filter(
      (c) => c.time >= visibleRange.fromTime && c.time <= visibleRange.toTime
    );
    if (filtered.length >= 2) scopedCandles = filtered;
  } else if (settings.volumeProfileMode === 'session') {
    const lastTime = candles[candles.length - 1].time;
    const targetDay = getSessionKey(lastTime, 'daily_utc');
    const sessionBars = candles.filter((c) => getSessionKey(c.time, 'daily_utc') === targetDay);
    if (sessionBars.length >= 2) scopedCandles = sessionBars;
  } else if (settings.volumeProfileMode === 'fixed') {
    const n = Math.max(10, Math.min(candles.length, settings.fixedRangeBars));
    scopedCandles = candles.slice(-n);
  }

  const startTime = scopedCandles[0].time;
  const endTime = scopedCandles[scopedCandles.length - 1].time;

  let minPrice = Infinity;
  let maxPrice = -Infinity;
  let candleVolSum = 0;
  for (const c of scopedCandles) {
    if (c.low < minPrice) minPrice = c.low;
    if (c.high > maxPrice) maxPrice = c.high;
    candleVolSum += Math.max(0, Number(c.volume) || 0);
  }

  if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || maxPrice <= minPrice) {
    return empty('Insufficient price range for Volume Profile.');
  }

  const scopedTrades = trades.filter((t) => t.time >= startTime && t.time <= endTime + 86400);
  const useTradeLevelOnly =
    scopedTrades.length >= 25 &&
    tradesQuality !== 'unavailable' &&
    (!settings.allowOhlcvEstimates || scopedCandles.length <= 15);

  if (!useTradeLevelOnly && (!settings.allowOhlcvEstimates || candleVolSum <= 0)) {
    return empty(
      candleVolSum <= 0
        ? 'Active provider returned zero volume for this symbol; Volume Profile cannot be calculated.'
        : 'Trade-level price allocation is unavailable for this full range. Enable "OHLCV-Estimated Analytics" in Order Flow Settings to display clearly labeled OHLCV-distributed Volume Profile.'
    );
  }

  const binCount = Math.max(12, Math.min(60, Math.round(settings.volumeProfileBins)));
  const binSize = (maxPrice - minPrice) / binCount;

  const bins = Array.from({ length: binCount }, (_, idx) => {
    const low = minPrice + idx * binSize;
    const high = low + binSize;
    return {
      priceLow: roundToDecimals(low, decimals),
      priceHigh: roundToDecimals(high, decimals),
      priceMid: roundToDecimals((low + high) / 2, decimals),
      totalVolume: 0,
      buyVolume: 0,
      sellVolume: 0,
    };
  });

  const developingPoc: Array<{ time: number; price: number }> = [];
  let quality: OrderFlowDataQuality;
  let provider: string;

  if (useTradeLevelOnly) {
    quality = tradesQuality;
    provider = `${tradesProvider} (Trade-Level Allocation)`;
    for (const tr of scopedTrades) {
      const idx = Math.max(
        0,
        Math.min(binCount - 1, Math.floor((tr.price - minPrice) / binSize))
      );
      bins[idx].totalVolume += tr.qty;
      if (tr.side === 'buy') bins[idx].buyVolume += tr.qty;
      else bins[idx].sellVolume += tr.qty;
    }
  } else {
    const hasRealBarBuy = scopedCandles.some(
      (c) => typeof c.buyVolume === 'number' && Number.isFinite(c.buyVolume)
    );
    quality = 'estimated_ohlcv';
    provider = hasRealBarBuy
      ? 'Real Bar Volume (OHLC Price-Bin Distribution)'
      : 'OHLCV Estimated Volume Profile (Price-Range Distribution)';

    for (const c of scopedCandles) {
      const vol = Math.max(0, Number(c.volume) || 0);
      if (vol <= 0) continue;

      const lowIdx = Math.max(
        0,
        Math.min(binCount - 1, Math.floor((c.low - minPrice) / binSize))
      );
      const highIdx = Math.max(
        0,
        Math.min(binCount - 1, Math.floor((c.high - minPrice) / binSize))
      );

      const hasRealBuy = typeof c.buyVolume === 'number' && Number.isFinite(c.buyVolume);
      const barBuy = hasRealBuy
        ? Math.max(0, Math.min(vol, c.buyVolume!))
        : vol *
          (c.high > c.low
            ? Math.max(0, Math.min(1, (c.close - c.low) / (c.high - c.low)))
            : c.close >= c.open
            ? 0.55
            : 0.45);
      const barSell = Math.max(0, vol - barBuy);

      const span = Math.max(1, highIdx - lowIdx + 1);
      // Weight body bins slightly higher than pure wick extremes (deterministic TPO-style weighting)
      const bodyLow = Math.min(c.open, c.close);
      const bodyHigh = Math.max(c.open, c.close);
      let weightSum = 0;
      const weights: number[] = [];
      for (let i = lowIdx; i <= highIdx; i++) {
        const mid = bins[i].priceMid;
        const inBody = mid >= bodyLow && mid <= bodyHigh;
        const w = inBody ? 1.6 : 1.0;
        weights.push(w);
        weightSum += w;
      }

      for (let i = lowIdx; i <= highIdx; i++) {
        const frac = weightSum > 0 ? weights[i - lowIdx] / weightSum : 1 / span;
        bins[i].totalVolume += vol * frac;
        bins[i].buyVolume += barBuy * frac;
        bins[i].sellVolume += barSell * frac;
      }

      // Track developing POC after each bar
      let bestIdx = 0;
      let bestVol = -1;
      for (let i = 0; i < bins.length; i++) {
        if (bins[i].totalVolume > bestVol) {
          bestVol = bins[i].totalVolume;
          bestIdx = i;
        }
      }
      if (bestVol > 0) {
        developingPoc.push({ time: c.time, price: bins[bestIdx].priceMid });
      }
    }
  }

  const totalVolume = bins.reduce((sum, b) => sum + b.totalVolume, 0);
  if (totalVolume <= 0) {
    return empty('Volume Profile total volume is zero.');
  }

  // Find POC bin
  let pocIdx = 0;
  for (let i = 1; i < bins.length; i++) {
    if (bins[i].totalVolume > bins[pocIdx].totalVolume) {
      pocIdx = i;
    }
  }

  // Expand Value Area outward from POC until reaching customizable Value Area % (default 70%)
  const targetVaVol = totalVolume * Math.max(0.5, Math.min(0.95, settings.valueAreaPercent / 100));
  let vaLowIdx = pocIdx;
  let vaHighIdx = pocIdx;
  let accVol = bins[pocIdx].totalVolume;

  while (accVol < targetVaVol && (vaLowIdx > 0 || vaHighIdx < bins.length - 1)) {
    const upVol = vaHighIdx < bins.length - 1 ? bins[vaHighIdx + 1].totalVolume : -1;
    const downVol = vaLowIdx > 0 ? bins[vaLowIdx - 1].totalVolume : -1;
    if (upVol >= downVol && upVol >= 0) {
      vaHighIdx += 1;
      accVol += upVol;
    } else if (downVol >= 0) {
      vaLowIdx -= 1;
      accVol += downVol;
    } else {
      break;
    }
  }

  const nonZeroBins = bins.filter((b) => b.totalVolume > 0);
  const meanBinVol =
    nonZeroBins.length > 0 ? totalVolume / nonZeroBins.length : totalVolume / bins.length;

  const hvnPrices: number[] = [];
  const lvnPrices: number[] = [];

  const rows: VolumeProfileRow[] = bins.map((b, idx) => {
    const isPoc = idx === pocIdx;
    const inValueArea = idx >= vaLowIdx && idx <= vaHighIdx;
    let nodeType: 'hvn' | 'lvn' | 'normal' = 'normal';
    if (b.totalVolume >= meanBinVol * 1.55) {
      nodeType = 'hvn';
      hvnPrices.push(b.priceMid);
    } else if (
      idx > 0 &&
      idx < bins.length - 1 &&
      b.totalVolume > 0 &&
      b.totalVolume <= meanBinVol * 0.45
    ) {
      nodeType = 'lvn';
      lvnPrices.push(b.priceMid);
    }

    return {
      priceLow: b.priceLow,
      priceHigh: b.priceHigh,
      priceMid: b.priceMid,
      totalVolume: Number(b.totalVolume.toFixed(4)),
      buyVolume: Number(b.buyVolume.toFixed(4)),
      sellVolume: Number(b.sellVolume.toFixed(4)),
      delta: Number((b.buyVolume - b.sellVolume).toFixed(4)),
      inValueArea,
      isPoc,
      nodeType,
    };
  });

  return {
    quality,
    provider,
    mode: settings.volumeProfileMode,
    rows,
    totalVolume: Number(totalVolume.toFixed(4)),
    pocPrice: rows[pocIdx]?.priceMid ?? null,
    vahPrice: rows[vaHighIdx]?.priceHigh ?? null,
    valPrice: rows[vaLowIdx]?.priceLow ?? null,
    developingPoc,
    hvnPrices,
    lvnPrices,
  };
}

/**
 * Extract structured Order Flow signals (Imbalances, Stacked Imbalances, Absorption,
 * Exhaustion, CVD Divergences, HVN/LVN zones) with explicit data provenance.
 */
export function detectOrderFlowSignals(params: {
  footprint: FootprintResult;
  cvd: CVDResult;
  volumeProfile: VolumeProfileResult;
  decimals: number;
}): OrderFlowSignal[] {
  const { footprint, cvd, volumeProfile, decimals } = params;
  const signals: OrderFlowSignal[] = [];

  for (const fc of footprint.candles.slice(-24)) {
    if (fc.hasStackedBuyImbalance) {
      signals.push({
        id: `sig-stack-buy-${fc.time}`,
        type: 'stacked_imbalance',
        direction: 'bullish',
        time: fc.time,
        price: fc.pocPrice,
        label: 'Stacked Buy Imbalance',
        detail: `${fc.buyImbalanceCount} aggressive Ask imbalances stacked inside bar (Delta +${fc.delta.toFixed(2)})`,
        quality: fc.quality,
      });
    } else if (fc.buyImbalanceCount > 0) {
      signals.push({
        id: `sig-buy-imb-${fc.time}`,
        type: 'buy_imbalance',
        direction: 'bullish',
        time: fc.time,
        price: fc.pocPrice,
        label: 'Buy Imbalance',
        detail: `${fc.buyImbalanceCount} diagonal Ask imbalance level(s) detected`,
        quality: fc.quality,
      });
    }

    if (fc.hasStackedSellImbalance) {
      signals.push({
        id: `sig-stack-sell-${fc.time}`,
        type: 'stacked_imbalance',
        direction: 'bearish',
        time: fc.time,
        price: fc.pocPrice,
        label: 'Stacked Sell Imbalance',
        detail: `${fc.sellImbalanceCount} aggressive Bid imbalances stacked inside bar (Delta ${fc.delta.toFixed(2)})`,
        quality: fc.quality,
      });
    } else if (fc.sellImbalanceCount > 0) {
      signals.push({
        id: `sig-sell-imb-${fc.time}`,
        type: 'sell_imbalance',
        direction: 'bearish',
        time: fc.time,
        price: fc.pocPrice,
        label: 'Sell Imbalance',
        detail: `${fc.sellImbalanceCount} diagonal Bid imbalance level(s) detected`,
        quality: fc.quality,
      });
    }

    if (fc.hasAbsorption && fc.absorptionSide) {
      signals.push({
        id: `sig-abs-${fc.time}`,
        type: 'absorption',
        direction: fc.absorptionSide,
        time: fc.time,
        price: fc.absorptionSide === 'bullish' ? fc.low : fc.high,
        label: fc.absorptionSide === 'bullish' ? 'Bullish Absorption' : 'Bearish Absorption',
        detail:
          fc.absorptionSide === 'bullish'
            ? `Negative delta (${fc.delta.toFixed(2)}) absorbed with bullish close — passive bids defending`
            : `Positive delta (+${fc.delta.toFixed(2)}) absorbed with bearish close — passive asks capping`,
        quality: fc.quality,
      });
    }

    if (fc.hasExhaustion && fc.exhaustionSide) {
      signals.push({
        id: `sig-exh-${fc.time}`,
        type: 'exhaustion',
        direction: fc.exhaustionSide,
        time: fc.time,
        price: fc.exhaustionSide === 'bullish' ? fc.low : fc.high,
        label: fc.exhaustionSide === 'bullish' ? 'Selling Exhaustion' : 'Buying Exhaustion',
        detail:
          fc.exhaustionSide === 'bullish'
            ? 'Aggressive sell flow dried up at candle low vs POC'
            : 'Aggressive buy flow dried up at candle high vs POC',
        quality: fc.quality,
      });
    }
  }

  for (const div of cvd.divergences.slice(-4)) {
    signals.push({
      id: div.id,
      type: 'delta_divergence',
      direction: div.direction,
      time: div.time,
      price: div.price,
      label: div.direction === 'bullish' ? 'Bullish CVD Div' : 'Bearish CVD Div',
      detail: div.summary,
      quality: cvd.quality,
    });
  }

  const latestTime = cvd.points[cvd.points.length - 1]?.time ?? Math.floor(Date.now() / 1000);
  if (volumeProfile.pocPrice !== null) {
    signals.push({
      id: `sig-hvn-poc-${volumeProfile.pocPrice}`,
      type: 'hvn',
      direction: 'neutral',
      time: latestTime,
      price: volumeProfile.pocPrice,
      label: `HVN / POC ${volumeProfile.pocPrice.toFixed(decimals)}`,
      detail: `Highest accepted volume node (${volumeProfile.hvnPrices.length} HVN zones)`,
      quality: volumeProfile.quality,
    });
  }
  if (volumeProfile.lvnPrices.length > 0) {
    const firstLvn = volumeProfile.lvnPrices[0];
    signals.push({
      id: `sig-lvn-${firstLvn}`,
      type: 'lvn',
      direction: 'neutral',
      time: latestTime,
      price: firstLvn,
      label: `LVN Vacuum ${firstLvn.toFixed(decimals)}`,
      detail: `${volumeProfile.lvnPrices.length} low-volume rejection node(s) detected`,
      quality: volumeProfile.quality,
    });
  }

  return signals.sort((a, b) => b.time - a.time).slice(0, 24);
}

/**
 * Combined Order Flow + MSNR + ICT/SMC Structure Confluence Module.
 */
export function evaluateOrderFlowMSNRConfluence(params: {
  latestPrice: number;
  decimals: number;
  ictAnalysis: ICTEngineAnalysis;
  msnrAnalysis: MSNRAnalysisResult | null;
  footprint: FootprintResult;
  cvd: CVDResult;
  volumeProfile: VolumeProfileResult;
  dom: OrderBookSnapshot | null;
}): OrderFlowMSNRConfluence {
  const {
    latestPrice,
    decimals,
    ictAnalysis,
    msnrAnalysis,
    footprint,
    cvd,
    volumeProfile,
    dom,
  } = params;

  const items: OrderFlowMSNRConfluenceItem[] = [];
  let bullPoints = 0;
  let bearPoints = 0;
  let totalScored = 0;

  // 1. Market Structure (BOS / CHoCH)
  const latestStruct = ictAnalysis.structureEvents[ictAnalysis.structureEvents.length - 1];
  if (latestStruct) {
    totalScored += 20;
    if (latestStruct.direction === 'bullish') bullPoints += 20;
    else bearPoints += 20;
    items.push({
      id: 'cf-structure',
      category: 'structure',
      status: 'aligned',
      title: `${latestStruct.type} (${latestStruct.direction.toUpperCase()})`,
      detail: `Latest structural shift broke ${latestStruct.brokenPrice.toFixed(decimals)} (${ictAnalysis.trend} bias)`,
    });
  } else {
    items.push({
      id: 'cf-structure',
      category: 'structure',
      status: 'neutral',
      title: 'Market Structure Neutral',
      detail: 'No recent BOS/CHoCH break confirmed in current window.',
    });
  }

  // 2. Liquidity Sweep & Order Block Reaction
  const latestSweep = ictAnalysis.sweeps[ictAnalysis.sweeps.length - 1];
  const latestOb = ictAnalysis.orderBlocks[ictAnalysis.orderBlocks.length - 1];
  if (latestSweep) {
    totalScored += 15;
    const sweepBias: TrendBias = latestSweep.side === 'sell_side' ? 'bullish' : 'bearish';
    if (sweepBias === 'bullish') bullPoints += 15;
    else bearPoints += 15;
    items.push({
      id: 'cf-sweep',
      category: 'liquidity',
      status: 'aligned',
      title: latestSweep.side === 'sell_side' ? 'SSL Sweep (Bullish)' : 'BSL Sweep (Bearish)',
      detail: `Liquidity swept at ${latestSweep.sweepExtreme.toFixed(decimals)}${
        latestOb ? ` near ${latestOb.type} OB (${latestOb.bottom.toFixed(decimals)}–${latestOb.top.toFixed(decimals)})` : ''
      }`,
    });
  }

  // 3. MSNR Storyline & Fresh Key Levels
  if (msnrAnalysis) {
    const dir = msnrAnalysis.storyline.higherTimeframeDirection;
    const freshCount = msnrAnalysis.chartLevels.filter((l) => l.fresh).length;
    totalScored += 20;
    if (dir === 'bullish') bullPoints += 20;
    else if (dir === 'bearish') bearPoints += 20;
    items.push({
      id: 'cf-msnr',
      category: 'msnr',
      status: dir === 'neutral' ? 'neutral' : 'aligned',
      title: `MSNR Storyline: ${dir.toUpperCase()}`,
      detail: `${freshCount} fresh A/V/Gap levels active · Signal: ${msnrAnalysis.signal.action} (Score ${msnrAnalysis.signal.qualityScore})`,
    });
  }

  // 4. CVD Trend & Divergence
  if (cvd.quality !== 'unavailable' && cvd.points.length >= 2) {
    const latestDiv = cvd.divergences[cvd.divergences.length - 1];
    const recentPts = cvd.points.slice(-8);
    const cvdSlope = recentPts[recentPts.length - 1].cvd - recentPts[0].cvd;
    totalScored += 20;
    if (latestDiv) {
      if (latestDiv.direction === 'bullish') bullPoints += 20;
      else bearPoints += 20;
      items.push({
        id: 'cf-cvd',
        category: 'orderflow',
        status: 'aligned',
        title: `CVD Divergence (${latestDiv.direction.toUpperCase()})`,
        detail: `${latestDiv.summary} [${cvd.quality === 'estimated_ohlcv' ? 'Estimated OHLCV' : cvd.provider}]`,
      });
    } else {
      if (cvdSlope > 0) bullPoints += 15;
      else if (cvdSlope < 0) bearPoints += 15;
      items.push({
        id: 'cf-cvd',
        category: 'orderflow',
        status: cvdSlope === 0 ? 'neutral' : 'aligned',
        title: cvdSlope >= 0 ? 'CVD Net Buying Flow' : 'CVD Net Selling Flow',
        detail: `Session CVD ${cvd.latestCvd >= 0 ? '+' : ''}${cvd.latestCvd.toFixed(2)} · Last Bar Delta ${cvd.latestDelta >= 0 ? '+' : ''}${cvd.latestDelta.toFixed(2)}`,
      });
    }
  } else {
    items.push({
      id: 'cf-cvd',
      category: 'orderflow',
      status: 'unavailable',
      title: 'CVD Unavailable',
      detail: cvd.unavailableReason ?? 'Trade-level or volume data required.',
    });
  }

  // 5. Volume Profile Value Area & POC Context
  if (volumeProfile.quality !== 'unavailable' && volumeProfile.pocPrice !== null) {
    totalScored += 10;
    const aboveVah = volumeProfile.vahPrice !== null && latestPrice > volumeProfile.vahPrice;
    const belowVal = volumeProfile.valPrice !== null && latestPrice < volumeProfile.valPrice;
    if (aboveVah) bullPoints += 10;
    else if (belowVal) bearPoints += 10;
    items.push({
      id: 'cf-vp',
      category: 'orderflow',
      status: aboveVah || belowVal ? 'aligned' : 'neutral',
      title: aboveVah
        ? 'Price Above Value Area (VAH Breakout)'
        : belowVal
        ? 'Price Below Value Area (VAL Breakdown)'
        : 'Price Rotating Inside Value Area',
      detail: `POC ${volumeProfile.pocPrice.toFixed(decimals)} · VAL ${
        volumeProfile.valPrice?.toFixed(decimals) ?? '—'
      } · VAH ${volumeProfile.vahPrice?.toFixed(decimals) ?? '—'}`,
    });
  }

  // 6. Footprint Absorption / Stacked Imbalance & DOM Liquidity Bias
  const lastFp = footprint.candles[footprint.candles.length - 1];
  if (lastFp) {
    totalScored += 15;
    if (lastFp.hasStackedBuyImbalance || lastFp.absorptionSide === 'bullish') bullPoints += 15;
    else if (lastFp.hasStackedSellImbalance || lastFp.absorptionSide === 'bearish') bearPoints += 15;
    items.push({
      id: 'cf-fp',
      category: 'orderflow',
      status:
        lastFp.hasStackedBuyImbalance || lastFp.hasStackedSellImbalance || lastFp.hasAbsorption
          ? 'aligned'
          : 'neutral',
      title: lastFp.hasAbsorption
        ? `Footprint ${lastFp.absorptionSide?.toUpperCase()} Absorption`
        : lastFp.hasStackedBuyImbalance
        ? 'Footprint Stacked Buy Imbalance'
        : lastFp.hasStackedSellImbalance
        ? 'Footprint Stacked Sell Imbalance'
        : `Footprint Active (POC ${lastFp.pocPrice.toFixed(decimals)})`,
      detail: `Bar Delta ${lastFp.delta >= 0 ? '+' : ''}${lastFp.delta.toFixed(2)} · Buy Imb ${lastFp.buyImbalanceCount} / Sell Imb ${lastFp.sellImbalanceCount}`,
    });
  } else if (dom && dom.quality !== 'unavailable') {
    totalScored += 15;
    if (dom.imbalanceRatio >= 1.25) bullPoints += 15;
    else if (dom.imbalanceRatio <= 0.8) bearPoints += 15;
    items.push({
      id: 'cf-dom',
      category: 'liquidity',
      status: dom.imbalanceRatio >= 1.25 || dom.imbalanceRatio <= 0.8 ? 'aligned' : 'neutral',
      title: `DOM Book Ratio ${dom.imbalanceRatio.toFixed(2)}x (${dom.imbalanceRatio >= 1 ? 'Bid-Heavy' : 'Ask-Heavy'})`,
      detail: `Bids ${dom.totalBidLiquidity.toFixed(2)} vs Asks ${dom.totalAskLiquidity.toFixed(2)} (${dom.provider})`,
    });
  } else {
    items.push({
      id: 'cf-dom',
      category: 'liquidity',
      status: 'unavailable',
      title: 'Live L2 Order Book Unavailable',
      detail: dom?.note ?? 'Centralized depth feed not available for this instrument.',
    });
  }

  const dominantPoints = Math.max(bullPoints, bearPoints);
  const overallBias: TrendBias =
    bullPoints > bearPoints + 8
      ? 'bullish'
      : bearPoints > bullPoints + 8
      ? 'bearish'
      : 'neutral';
  const confluenceScore =
    totalScored > 0 ? Math.min(100, Math.round((dominantPoints / totalScored) * 100)) : 0;

  // Determine strongest real data quality contributing to order flow
  const qualities: OrderFlowDataQuality[] = [
    footprint.quality,
    cvd.quality,
    volumeProfile.quality,
    dom?.quality ?? 'unavailable',
  ];
  const dataQualitySummary: OrderFlowDataQuality = qualities.includes('real_exchange')
    ? 'real_exchange'
    : qualities.includes('proxy_exchange')
    ? 'proxy_exchange'
    : qualities.includes('estimated_ohlcv')
    ? 'estimated_ohlcv'
    : 'unavailable';

  const summary =
    overallBias === 'neutral'
      ? `Mixed structure & order flow signals (${confluenceScore}% alignment). Wait for clear BOS/MSNR confirmation + delta shift.`
      : `${overallBias.toUpperCase()} confluence (${confluenceScore}%) across structure, MSNR, and order flow.`;

  return {
    overallBias,
    confluenceScore,
    dataQualitySummary,
    summary,
    items,
  };
}

/**
 * Compute per-candle Lot Order Bubbles (Trade Circles) directly on candles.
 * Priority:
 * 1. Real / Exchange-Proxy aggressor trades (exact VWAP buy/sell lot execution clusters)
 * 2. Real exchange kline takerBuyBaseAssetVolume (exact per-bar buy/sell lot split)
 * 3. Transparent opt-in OHLCV estimation (only when allowOhlcvEstimates && volume > 0)
 * 4. Strict 'unavailable' when no volume or trade feed exists (never fabricates fake lots).
 */
export function computeCandleLotBubbles(params: {
  candles: Candle[];
  trades: TradeTick[];
  tradesQuality: OrderFlowDataQuality;
  tradesProvider: string;
  tradesUnavailableReason?: string;
  klineBuyVolumes: Array<{ time: number; totalVolume: number; buyVolume: number }>;
  klineBuyVolQuality: OrderFlowDataQuality;
  klineBuyVolProvider: string;
  intervalSec: number;
  decimals: number;
  settings: OrderFlowSettings;
}): CandleLotBubblesResult {
  const {
    candles,
    trades,
    tradesQuality,
    tradesProvider,
    tradesUnavailableReason,
    klineBuyVolumes,
    klineBuyVolQuality,
    klineBuyVolProvider,
    intervalSec,
    decimals,
    settings,
  } = params;

  if (candles.length === 0) {
    return {
      quality: 'unavailable',
      provider: tradesProvider || klineBuyVolProvider || 'No Data',
      unavailableReason: 'No candles loaded for Candle Lot Order Circles.',
      bubbles: [],
      maxLots: 0,
    };
  }

  const safeInterval = Math.max(60, intervalSec);
  const candleByTime = new Map<number, Candle>();
  for (const c of candles) {
    candleByTime.set(c.time, c);
  }

  const klineByTime = new Map<number, { totalVolume: number; buyVolume: number }>();
  if (klineBuyVolQuality !== 'unavailable' && klineBuyVolQuality !== 'estimated_ohlcv') {
    for (const k of klineBuyVolumes) {
      if (k.totalVolume > 0) {
        klineByTime.set(k.time, { totalVolume: k.totalVolume, buyVolume: k.buyVolume });
      }
    }
  }

  // Group real/proxy aggressor trades into aligned candle buckets
  const tradesByCandle = new Map<
    number,
    {
      buyQty: number;
      buyPriceVol: number;
      sellQty: number;
      sellPriceVol: number;
    }
  >();

  const hasRealTrades =
    (tradesQuality === 'real_exchange' || tradesQuality === 'proxy_exchange') &&
    trades.length > 0;

  if (hasRealTrades) {
    for (const t of trades) {
      const bucket = alignBucket(t.time, safeInterval);
      if (!candleByTime.has(bucket)) continue;
      let acc = tradesByCandle.get(bucket);
      if (!acc) {
        acc = { buyQty: 0, buyPriceVol: 0, sellQty: 0, sellPriceVol: 0 };
        tradesByCandle.set(bucket, acc);
      }
      if (t.side === 'buy') {
        acc.buyQty += t.qty;
        acc.buyPriceVol += t.price * t.qty;
      } else {
        acc.sellQty += t.qty;
        acc.sellPriceVol += t.price * t.qty;
      }
    }
  }

  const rawBubbles: Array<Omit<CandleLotBubble, 'intensity'>> = [];
  let sawRealExchange = false;
  let sawProxyExchange = false;
  let sawEstimated = false;

  const recentCandles = candles.slice(-140);
  for (const c of recentCandles) {
    const tradeAgg = tradesByCandle.get(c.time);
    if (tradeAgg && tradeAgg.buyQty + tradeAgg.sellQty > 0) {
      const q = tradesQuality;
      if (q === 'real_exchange') sawRealExchange = true;
      else if (q === 'proxy_exchange') sawProxyExchange = true;

      const totalLots = tradeAgg.buyQty + tradeAgg.sellQty;
      const deltaLots = tradeAgg.buyQty - tradeAgg.sellQty;
      const side: 'buy' | 'sell' = deltaLots >= 0 ? 'buy' : 'sell';
      const dominantPrice =
        side === 'buy' && tradeAgg.buyQty > 0
          ? tradeAgg.buyPriceVol / tradeAgg.buyQty
          : tradeAgg.sellQty > 0
          ? tradeAgg.sellPriceVol / tradeAgg.sellQty
          : (c.open + c.close) / 2;

      if (totalLots >= settings.bubbleMinSize) {
        rawBubbles.push({
          id: `bub-tr-${c.time}`,
          time: c.time,
          price: roundToDecimals(dominantPrice, decimals),
          side,
          buyLots: Number(tradeAgg.buyQty.toFixed(4)),
          sellLots: Number(tradeAgg.sellQty.toFixed(4)),
          totalLots: Number(totalLots.toFixed(4)),
          deltaLots: Number(deltaLots.toFixed(4)),
          quality: q,
        });
      }
      continue;
    }

    const klineVol = klineByTime.get(c.time);
    if (klineVol && klineVol.totalVolume > 0) {
      const q = klineBuyVolQuality;
      if (q === 'real_exchange') sawRealExchange = true;
      else if (q === 'proxy_exchange') sawProxyExchange = true;

      const buyLots = Math.max(0, Math.min(klineVol.totalVolume, klineVol.buyVolume));
      const sellLots = Math.max(0, klineVol.totalVolume - buyLots);
      const deltaLots = buyLots - sellLots;
      const side: 'buy' | 'sell' = deltaLots >= 0 ? 'buy' : 'sell';
      const anchorPrice = (c.open + c.close) / 2;

      if (klineVol.totalVolume >= settings.bubbleMinSize) {
        rawBubbles.push({
          id: `bub-kl-${c.time}`,
          time: c.time,
          price: roundToDecimals(anchorPrice, decimals),
          side,
          buyLots: Number(buyLots.toFixed(4)),
          sellLots: Number(sellLots.toFixed(4)),
          totalLots: Number(klineVol.totalVolume.toFixed(4)),
          deltaLots: Number(deltaLots.toFixed(4)),
          quality: q,
        });
      }
      continue;
    }

    // Transparent opt-in OHLCV estimation (only when candle reports real volume > 0)
    if (settings.allowOhlcvEstimates && Number.isFinite(c.volume) && c.volume > 0) {
      sawEstimated = true;
      const range = Math.max(c.high - c.low, 1e-9);
      const buyRatio = Math.max(0.05, Math.min(0.95, (c.close - c.low) / range));
      const buyLots = c.volume * buyRatio;
      const sellLots = c.volume * (1 - buyRatio);
      const deltaLots = buyLots - sellLots;
      const side: 'buy' | 'sell' = c.close >= c.open ? 'buy' : 'sell';
      const anchorPrice = (c.open + c.close) / 2;

      if (c.volume >= settings.bubbleMinSize) {
        rawBubbles.push({
          id: `bub-est-${c.time}`,
          time: c.time,
          price: roundToDecimals(anchorPrice, decimals),
          side,
          buyLots: Number(buyLots.toFixed(4)),
          sellLots: Number(sellLots.toFixed(4)),
          totalLots: Number(c.volume.toFixed(4)),
          deltaLots: Number(deltaLots.toFixed(4)),
          quality: 'estimated_ohlcv',
        });
      }
    }
  }

  if (rawBubbles.length === 0) {
    return {
      quality: 'unavailable',
      provider: tradesProvider || klineBuyVolProvider || 'OHLCV Feed',
      unavailableReason:
        tradesUnavailableReason ??
        'No trade-level or candle volume data available for Candle Lot Order Circles.',
      bubbles: [],
      maxLots: 0,
    };
  }

  const maxLots = Math.max(...rawBubbles.map((b) => b.totalLots), 1e-9);
  const bubbles: CandleLotBubble[] = rawBubbles.map((b) => ({
    ...b,
    intensity: Math.max(0.08, Math.min(1, b.totalLots / maxLots)),
  }));

  const quality: OrderFlowDataQuality = sawRealExchange
    ? 'real_exchange'
    : sawProxyExchange
    ? 'proxy_exchange'
    : sawEstimated
    ? 'estimated_ohlcv'
    : 'unavailable';

  const provider =
    quality === 'real_exchange' || quality === 'proxy_exchange'
      ? tradesProvider || klineBuyVolProvider
      : 'OHLCV Candle Volume Estimate';

  return {
    quality,
    provider,
    bubbles,
    maxLots,
  };
}
