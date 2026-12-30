import type { Candle, Timeframe } from '../ict/types';
import type {
  MSNRFlipType,
  MSNRLevel,
  MSNRLevelHistoryEntry,
  MSNRRole,
} from './types';

function isBullish(c: Candle): boolean {
  return c.close > c.open;
}

function isBearish(c: Candle): boolean {
  return c.close < c.open;
}

function candleBody(c: Candle): number {
  return Math.abs(c.close - c.open);
}

/**
 * Pure Wilder/SMA ATR calculated strictly on closed candles up to endIndex.
 * Never looks ahead past the provided array.
 */
export function computeATRSeries(candles: Candle[], period = 14): number[] {
  if (candles.length === 0) return [];
  const tr: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (i === 0) {
      tr.push(Math.max(c.high - c.low, 1e-8));
    } else {
      const prevClose = candles[i - 1].close;
      const range = Math.max(
        c.high - c.low,
        Math.abs(c.high - prevClose),
        Math.abs(c.low - prevClose)
      );
      tr.push(Math.max(range, 1e-8));
    }
  }

  const atr: number[] = new Array(candles.length).fill(0);
  let runningSum = 0;
  for (let i = 0; i < candles.length; i++) {
    runningSum += tr[i];
    if (i < period) {
      atr[i] = runningSum / (i + 1);
    } else {
      atr[i] = (atr[i - 1] * (period - 1) + tr[i]) / period;
    }
  }
  return atr;
}

export function getLatestATR(candles: Candle[], period = 14): number {
  if (candles.length === 0) return 0;
  const series = computeATRSeries(candles, period);
  return series[series.length - 1] ?? 0;
}

function computeAvgBodyUpTo(candles: Candle[], index: number, window = 14): number {
  const start = Math.max(0, index - window + 1);
  let sum = 0;
  let count = 0;
  for (let i = start; i <= index; i++) {
    sum += candleBody(candles[i]);
    count++;
  }
  return count > 0 ? Math.max(sum / count, 1e-8) : 1e-8;
}

/**
 * A-LEVEL & V-LEVEL Detection (Strictly closed candles, zero repainting):
 * - A-Level: bullish candle (i-1) followed by bearish candle (i) -> bullish candle close is Resistance.
 * - V-Level: bearish candle (i-1) followed by bullish candle (i) -> bearish candle close is Support.
 */
export function detectAandVLevels(
  candles: Candle[],
  timeframe: Timeframe,
  atrSeries?: number[]
): MSNRLevel[] {
  const levels: MSNRLevel[] = [];
  if (candles.length < 2) return levels;
  const atrs = atrSeries ?? computeATRSeries(candles, 14);

  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1];
    const curr = candles[i];
    const localAtr = Math.max(atrs[i] ?? 1e-8, 1e-8);
    const avgBody = computeAvgBodyUpTo(candles, i, 14);
    const prevBody = candleBody(prev);
    const currBody = candleBody(curr);

    // Filter out pure zero-body dojis so only valid structural A/V turns register
    if (prevBody <= localAtr * 0.05 || currBody <= localAtr * 0.05) {
      continue;
    }

    // A-Level: Bullish candle followed by Bearish candle -> bullish close is Resistance
    if (isBullish(prev) && isBearish(curr)) {
      const price = prev.close;
      const wickHigh = Math.max(prev.high, curr.high);
      const strengthRatio = Number(
        ((prevBody + currBody) / (2 * Math.max(avgBody, 1e-8))).toFixed(2)
      );
      const formedHistory: MSNRLevelHistoryEntry = {
        event: 'FORMED',
        barIndex: i,
        time: curr.time,
        price,
        roleAfter: 'resistance',
        flipAfter: 'NONE',
        note: `A-Level resistance formed at bullish close ${price}`,
      };
      levels.push({
        id: `msnr-A-${timeframe}-${prev.time}-${curr.time}`,
        timeframe,
        type: 'A_LEVEL',
        price,
        zoneTop: Math.max(price, wickHigh),
        zoneBottom: price,
        formedIndex: i,
        formedTime: curr.time,
        originalRole: 'resistance',
        currentRole: 'resistance',
        flipType: 'NONE',
        flipIndex: null,
        flipTime: null,
        fresh: true,
        freshSinceFlip: true,
        retestCount: 0,
        retestCountSinceFlip: 0,
        maxRetestsExceeded: false,
        firstTouchIndex: null,
        firstTouchTime: null,
        lastTouchIndex: null,
        lastTouchTime: null,
        strengthRatio,
        history: [formedHistory],
      });
    }

    // V-Level: Bearish candle followed by Bullish candle -> bearish close is Support
    if (isBearish(prev) && isBullish(curr)) {
      const price = prev.close;
      const wickLow = Math.min(prev.low, curr.low);
      const strengthRatio = Number(
        ((prevBody + currBody) / (2 * Math.max(avgBody, 1e-8))).toFixed(2)
      );
      const formedHistory: MSNRLevelHistoryEntry = {
        event: 'FORMED',
        barIndex: i,
        time: curr.time,
        price,
        roleAfter: 'support',
        flipAfter: 'NONE',
        note: `V-Level support formed at bearish close ${price}`,
      };
      levels.push({
        id: `msnr-V-${timeframe}-${prev.time}-${curr.time}`,
        timeframe,
        type: 'V_LEVEL',
        price,
        zoneTop: price,
        zoneBottom: Math.min(price, wickLow),
        formedIndex: i,
        formedTime: curr.time,
        originalRole: 'support',
        currentRole: 'support',
        flipType: 'NONE',
        flipIndex: null,
        flipTime: null,
        fresh: true,
        freshSinceFlip: true,
        retestCount: 0,
        retestCountSinceFlip: 0,
        maxRetestsExceeded: false,
        firstTouchIndex: null,
        firstTouchTime: null,
        lastTouchIndex: null,
        lastTouchTime: null,
        strengthRatio,
        history: [formedHistory],
      });
    }
  }

  return levels;
}

