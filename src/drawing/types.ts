import type { MarketSymbol, Timeframe } from '../ict/types';

export type DrawingToolCategory =
  | 'cursor'
  | 'trend'
  | 'fibonacci'
  | 'shapes'
  | 'annotations'
  | 'trading';

export type CursorToolId = 'crosshair' | 'cursor' | 'eraser';

export type DrawingType =
  // Trend Line Tools
  | 'trend_line'
  | 'ray'
  | 'extended_line'
  | 'horizontal_line'
  | 'horizontal_ray'
  | 'vertical_line'
  | 'cross_line'
  | 'parallel_channel'
  // Fibonacci Tools
  | 'fib_retracement'
  | 'fib_extension'
  | 'trend_fib_extension'
  | 'fib_channel'
  | 'fib_time_zone'
  // Shapes
  | 'rectangle'
  | 'rotated_rectangle'
  | 'circle'
  | 'ellipse'
  | 'triangle'
  | 'polyline'
  | 'path'
  | 'brush'
  | 'arrow'
  | 'double_arrow'
  // Annotation Tools
  | 'text'
  | 'note'
  | 'callout'
  | 'price_label'
  | 'price_range'
  | 'date_range'
  | 'date_price_range'
  | 'measure'
  // Trading Position Tools
  | 'long_position'
  | 'short_position'
  | 'buy_limit'
  | 'sell_limit'
  | 'entry_price'
  | 'stop_loss'
  | 'take_profit';

export type ActiveToolId = CursorToolId | DrawingType;

export type LineStyleType = 'solid' | 'dashed' | 'dotted';

export type FontWeightStyle = 'normal' | 'bold' | 'italic';

export type ChartSeriesType = 'candlestick' | 'hollow' | 'bar' | 'line' | 'area';

export interface ChartPoint {
  time: number; // Unix timestamp in seconds
  price: number;
}

export interface PixelPoint {
  x: number;
  y: number;
}

export interface FibLevelConfig {
  id: string;
  level: number;
  color: string;
  enabled: boolean;
}

export interface DrawingStyle {
  color: string;
  lineWidth: number;
  lineStyle: LineStyleType;
  fillColor: string;
  fillOpacity: number; // 0 to 1
  fontSize: number;
  fontStyle: FontWeightStyle;
  extendLeft: boolean;
  extendRight: boolean;
  showPrice: boolean;
  showTime: boolean;
  showLabels: boolean;
  showPercentages: boolean;
}

export interface PositionConfig {
  accountBalance: number;
  riskPercent: number;
  quantity?: number;
}

export interface ChartDrawing {
  id: string;
  uid: string;
  symbol: MarketSymbol;
  timeframe: Timeframe;
  type: DrawingType;
  name: string;
  group: string;
  anchors: ChartPoint[];
  style: DrawingStyle;
  fibLevels?: FibLevelConfig[];
  positionConfig?: PositionConfig;
  text: string;
  visible: boolean;
  locked: boolean;
  createdAt: number; // epoch ms
  updatedAt: number; // epoch ms
}

export interface DrawingHistoryState {
  past: ChartDrawing[][];
  present: ChartDrawing[];
  future: ChartDrawing[][];
}

export interface PositionMetrics {
  direction: 'long' | 'short';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskDistance: number;
  rewardDistance: number;
  riskPercentMove: number;
  rewardPercentMove: number;
  rrRatio: number;
  riskAmount: number;
  potentialProfit: number;
  potentialLoss: number;
  valid: boolean;
}

export interface DrawingTemplate {
  id: string;
  name: string;
  category?: DrawingToolCategory | 'all';
  toolType?: DrawingType | 'all';
  style: DrawingStyle;
  fibLevels?: FibLevelConfig[];
  positionConfig?: PositionConfig;
  isBuiltIn?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CoordinateProjector {
  width: number;
  height: number;
  plotRight: number;
  plotBottom: number;
  timeToX: (time: number) => number | null;
  xToTime: (x: number) => number | null;
  priceToY: (price: number) => number | null;
  yToPrice: (y: number) => number | null;
}
