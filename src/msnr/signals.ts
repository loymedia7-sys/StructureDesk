import { getSymbolContractSpec } from '../ict/risk';
import type { Candle, MarketSymbol, Timeframe } from '../ict/types';
import { getLatestATR } from './levels';
import type {
  MSNRLevel,
  MSNRMultiTimeframeStoryline,
  MSNRQualityLabel,
  MSNRRuleGate,
  MSNRScoreComponent,
  MSNRSessionName,
  MSNRSettings,
  MSNRSignal,
  MSNRSignalLifecycleStatus,
  MSNRStorylineDirection,
} from './types';

function roundToDecimals(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

export function detectMarketSession(unixSec: number): MSNRSessionName {
  const d = new Date(unixSec * 1000);
  const h = d.getUTCHours();
  if (h >= 12 && h < 16) return 'London / NY Overlap';
  if (h >= 7 && h < 12) return 'London';
  if (h >= 16 && h < 21) return 'New York';
  if (h >= 0 && h < 7) return 'Asian';
  return 'Off-Session';
}

export function classifyMSNRQuality(score: number): MSNRQualityLabel {
  if (score >= 90) return 'Excellent';
  if (score >= 80) return 'Strong';
  if (score >= 70) return 'Good';
  if (score >= 60) return 'Moderate';
  return 'Weak / No trade';
}

function formatLevelShortName(level: MSNRLevel): string {
  const freshTag = level.fresh
    ? 'Fresh'
    : level.flipType !== 'NONE' && level.freshSinceFlip
    ? 'Fresh Flip'
    : `Retested (${level.retestCount})`;
  const typeTag =
    level.flipType !== 'NONE'
      ? level.flipType
      : level.type === 'A_LEVEL'
      ? 'A-Level'
      : level.type === 'V_LEVEL'
      ? 'V-Level'
      : level.type === 'GAP_BULL'
      ? 'Bullish Gap'
      : 'Bearish Gap';
  return `${freshTag} ${typeTag} (${level.timeframe})`;
}

/**
 * Selects up to 3 opposing fresh MSNR levels as TP1, TP2, TP3.
 * Falls back cleanly to structural ATR multiples if fewer than 3 opposing fresh levels exist on chart.
 */
function resolveTakeProfits(params: {
  direction: 'bullish' | 'bearish';
  entryPrice: number;
  riskDistance: number;
  levels: MSNRLevel[];
  decimals: number;
}): {
  tp1: number;
  tp2: number;
  tp3: number;
  tp1Source: string;
  tp2Source: string;
  tp3Source: string;
} {
  const { direction, entryPrice, riskDistance, levels, decimals } = params;
  const minDist = Math.max(riskDistance * 0.6, 1e-8);

  const opposingCandidates = levels
    .filter((l) => {
      if (direction === 'bullish') {
        return l.currentRole === 'resistance' && l.price > entryPrice + minDist;
      }
      return l.currentRole === 'support' && l.price < entryPrice - minDist;
    })
    .sort((a, b) => {
      // Prioritize fresh levels first, then nearest distance
      const aFresh = a.fresh || (a.flipType !== 'NONE' && a.freshSinceFlip) ? 0 : 1;
      const bFresh = b.fresh || (b.flipType !== 'NONE' && b.freshSinceFlip) ? 0 : 1;
      if (aFresh !== bFresh) return aFresh - bFresh;
      return Math.abs(a.price - entryPrice) - Math.abs(b.price - entryPrice);
    });

  // Ensure monotonically increasing distance for TP1 < TP2 < TP3 (or > for sell)
  const picked: MSNRLevel[] = [];
  for (const cand of opposingCandidates) {
    const prev = picked[picked.length - 1];
    if (!prev || Math.abs(cand.price - prev.price) >= riskDistance * 0.45) {
      if (
        !prev ||
        (direction === 'bullish' ? cand.price > prev.price : cand.price < prev.price)
      ) {
        picked.push(cand);
      }
    }
    if (picked.length === 3) break;
  }

  const sign = direction === 'bullish' ? 1 : -1;
  const tp1 = picked[0]
    ? roundToDecimals(picked[0].price, decimals)
    : roundToDecimals(entryPrice + sign * riskDistance * 1.6, decimals);
  const tp2 = picked[1]
    ? roundToDecimals(picked[1].price, decimals)
    : roundToDecimals(
        direction === 'bullish'
          ? Math.max(tp1 + riskDistance * 0.9, entryPrice + riskDistance * 2.5)
          : Math.min(tp1 - riskDistance * 0.9, entryPrice - riskDistance * 2.5),
        decimals
      );
  const tp3 = picked[2]
    ? roundToDecimals(picked[2].price, decimals)
    : roundToDecimals(
        direction === 'bullish'
          ? Math.max(tp2 + riskDistance * 1.0, entryPrice + riskDistance * 3.5)
          : Math.min(tp2 - riskDistance * 1.0, entryPrice - riskDistance * 3.5),
        decimals
      );

  return {
    tp1,
    tp2,
    tp3,
    tp1Source: picked[0] ? formatLevelShortName(picked[0]) : 'Projected 1.6R structure',
    tp2Source: picked[1] ? formatLevelShortName(picked[1]) : 'Projected 2.5R structure',
    tp3Source: picked[2] ? formatLevelShortName(picked[2]) : 'Projected 3.5R structure',
  };
}

/**
 * Transparent 8-component Signal Quality Scoring (0-100).
 * Analytical internal classification only — never claims win probability.
 */
export function scoreMSNRSetup(params: {
  direction: 'bullish' | 'bearish';
  storyline: MSNRMultiTimeframeStoryline;
  level: MSNRLevel;
  allLevels: MSNRLevel[];
  reactionCandle: Candle | null;
  ltfConfirmed: boolean;
  entryPrice: number;
  rrRatio: number;
  atr: number;
  spread: number | null;
}): {
  total: number;
  label: MSNRQualityLabel;
  breakdown: MSNRScoreComponent[];
} {
  const {
    direction,
    storyline,
    level,
    allLevels,
    reactionCandle,
    ltfConfirmed,
    entryPrice,
    rrRatio,
    atr,
    spread,
  } = params;

  const breakdown: MSNRScoreComponent[] = [];

  // 1. Higher-timeframe storyline alignment (max 20)
  let htfScore = 4;
  let htfReason = 'Higher timeframe storyline neutral';
  if (storyline.higherTimeframeDirection === direction) {
    htfScore = storyline.conflictDetected ? 14 : 20;
    htfReason = storyline.conflictDetected
      ? `HTF aligned ${direction} with minor lower-TF conflict`
      : `HTF storyline cleanly aligned ${direction}`;
  } else if (storyline.higherTimeframeDirection !== 'neutral') {
    htfScore = 0;
    htfReason = `HTF storyline (${storyline.higherTimeframeDirection}) opposes setup`;
  }
  breakdown.push({
    key: 'htf_alignment',
    label: 'HTF Storyline Alignment',
    score: htfScore,
    maxScore: 20,
    reason: htfReason,
  });

  // 2. Level freshness (max 15)
  let freshScore = 4;
  let freshReason = `Retested ${level.retestCount} time(s)`;
  if (level.fresh) {
    freshScore = 15;
    freshReason = 'Untouched fresh MSNR level (0 prior wicks)';
  } else if (level.flipType !== 'NONE' && level.freshSinceFlip) {
    freshScore = 13;
    freshReason = `Fresh ${level.flipType} flipped level (0 post-flip retests)`;
  } else if (level.retestCount <= 1) {
    freshScore = 9;
    freshReason = 'First retest within allowed threshold';
  }
  breakdown.push({
    key: 'level_freshness',
    label: 'Level Freshness',
    score: freshScore,
    maxScore: 15,
    reason: freshReason,
  });

  // 3. Reaction quality (max 15)
  let reactionScore = 0;
  let reactionReason = 'No rejection candle detected';
  if (reactionCandle) {
    const range = Math.max(reactionCandle.high - reactionCandle.low, 1e-8);
    const wick =
      direction === 'bullish'
        ? Math.min(reactionCandle.open, reactionCandle.close) - reactionCandle.low
        : reactionCandle.high - Math.max(reactionCandle.open, reactionCandle.close);
    const wickRatio = wick / range;
    const closedInDirection =
      direction === 'bullish'
        ? reactionCandle.close > reactionCandle.open
        : reactionCandle.close < reactionCandle.open;

    if (wickRatio >= 0.35 && closedInDirection) {
      reactionScore = 15;
      reactionReason = `Strong rejection wick (${Math.round(wickRatio * 100)}%) with directional close`;
    } else if (wickRatio >= 0.25 || closedInDirection) {
      reactionScore = 11;
      reactionReason = `Valid rejection without close through level`;
    } else {
      reactionScore = 7;
      reactionReason = 'Modest reaction at level';
    }
  }
  breakdown.push({
    key: 'reaction_quality',
    label: 'Reaction Quality',
    score: reactionScore,
    maxScore: 15,
    reason: reactionReason,
  });

  // 4. Lower-timeframe confirmation (max 15)
  breakdown.push({
    key: 'ltf_confirmation',
    label: 'LTF Confirmation',
    score: ltfConfirmed ? 15 : 0,
    maxScore: 15,
    reason: ltfConfirmed
      ? 'Closed lower-timeframe reversal candle confirmed turn'
      : 'Lower-timeframe confirmation pending',
  });

  // 5. Multi-level confluence (max 10)
  const confluenceTol = Math.max(atr * 0.45, 1e-8);
  const nearbyConfluent = allLevels.filter(
    (other) =>
      other.id !== level.id &&
      other.currentRole === level.currentRole &&
      Math.abs(other.price - level.price) <= confluenceTol
  );
  const confScore =
    nearbyConfluent.length >= 2 ? 10 : nearbyConfluent.length === 1 ? 7 : 4;
  breakdown.push({
    key: 'multi_level_confluence',
    label: 'Multi-Level Confluence',
    score: confScore,
    maxScore: 10,
    reason:
      nearbyConfluent.length > 0
        ? `${nearbyConfluent.length} additional MSNR level(s) stacked near zone`
        : 'Standalone MSNR level',
  });

  // 6. Entry distance from level (max 10)
  const distAtr = atr > 0 ? Math.abs(entryPrice - level.price) / atr : 1;
  let distScore = 4;
  let distReason = `Entry is ${distAtr.toFixed(2)} ATR from level`;
  if (distAtr <= 0.6) {
    distScore = 10;
    distReason = `Tight entry (${distAtr.toFixed(2)} ATR from level)`;
  } else if (distAtr <= 1.2) {
    distScore = 7;
    distReason = `Controlled entry distance (${distAtr.toFixed(2)} ATR)`;
  }
  breakdown.push({
    key: 'entry_distance',
    label: 'Entry Distance from Level',
    score: distScore,
    maxScore: 10,
    reason: distReason,
  });

  // 7. Available Risk-to-Reward (max 10)
  let rrScore = 0;
  let rrReason = `R:R ${rrRatio.toFixed(2)}:1 below minimum`;
  if (rrRatio >= 2.5) {
    rrScore = 10;
    rrReason = `Wide structural R:R (${rrRatio.toFixed(2)}:1 to TP1)`;
  } else if (rrRatio >= 1.8) {
    rrScore = 8;
    rrReason = `Solid structural R:R (${rrRatio.toFixed(2)}:1 to TP1)`;
  } else if (rrRatio >= 1.5) {
    rrScore = 6;
    rrReason = `Meets minimum R:R (${rrRatio.toFixed(2)}:1 to TP1)`;
  }
  breakdown.push({
    key: 'available_rr',
    label: 'Available Risk-to-Reward',
    score: rrScore,
    maxScore: 10,
    reason: rrReason,
  });

  // 8. Volatility / Spread conditions (max 5)
  let volScore = 4;
  let volReason = 'Normal volatility conditions';
  if (spread !== null && atr > 0) {
    const spreadRatio = spread / atr;
    if (spreadRatio <= 0.08) {
      volScore = 5;
      volReason = `Tight spread (${(spreadRatio * 100).toFixed(1)}% of ATR)`;
    } else if (spreadRatio <= 0.18) {
      volScore = 3;
      volReason = `Moderate spread (${(spreadRatio * 100).toFixed(1)}% of ATR)`;
    } else {
      volScore = 1;
      volReason = `Elevated spread (${(spreadRatio * 100).toFixed(1)}% of ATR)`;
    }
  }
  breakdown.push({
    key: 'volatility_spread',
    label: 'Volatility / Spread',
    score: volScore,
    maxScore: 5,
    reason: volReason,
  });

  const total = Math.max(
    0,
    Math.min(100, breakdown.reduce((sum, item) => sum + item.score, 0))
  );
  return {
    total,
    label: classifyMSNRQuality(total),
    breakdown,
  };
}

/**
 * Evaluates all strict MSNR BUY / SELL / WAIT rules on closed candles only.
 * Never forces a signal when any required gate is missing or incomplete.
 */
export function evaluateMSNRSignal(params: {
  symbol: MarketSymbol;
  analysisCandles: Candle[];
  entryCandles: Candle[];
  analysisLevels: MSNRLevel[];
  allMultiTfLevels: MSNRLevel[];
  storyline: MSNRMultiTimeframeStoryline;
  settings: MSNRSettings;
  currentPrice: number;
  spread: number | null;
  nowIso?: string;
}): MSNRSignal {
  const {
    symbol,
    analysisCandles,
    entryCandles,
    analysisLevels,
    allMultiTfLevels,
    storyline,
    settings,
    currentPrice,
    spread,
    nowIso = new Date().toISOString(),
  } = params;

  const spec = getSymbolContractSpec(symbol);
  const latestAnalysisBar = analysisCandles[analysisCandles.length - 1];
  const latestEntryBar = entryCandles[entryCandles.length - 1] ?? latestAnalysisBar;
  const referenceTime = latestEntryBar?.time ?? Math.floor(Date.now() / 1000);
  const session = detectMarketSession(referenceTime);
  const atr = getLatestATR(analysisCandles, settings.atrPeriod);

  // Determine the governing storyline direction (prefer configured storyline TF, fall back to overall HTF)
  const configuredPairStory = storyline.pairs.find(
    (p) => p.htf === settings.storylineTimeframe
  );
  const storylineDir: MSNRStorylineDirection =
    configuredPairStory && configuredPairStory.direction !== 'neutral'
      ? configuredPairStory.direction
      : storyline.higherTimeframeDirection;

  const storylineSummary =
    configuredPairStory?.summary ??
    (storylineDir === 'neutral'
      ? 'No confirmed higher-timeframe MSNR storyline'
      : `HTF storyline ${storylineDir.toUpperCase()}`);

  const buildWaitSignal = (
    lifecycleStatus: MSNRSignalLifecycleStatus,
    gates: MSNRRuleGate[],
    level: MSNRLevel | null,
    reason: string,
    reactionCandleTime: number | null = null,
    partialScore?: { total: number; label: MSNRQualityLabel; breakdown: MSNRScoreComponent[] }
  ): MSNRSignal => ({
    setupId: `msnr-wait-${symbol}-${settings.analysisTimeframe}-${referenceTime}`,
    strategy: 'MSNR',
    symbol,
    action: 'WAIT',
    direction: storylineDir,
    storylineDirection: storylineDir,
    storylineSummary,
    analysisTimeframe: settings.analysisTimeframe,
    storylineTimeframe: settings.storylineTimeframe,
    entryConfirmationTimeframe: settings.entryConfirmationTimeframe,
    level,
    levelSummary: level ? formatLevelShortName(level) : 'No active fresh level',
    entryPrice: null,
    stopLoss: null,
    tp1: null,
    tp2: null,
    tp3: null,
    tp1Source: null,
    tp2Source: null,
    tp3Source: null,
    rrRatio: null,
    rrToTp2: null,
    rrToTp3: null,
    invalidationPrice: level ? roundToDecimals(level.price, spec.decimals) : null,
    invalidationReason: reason,
    atrValue: atr > 0 ? roundToDecimals(atr, spec.decimals) : null,
    qualityScore: partialScore?.total ?? 0,
    qualityLabel: partialScore?.label ?? 'Weak / No trade',
    scoreBreakdown: partialScore?.breakdown ?? [],
    lifecycleStatus,
    gates,
    reactionCandleTime,
    confirmationCandleTime: null,
    detectedAt: nowIso,
    session,
  });

  if (analysisCandles.length < 5 || !latestAnalysisBar || atr <= 0) {
    return buildWaitSignal(
      'Waiting for level',
      [
        {
          id: 'data',
          label: 'Closed Candle Data',
          passed: false,
          detail: 'Insufficient closed candles to evaluate MSNR rules',
        },
      ],
      null,
      'Waiting for sufficient closed historical candles.'
    );
  }

  // Gate 1: Higher-timeframe storyline must be bullish (for BUY) or bearish (for SELL)
  if (storylineDir === 'neutral') {
    return buildWaitSignal(
      'Waiting for level',
      [
        {
          id: 'storyline',
          label: 'HTF Storyline Aligned',
          passed: false,
          detail: 'Higher-timeframe storyline is currently NEUTRAL',
        },
      ],
      null,
      'WAIT: Higher-timeframe storyline is neutral.'
    );
  }

  const targetRole = storylineDir === 'bullish' ? 'support' : 'resistance';
  const touchTol = Math.max(atr * settings.levelTouchToleranceAtr, 1e-8);

  // Inspect recent closed candles (last 6 bars) for a fresh/valid level touch & rejection
  const scanStart = Math.max(2, analysisCandles.length - 6);
  let matchedLevel: MSNRLevel | null = null;
  let reactionBar: Candle | null = null;
  let reactionBarIndex = -1;
  let touchedButClosedThrough = false;

  // Candidate levels on analysis timeframe (plus HTF storyline level if nearby)
  const candidateLevels = analysisLevels.filter((lvl) => {
    if (lvl.currentRole !== targetRole) return false;
    if (settings.requireFreshLevel) {
      // Fresh before this recent reaction window OR freshly flipped RBS/SBR
      const touchedLongAgo =
        lvl.firstTouchIndex !== null && lvl.firstTouchIndex < scanStart;
      if (lvl.flipType === 'NONE' && touchedLongAgo) return false;
      if (lvl.flipType !== 'NONE' && lvl.retestCountSinceFlip > 1) return false;
    } else if (lvl.maxRetestsExceeded) {
      return false;
    }
    return true;
  });

  // Search newest-to-oldest within the recent reaction window for a clean touch & rejection
  for (let i = analysisCandles.length - 1; i >= scanStart; i--) {
    const bar = analysisCandles[i];
    for (let k = candidateLevels.length - 1; k >= 0; k--) {
      const lvl = candidateLevels[k];
      if (lvl.formedIndex >= i) continue;

      if (storylineDir === 'bullish') {
        const reached = bar.low <= lvl.price + touchTol && bar.high >= lvl.price - touchTol;
        if (!reached) continue;
        if (bar.close < lvl.price) {
          touchedButClosedThrough = true;
          matchedLevel = matchedLevel ?? lvl;
          continue;
        }
        // Valid bullish rejection without closing below support
        const lowerWick = Math.min(bar.open, bar.close) - bar.low;
        const barRange = Math.max(bar.high - bar.low, 1e-8);
        if (bar.close > bar.open || lowerWick / barRange >= 0.28) {
          matchedLevel = lvl;
          reactionBar = bar;
          reactionBarIndex = i;
          break;
        }
      } else {
        const reached = bar.high >= lvl.price - touchTol && bar.low <= lvl.price + touchTol;
        if (!reached) continue;
        if (bar.close > lvl.price) {
          touchedButClosedThrough = true;
          matchedLevel = matchedLevel ?? lvl;
          continue;
        }
        // Valid bearish rejection without closing above resistance
        const upperWick = bar.high - Math.max(bar.open, bar.close);
        const barRange = Math.max(bar.high - bar.low, 1e-8);
        if (bar.close < bar.open || upperWick / barRange >= 0.28) {
          matchedLevel = lvl;
          reactionBar = bar;
          reactionBarIndex = i;
          break;
        }
      }
    }
    if (matchedLevel && reactionBar) break;
  }

  const gates: MSNRRuleGate[] = [
    {
      id: 'storyline',
      label: `HTF Storyline ${storylineDir.toUpperCase()}`,
      passed: true,
      detail: storylineSummary,
    },
    {
      id: 'fresh_level',
      label:
        storylineDir === 'bullish'
          ? 'Fresh Support / V-Level / RBS Reached'
          : 'Fresh Resistance / A-Level / SBR Reached',
      passed: Boolean(matchedLevel),
      detail: matchedLevel
        ? `${formatLevelShortName(matchedLevel)} @ ${roundToDecimals(matchedLevel.price, spec.decimals)}`
        : `Price has not reached an eligible ${targetRole} level`,
    },
  ];

  if (!matchedLevel) {
    return buildWaitSignal(
      'Waiting for level',
      gates,
      null,
      `WAIT: Price is away from fresh ${targetRole} levels.`
    );
  }

  gates.push({
    id: 'reaction',
    label:
      storylineDir === 'bullish'
        ? 'Reaction Without Close Below Support'
        : 'Reaction Without Close Above Resistance',
    passed: Boolean(reactionBar),
    detail: reactionBar
      ? `Rejected ${roundToDecimals(matchedLevel.price, spec.decimals)} on closed candle`
      : touchedButClosedThrough
      ? 'Candle body closed through the level (setup invalidated)'
      : 'Level touched; awaiting clean closed-candle rejection',
  });

  if (!reactionBar) {
    return buildWaitSignal(
      touchedButClosedThrough ? 'Setup invalidated' : 'Level touched',
      gates,
      matchedLevel,
      touchedButClosedThrough
        ? 'Setup invalidated: candle body closed through level.'
        : 'Level touched; waiting for closed reaction candle.'
    );
  }

  // Verify no subsequent closed analysis candle invalidated the level after reactionBar
  for (let m = reactionBarIndex + 1; m < analysisCandles.length; m++) {
    const c = analysisCandles[m];
    if (
      (storylineDir === 'bullish' && c.close < matchedLevel.price) ||
      (storylineDir === 'bearish' && c.close > matchedLevel.price)
    ) {
      gates.push({
        id: 'not_invalidated',
        label: 'Level Intact After Reaction',
        passed: false,
        detail: `Closed candle broke through ${roundToDecimals(matchedLevel.price, spec.decimals)}`,
      });
      return buildWaitSignal(
        'Setup invalidated',
        gates,
        matchedLevel,
        'Setup invalidated by subsequent candle-body close through the level.',
        reactionBar.time
      );
    }
  }

  // Gate 4: Lower-timeframe confirmation candle strictly AFTER reaction candle start
  const confirmCandles = entryCandles.length >= 2 ? entryCandles : analysisCandles;
  const postConfirmBars = confirmCandles.filter((c) => c.time >= reactionBar!.time);

  let confirmBar: Candle | null = null;
  for (let j = 1; j < postConfirmBars.length; j++) {
    const prev = postConfirmBars[j - 1];
    const curr = postConfirmBars[j];
    if (storylineDir === 'bullish') {
      const vTurn = prev.close < prev.open && curr.close > curr.open && curr.close >= prev.open;
      const breakUp = curr.close > curr.open && curr.close > prev.high;
      if (vTurn || breakUp) {
        confirmBar = curr;
        break;
      }
    } else {
      const aTurn = prev.close > prev.open && curr.close < curr.open && curr.close <= prev.open;
      const breakDown = curr.close < curr.open && curr.close < prev.low;
      if (aTurn || breakDown) {
        confirmBar = curr;
        break;
      }
    }
  }

  gates.push({
    id: 'ltf_confirm',
    label: `${settings.entryConfirmationTimeframe} Turn Confirmed`,
    passed: Boolean(confirmBar),
    detail: confirmBar
      ? `Closed ${settings.entryConfirmationTimeframe} confirmation candle @ ${roundToDecimals(confirmBar.close, spec.decimals)}`
      : `Awaiting ${settings.entryConfirmationTimeframe} reversal confirmation after reaction`,
  });

  if (!confirmBar) {
    const partialScore = scoreMSNRSetup({
      direction: storylineDir,
      storyline,
      level: matchedLevel,
      allLevels: allMultiTfLevels,
      reactionCandle: reactionBar,
      ltfConfirmed: false,
      entryPrice: currentPrice,
      rrRatio: 0,
      atr,
      spread,
    });
    return buildWaitSignal(
      'Confirmation pending',
      gates,
      matchedLevel,
      `Reaction detected at ${roundToDecimals(matchedLevel.price, spec.decimals)}; awaiting ${settings.entryConfirmationTimeframe} confirmation.`,
      reactionBar.time,
      partialScore
    );
  }

  // Gate 5 & 6: Entry, Stop Loss (reaction extreme ± configurable ATR buffer), TP1/TP2/TP3, Min R:R
  const entryPrice = roundToDecimals(confirmBar.close, spec.decimals);
  const atrBuffer = atr * settings.atrSafetyBuffer;
  const rawStopLoss =
    storylineDir === 'bullish'
      ? Math.min(reactionBar.low, matchedLevel.price) - atrBuffer
      : Math.max(reactionBar.high, matchedLevel.price) + atrBuffer;
  const stopLoss = roundToDecimals(rawStopLoss, spec.decimals);
  const riskDistance =
    storylineDir === 'bullish' ? entryPrice - stopLoss : stopLoss - entryPrice;

  const validSL = Number.isFinite(riskDistance) && riskDistance > atr * 0.1;
  gates.push({
    id: 'valid_sl',
    label: 'Valid Stop Loss & ATR Buffer',
    passed: validSL,
    detail: validSL
      ? `SL ${stopLoss} (reaction extreme ± ${settings.atrSafetyBuffer}× ATR)`
      : 'Stop loss distance invalid relative to entry price',
  });

  if (!validSL) {
    return buildWaitSignal(
      'Setup invalidated',
      gates,
      matchedLevel,
      'Invalid stop loss placement relative to confirmed entry candle.',
      reactionBar.time
    );
  }

  const tpTargets = resolveTakeProfits({
    direction: storylineDir,
    entryPrice,
    riskDistance,
    levels: allMultiTfLevels.length > 0 ? allMultiTfLevels : analysisLevels,
    decimals: spec.decimals,
  });

  const rr1 = Number(
    (Math.abs(tpTargets.tp1 - entryPrice) / riskDistance).toFixed(2)
  );
  const rr2 = Number(
    (Math.abs(tpTargets.tp2 - entryPrice) / riskDistance).toFixed(2)
  );
  const rr3 = Number(
    (Math.abs(tpTargets.tp3 - entryPrice) / riskDistance).toFixed(2)
  );

  const passesMinRR = rr1 >= settings.minRR;
  gates.push({
    id: 'min_rr',
    label: `Minimum Risk-to-Reward (≥ 1:${settings.minRR})`,
    passed: passesMinRR,
    detail: passesMinRR
      ? `TP1 R:R is 1:${rr1.toFixed(2)} (TP2 1:${rr2.toFixed(2)}, TP3 1:${rr3.toFixed(2)})`
      : `TP1 R:R 1:${rr1.toFixed(2)} is below minimum 1:${settings.minRR}`,
  });

  const score = scoreMSNRSetup({
    direction: storylineDir,
    storyline,
    level: matchedLevel,
    allLevels: allMultiTfLevels,
    reactionCandle: reactionBar,
    ltfConfirmed: true,
    entryPrice,
    rrRatio: rr1,
    atr,
    spread,
  });

  const passesMinScore = score.total >= settings.minSetupScore;
  gates.push({
    id: 'min_score',
    label: `Setup Quality Score (≥ ${settings.minSetupScore}/100)`,
    passed: passesMinScore,
    detail: `${score.total}/100 (${score.label})`,
  });

  if (!passesMinRR || !passesMinScore) {
    return buildWaitSignal(
      'Setup invalidated',
      gates,
      matchedLevel,
      !passesMinRR
        ? `Skipped: R:R 1:${rr1.toFixed(2)} is below minimum 1:${settings.minRR}.`
        : `Skipped: Quality score ${score.total}/100 is below threshold ${settings.minSetupScore}/100.`,
      reactionBar.time,
      score
    );
  }

  // Determine post-confirmation lifecycle status using closed candles after confirmBar
  const action = storylineDir === 'bullish' ? 'BUY' : 'SELL';
  let lifecycleStatus: MSNRSignalLifecycleStatus =
    action === 'BUY' ? 'BUY confirmed' : 'SELL confirmed';

  const barsAfterConfirm = confirmCandles.filter((c) => c.time > confirmBar!.time);
  for (const bar of barsAfterConfirm) {
    if (action === 'BUY') {
      if (bar.low <= stopLoss) {
        lifecycleStatus = 'SL reached';
        break;
      }
      if (bar.high >= tpTargets.tp1) {
        lifecycleStatus = 'TP reached';
        break;
      }
      lifecycleStatus = 'Trade active';
    } else {
      if (bar.high >= stopLoss) {
        lifecycleStatus = 'SL reached';
        break;
      }
      if (bar.low <= tpTargets.tp1) {
        lifecycleStatus = 'TP reached';
        break;
      }
      lifecycleStatus = 'Trade active';
    }
  }

  // Deterministic unique setup ID: same symbol + TFs + direction + level + confirmation timestamp -> never duplicates!
  const setupId = `msnr-${symbol}-${settings.analysisTimeframe}-${settings.entryConfirmationTimeframe}-${action}-${matchedLevel.id}-${confirmBar.time}`.replace(
    /[^a-zA-Z0-9_-]/g,
    '_'
  );

  return {
    setupId,
    strategy: 'MSNR',
    symbol,
    action,
    direction: storylineDir,
    storylineDirection: storylineDir,
    storylineSummary,
    analysisTimeframe: settings.analysisTimeframe,
    storylineTimeframe: settings.storylineTimeframe,
    entryConfirmationTimeframe: settings.entryConfirmationTimeframe,
    level: matchedLevel,
    levelSummary: formatLevelShortName(matchedLevel),
    entryPrice,
    stopLoss,
    tp1: tpTargets.tp1,
    tp2: tpTargets.tp2,
    tp3: tpTargets.tp3,
    tp1Source: tpTargets.tp1Source,
    tp2Source: tpTargets.tp2Source,
    tp3Source: tpTargets.tp3Source,
    rrRatio: rr1,
    rrToTp2: rr2,
    rrToTp3: rr3,
    invalidationPrice: stopLoss,
    invalidationReason:
      action === 'BUY'
        ? `Invalidated on close below support (${roundToDecimals(matchedLevel.price, spec.decimals)}) or SL (${stopLoss})`
        : `Invalidated on close above resistance (${roundToDecimals(matchedLevel.price, spec.decimals)}) or SL (${stopLoss})`,
    atrValue: roundToDecimals(atr, spec.decimals),
    qualityScore: score.total,
    qualityLabel: score.label,
    scoreBreakdown: score.breakdown,
    lifecycleStatus,
    gates,
    reactionCandleTime: reactionBar.time,
    confirmationCandleTime: confirmBar.time,
    detectedAt: nowIso,
    session,
  };
}