/**
 * GAP LEVEL Detection (Strictly closed candles, configurable strength threshold):
 * Detects consecutive strong candles in the same direction and records the
 * close-to-open transition level between candle (i-1) and candle (i).
 */
export function detectGapLevels(
  candles: Candle[],
  timeframe: Timeframe,
  strengthThreshold = 1.35,
  atrSeries?: number[]
): MSNRLevel[] {
  const levels: MSNRLevel[] = [];
  if (candles.length < 3) return levels;
  const atrs = atrSeries ?? computeATRSeries(candles, 14);
  const clampedThreshold = Math.max(0.6, Math.min(4.0, strengthThreshold));

  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1];
    const curr = candles[i];
    const avgBody = computeAvgBodyUpTo(candles, i - 1, 14);
    const localAtr = Math.max(atrs[i] ?? avgBody, 1e-8);
    const benchmark = Math.max(avgBody, localAtr * 0.45);

    const prevBody = candleBody(prev);
    const currBody = candleBody(curr);
    const prevRatio = prevBody / benchmark;
    const currRatio = currBody / benchmark;

    // Both consecutive candles must be strong in the same direction
    const prevRange = Math.max(prev.high - prev.low, 1e-8);
    const currRange = Math.max(curr.high - curr.low, 1e-8);
    const prevBodyDominance = prevBody / prevRange;
    const currBodyDominance = currBody / currRange;

    const qualifiesStrength =
      prevRatio >= clampedThreshold &&
      currRatio >= clampedThreshold &&
      prevBodyDominance >= 0.45 &&
      currBodyDominance >= 0.45;

    if (!qualifiesStrength) continue;

    if (isBullish(prev) && isBullish(curr)) {
      const gapLow = Math.min(prev.close, curr.open);
      const gapHigh = Math.max(prev.close, curr.open);
      const levelPrice = (prev.close + curr.open) / 2;
      const strengthRatio = Number(((prevRatio + currRatio) / 2).toFixed(2));
      levels.push({
        id: `msnr-GAPB-${timeframe}-${prev.time}-${curr.time}`,
        timeframe,
        type: 'GAP_BULL',
        price: levelPrice,
        zoneTop: gapHigh,
        zoneBottom: gapLow,
        formedIndex: i,
        formedTime: curr.time,
        originalRole: 'support',
        currentRole: 'support',
        flipType: 'NONE',
        flipIndex: null,
        flipTime: null,
        fresh: true,
        freshSinceFlip: true,
        retestCount: 0,
        retestCountSinceFlip: 0,
        maxRetestsExceeded: false,
        firstTouchIndex: null,
        firstTouchTime: null,
        lastTouchIndex: null,
        lastTouchTime: null,
        strengthRatio,
        history: [
          {
            event: 'FORMED',
            barIndex: i,
            time: curr.time,
            price: levelPrice,
            roleAfter: 'support',
            flipAfter: 'NONE',
            note: `Bullish Gap support (${strengthRatio}x avg body) at close-to-open ${levelPrice}`,
          },
        ],
      });
    } else if (isBearish(prev) && isBearish(curr)) {
      const gapLow = Math.min(prev.close, curr.open);
      const gapHigh = Math.max(prev.close, curr.open);
      const levelPrice = (prev.close + curr.open) / 2;
      const strengthRatio = Number(((prevRatio + currRatio) / 2).toFixed(2));
      levels.push({
        id: `msnr-GAPS-${timeframe}-${prev.time}-${curr.time}`,
        timeframe,
        type: 'GAP_BEAR',
        price: levelPrice,
        zoneTop: gapHigh,
        zoneBottom: gapLow,
        formedIndex: i,
        formedTime: curr.time,
        originalRole: 'resistance',
        currentRole: 'resistance',
        flipType: 'NONE',
        flipIndex: null,
        flipTime: null,
        fresh: true,
        freshSinceFlip: true,
        retestCount: 0,
        retestCountSinceFlip: 0,
        maxRetestsExceeded: false,
        firstTouchIndex: null,
        firstTouchTime: null,
        lastTouchIndex: null,
        lastTouchTime: null,
        strengthRatio,
        history: [
          {
            event: 'FORMED',
            barIndex: i,
            time: curr.time,
            price: levelPrice,
            roleAfter: 'resistance',
            flipAfter: 'NONE',
            note: `Bearish Gap resistance (${strengthRatio}x avg body) at close-to-open ${levelPrice}`,
          },
        ],
      });
    }
  }

  return levels;
}

