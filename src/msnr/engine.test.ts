import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../ict/types';
import {
  detectAandVLevels,
  detectGapLevels,
  detectMSNRLevels,
  trackLevelLifecycle,
} from './levels';
import { evaluateTimeframeStoryline } from './storyline';
import { evaluateMSNRSignal } from './signals';
import { runMSNRAnalysis } from './engine';
import { runMSNRBacktest } from './backtest';
import { buildHistoricalRecordFromSignal, upsertMSNRSignalRecord } from './sanitize';
import { DEFAULT_MSNR_SETTINGS } from './types';

function makeBar(
  time: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume = 1000
): Candle {
  return { time, open, high, low, close, volume };
}

test('MSNR A-Level detects bullish candle followed by bearish candle at bullish close', () => {
  const candles: Candle[] = [
    makeBar(1000, 100, 102, 99, 101),
    makeBar(2000, 101, 106, 100.5, 105), // bullish
    makeBar(3000, 105, 105.5, 101.5, 102), // bearish -> A-Level @ 105
  ];

  const levels = detectAandVLevels(candles, '1H');
  const aLevel = levels.find((l) => l.type === 'A_LEVEL');
  assert.ok(aLevel, 'Expected A-Level to be detected');
  assert.equal(aLevel.price, 105);
  assert.equal(aLevel.originalRole, 'resistance');
  assert.equal(aLevel.currentRole, 'resistance');
  assert.equal(aLevel.fresh, true);
});

test('MSNR V-Level detects bearish candle followed by bullish candle at bearish close', () => {
  const candles: Candle[] = [
    makeBar(1000, 110, 111, 108, 109),
    makeBar(2000, 109, 109.5, 104, 105), // bearish
    makeBar(3000, 105, 109, 104.5, 108.5), // bullish -> V-Level @ 105
  ];

  const levels = detectAandVLevels(candles, '1H');
  const vLevel = levels.find((l) => l.type === 'V_LEVEL');
  assert.ok(vLevel, 'Expected V-Level to be detected');
  assert.equal(vLevel.price, 105);
  assert.equal(vLevel.originalRole, 'support');
  assert.equal(vLevel.currentRole, 'support');
  assert.equal(vLevel.fresh, true);
});

test('MSNR Gap Level detects consecutive strong candles with configurable strength threshold', () => {
  const candles: Candle[] = [
    makeBar(1000, 100, 101, 99.5, 100.5),
    makeBar(2000, 100.5, 101.2, 100, 100.8),
    makeBar(3000, 100.8, 101.3, 100.3, 100.6),
    makeBar(4000, 100.6, 105.0, 100.5, 104.8), // strong bull #1 (body 4.2)
    makeBar(5000, 105.0, 109.5, 104.9, 109.2), // strong bull #2 (body 4.2)
  ];

  const strictLevels = detectGapLevels(candles, '1H', 1.3);
  assert.equal(strictLevels.length, 1);
  assert.equal(strictLevels[0].type, 'GAP_BULL');
  assert.equal(strictLevels[0].price, 104.9); // midpoint of close 104.8 & open 105.0

  // Very high threshold filters out the gap
  const ultraStrict = detectGapLevels(candles, '1H', 3.9);
  assert.equal(ultraStrict.length, 0);
});

