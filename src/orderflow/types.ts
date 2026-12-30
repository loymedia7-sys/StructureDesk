import type { MarketSymbol, Timeframe, TrendBias } from '../ict/types';

/**
 * Explicit data provenance classification so StructureDesk never presents
 * estimated or proxy order flow as centralized spot exchange data.
 */
export type OrderFlowDataQuality =
  | 'real_exchange' // Direct centralized exchange trade / L2 depth feed (e.g. Binance BTCUSDT)
  | 'proxy_exchange' // Centralized tokenized-gold exchange proxy aligned to XAUUSD (OKX XAUT-USDT / Binance PAXGUSDT)
  | 'estimated_ohlcv' // Deterministic math derived from OHLCV candles when volume > 0 (never random)
  | 'unavailable'; // Required trade-level or order book feed not provided by active data source

export type OrderFlowDataSourcePreference =
  | 'auto' // Binance for BTCUSDT, OKX XAUT-USDT proxy (+ Binance PAXG fallback) for XAUUSD, strict for OTC FX
  | 'okx_xaut' // OKX XAUT-USDT proxy for XAUUSD
  | 'binance_paxg' // Binance PAXGUSDT proxy for XAUUSD
  | 'strict_otc'; // Strict OTC mode: never use tokenized-gold proxy for XAUUSD (marks L2/Footprint unavailable)

export type FootprintDisplayMode = 'bid_ask' | 'volume' | 'delta';

export type VolumeProfileMode = 'visible' | 'session' | 'fixed';

export type CVDDisplayMode = 'line' | 'histogram';

export type CVDSessionReset = 'none' | 'daily_utc' | 'london' | 'new_york';

export interface OrderFlowViews {
  candlestick: boolean;
  footprint: boolean;
  candleBubbles: boolean;
  limitOrders: boolean;
  volumeProfile: boolean;
  cvd: boolean;
  dom: boolean;
  liquidityHeatmap: boolean;
  signals: boolean;
  confluence: boolean;
}

export interface OrderFlowSettings {
  views: OrderFlowViews;
  footprintMode: FootprintDisplayMode;
  imbalancePercent: number; // e.g. 300 means >= 300% (3x) diagonal ratio
  minImbalanceVolume: number; // minimum volume filter to avoid tiny-lot noise
  stackedImbalanceCount: number; // consecutive rows to flag stacked imbalance (default 3)
  bubbleMinSize: number; // minimum lot/volume size to show a candle lot circle
  bubbleScale: number; // circle size multiplier (0.5 - 2.0)
  limitWallLevels: number; // top N resting Buy Limit / Sell Limit book walls drawn on chart
  volumeProfileMode: VolumeProfileMode;
  valueAreaPercent: number; // default 70
  volumeProfileBins: number; // number of horizontal rows (default 32)
  fixedRangeBars: number; // trailing bar count when in fixed range mode (default 60)
  showDevelopingPoc: boolean;
  cvdDisplayMode: CVDDisplayMode;
  cvdSessionReset: CVDSessionReset;
  largeLiquidityMultiplier: number; // e.g. 2.5x average book size
  dataSource: OrderFlowDataSourcePreference;
  allowOhlcvEstimates: boolean; // transparent opt-in for OHLCV-estimated Volume Profile / CVD / Bubbles when trade feed absent
  colors: {
    bid: string;
    ask: string;
    positiveDelta: string;
    negativeDelta: string;
    poc: string;
    valueArea: string;
    buyImbalance: string;
    sellImbalance: string;
  };
}

export interface TradeTick {
  id: string;
  time: number; // Unix timestamp in seconds
  timeMs: number; // Unix timestamp in milliseconds
  price: number;
  qty: number;
  side: 'buy' | 'sell'; // Aggressor side: 'buy' lifted Ask, 'sell' hit Bid
}

export interface OrderBookLevel {
  price: number;
  size: number;
  cumulative: number;
  isLargeWall: boolean;
}

export interface OrderBookSnapshot {
  symbol: MarketSymbol;
  timestamp: number; // epoch ms
  quality: OrderFlowDataQuality;
  provider: string;
  note?: string;
  bestBid: number | null;
  bestAsk: number | null;
  spread: number | null;
  midPrice: number | null;
  totalBidLiquidity: number;
  totalAskLiquidity: number;
  imbalanceRatio: number; // > 1 bid-heavy, < 1 ask-heavy
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
}

export interface HeatmapBucketSnapshot {
  timestamp: number; // epoch ms
  timeSec: number; // aligned bucket time
  bids: Array<{ price: number; size: number }>;
  asks: Array<{ price: number; size: number }>;
  maxSize: number;
}