/**
 * Forward-only lifecycle tracker (strictly j > level.formedIndex, never repaints):
 * - Fresh means NO wick has touched the level price since formation.
 * - First wick touch marks level unfresh and increments retest count.
 * - Confirmed candle-body close above resistance -> RBS (Resistance Becomes Support).
 * - Confirmed candle-body close below support -> SBR (Support Becomes Resistance).
 * - Preserves full original level history and tracks retests after flip.
 */
export function trackLevelLifecycle(
  rawLevels: MSNRLevel[],
  candles: Candle[],
  maxRetestsAllowed = 1
): MSNRLevel[] {
  return rawLevels.map((orig) => {
    const history: MSNRLevelHistoryEntry[] = [...orig.history];
    let currentRole: MSNRRole = orig.originalRole;
    let flipType: MSNRFlipType = 'NONE';
    let flipIndex: number | null = null;
    let flipTime: number | null = null;
    let fresh = true;
    let freshSinceFlip = true;
    let retestCount = 0;
    let retestCountSinceFlip = 0;
    let firstTouchIndex: number | null = null;
    let firstTouchTime: number | null = null;
    let lastTouchIndex: number | null = null;
    let lastTouchTime: number | null = null;

    // Track whether price has separated from the level after formation/flip so immediate adjacent bar wicks are handled accurately
    let wasTouchingPrevBar = false;

    for (let j = orig.formedIndex + 1; j < candles.length; j++) {
      const c = candles[j];
      const wickTouched = c.low <= orig.price && c.high >= orig.price;
      const bodyTop = Math.max(c.open, c.close);
      const bodyBottom = Math.min(c.open, c.close);

      // 1. Check confirmed candle-body break through the level (RBS / SBR)
      const confirmedBreakAbove =
        currentRole === 'resistance' && c.close > orig.price && bodyTop > orig.price;
      const confirmedBreakBelow =
        currentRole === 'support' && c.close < orig.price && bodyBottom < orig.price;

      if (confirmedBreakAbove) {
        currentRole = 'support';
        flipType = 'RBS';
        flipIndex = j;
        flipTime = c.time;
        fresh = false;
        freshSinceFlip = true;
        retestCountSinceFlip = 0;
        if (firstTouchIndex === null) {
          firstTouchIndex = j;
          firstTouchTime = c.time;
        }
        lastTouchIndex = j;
        lastTouchTime = c.time;
        wasTouchingPrevBar = true;
        history.push({
          event: 'BROKEN_TO_RBS',
          barIndex: j,
          time: c.time,
          price: c.close,
          roleAfter: 'support',
          flipAfter: 'RBS',
          note: `Confirmed body close (${c.close}) above resistance -> flipped to RBS support`,
        });
        continue;
      }

      if (confirmedBreakBelow) {
        currentRole = 'resistance';
        flipType = 'SBR';
        flipIndex = j;
        flipTime = c.time;
        fresh = false;
        freshSinceFlip = true;
        retestCountSinceFlip = 0;
        if (firstTouchIndex === null) {
          firstTouchIndex = j;
          firstTouchTime = c.time;
        }
        lastTouchIndex = j;
        lastTouchTime = c.time;
        wasTouchingPrevBar = true;
        history.push({
          event: 'BROKEN_TO_SBR',
          barIndex: j,
          time: c.time,
          price: c.close,
          roleAfter: 'resistance',
          flipAfter: 'SBR',
          note: `Confirmed body close (${c.close}) below support -> flipped to SBR resistance`,
        });
        continue;
      }

      // 2. Check wick touch / retest without body close break
      if (wickTouched) {
        if (!wasTouchingPrevBar) {
          fresh = false;
          freshSinceFlip = false;
          retestCount += 1;
          retestCountSinceFlip += 1;
          if (firstTouchIndex === null) {
            firstTouchIndex = j;
            firstTouchTime = c.time;
          }
          lastTouchIndex = j;
          lastTouchTime = c.time;
          history.push({
            event: 'TOUCHED',
            barIndex: j,
            time: c.time,
            price: orig.price,
            roleAfter: currentRole,
            flipAfter: flipType,
            note: `Wick retest #${retestCountSinceFlip} (${flipType === 'NONE' ? currentRole : flipType})`,
          });
        }
        wasTouchingPrevBar = true;
      } else {
        wasTouchingPrevBar = false;
      }
    }

    const effectiveRetests = flipType === 'NONE' ? retestCount : retestCountSinceFlip;

    return {
      ...orig,
      currentRole,
      flipType,
      flipIndex,
      flipTime,
      fresh,
      freshSinceFlip,
      retestCount,
      retestCountSinceFlip,
      maxRetestsExceeded: effectiveRetests > maxRetestsAllowed,
      firstTouchIndex,
      firstTouchTime,
      lastTouchIndex,
      lastTouchTime,
      history,
    };
  });
}