test('Fresh -> Unfresh lifecycle & RBS / SBR flips preserve original history without repainting', () => {
  const candles: Candle[] = [
    makeBar(1000, 100, 105.5, 99.8, 105), // bull
    makeBar(2000, 105, 105.4, 101, 102), // bear -> A-Level resistance @ 105 (index 1)
    makeBar(3000, 102, 103, 100, 101), // away from 105 (still fresh)
    makeBar(4000, 101, 105.2, 100.8, 103), // wick touches 105 -> unfresh, retestCount=1
    makeBar(5000, 103, 108, 102.5, 107), // confirmed body close above 105 -> RBS flip!
    makeBar(6000, 107, 109, 106.5, 108), // above RBS -> freshSinceFlip = true
    makeBar(7000, 108, 108.5, 104.8, 107.2), // retest of RBS @ 105 -> retestCountSinceFlip = 1
  ];

  // Snapshot at bar index 2 (before touch) must be strictly FRESH
  const earlyLevels = detectMSNRLevels({
    candles: candles.slice(0, 3),
    timeframe: '1H',
    gapStrengthThreshold: 1.5,
    maxRetestsAllowed: 1,
  });
  const earlyA = earlyLevels.find((l) => l.type === 'A_LEVEL' && l.price === 105);
  assert.ok(earlyA);
  assert.equal(earlyA.fresh, true);
  assert.equal(earlyA.flipType, 'NONE');

  // Snapshot at bar index 3 (after wick touch) must be UNFRESH
  const midLevels = trackLevelLifecycle(
    detectAandVLevels(candles.slice(0, 4), '1H'),
    candles.slice(0, 4),
    1
  );
  const midA = midLevels.find((l) => l.type === 'A_LEVEL' && l.price === 105);
  assert.ok(midA);
  assert.equal(midA.fresh, false);
  assert.equal(midA.retestCount, 1);
  assert.equal(midA.flipType, 'NONE');

  // Full series: flipped to RBS, originalRole preserved as resistance, currentRole=support, history has FORMED -> TOUCHED -> BROKEN_TO_RBS -> TOUCHED
  const fullLevels = trackLevelLifecycle(detectAandVLevels(candles, '1H'), candles, 1);
  const flipped = fullLevels.find((l) => l.type === 'A_LEVEL' && l.price === 105);
  assert.ok(flipped);
  assert.equal(flipped.originalRole, 'resistance');
  assert.equal(flipped.currentRole, 'support');
  assert.equal(flipped.flipType, 'RBS');
  assert.equal(flipped.retestCountSinceFlip, 1);
  assert.deepEqual(
    flipped.history.map((h) => h.event),
    ['FORMED', 'TOUCHED', 'BROKEN_TO_RBS', 'TOUCHED']
  );
});

test('Multi-timeframe storyline detects HTF fresh support rejection + LTF confirmation and stays neutral without reaction', () => {
  // Build HTF (4H) series: V-Level support at 2600, price pulls away then dips to 2600 and rejects cleanly
  const htfCandles: Candle[] = [
    makeBar(1700000000, 2630, 2632, 2610, 2615),
    makeBar(1700014400, 2615, 2616, 2598, 2600), // bear
    makeBar(1700028800, 2600, 2624, 2599, 2622), // bull -> V-Level support @ 2600
    makeBar(1700043200, 2622, 2638, 2618, 2635), // away
    makeBar(1700057600, 2635, 2636, 2614, 2618), // pullback
    makeBar(1700072000, 2618, 2624, 2599.5, 2619), // reaches 2600 & rejects without closing below!
  ];

  // LTF (30m) candles AFTER 1700072000 confirming bullish V-turn
  const ltfConfirmedCandles: Candle[] = [
    makeBar(1700072000, 2618, 2619, 2599.5, 2603), // bearish into level
    makeBar(1700073800, 2603, 2614, 2602, 2612), // bearish->bullish close > 2603
    makeBar(1700075600, 2612, 2625, 2611, 2623), // bullish continuation above prior high
  ];

  const confirmedStory = evaluateTimeframeStoryline({
    pair: { id: '4H-30m', htf: '4H', ltf: '30m', enabled: true },
    htfCandles,
    ltfCandles: ltfConfirmedCandles,
    settings: DEFAULT_MSNR_SETTINGS,
  });

  assert.equal(confirmedStory.direction, 'bullish');
  assert.equal(confirmedStory.levelReached, true);
  assert.equal(confirmedStory.rejectionDetected, true);
  assert.equal(confirmedStory.ltfConfirmed, true);
  assert.equal(confirmedStory.status, 'confirmed_direction');

  // If LTF candles are still bearish (no LTF confirmation yet), ltfConfirmed must be false
  const ltfUnconfirmed: Candle[] = [
    makeBar(1700072000, 2618, 2619, 2605, 2608),
    makeBar(1700073800, 2608, 2609, 2602, 2604),
    makeBar(1700075600, 2604, 2605, 2601, 2602),
  ];
  const pendingStory = evaluateTimeframeStoryline({
    pair: { id: '4H-30m', htf: '4H', ltf: '30m', enabled: true },
    htfCandles,
    ltfCandles: ltfUnconfirmed,
    settings: DEFAULT_MSNR_SETTINGS,
  });
  assert.equal(pendingStory.ltfConfirmed, false);
  assert.equal(pendingStory.status, 'potential_change');
});

