import type { Candle, MarketSymbol, Timeframe } from '../ict/types';

export type MSNRLevelType = 'A_LEVEL' | 'V_LEVEL' | 'GAP_BULL' | 'GAP_BEAR';

export type MSNRRole = 'support' | 'resistance';

export type MSNRFlipType = 'NONE' | 'RBS' | 'SBR';

export interface MSNRLevelHistoryEntry {
  event: 'FORMED' | 'TOUCHED' | 'BROKEN_TO_RBS' | 'BROKEN_TO_SBR';
  barIndex: number;
  time: number;
  price: number;
  roleAfter: MSNRRole;
  flipAfter: MSNRFlipType;
  note: string;
}

export interface MSNRLevel {
  id: string;
  timeframe: Timeframe;
  type: MSNRLevelType;
  price: number;
  zoneTop: number;
  zoneBottom: number;
  formedIndex: number;
  formedTime: number;
  originalRole: MSNRRole;
  currentRole: MSNRRole;
  flipType: MSNRFlipType;
  flipIndex: number | null;
  flipTime: number | null;
  fresh: boolean;
  /** Freshness specifically since the most recent role flip (or formation if never flipped) */
  freshSinceFlip: boolean;
  retestCount: number;
  retestCountSinceFlip: number;
  maxRetestsExceeded: boolean;
  firstTouchIndex: number | null;
  firstTouchTime: number | null;
  lastTouchIndex: number | null;
  lastTouchTime: number | null;
  strengthRatio: number; // Relative body/momentum ratio at formation
  history: MSNRLevelHistoryEntry[];
}

export interface MSNRTimeframePair {
  id: string;
  htf: Timeframe;
  ltf: Timeframe;
  enabled: boolean;
}

export type MSNRStorylineDirection = 'bullish' | 'bearish' | 'neutral';

export type MSNRStorylineStatus =
  | 'confirmed_direction'
  | 'potential_change'
  | 'conflicting'
  | 'neutral';

export interface MSNRTimeframeStoryline {
  pairId: string;
  htf: Timeframe;
  ltf: Timeframe;
  direction: MSNRStorylineDirection;
  status: MSNRStorylineStatus;
  htfLevel: MSNRLevel | null;
  levelReached: boolean;
  rejectionDetected: boolean;
  ltfConfirmed: boolean;
  lastReactionTime: number | null;
  lastConfirmationTime: number | null;
  summary: string;
  dataStatus: 'ok' | 'insufficient_data' | 'missing';
}

export interface MSNRMultiTimeframeStoryline {
  pairs: MSNRTimeframeStoryline[];
  higherTimeframeDirection: MSNRStorylineDirection;
  dailyStoryline: MSNRTimeframeStoryline | null;
  h4Storyline: MSNRTimeframeStoryline | null;
  h1Confirmation: MSNRTimeframeStoryline | null;
  conflictDetected: boolean;
  conflictSummary: string | null;
  potentialDirectionChange: boolean;
}

export type MSNRSignalAction = 'BUY' | 'SELL' | 'WAIT';

export type MSNRSignalLifecycleStatus =
  | 'Waiting for level'
  | 'Level touched'
  | 'Reaction detected'
  | 'Confirmation pending'
  | 'BUY confirmed'
  | 'SELL confirmed'
  | 'Trade active'
  | 'TP reached'
  | 'SL reached'
  | 'Setup invalidated';

export type MSNRQualityLabel =
  | 'Excellent'
  | 'Strong'
  | 'Good'
  | 'Moderate'
  | 'Weak / No trade';

export interface MSNRScoreComponent {
  key:
    | 'htf_alignment'
    | 'level_freshness'
    | 'reaction_quality'
    | 'ltf_confirmation'
    | 'multi_level_confluence'
    | 'entry_distance'
    | 'available_rr'
    | 'volatility_spread';
  label: string;
  score: number;
  maxScore: number;
  reason: string;
}