export interface FootprintPriceRow {
  price: number;
  bidVolume: number; // Aggressive sells hitting bid
  askVolume: number; // Aggressive buys lifting ask
  totalVolume: number;
  delta: number; // askVolume - bidVolume
  buyImbalance: boolean; // Ask(P) vs Bid(P - step) >= threshold
  sellImbalance: boolean; // Bid(P) vs Ask(P + step) >= threshold
  isPoc: boolean;
}

export interface FootprintCandle {
  time: number; // Candle open time in Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  totalVolume: number;
  buyVolume: number;
  sellVolume: number;
  delta: number;
  pocPrice: number;
  rows: FootprintPriceRow[];
  buyImbalanceCount: number;
  sellImbalanceCount: number;
  hasStackedBuyImbalance: boolean;
  hasStackedSellImbalance: boolean;
  hasAbsorption: boolean;
  absorptionSide?: 'bullish' | 'bearish';
  hasExhaustion: boolean;
  exhaustionSide?: 'bullish' | 'bearish';
  quality: OrderFlowDataQuality;
}

export interface FootprintResult {
  quality: OrderFlowDataQuality;
  provider: string;
  unavailableReason?: string;
  priceStep: number;
  candles: FootprintCandle[];
  coveredTradeCount: number;
}

export interface CVDPoint {
  time: number;
  buyVolume: number;
  sellVolume: number;
  delta: number;
  cvd: number;
  sessionReset: boolean;
}

export interface CVDDivergence {
  id: string;
  time: number;
  price: number;
  cvd: number;
  direction: 'bullish' | 'bearish';
  summary: string;
}

export interface CVDResult {
  quality: OrderFlowDataQuality;
  provider: string;
  unavailableReason?: string;
  points: CVDPoint[];
  divergences: CVDDivergence[];
  latestDelta: number;
  latestCvd: number;
  sessionTotalBuy: number;
  sessionTotalSell: number;
}

export interface VolumeProfileRow {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  totalVolume: number;
  buyVolume: number;
  sellVolume: number;
  delta: number;
  inValueArea: boolean;
  isPoc: boolean;
  nodeType: 'hvn' | 'lvn' | 'normal';
}

export interface VolumeProfileResult {
  quality: OrderFlowDataQuality;
  provider: string;
  unavailableReason?: string;
  mode: VolumeProfileMode;
  rows: VolumeProfileRow[];
  totalVolume: number;
  pocPrice: number | null;
  vahPrice: number | null;
  valPrice: number | null;
  developingPoc: Array<{ time: number; price: number }>;
  hvnPrices: number[];
  lvnPrices: number[];
}

export type OrderFlowSignalType =
  | 'buy_imbalance'
  | 'sell_imbalance'
  | 'stacked_imbalance'
  | 'absorption'
  | 'exhaustion'
  | 'delta_divergence'
  | 'hvn'
  | 'lvn';

export interface OrderFlowSignal {
  id: string;
  type: OrderFlowSignalType;
  direction: TrendBias;
  time: number;
  price: number;
  label: string;
  detail: string;
  quality: OrderFlowDataQuality;
}

export interface OrderFlowMSNRConfluenceItem {
  id: string;
  category: 'structure' | 'msnr' | 'orderflow' | 'liquidity';
  status: 'aligned' | 'conflicting' | 'neutral' | 'unavailable';
  title: string;
  detail: string;
}

export interface OrderFlowMSNRConfluence {
  overallBias: TrendBias;
  confluenceScore: number; // 0-100
  dataQualitySummary: OrderFlowDataQuality;
  summary: string;
  items: OrderFlowMSNRConfluenceItem[];
}

export interface OrderFlowApiResponse {
  symbol: MarketSymbol;
  timeframe: Timeframe;
  fetchedAt: number;
  dataSourceRequested: OrderFlowDataSourcePreference;
  dom: OrderBookSnapshot;
  tradesQuality: OrderFlowDataQuality;
  tradesProvider: string;
  tradesUnavailableReason?: string;
  trades: TradeTick[];
  klineBuyVolQuality: OrderFlowDataQuality;
  klineBuyVolProvider: string;
  klineBuyVolumes: Array<{
    time: number;
    totalVolume: number;
    buyVolume: number;
  }>;
  spotOffsetApplied: number;
  bbo?: {
    bid: number;
    ask: number;
    spread: number;
    provider: string;
  } | null;
}

export interface CandleLotBubble {
  id: string;
  time: number; // Candle open time in Unix seconds
  price: number; // VWAP / dominant execution price inside candle
  side: 'buy' | 'sell'; // Dominant aggressive order flow side
  buyLots: number;
  sellLots: number;
  totalLots: number;
  deltaLots: number;
  intensity: number; // 0..1 normalized size vs visible max
  quality: OrderFlowDataQuality;
}

export interface CandleLotBubblesResult {
  quality: OrderFlowDataQuality;
  provider: string;
  unavailableReason?: string;
  bubbles: CandleLotBubble[];
  maxLots: number;
}