test('Strict MSNR signal gating outputs WAIT on simple touch without LTF confirmation, and BUY only when all 7 gates pass', () => {
  // 4H HTF bullish storyline
  const htfCandles: Candle[] = [
    makeBar(1700000000, 2630, 2632, 2610, 2615),
    makeBar(1700014400, 2615, 2616, 2598, 2600),
    makeBar(1700028800, 2600, 2626, 2599, 2624),
    makeBar(1700043200, 2624, 2640, 2620, 2638),
    makeBar(1700057600, 2638, 2640, 2616, 2620),
    makeBar(1700072000, 2620, 2628, 2599.5, 2624),
  ];

  // 1H analysis candles: fresh V-Level @ 2605, fresh A-Level resistance @ 2650 (plenty of room for >= 1.5R)
  const analysisCandles: Candle[] = [
    makeBar(1700040000, 2642, 2652, 2641, 2650), // bull -> A-Level @ 2650
    makeBar(1700043600, 2650, 2651, 2634, 2636), // bear
    makeBar(1700047200, 2636, 2637, 2618, 2620), // bear
    makeBar(1700050800, 2620, 2621, 2603, 2605), // bear -> V-Level support @ 2605
    makeBar(1700054400, 2605, 2626, 2604.5, 2624), // bull (away from 2605)
    makeBar(1700058000, 2624, 2642, 2623, 2640), // bull
    makeBar(1700061600, 2640, 2641, 2624, 2626), // bear -> A-Level @ 2640
    makeBar(1700065200, 2626, 2627, 2612, 2614), // bear pullback
    makeBar(1700068800, 2614, 2617, 2604.4, 2612), // fresh touch & wick rejection @ 2605 without closing below!
  ];

  // Case 1: Entry TF (15m) has NO bullish confirmation yet -> MUST BE WAIT
  const unconfirmed15m: Candle[] = [
    makeBar(1700068800, 2614, 2615, 2607, 2609),
    makeBar(1700069700, 2609, 2610, 2605, 2606),
    makeBar(1700070600, 2606, 2607, 2604.8, 2605.5),
  ];

  const waitResult = runMSNRAnalysis({
    symbol: 'XAUUSD',
    chartTimeframe: '1H',
    candlesByTf: {
      '4H': htfCandles,
      '30m': [
        makeBar(1700072000, 2615, 2616, 2602, 2605),
        makeBar(1700073800, 2605, 2620, 2604, 2618),
      ],
      '1H': analysisCandles,
      '15m': unconfirmed15m,
    },
    settings: {
      ...DEFAULT_MSNR_SETTINGS,
      minSetupScore: 60,
      minRR: 1.5,
    },
  });

  assert.equal(waitResult.signal.action, 'WAIT');
  assert.equal(waitResult.signal.lifecycleStatus, 'Confirmation pending');

  // Case 2: Entry TF (15m) confirms bullish V-turn with clean room to A-Level @ 2640 -> MUST BE BUY
  const confirmed15m: Candle[] = [
    makeBar(1700068800, 2612, 2613, 2604.5, 2607), // bearish
    makeBar(1700069700, 2607, 2615, 2606.5, 2614), // bullish engulfing V-turn!
  ];

  const buyResult = runMSNRAnalysis({
    symbol: 'XAUUSD',
    chartTimeframe: '1H',
    candlesByTf: {
      '4H': htfCandles,
      '30m': [
        makeBar(1700072000, 2615, 2616, 2602, 2605),
        makeBar(1700073800, 2605, 2620, 2604, 2618),
      ],
      '1H': analysisCandles,
      '15m': confirmed15m,
    },
    settings: {
      ...DEFAULT_MSNR_SETTINGS,
      minSetupScore: 60,
      minRR: 1.5,
    },
  });

  assert.equal(buyResult.signal.action, 'BUY', `Expected BUY, got ${buyResult.signal.action}: ${buyResult.signal.invalidationReason}`);
  assert.ok(buyResult.signal.entryPrice !== null);
  assert.ok(buyResult.signal.stopLoss !== null);
  assert.ok(buyResult.signal.stopLoss < buyResult.signal.entryPrice);
  assert.ok(buyResult.signal.tp1 !== null && buyResult.signal.tp1 > buyResult.signal.entryPrice);
  assert.ok(buyResult.signal.tp2 !== null && buyResult.signal.tp2 > buyResult.signal.tp1);
  assert.ok(buyResult.signal.tp3 !== null && buyResult.signal.tp3 > buyResult.signal.tp2);
  assert.ok((buyResult.signal.rrRatio ?? 0) >= 1.5);
  assert.equal(buyResult.signal.scoreBreakdown.length, 8);
  assert.ok(buyResult.signal.qualityScore >= 60 && buyResult.signal.qualityScore <= 100);

  // Case 3: Tight minimum R:R (3.5) rejects setup -> MUST BE WAIT
  const strictRRResult = runMSNRAnalysis({
    symbol: 'XAUUSD',
    chartTimeframe: '1H',
    candlesByTf: {
      '4H': htfCandles,
      '30m': [
        makeBar(1700072000, 2615, 2616, 2602, 2605),
        makeBar(1700073800, 2605, 2620, 2604, 2618),
      ],
      '1H': analysisCandles,
      '15m': confirmed15m,
    },
    settings: {
      ...DEFAULT_MSNR_SETTINGS,
      minSetupScore: 60,
      minRR: 3.5,
    },
  });
  assert.equal(strictRRResult.signal.action, 'WAIT');

  // Deduplication check: running twice produces identical setupId and never duplicates historical log
  const rec1 = buildHistoricalRecordFromSignal(buyResult.signal);
  const rec2 = buildHistoricalRecordFromSignal(buyResult.signal);
  assert.ok(rec1 && rec2);
  assert.equal(rec1.setupId, rec2.setupId);
  const list1 = upsertMSNRSignalRecord([], rec1);
  const list2 = upsertMSNRSignalRecord(list1, rec2);
  assert.equal(list2.length, 1);
});