/**
 * Full MSNR level detection pipeline for a single timeframe.
 * Returns deduplicated, chronologically ordered levels (strictly closed candles only).
 */
export function detectMSNRLevels(params: {
  candles: Candle[];
  timeframe: Timeframe;
  gapStrengthThreshold: number;
  maxRetestsAllowed: number;
  atrPeriod?: number;
}): MSNRLevel[] {
  const {
    candles,
    timeframe,
    gapStrengthThreshold,
    maxRetestsAllowed,
    atrPeriod = 14,
  } = params;
  if (candles.length < 3) return [];

  const atrSeries = computeATRSeries(candles, atrPeriod);
  const avLevels = detectAandVLevels(candles, timeframe, atrSeries);
  const gapLevels = detectGapLevels(candles, timeframe, gapStrengthThreshold, atrSeries);
  const combined = [...avLevels, ...gapLevels].sort((a, b) => a.formedIndex - b.formedIndex);

  return trackLevelLifecycle(combined, candles, maxRetestsAllowed);
}

/**
 * Finds the nearest fresh (or freshly flipped RBS/SBR) support below and resistance above currentPrice.
 */
export function findNearestFreshLevels(
  levels: MSNRLevel[],
  currentPrice: number,
  requireStrictlyFresh = true
): {
  nearestFreshSupport: MSNRLevel | null;
  nearestFreshResistance: MSNRLevel | null;
} {
  const eligible = levels.filter((lvl) => {
    const isFreshEnough = requireStrictlyFresh
      ? lvl.fresh || (lvl.flipType !== 'NONE' && lvl.freshSinceFlip)
      : !lvl.maxRetestsExceeded;
    return isFreshEnough;
  });

  const supports = eligible
    .filter((l) => l.currentRole === 'support' && l.price <= currentPrice)
    .sort((a, b) => currentPrice - a.price - (currentPrice - b.price));

  const resistances = eligible
    .filter((l) => l.currentRole === 'resistance' && l.price >= currentPrice)
    .sort((a, b) => a.price - currentPrice - (b.price - currentPrice));

  return {
    nearestFreshSupport: supports[0] ?? null,
    nearestFreshResistance: resistances[0] ?? null,
  };
}
