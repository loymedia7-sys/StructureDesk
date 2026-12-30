import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../ict/types';
import { createNewDrawing } from './tools';
import {
  buildInitialPositionAnchors,
  computeExtendedSegment,
  computePositionMetrics,
  computeRotatedRectCorners,
  createHistoryState,
  distancePointToSegment,
  duplicateDrawing,
  projectTimeToXWithExtrapolation,
  pushHistory,
  redoHistory,
  snapToCandleOHLC,
  translateDrawing,
  undoHistory,
  unprojectXToTimeWithExtrapolation,
  updateDrawingAnchor,
} from './geometry';

const SAMPLE_CANDLES: Candle[] = [
  { time: 1700000000, open: 2630, high: 2635, low: 2628, close: 2634, volume: 100 },
  { time: 1700000300, open: 2634, high: 2640, low: 2632, close: 2638, volume: 120 },
  { time: 1700000600, open: 2638, high: 2642, low: 2636, close: 2639, volume: 110 },
];

test('snapToCandleOHLC snaps pointer to nearest candle OHLC extreme within tolerance', () => {
  const snapped = snapToCandleOHLC(
    { time: 1700000310, price: 2639.7 },
    SAMPLE_CANDLES,
    300,
    2.5
  );
  assert.equal(snapped.time, 1700000300);
  assert.equal(snapped.price, 2640); // Snapped to candle high
});

test('projectTimeToXWithExtrapolation and unprojectXToTimeWithExtrapolation handle offscreen future timestamps', () => {
  const map = new Map<number, number>([
    [1700000000, 100],
    [1700000300, 130],
    [1700000600, 160],
  ]);
  const timeToX = (t: number) => map.get(t) ?? null;
  const xToTime = (x: number) => {
    for (const [k, v] of map.entries()) {
      if (v === x) return k;
    }
    return null;
  };

  // 2 bars into the future (1700001200) should extrapolate to x = 220
  const futureX = projectTimeToXWithExtrapolation(1700001200, SAMPLE_CANDLES, 300, timeToX);
  assert.equal(futureX, 220);

  const backTime = unprojectXToTimeWithExtrapolation(220, SAMPLE_CANDLES, 300, xToTime, timeToX);
  assert.equal(backTime, 1700001200);
});

test('sub-bar interpolation and weekend-gap extrapolation stay pixel-smooth without jumping', () => {
  // Friday bars (300s apart) followed by a 48h weekend gap, then Monday bars (300s apart)
  const fridayClose = 1700000600;
  const mondayOpen = fridayClose + 48 * 3600;
  const gapCandles: Candle[] = [
    { time: 1700000000, open: 2630, high: 2635, low: 2628, close: 2634, volume: 100 },
    { time: 1700000300, open: 2634, high: 2640, low: 2632, close: 2638, volume: 120 },
    { time: fridayClose, open: 2638, high: 2642, low: 2636, close: 2639, volume: 110 },
    { time: mondayOpen, open: 2640, high: 2645, low: 2638, close: 2644, volume: 130 },
    { time: mondayOpen + 300, open: 2644, high: 2648, low: 2641, close: 2647, volume: 115 },
  ];
  // Uniform 20px per bar spacing on screen (even across the weekend gap, just like Lightweight Charts)
  const map = new Map<number, number>([
    [1700000000, 100],
    [1700000300, 120],
    [fridayClose, 140],
    [mondayOpen, 160],
    [mondayOpen + 300, 180],
  ]);
  const timeToX = (t: number) => map.get(t) ?? null;
  const xToTime = (x: number) => {
    for (const [k, v] of map.entries()) {
      if (v === x) return k;
    }
    return null;
  };

  // Sub-bar drag to x = 110 (halfway between bar 0 and bar 1) must unproject & project back to x = 110
  const midTime = unprojectXToTimeWithExtrapolation(110, gapCandles, 300, xToTime, timeToX);
  assert.equal(midTime, 1700000150);
  const midX = projectTimeToXWithExtrapolation(midTime!, gapCandles, 300, timeToX);
  assert.equal(midX, 110);

  // Dragging across the weekend gap (x = 150, halfway between Friday close x=140 and Monday open x=160)
  const gapTime = unprojectXToTimeWithExtrapolation(150, gapCandles, 300, xToTime, timeToX);
  assert.ok(gapTime !== null && gapTime > fridayClose && gapTime < mondayOpen);
  const gapX = projectTimeToXWithExtrapolation(gapTime!, gapCandles, 300, timeToX);
  assert.ok(gapX !== null && Math.abs(gapX - 150) < 0.01);

  // Dragging 1 bar into future whitespace (x = 200) must use local 20px/bar spacing (NOT corrupted by 48h gap!)
  const futureTime = unprojectXToTimeWithExtrapolation(200, gapCandles, 300, xToTime, timeToX);
  assert.equal(futureTime, mondayOpen + 600);
  const futureX = projectTimeToXWithExtrapolation(futureTime!, gapCandles, 300, timeToX);
  assert.equal(futureX, 200);
});

