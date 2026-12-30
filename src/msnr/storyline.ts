import type { Candle, Timeframe } from '../ict/types';
import { computeATRSeries, detectMSNRLevels } from './levels';
import type {
  MSNRLevel,
  MSNRMultiTfCandles,
  MSNRMultiTimeframeStoryline,
  MSNRSettings,
  MSNRStorylineDirection,
  MSNRStorylineStatus,
  MSNRTimeframePair,
  MSNRTimeframeStoryline,
} from './types';

function checkReactionOnHTF(params: {
  htfCandles: Candle[];
  levels: MSNRLevel[];
  atr: number;
  toleranceAtr: number;
  requireFresh: boolean;
  maxRetestsAllowed: number;
}): {
  direction: MSNRStorylineDirection;
  level: MSNRLevel | null;
  reactionBar: Candle | null;
  reactionBarIndex: number;
  opposingReactionDetected: boolean;
} {
  const { htfCandles, levels, atr, toleranceAtr, requireFresh, maxRetestsAllowed } = params;
  if (htfCandles.length < 3 || levels.length === 0) {
    return {
      direction: 'neutral',
      level: null,
      reactionBar: null,
      reactionBarIndex: -1,
      opposingReactionDetected: false,
    };
  }

  const tol = Math.max(atr * toleranceAtr, 1e-8);
  const lookbackStart = Math.max(1, htfCandles.length - 14);

  // Scan chronologically so the most recent valid HTF level reaction dictates storyline,
  // maintaining storyline direction until an opposing valid reaction occurs.
  let activeDirection: MSNRStorylineDirection = 'neutral';
  let activeLevel: MSNRLevel | null = null;
  let activeReactionBar: Candle | null = null;
  let activeReactionIdx = -1;
  let opposingReactionDetected = false;

  for (let i = lookbackStart; i < htfCandles.length; i++) {
    const bar = htfCandles[i];

    // Candidate HTF levels formed strictly BEFORE bar i (zero look-ahead)
    const priorLevels = levels.filter((lvl) => {
      if (lvl.formedIndex >= i) return false;
      // Check freshness at the moment bar i arrived (firstTouchIndex is null or >= i, or within allowed retests)
      const touchedBefore =
        lvl.flipIndex !== null && lvl.flipIndex < i
          ? lvl.retestCountSinceFlip > (requireFresh ? 1 : maxRetestsAllowed)
          : lvl.firstTouchIndex !== null && lvl.firstTouchIndex < i;
      if (requireFresh && touchedBefore) return false;
      if (!requireFresh && lvl.maxRetestsExceeded) return false;
      return true;
    });

    for (const lvl of priorLevels) {
      // Determine effective role of this level AT bar i (no future flip knowledge)
      const roleAtBar =
        lvl.flipIndex !== null && lvl.flipIndex < i ? lvl.currentRole : lvl.originalRole;

      // Support reaction: price reaches support (low <= level + tol), does NOT close below level
      if (roleAtBar === 'support') {
        const reached = bar.low <= lvl.price + tol && bar.high >= lvl.price - tol;
        const rejectedWithoutCloseThrough = bar.close >= lvl.price;
        const lowerWick = Math.min(bar.open, bar.close) - bar.low;
        const barRange = Math.max(bar.high - bar.low, 1e-8);
        const bullishReaction =
          bar.close > bar.open || lowerWick / barRange >= 0.3;

        if (reached && rejectedWithoutCloseThrough && bullishReaction) {
          if (activeDirection === 'bearish') {
            opposingReactionDetected = true;
          }
          activeDirection = 'bullish';
          activeLevel = lvl;
          activeReactionBar = bar;
          activeReactionIdx = i;
        }
      }

      // Resistance reaction: price reaches resistance (high >= level - tol), does NOT close above level
      if (roleAtBar === 'resistance') {
        const reached = bar.high >= lvl.price - tol && bar.low <= lvl.price + tol;
        const rejectedWithoutCloseThrough = bar.close <= lvl.price;
        const upperWick = bar.high - Math.max(bar.open, bar.close);
        const barRange = Math.max(bar.high - bar.low, 1e-8);
        const bearishReaction =
          bar.close < bar.open || upperWick / barRange >= 0.3;

        if (reached && rejectedWithoutCloseThrough && bearishReaction) {
          if (activeDirection === 'bullish') {
            opposingReactionDetected = true;
          }
          activeDirection = 'bearish';
          activeLevel = lvl;
          activeReactionBar = bar;
          activeReactionIdx = i;
        }
      }
    }
  }

  return {
    direction: activeDirection,
    level: activeLevel,
    reactionBar: activeReactionBar,
    reactionBarIndex: activeReactionIdx,
    opposingReactionDetected,
  };
}

/**
 * Checks whether the lower timeframe confirms a turn in `expectedDirection`
 * strictly AFTER the HTF reaction timestamp (using MSNR V-Level / A-Level or body break).
 */