test('MSNR historical backtest runs walk-forward without throwing and labels results as historical_backtest', () => {
  // Generate deterministic multi-TF waves for backtester verification
  const buildWave = (count: number, tfSec: number, startSec: number): Candle[] => {
    const out: Candle[] = [];
    let p = 2600;
    for (let i = 0; i < count; i++) {
      const wave = Math.sin(i * 0.42) * 8 + Math.cos(i * 0.17) * 5;
      const open = p;
      const close = Number((p + wave * 0.55).toFixed(2));
      const high = Number((Math.max(open, close) + 3.2).toFixed(2));
      const low = Number((Math.min(open, close) - 3.2).toFixed(2));
      out.push(makeBar(startSec + i * tfSec, open, high, low, close));
      p = close;
    }
    return out;
  };

  const baseStart = 1700000000;
  const report = runMSNRBacktest({
    candlesByTf: {
      '4H': buildWave(45, 14400, baseStart - 20 * 14400),
      '1H': buildWave(85, 3600, baseStart - 20 * 3600),
      '30m': buildWave(90, 1800, baseStart - 20 * 1800),
      '15m': buildWave(100, 900, baseStart),
    },
    settings: {
      ...DEFAULT_MSNR_SETTINGS,
      minSetupScore: 55,
      minRR: 1.5,
    },
    config: {
      symbol: 'XAUUSD',
      analysisTimeframe: '1H',
      storylineTimeframe: '4H',
      entryConfirmationTimeframe: '15m',
      startingBalance: 10000,
      riskPercent: 1,
      spreadPoints: 2,
      commissionPerTradePct: 0.05,
      slippagePoints: 0.5,
      targetTp: 'tp1',
      cooldownBars: 4,
    },
  });

  assert.equal(report.source, 'historical_backtest');
  assert.ok(report.totalSetupsEvaluated > 0);
  assert.ok(report.disclaimer.includes('zero look-ahead'));
  assert.ok(report.finalBalance >= 0);
  assert.equal(report.wins + report.losses, report.trades.length);
});

test('evaluateMSNRSignal gracefully handles missing candles without crashing', () => {
  const sig = evaluateMSNRSignal({
    symbol: 'EURUSD',
    analysisCandles: [],
    entryCandles: [],
    analysisLevels: [],
    allMultiTfLevels: [],
    storyline: {
      pairs: [],
      higherTimeframeDirection: 'neutral',
      dailyStoryline: null,
      h4Storyline: null,
      h1Confirmation: null,
      conflictDetected: false,
      conflictSummary: null,
      potentialDirectionChange: false,
    },
    settings: DEFAULT_MSNR_SETTINGS,
    currentPrice: 1.08,
    spread: null,
  });

  assert.equal(sig.action, 'WAIT');
  assert.equal(sig.lifecycleStatus, 'Waiting for level');
});
