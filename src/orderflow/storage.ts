import type { OrderFlowSettings } from './types';

const STORAGE_KEY = 'structuredesk_orderflow_settings_v1';

export const DEFAULT_ORDER_FLOW_SETTINGS: OrderFlowSettings = {
  views: {
    candlestick: true,
    footprint: false,
    candleBubbles: false,
    limitOrders: false,
    volumeProfile: false,
    cvd: false,
    dom: false,
    liquidityHeatmap: false,
    signals: true,
    confluence: false,
  },
  footprintMode: 'bid_ask',
  imbalancePercent: 300,
  minImbalanceVolume: 0.05,
  stackedImbalanceCount: 3,
  bubbleMinSize: 0,
  bubbleScale: 1.0,
  limitWallLevels: 8,
  volumeProfileMode: 'visible',
  valueAreaPercent: 70,
  volumeProfileBins: 30,
  fixedRangeBars: 60,
  showDevelopingPoc: true,
  cvdDisplayMode: 'line',
  cvdSessionReset: 'daily_utc',
  largeLiquidityMultiplier: 2.5,
  dataSource: 'auto',
  allowOhlcvEstimates: true,
  colors: {
    bid: '#EF4444',
    ask: '#10B981',
    positiveDelta: '#10B981',
    negativeDelta: '#EF4444',
    poc: '#F59E0B',
    valueArea: '#38BDF8',
    buyImbalance: '#22C55E',
    sellImbalance: '#F43F5E',
  },
};

export function loadOrderFlowSettings(): OrderFlowSettings {
  if (typeof window === 'undefined') {
    return structuredClone(DEFAULT_ORDER_FLOW_SETTINGS);
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_ORDER_FLOW_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<OrderFlowSettings>;
    return {
      ...DEFAULT_ORDER_FLOW_SETTINGS,
      ...parsed,
      views: {
        ...DEFAULT_ORDER_FLOW_SETTINGS.views,
        ...(parsed.views ?? {}),
      },
      colors: {
        ...DEFAULT_ORDER_FLOW_SETTINGS.colors,
        ...(parsed.colors ?? {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_ORDER_FLOW_SETTINGS);
  }
}

export function saveOrderFlowSettings(settings: OrderFlowSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}