test('computePositionMetrics calculates accurate Long and Short R:R and P&L', () => {
  const longAnchors = buildInitialPositionAnchors({
    direction: 'long',
    start: { time: 1700000000, price: 2630 },
    dragEnd: { time: 1700003000, price: 2650 },
    intervalSec: 300,
    fallbackRangePrice: 10,
  });
  const longDrawing = createNewDrawing({
    uid: 'u1',
    symbol: 'XAUUSD',
    timeframe: '5m',
    type: 'long_position',
    anchors: longAnchors,
    accountBalance: 10000,
    riskPercent: 1,
  });
  const longMetrics = computePositionMetrics(longDrawing);
  assert.equal(longMetrics.valid, true);
  assert.equal(longMetrics.entryPrice, 2630);
  assert.equal(longMetrics.takeProfit, 2650);
  assert.equal(longMetrics.stopLoss, 2620);
  assert.equal(longMetrics.rrRatio, 2);
  assert.equal(longMetrics.potentialLoss, 100);
  assert.equal(longMetrics.potentialProfit, 200);

  const shortAnchors = buildInitialPositionAnchors({
    direction: 'short',
    start: { time: 1700000000, price: 2650 },
    dragEnd: { time: 1700003000, price: 2620 },
    intervalSec: 300,
    fallbackRangePrice: 10,
  });
  const shortDrawing = createNewDrawing({
    uid: 'u1',
    symbol: 'XAUUSD',
    timeframe: '5m',
    type: 'short_position',
    anchors: shortAnchors,
    accountBalance: 10000,
    riskPercent: 2,
  });
  const shortMetrics = computePositionMetrics(shortDrawing);
  assert.equal(shortMetrics.valid, true);
  assert.equal(shortMetrics.rrRatio, 2);
  assert.equal(shortMetrics.potentialLoss, 200);
  assert.equal(shortMetrics.potentialProfit, 400);
});

test('translateDrawing, updateDrawingAnchor, and duplicateDrawing preserve coordinates and sync position edges', () => {
  const d = createNewDrawing({
    uid: 'u1',
    symbol: 'XAUUSD',
    timeframe: '5m',
    type: 'long_position',
    anchors: [
      { time: 1700000000, price: 2630 },
      { time: 1700003000, price: 2650 },
      { time: 1700003000, price: 2620 },
    ],
  });

  const moved = translateDrawing(d, 300, 5);
  assert.equal(moved.anchors[0].time, 1700000300);
  assert.equal(moved.anchors[0].price, 2635);

  const editedTp = updateDrawingAnchor(moved, 1, { time: 1700004500, price: 2665 });
  assert.equal(editedTp.anchors[1].price, 2665);
  assert.equal(editedTp.anchors[2].time, 1700004500); // SL right edge stays synced with TP right edge

  const copy = duplicateDrawing(editedTp, 600, 2);
  assert.notEqual(copy.id, editedTp.id);
  assert.equal(copy.locked, false);
  assert.equal(copy.anchors[0].price, 2637);
});

test('undoHistory and redoHistory cleanly step through drawing edits', () => {
  const d1 = createNewDrawing({
    uid: 'u1',
    symbol: 'XAUUSD',
    timeframe: '5m',
    type: 'trend_line',
    anchors: [
      { time: 1700000000, price: 2630 },
      { time: 1700000600, price: 2640 },
    ],
  });
  const d2 = createNewDrawing({
    uid: 'u1',
    symbol: 'XAUUSD',
    timeframe: '5m',
    type: 'horizontal_line',
    anchors: [{ time: 1700000300, price: 2635 }],
  });

  let history = createHistoryState([]);
  history = pushHistory(history, [d1]);
  history = pushHistory(history, [d1, d2]);
  assert.equal(history.present.length, 2);

  history = undoHistory(history);
  assert.equal(history.present.length, 1);
  assert.equal(history.present[0].id, d1.id);

  history = undoHistory(history);
  assert.equal(history.present.length, 0);

  history = redoHistory(history);
  assert.equal(history.present.length, 1);
});

test('computeExtendedSegment, computeRotatedRectCorners, and distancePointToSegment work accurately', () => {
  const [s, e] = computeExtendedSegment({ x: 100, y: 100 }, { x: 200, y: 100 }, 800, 500, true, true);
  assert.ok(s.x < 0);
  assert.ok(e.x > 800);
  assert.equal(s.y, 100);
  assert.equal(e.y, 100);

  const corners = computeRotatedRectCorners({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 40 });
  assert.deepEqual(corners[2], { x: 100, y: 40 });
  assert.deepEqual(corners[3], { x: 0, y: 40 });

  assert.equal(distancePointToSegment({ x: 50, y: 10 }, { x: 0, y: 0 }, { x: 100, y: 0 }), 10);
});