function checkLTFConfirmation(params: {
  ltfCandles: Candle[];
  direction: MSNRStorylineDirection;
  afterTime: number;
}): { confirmed: boolean; confirmTime: number | null; reason: string } {
  const { ltfCandles, direction, afterTime } = params;
  if (direction === 'neutral' || ltfCandles.length < 3) {
    return { confirmed: false, confirmTime: null, reason: 'No directional HTF reaction to confirm' };
  }

  // Only inspect closed LTF candles at or after HTF reaction start
  const postCandles = ltfCandles.filter((c) => c.time >= afterTime);
  if (postCandles.length < 2) {
    return { confirmed: false, confirmTime: null, reason: 'Awaiting closed LTF confirmation candles' };
  }

  for (let i = 1; i < postCandles.length; i++) {
    const prev = postCandles[i - 1];
    const curr = postCandles[i];

    if (direction === 'bullish') {
      // MSNR bullish LTF confirmation: V-Level turn (bearish -> bullish close above bearish open/body)
      // or strong bullish engulfing/displacement closing above previous high
      const vTurn = prev.close < prev.open && curr.close > curr.open && curr.close >= prev.open;
      const structureBreakUp = curr.close > curr.open && curr.close > prev.high;
      if (vTurn || structureBreakUp) {
        return {
          confirmed: true,
          confirmTime: curr.time,
          reason: vTurn
            ? 'LTF bullish V-Level reversal confirmed'
            : 'LTF bullish close above prior high confirmed',
        };
      }
    } else if (direction === 'bearish') {
      // MSNR bearish LTF confirmation: A-Level turn (bullish -> bearish close below bullish open/body)
      // or strong bearish close below previous low
      const aTurn = prev.close > prev.open && curr.close < curr.open && curr.close <= prev.open;
      const structureBreakDown = curr.close < curr.open && curr.close < prev.low;
      if (aTurn || structureBreakDown) {
        return {
          confirmed: true,
          confirmTime: curr.time,
          reason: aTurn
            ? 'LTF bearish A-Level reversal confirmed'
            : 'LTF bearish close below prior low confirmed',
        };
      }
    }
  }

  return {
    confirmed: false,
    confirmTime: null,
    reason: `LTF has not yet confirmed ${direction} turn after HTF reaction`,
  };
}

/**
 * Evaluates a single HTF -> LTF MSNR storyline pair strictly according to MSNR rules:
 * 1. Identify an HTF fresh level (A/V/Gap/RBS/SBR)
 * 2. Wait for price to reach that level
 * 3. Detect a rejection without a confirmed close through the level
 * 4. Confirm the turn on the lower timeframe
 * 5. Maintain storyline direction until an opposing valid reaction occurs
 */
export function evaluateTimeframeStoryline(params: {
  pair: MSNRTimeframePair;
  htfCandles?: Candle[];
  ltfCandles?: Candle[];
  htfLevels?: MSNRLevel[];
  settings: MSNRSettings;
}): MSNRTimeframeStoryline {
  const { pair, htfCandles, ltfCandles, settings } = params;

  if (!htfCandles || htfCandles.length < 4) {
    return {
      pairId: pair.id,
      htf: pair.htf,
      ltf: pair.ltf,
      direction: 'neutral',
      status: 'neutral',
      htfLevel: null,
      levelReached: false,
      rejectionDetected: false,
      ltfConfirmed: false,
      lastReactionTime: null,
      lastConfirmationTime: null,
      summary: `Waiting for sufficient closed ${pair.htf} candles`,
      dataStatus: !htfCandles || htfCandles.length === 0 ? 'missing' : 'insufficient_data',
    };
  }

  const levels =
    params.htfLevels ??
    detectMSNRLevels({
      candles: htfCandles,
      timeframe: pair.htf,
      gapStrengthThreshold: settings.gapStrengthThreshold,
      maxRetestsAllowed: settings.maxRetestsAllowed,
      atrPeriod: settings.atrPeriod,
    });

  const atrSeries = computeATRSeries(htfCandles, settings.atrPeriod);
  const latestAtr = atrSeries[atrSeries.length - 1] ?? 0;

  const reaction = checkReactionOnHTF({
    htfCandles,
    levels,
    atr: latestAtr,
    toleranceAtr: settings.levelTouchToleranceAtr,
    requireFresh: settings.requireFreshLevel,
    maxRetestsAllowed: settings.maxRetestsAllowed,
  });

  if (reaction.direction === 'neutral' || !reaction.level || !reaction.reactionBar) {
    return {
      pairId: pair.id,
      htf: pair.htf,
      ltf: pair.ltf,
      direction: 'neutral',
      status: 'neutral',
      htfLevel: null,
      levelReached: false,
      rejectionDetected: false,
      ltfConfirmed: false,
      lastReactionTime: null,
      lastConfirmationTime: null,
      summary: `No recent ${pair.htf} fresh MSNR level reaction`,
      dataStatus: 'ok',
    };
  }

  const ltfCheck =
    ltfCandles && ltfCandles.length >= 3
      ? checkLTFConfirmation({
          ltfCandles,
          direction: reaction.direction,
          afterTime: reaction.reactionBar.time,
        })
      : {
          confirmed: false,
          confirmTime: null,
          reason: `Missing ${pair.ltf} confirmation candles`,
        };

  let status: MSNRStorylineStatus = 'neutral';
  if (ltfCheck.confirmed) {
    status = reaction.opposingReactionDetected ? 'potential_change' : 'confirmed_direction';
  } else {
    status = 'potential_change';
  }

  const levelTag =
    reaction.level.flipType !== 'NONE'
      ? reaction.level.flipType
      : reaction.level.type.replace('_LEVEL', '-Level').replace('_', ' ');

  const summary = ltfCheck.confirmed
    ? `${reaction.direction.toUpperCase()} from ${pair.htf} ${levelTag} (${reaction.level.price}) · ${pair.ltf} confirmed`
    : `${pair.htf} ${levelTag} rejection (${reaction.level.price}) · awaiting ${pair.ltf} confirmation`;

  return {
    pairId: pair.id,
    htf: pair.htf,
    ltf: pair.ltf,
    direction: reaction.direction,
    status,
    htfLevel: reaction.level,
    levelReached: true,
    rejectionDetected: true,
    ltfConfirmed: ltfCheck.confirmed,
    lastReactionTime: reaction.reactionBar.time,
    lastConfirmationTime: ltfCheck.confirmTime,
    summary,
    dataStatus: !ltfCandles || ltfCandles.length < 3 ? 'insufficient_data' : 'ok',
  };
}

