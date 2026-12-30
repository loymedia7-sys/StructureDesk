import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../ict/types';
import { DEFAULT_ORDER_FLOW_SETTINGS } from './storage';
import {
  buildFootprintCandles,
  computeCVDSeries,
  computeVolumeProfile,
  detectOrderFlowSignals,
} from './engine';
import type { TradeTick } from './types';

test('buildFootprintCandles strictly returns unavailable when no real aggressor trades exist', () => {
  const candles: Candle[] = [
    { time: 1700000000, open: 2650, high: 2655, low: 2648, close: 2653, volume: 120 },
  ];
  const res = buildFootprintCandles({
    candles,
    trades: [],
    tradesQuality: 'unavailable',
    tradesProvider: 'Yahoo OHLCV',
    intervalSec: 300,
    decimals: 2,
    settings: DEFAULT_ORDER_FLOW_SETTINGS,
  });
  assert.equal(res.quality, 'unavailable');
  assert.equal(res.candles.length, 0);
  assert.ok(res.unavailableReason && res.unavailableReason.length > 0);
});

test('buildFootprintCandles computes Bid x Ask, Delta, POC, diagonal and stacked imbalances accurately', () => {
  const baseTime = 1700000000;
  const candles: Candle[] = [
    { time: baseTime, open: 2650, high: 2654, low: 2650, close: 2653.5, volume: 100 },
  ];
  // Construct real trades with 3 consecutive stacked diagonal buy imbalances
  const trades: TradeTick[] = [
    { id: '1', time: baseTime + 10, timeMs: (baseTime + 10) * 1000, price: 2650.0, qty: 2, side: 'sell' },
    { id: '2', time: baseTime + 20, timeMs: (baseTime + 20) * 1000, price: 2650.5, qty: 12, side: 'buy' },
    { id: '3', time: baseTime + 30, timeMs: (baseTime + 30) * 1000, price: 2650.5, qty: 1, side: 'sell' },
    { id: '4', time: baseTime + 40, timeMs: (baseTime + 40) * 1000, price: 2651.0, qty: 15, side: 'buy' },
    { id: '5', time: baseTime + 50, timeMs: (baseTime + 50) * 1000, price: 2651.0, qty: 1, side: 'sell' },
    { id: '6', time: baseTime + 60, timeMs: (baseTime + 60) * 1000, price: 2651.5, qty: 20, side: 'buy' },
    { id: '7', time: baseTime + 70, timeMs: (baseTime + 70) * 1000, price: 2651.5, qty: 2, side: 'sell' },
  ];

  const fp = buildFootprintCandles({
    candles,
    trades,
    tradesQuality: 'real_exchange',
    tradesProvider: 'Binance Spot',
    intervalSec: 300,
    decimals: 2,
    settings: {
      ...DEFAULT_ORDER_FLOW_SETTINGS,
      imbalancePercent: 300,
      minImbalanceVolume: 1,
      stackedImbalanceCount: 3,
    },
  });

  assert.equal(fp.quality, 'real_exchange');
  assert.equal(fp.candles.length, 1);
  const c = fp.candles[0];
  assert.equal(c.buyVolume, 47);
  assert.equal(c.sellVolume, 6);
  assert.equal(c.delta, 41);
  assert.equal(c.totalVolume, 53);
  assert.equal(c.pocPrice, 2651.5);
  assert.equal(c.hasStackedBuyImbalance, true);
  assert.ok(c.buyImbalanceCount >= 3);
});

test('computeCVDSeries uses real exchange taker buy volume, handles UTC session resets, and refuses zero-volume feeds', () => {
  // Zero-volume FX feed must return unavailable (never fake delta)
  const zeroVolCandles: Candle[] = [
    { time: 1700000000, open: 1.1, high: 1.102, low: 1.099, close: 1.101, volume: 0 },
    { time: 1700000300, open: 1.101, high: 1.103, low: 1.1, close: 1.102, volume: 0 },
  ];
  const zeroRes = computeCVDSeries({
    candles: zeroVolCandles,
    klineBuyVolumes: [],
    klineBuyVolQuality: 'unavailable',
    klineBuyVolProvider: 'Yahoo FX',
    trades: [],
    tradesQuality: 'unavailable',
    tradesProvider: 'Yahoo FX',
    intervalSec: 300,
    settings: DEFAULT_ORDER_FLOW_SETTINGS,
  });
  assert.equal(zeroRes.quality, 'unavailable');
  assert.equal(zeroRes.points.length, 0);

  // Real Binance kline taker buy volume across a UTC day boundary
  const day1 = Date.UTC(2026, 0, 1, 23, 55) / 1000;
  const day2 = Date.UTC(2026, 0, 2, 0, 0) / 1000;
  const realCandles: Candle[] = [
    { time: day1 - 300, open: 90000, high: 90100, low: 89900, close: 90050, volume: 100, buyVolume: 70 },
    { time: day1, open: 90050, high: 90200, low: 90000, close: 90150, volume: 100, buyVolume: 80 },
    { time: day2, open: 90150, high: 90250, low: 90100, close: 90120, volume: 50, buyVolume: 20 },
  ];
  const realRes = computeCVDSeries({
    candles: realCandles,
    klineBuyVolumes: realCandles.map((c) => ({
      time: c.time,
      totalVolume: c.volume,
      buyVolume: c.buyVolume!,
    })),
    klineBuyVolQuality: 'real_exchange',
    klineBuyVolProvider: 'Binance Spot',
    trades: [],
    tradesQuality: 'unavailable',
    tradesProvider: 'Binance Spot',
    intervalSec: 300,
    settings: { ...DEFAULT_ORDER_FLOW_SETTINGS, cvdSessionReset: 'daily_utc' },
  });
  assert.equal(realRes.quality, 'real_exchange');
  assert.equal(realRes.points.length, 3);
  // Day 1: (70-30)=40, then + (80-20)=60 => 100
  assert.equal(realRes.points[0].cvd, 40);
  assert.equal(realRes.points[1].cvd, 100);
  // Day 2 resets session CVD: (20-30) = -10
  assert.equal(realRes.points[2].sessionReset, true);
  assert.equal(realRes.points[2].cvd, -10);
});