export interface MSNRRuleGate {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface MSNRSignal {
  /** Deterministic unique setup ID to prevent duplicates across live updates */
  setupId: string;
  strategy: 'MSNR';
  symbol: MarketSymbol;
  action: MSNRSignalAction;
  direction: 'bullish' | 'bearish' | 'neutral';
  storylineDirection: MSNRStorylineDirection;
  storylineSummary: string;
  analysisTimeframe: Timeframe;
  storylineTimeframe: Timeframe;
  entryConfirmationTimeframe: Timeframe;
  level: MSNRLevel | null;
  levelSummary: string;
  entryPrice: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  tp1Source: string | null;
  tp2Source: string | null;
  tp3Source: string | null;
  rrRatio: number | null;
  rrToTp2: number | null;
  rrToTp3: number | null;
  invalidationPrice: number | null;
  invalidationReason: string;
  atrValue: number | null;
  qualityScore: number;
  qualityLabel: MSNRQualityLabel;
  scoreBreakdown: MSNRScoreComponent[];
  lifecycleStatus: MSNRSignalLifecycleStatus;
  gates: MSNRRuleGate[];
  reactionCandleTime: number | null;
  confirmationCandleTime: number | null;
  detectedAt: string;
  session: MSNRSessionName;
}

export type MSNRSessionName =
  | 'Asian'
  | 'London'
  | 'London / NY Overlap'
  | 'New York'
  | 'Off-Session';

export interface MSNRLevelColors {
  aLevelFresh: string;
  aLevelUnfresh: string;
  vLevelFresh: string;
  vLevelUnfresh: string;
  gapBull: string;
  gapBear: string;
  rbs: string;
  sbr: string;
  entry: string;
  stopLoss: string;
  takeProfit: string;
}

export interface MSNRChartOverlayConfig {
  aLevels: boolean;
  vLevels: boolean;
  gapLevels: boolean;
  rbsSbr: boolean;
  unfreshLevels: boolean;
  storylineBanner: boolean;
  signalLevels: boolean;
  signalMarkers: boolean;
}

export interface MSNRSettings {
  analysisTimeframe: Timeframe;
  storylineTimeframe: Timeframe;
  entryConfirmationTimeframe: Timeframe;
  timeframePairs: MSNRTimeframePair[];
  minSetupScore: number;
  minRR: number;
  atrPeriod: number;
  atrSafetyBuffer: number;
  gapStrengthThreshold: number;
  requireFreshLevel: boolean;
  maxRetestsAllowed: number;
  levelTouchToleranceAtr: number;
  signalNotifications: boolean;
  overlayVisibility: MSNRChartOverlayConfig;
  colors: MSNRLevelColors;
}

export interface MSNRTimeframeFeedMeta {
  timeframe: Timeframe;
  status: 'ok' | 'partial' | 'missing' | 'delayed';
  candleCount: number;
  provider: string;
  warning?: string;
}

export interface MSNRAnalysisResult {
  symbol: MarketSymbol;
  currentPrice: number;
  bid: number | null;
  ask: number | null;
  spread: number | null;
  session: MSNRSessionName;
  analyzedAt: string;
  analysisTimeframe: Timeframe;
  storylineTimeframe: Timeframe;
  entryConfirmationTimeframe: Timeframe;
  levelsByTimeframe: Partial<Record<Timeframe, MSNRLevel[]>>;
  chartLevels: MSNRLevel[];
  nearestFreshSupport: MSNRLevel | null;
  nearestFreshResistance: MSNRLevel | null;
  storyline: MSNRMultiTimeframeStoryline;
  signal: MSNRSignal;
  feedHealth: MSNRTimeframeFeedMeta[];
  warnings: string[];
}

export interface MSNRHistoricalSignalRecord {
  id: string;
  uid?: string;
  setupId: string;
  strategy: 'MSNR';
  source: 'live' | 'backtest';
  symbol: MarketSymbol;
  action: 'BUY' | 'SELL';
  analysisTimeframe: Timeframe;
  storylineTimeframe: Timeframe;
  entryConfirmationTimeframe: Timeframe;
  storylineDirection: MSNRStorylineDirection;
  levelType: MSNRLevelType;
  levelFlip: MSNRFlipType;
  levelFresh: boolean;
  levelPrice: number;
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  rrRatio: number;
  qualityScore: number;
  qualityLabel: MSNRQualityLabel;
  lifecycleStatus: MSNRSignalLifecycleStatus;
  session: MSNRSessionName;
  confirmationTime: number;
  createdAt: string;
  updatedAt: string;
  outcome?: 'open' | 'win' | 'loss' | 'invalidated';
  realizedR?: number | null;
}

export interface MSNRBacktestConfig {
  symbol: MarketSymbol;
  analysisTimeframe: Timeframe;
  storylineTimeframe: Timeframe;
  entryConfirmationTimeframe: Timeframe;
  startingBalance: number;
  riskPercent: number;
  spreadPoints: number;
  commissionPerTradePct: number;
  slippagePoints: number;
  targetTp: 'tp1' | 'tp2' | 'tp3';
  cooldownBars: number;
}

export interface MSNRBacktestTrade {
  id: string;
  setupId: string;
  symbol: MarketSymbol;
  timeframe: Timeframe;
  action: 'BUY' | 'SELL';
  session: MSNRSessionName;
  levelType: MSNRLevelType;
  levelFlip: MSNRFlipType;
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  effectiveEntryPrice: number;
  stopLoss: number;
  targetPrice: number;
  exitPrice: number;
  qualityScore: number;
  plannedRR: number;
  outcome: 'win' | 'loss';
  rMultiple: number;
  pnlDollar: number;
  costsDollar: number;
  balanceAfter: number;
}

export interface MSNRPerformanceBucket {
  key: string;
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  avgR: number;
  netPnl: number;
}

export interface MSNRBacktestReport {
  source: 'historical_backtest';
  disclaimer: string;
  config: MSNRBacktestConfig;
  totalSetupsEvaluated: number;
  confirmedSignals: number;
  confirmedBuySignals: number;
  confirmedSellSignals: number;
  wins: number;
  losses: number;
  winRate: number;
  averageRR: number;
  expectancyR: number;
  profitFactor: number;
  maxDrawdownPct: number;
  netReturnPct: number;
  finalBalance: number;
  byTimeframe: MSNRPerformanceBucket[];
  bySession: MSNRPerformanceBucket[];
  bySymbol: MSNRPerformanceBucket[];
  equityCurve: { time: number; balance: number }[];
  trades: MSNRBacktestTrade[];
}

export interface MSNRMultiTfCandles {
  [tf: string]: Candle[] | undefined;
}

export const DEFAULT_MSNR_TIMEFRAME_PAIRS: MSNRTimeframePair[] = [
  { id: '1M-1W', htf: '1M', ltf: '1W', enabled: true },
  { id: '1W-1D', htf: '1W', ltf: '1D', enabled: true },
  { id: '1D-1H', htf: '1D', ltf: '1H', enabled: true },
  { id: '4H-30m', htf: '4H', ltf: '30m', enabled: true },
  { id: '1H-15m', htf: '1H', ltf: '15m', enabled: true },
  { id: '30m-5m', htf: '30m', ltf: '5m', enabled: true },
];

export const DEFAULT_MSNR_COLORS: MSNRLevelColors = {
  aLevelFresh: '#EF4444',
  aLevelUnfresh: '#F87171',
  vLevelFresh: '#10B981',
  vLevelUnfresh: '#34D399',
  gapBull: '#0EA5E9',
  gapBear: '#F97316',
  rbs: '#06B6D4',
  sbr: '#D946EF',
  entry: '#38BDF8',
  stopLoss: '#EF4444',
  takeProfit: '#10B981',
};

export const DEFAULT_MSNR_OVERLAY_VISIBILITY: MSNRChartOverlayConfig = {
  aLevels: true,
  vLevels: true,
  gapLevels: true,
  rbsSbr: true,
  unfreshLevels: true,
  storylineBanner: true,
  signalLevels: true,
  signalMarkers: true,
};

export const DEFAULT_MSNR_SETTINGS: MSNRSettings = {
  analysisTimeframe: '1H',
  storylineTimeframe: '4H',
  entryConfirmationTimeframe: '15m',
  timeframePairs: DEFAULT_MSNR_TIMEFRAME_PAIRS,
  minSetupScore: 70,
  minRR: 1.5,
  atrPeriod: 14,
  atrSafetyBuffer: 0.35,
  gapStrengthThreshold: 1.35,
  requireFreshLevel: true,
  maxRetestsAllowed: 1,
  levelTouchToleranceAtr: 0.2,
  signalNotifications: true,
  overlayVisibility: DEFAULT_MSNR_OVERLAY_VISIBILITY,
  colors: DEFAULT_MSNR_COLORS,
};