/**
 * Evaluates all configured multi-timeframe pairs simultaneously and synthesizes:
 * - Higher-timeframe dominant direction
 * - Daily storyline (1D -> 1H)
 * - H4 storyline (4H -> 30m)
 * - H1 confirmation (1H -> 15m)
 * - Conflict detection between higher and intermediate timeframes
 */
export function evaluateMultiTimeframeStorylines(params: {
  candlesByTf: MSNRMultiTfCandles;
  levelsByTf: Partial<Record<Timeframe, MSNRLevel[]>>;
  settings: MSNRSettings;
}): MSNRMultiTimeframeStoryline {
  const { candlesByTf, levelsByTf, settings } = params;
  const activePairs = settings.timeframePairs.filter((p) => p.enabled);

  const pairs = activePairs.map((pair) =>
    evaluateTimeframeStoryline({
      pair,
      htfCandles: candlesByTf[pair.htf],
      ltfCandles: candlesByTf[pair.ltf],
      htfLevels: levelsByTf[pair.htf],
      settings,
    })
  );

  const dailyStoryline =
    pairs.find((p) => p.htf === '1D') ?? null;
  const h4Storyline =
    pairs.find((p) => p.htf === '4H') ?? null;
  const h1Confirmation =
    pairs.find((p) => p.htf === '1H') ?? null;

  // Higher-timeframe priority: 1M -> 1W -> 1D -> 4H -> storylineTimeframe
  const htfPriority: Timeframe[] = ['1D', '4H', '1W', '1M', settings.storylineTimeframe];
  let higherTimeframeDirection: MSNRStorylineDirection = 'neutral';
  for (const tf of htfPriority) {
    const match = pairs.find((p) => p.htf === tf && p.direction !== 'neutral' && p.ltfConfirmed);
    if (match) {
      higherTimeframeDirection = match.direction;
      break;
    }
  }
  if (higherTimeframeDirection === 'neutral') {
    for (const tf of htfPriority) {
      const match = pairs.find((p) => p.htf === tf && p.direction !== 'neutral');
      if (match) {
        higherTimeframeDirection = match.direction;
        break;
      }
    }
  }

  // Detect conflicting timeframe directions among directional pairs
  const bullishPairs = pairs.filter((p) => p.direction === 'bullish');
  const bearishPairs = pairs.filter((p) => p.direction === 'bearish');
  const conflictDetected = bullishPairs.length > 0 && bearishPairs.length > 0;

  let conflictSummary: string | null = null;
  if (conflictDetected) {
    const bullLabels = bullishPairs.map((p) => `${p.htf}->${p.ltf}`).join(', ');
    const bearLabels = bearishPairs.map((p) => `${p.htf}->${p.ltf}`).join(', ');
    conflictSummary = `Bullish (${bullLabels}) conflicts with Bearish (${bearLabels})`;
    // Mark conflicting pairs when opposing the dominant HTF direction
    for (const p of pairs) {
      if (
        higherTimeframeDirection !== 'neutral' &&
        p.direction !== 'neutral' &&
        p.direction !== higherTimeframeDirection
      ) {
        p.status = 'conflicting';
      }
    }
  }

  const potentialDirectionChange = pairs.some((p) => p.status === 'potential_change');

  return {
    pairs,
    higherTimeframeDirection,
    dailyStoryline,
    h4Storyline,
    h1Confirmation,
    conflictDetected,
    conflictSummary,
    potentialDirectionChange,
  };
}