test('computeVolumeProfile computes POC, VAH, VAL, Developing POC, and labels OHLCV estimates honestly', () => {
  const candles: Candle[] = Array.from({ length: 24 }, (_, idx) => {
    const center = idx < 16 ? 2650 : 2654;
    return {
      time: 1700000000 + idx * 300,
      open: center - 0.5,
      high: center + 1.5,
      low: center - 1.5,
      close: center + 0.5,
      volume: idx < 16 ? 200 : 60,
    };
  });

  const vp = computeVolumeProfile({
    candles,
    trades: [],
    tradesQuality: 'unavailable',
    tradesProvider: 'OKX OHLCV',
    decimals: 2,
    settings: {
      ...DEFAULT_ORDER_FLOW_SETTINGS,
      volumeProfileMode: 'visible',
      volumeProfileBins: 20,
      valueAreaPercent: 70,
      allowOhlcvEstimates: true,
    },
  });

  assert.equal(vp.quality, 'estimated_ohlcv');
  assert.ok(vp.pocPrice !== null);
  assert.ok(vp.vahPrice !== null && vp.valPrice !== null);
  assert.ok(vp.valPrice <= vp.pocPrice && vp.pocPrice <= vp.vahPrice);
  assert.ok(vp.developingPoc.length > 0);
  assert.ok(vp.pocPrice >= 2648.5 && vp.pocPrice <= 2651.5);

  const signals = detectOrderFlowSignals({
    footprint: {
      quality: 'unavailable',
      provider: 'None',
      priceStep: 0.5,
      candles: [],
      coveredTradeCount: 0,
    },
    cvd: {
      quality: 'unavailable',
      provider: 'None',
      points: [],
      divergences: [],
      latestDelta: 0,
      latestCvd: 0,
      sessionTotalBuy: 0,
      sessionTotalSell: 0,
    },
    volumeProfile: vp,
    decimals: 2,
  });
  assert.ok(signals.some((s) => s.type === 'hvn'));
});

test('computeCandleLotBubbles computes real trade circles, kline buy/sell bubbles, and refuses unavailable zero-volume feeds', async () => {
  const { computeCandleLotBubbles } = await import('./engine');
  const candles: Candle[] = [
    { time: 1700000100, open: 2650, high: 2654, low: 2649, close: 2653, volume: 40 },
    { time: 1700000400, open: 2653, high: 2655, low: 2650, close: 2651, volume: 50 },
    { time: 1700000700, open: 2651, high: 2656, low: 2650, close: 2655, volume: 25 },
  ];
  const trades: TradeTick[] = [
    { id: '1', time: candles[2].time + 10, timeMs: (candles[2].time + 10) * 1000, price: 2652.0, qty: 12, side: 'buy' },
    { id: '2', time: candles[2].time + 20, timeMs: (candles[2].time + 20) * 1000, price: 2654.0, qty: 8, side: 'buy' },
    { id: '3', time: candles[2].time + 30, timeMs: (candles[2].time + 30) * 1000, price: 2651.0, qty: 5, side: 'sell' },
  ];

  const realRes = computeCandleLotBubbles({
    candles,
    trades,
    tradesQuality: 'real_exchange',
    tradesProvider: 'Binance Spot',
    klineBuyVolumes: [
      { time: candles[0].time, totalVolume: 40, buyVolume: 30 },
      { time: candles[1].time, totalVolume: 50, buyVolume: 15 },
    ],
    klineBuyVolQuality: 'real_exchange',
    klineBuyVolProvider: 'Binance Spot',
    intervalSec: 300,
    decimals: 2,
    settings: { ...DEFAULT_ORDER_FLOW_SETTINGS, allowOhlcvEstimates: false },
  });

  assert.equal(realRes.quality, 'real_exchange');
  assert.equal(realRes.bubbles.length, 3);
  assert.equal(realRes.bubbles[0].side, 'buy');
  assert.equal(realRes.bubbles[1].side, 'sell');
  assert.equal(realRes.bubbles[2].side, 'buy');
  assert.equal(realRes.bubbles[2].totalLots, 25);
  assert.equal(realRes.bubbles[2].price, 2652.8); // VWAP of buy trades: (12*2652 + 8*2654)/20

  const zeroVolCandles = candles.map((c) => ({ ...c, volume: 0 }));
  const unavailRes = computeCandleLotBubbles({
    candles: zeroVolCandles,
    trades: [],
    tradesQuality: 'unavailable',
    tradesProvider: 'Yahoo FX',
    klineBuyVolumes: [],
    klineBuyVolQuality: 'unavailable',
    klineBuyVolProvider: 'Yahoo FX',
    intervalSec: 300,
    decimals: 2,
    settings: { ...DEFAULT_ORDER_FLOW_SETTINGS, allowOhlcvEstimates: true },
  });
  assert.equal(unavailRes.quality, 'unavailable');
  assert.equal(unavailRes.bubbles.length, 0);
});
