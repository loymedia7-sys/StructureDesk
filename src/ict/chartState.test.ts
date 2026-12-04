import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCandleUpdate,
  computeCanvasDimensions,
  getDatasetIdentityKey,
  shiftVisibleLogicalRange,
} from './chartState';
import type { Candle } from './types';

function makeCandles(startSec: number, count: number, stepSec = 300): Candle[] {
  return Array.from({ length: count }, (_, i) => ({
    time: startSec + i * stepSec,
    open: 2600 + i,
    high: 2602 + i,
    low: 2599 + i,
    close: 2601 + i,
    volume: 100,
  }));
}

test('classifyCandleUpdate resets on initial mount or symbol/timeframe switch', () => {
  const c1 = makeCandles(1700000000, 10, 300);
  const k1 = getDatasetIdentityKey('XAUUSD', '5m', c1);
  const k2 = getDatasetIdentityKey('EURUSD', '5m', c1);

  assert.equal(
    classifyCandleUpdate({ prevKey: null, nextKey: k1, prevCandles: [], nextCandles: c1 }).mode,
    'reset'
  );
  assert.equal(
    classifyCandleUpdate({ prevKey: k1, nextKey: k2, prevCandles: c1, nextCandles: c1 }).mode,
    'reset'
  );
});

test('classifyCandleUpdate preserves viewport on live append and sliding-window shift', () => {
  const c1 = makeCandles(1700000000, 160, 300);
  const k1 = getDatasetIdentityKey('XAUUSD', '5m', c1);

  // Exact same candles -> noop
  assert.equal(
    classifyCandleUpdate({ prevKey: k1, nextKey: k1, prevCandles: c1, nextCandles: [...c1] }).mode,
    'noop'
  );

  // Append 1 new closed bar
  const appended = [...c1, ...makeCandles(1700000000 + 160 * 300, 1, 300)];
  const appendRes = classifyCandleUpdate({
    prevKey: k1,
    nextKey: k1,
    prevCandles: c1,
    nextCandles: appended,
  });
  assert.equal(appendRes.mode, 'append');
  assert.equal(appendRes.candlesToUpdate.length, 2);

  // Sliding 160-bar window shifted forward by 1 bar
  const shifted = appended.slice(-160);
  const shiftRes = classifyCandleUpdate({
    prevKey: k1,
    nextKey: k1,
    prevCandles: c1,
    nextCandles: shifted,
  });
  assert.equal(shiftRes.mode, 'shifted-window');
  assert.equal(shiftRes.shiftCount, 1);
});

test('classifyCandleUpdate resets when replay scenario swaps completely different candles', () => {
  const c1 = makeCandles(1700000000, 160, 300);
  const c2 = makeCandles(1705000000, 160, 300);
  const k1 = getDatasetIdentityKey('XAUUSD', '5m', c1);

  const res = classifyCandleUpdate({
    prevKey: k1,
    nextKey: k1,
    prevCandles: c1,
    nextCandles: c2,
  });
  assert.equal(res.mode, 'reset');
});

test('shiftVisibleLogicalRange anchors user scroll when window shifts', () => {
  assert.deepEqual(shiftVisibleLogicalRange({ from: 40, to: 120 }, 1), { from: 39, to: 119 });
  assert.equal(shiftVisibleLogicalRange(null, 1), null);
});

test('computeCanvasDimensions scales accurately with devicePixelRatio for fullscreen', () => {
  assert.deepEqual(computeCanvasDimensions(1920.8, 1024.4, 2), {
    width: 1920,
    height: 1024,
    backingWidth: 3840,
    backingHeight: 2048,
  });
});
