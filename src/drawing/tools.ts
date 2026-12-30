import type {
  ActiveToolId,
  ChartDrawing,
  ChartPoint,
  DrawingStyle,
  DrawingToolCategory,
  DrawingType,
  FibLevelConfig,
} from './types';
import type { MarketSymbol, Timeframe } from '../ict/types';

export type CreationMode = 'single' | 'two-point' | 'three-point' | 'poly' | 'freehand' | 'position';

export interface DrawingToolDefinition {
  id: ActiveToolId;
  label: string;
  shortLabel: string;
  category: DrawingToolCategory;
  creationMode?: CreationMode;
  defaultText?: string;
  shortcut?: string;
  hint: string;
}

export const DEFAULT_FIB_RETRACEMENT_LEVELS: FibLevelConfig[] = [
  { id: 'fib-0', level: 0, color: '#94A3B8', enabled: true },
  { id: 'fib-236', level: 0.236, color: '#EF4444', enabled: true },
  { id: 'fib-382', level: 0.382, color: '#F59E0B', enabled: true },
  { id: 'fib-5', level: 0.5, color: '#10B981', enabled: true },
  { id: 'fib-618', level: 0.618, color: '#06B6D4', enabled: true },
  { id: 'fib-705', level: 0.705, color: '#38BDF8', enabled: true },
  { id: 'fib-786', level: 0.786, color: '#6366F1', enabled: true },
  { id: 'fib-886', level: 0.886, color: '#A855F7', enabled: true },
  { id: 'fib-1', level: 1.0, color: '#94A3B8', enabled: true },
];

export const DEFAULT_FIB_EXTENSION_LEVELS: FibLevelConfig[] = [
  { id: 'ext-0', level: 0, color: '#94A3B8', enabled: true },
  { id: 'ext-236', level: 0.236, color: '#EF4444', enabled: false },
  { id: 'ext-382', level: 0.382, color: '#F59E0B', enabled: true },
  { id: 'ext-5', level: 0.5, color: '#10B981', enabled: true },
  { id: 'ext-618', level: 0.618, color: '#06B6D4', enabled: true },
  { id: 'ext-786', level: 0.786, color: '#6366F1', enabled: false },
  { id: 'ext-1', level: 1.0, color: '#38BDF8', enabled: true },
  { id: 'ext-1272', level: 1.272, color: '#22C55E', enabled: true },
  { id: 'ext-1618', level: 1.618, color: '#F59E0B', enabled: true },
  { id: 'ext-2618', level: 2.618, color: '#EC4899', enabled: true },
];

export const DEFAULT_FIB_CHANNEL_LEVELS: FibLevelConfig[] = [
  { id: 'ch-0', level: 0, color: '#38BDF8', enabled: true },
  { id: 'ch-236', level: 0.236, color: '#94A3B8', enabled: true },
  { id: 'ch-382', level: 0.382, color: '#F59E0B', enabled: true },
  { id: 'ch-5', level: 0.5, color: '#10B981', enabled: true },
  { id: 'ch-618', level: 0.618, color: '#06B6D4', enabled: true },
  { id: 'ch-1', level: 1.0, color: '#38BDF8', enabled: true },
];

export const FIB_TIME_ZONE_SEQUENCE = [0, 1, 2, 3, 5, 8, 13, 21, 34];

export const DEFAULT_DRAWING_STYLE: DrawingStyle = {
  color: '#38BDF8',
  lineWidth: 1.75,
  lineStyle: 'solid',
  fillColor: '#38BDF8',
  fillOpacity: 0.14,
  fontSize: 12,
  fontStyle: 'normal',
  extendLeft: false,
  extendRight: false,
  showPrice: true,
  showTime: true,
  showLabels: true,
  showPercentages: true,
};

export const TOOL_CATEGORIES: ReadonlyArray<{
  id: DrawingToolCategory;
  label: string;
  tools: DrawingToolDefinition[];
}> = [
  {
    id: 'cursor',
    label: 'Cursor & Navigation',
    tools: [
      {
        id: 'crosshair',
        label: 'Crosshair',
        shortLabel: 'Cross',
        category: 'cursor',
        hint: 'Inspect candles, scroll, zoom, or click drawings to select',
      },
      {
        id: 'cursor',
        label: 'Cursor',
        shortLabel: 'Select',
        category: 'cursor',
        hint: 'Click to select, drag to move, double-click for settings',
      },
      {
        id: 'eraser',
        label: 'Eraser',
        shortLabel: 'Erase',
        category: 'cursor',
        hint: 'Click any drawing to delete it immediately',
      },
    ],
  },
  {
    id: 'trend',
    label: 'Trend Line Tools',
    tools: [
      {
        id: 'trend_line',
        label: 'Trend Line',
        shortLabel: 'Trend',
        category: 'trend',
        creationMode: 'two-point',
        shortcut: 'Alt+T',
        hint: 'Click & drag or click two points to draw a trend line',
      },
      {
        id: 'ray',
        label: 'Ray',
        shortLabel: 'Ray',
        category: 'trend',
        creationMode: 'two-point',
        hint: 'Click origin and direction point to project an infinite ray',
      },
      {
        id: 'extended_line',
        label: 'Extended Line',
        shortLabel: 'Ext',
        category: 'trend',
        creationMode: 'two-point',
        hint: 'Click two points to extend a line across the entire chart',
      },
      {
        id: 'horizontal_line',
        label: 'Horizontal Line',
        shortLabel: 'H-Line',
        category: 'trend',
        creationMode: 'single',
        shortcut: 'Alt+H',
        hint: 'Click a price level to place a horizontal line',
      },
      {
        id: 'horizontal_ray',
        label: 'Horizontal Ray',
        shortLabel: 'H-Ray',
        category: 'trend',
        creationMode: 'single',
        shortcut: 'Alt+J',
        hint: 'Click a candle & price to project a horizontal ray right',
      },
      {
        id: 'vertical_line',
        label: 'Vertical Line',
        shortLabel: 'V-Line',
        category: 'trend',
        creationMode: 'single',
        shortcut: 'Alt+V',
        hint: 'Click a timestamp to place a vertical session marker',
      },
      {
        id: 'cross_line',
        label: 'Cross Line',
        shortLabel: 'Cross',
        category: 'trend',
        creationMode: 'single',
        hint: 'Click to mark an intersecting price & time crosshair',
      },
      {
        id: 'parallel_channel',
        label: 'Parallel Channel',
        shortLabel: 'Chan',
        category: 'trend',
        creationMode: 'three-point',
        shortcut: 'Alt+C',
        hint: 'Draw base line (2 points), then click 3rd point for channel width',
      },
    ],
  },
  {
    id: 'fibonacci',
    label: 'Fibonacci Tools',
    tools: [
      {
        id: 'fib_retracement',
        label: 'Fibonacci Retracement',
        shortLabel: 'Fib',
        category: 'fibonacci',
        creationMode: 'two-point',
        shortcut: 'Alt+F',
        hint: 'Drag from swing high to swing low (or low to high)',
      },
      {
        id: 'fib_extension',
        label: 'Fibonacci Extension',
        shortLabel: 'FibExt',
        category: 'fibonacci',
        creationMode: 'two-point',
        hint: 'Drag impulse range to project extension targets',
      },
      {
        id: 'trend_fib_extension',
        label: 'Trend-Based Fib Extension',
        shortLabel: 'TB-Fib',
        category: 'fibonacci',
        creationMode: 'three-point',
        hint: 'Click Swing A -> Swing B -> Retracement C',
      },
      {
        id: 'fib_channel',
        label: 'Fibonacci Channel',
        shortLabel: 'FibCh',
        category: 'fibonacci',
        creationMode: 'three-point',
        hint: 'Click base trendline (2 points) then 3rd point for channel span',
      },
      {
        id: 'fib_time_zone',
        label: 'Fibonacci Time Zone',
        shortLabel: 'FibTZ',
        category: 'fibonacci',
        creationMode: 'two-point',
        hint: 'Drag between two pivots to project Fibonacci time intervals',
      },
    ],
  },
  {
    id: 'shapes',
    label: 'Shapes & Lines',
    tools: [
      {
        id: 'rectangle',
        label: 'Rectangle',
        shortLabel: 'Rect',
        category: 'shapes',
        creationMode: 'two-point',
        shortcut: 'Alt+R',
        hint: 'Click & drag to highlight a supply/demand or POI zone',
      },
      {
        id: 'rotated_rectangle',
        label: 'Rotated Rectangle',
        shortLabel: 'RotRect',
        category: 'shapes',
        creationMode: 'three-point',
        hint: 'Draw base edge (2 points), then click 3rd point for height',
      },
      {
        id: 'circle',
        label: 'Circle',
        shortLabel: 'Circle',
        category: 'shapes',
        creationMode: 'two-point',
        hint: 'Click center and drag outward to set circle radius',
      },
      {
        id: 'ellipse',
        label: 'Ellipse',
        shortLabel: 'Ellipse',
        category: 'shapes',
        creationMode: 'two-point',
        hint: 'Click & drag to frame an elliptical zone',
      },
      {
        id: 'triangle',
        label: 'Triangle',
        shortLabel: 'Tri',
        category: 'shapes',
        creationMode: 'three-point',
        hint: 'Click three vertices to draw a triangle pattern',
      },
      {
        id: 'polyline',
        label: 'Polyline',
        shortLabel: 'Poly',
        category: 'shapes',
        creationMode: 'poly',
        hint: 'Click to add points; double-click or press Enter to finish',
      },
      {
        id: 'path',
        label: 'Path',
        shortLabel: 'Path',
        category: 'shapes',
        creationMode: 'poly',
        hint: 'Click waypoints to map price path; double-click or Enter to finish',
      },
      {
        id: 'brush',
        label: 'Brush',
        shortLabel: 'Brush',
        category: 'shapes',
        creationMode: 'freehand',
        shortcut: 'Alt+B',
        hint: 'Press and drag freely to sketch on the chart',
      },
      {
        id: 'arrow',
        label: 'Arrow',
        shortLabel: 'Arrow',
        category: 'shapes',
        creationMode: 'two-point',
        hint: 'Drag from start to target to place a directional arrow',
      },
      {
        id: 'double_arrow',
        label: 'Double Arrow',
        shortLabel: '2-Arr',
        category: 'shapes',
        creationMode: 'two-point',
        hint: 'Drag between two levels for a bidirectional arrow',
      },
    ],
  },
  {
    id: 'annotations',
    label: 'Annotation & Measure',
    tools: [
      {
        id: 'text',
        label: 'Text Annotation',
        shortLabel: 'Text',
        category: 'annotations',
        creationMode: 'single',
        defaultText: 'Structure Note',
        hint: 'Click to place editable text annotation on the chart',
      },
      {
        id: 'note',
        label: 'Note',
        shortLabel: 'Note',
        category: 'annotations',
        creationMode: 'single',
        defaultText: 'POI / Liquidity Note',
        hint: 'Click to pin a trade note box',
      },
      {
        id: 'callout',
        label: 'Callout',
        shortLabel: 'Call',
        category: 'annotations',
        creationMode: 'two-point',
        defaultText: 'Key Level',
        hint: 'Click anchor point on price, then drag callout box position',
      },
      {
        id: 'price_label',
        label: 'Price Label',
        shortLabel: 'Price',
        category: 'annotations',
        creationMode: 'single',
        hint: 'Click any price level to pin a price tag',
      },
      {
        id: 'price_range',
        label: 'Price Range',
        shortLabel: 'P-Rng',
        category: 'annotations',
        creationMode: 'two-point',
        hint: 'Drag vertically to measure price & percentage move',
      },
      {
        id: 'date_range',
        label: 'Date Range',
        shortLabel: 'D-Rng',
        category: 'annotations',
        creationMode: 'two-point',
        hint: 'Drag horizontally to measure bars and elapsed time',
      },
      {
        id: 'date_price_range',
        label: 'Price and Date Range',
        shortLabel: 'PD-Rng',
        category: 'annotations',
        creationMode: 'two-point',
        hint: 'Drag across candles to measure both price and duration',
      },
      {
        id: 'measure',
        label: 'Measure Tool',
        shortLabel: 'Meas',
        category: 'annotations',
        creationMode: 'two-point',
        hint: 'Drag between two points for instant price, %, and bar count',
      },
    ],
  },
  {
    id: 'trading',
    label: 'Trading Position Tools',
    tools: [
      {
        id: 'long_position',
        label: 'Long Position',
        shortLabel: 'Long',
        category: 'trading',
        creationMode: 'position',
        hint: 'Click entry (or drag to TP) to plot Entry, SL, TP & R:R',
      },
      {
        id: 'short_position',
        label: 'Short Position',
        shortLabel: 'Short',
        category: 'trading',
        creationMode: 'position',
        hint: 'Click entry (or drag to TP) to plot Entry, SL, TP & R:R',
      },
      {
        id: 'entry_price',
        label: 'Entry Price',
        shortLabel: 'Entry',
        category: 'trading',
        creationMode: 'single',
        defaultText: 'ENTRY',
        hint: 'Click to mark an Entry Price level',
      },
      {
        id: 'buy_limit',
        label: 'Buy Limit',
        shortLabel: 'Buy Lmt',
        category: 'trading',
        creationMode: 'single',
        defaultText: 'BUY LIMIT',
        hint: 'Click a price level to place a draggable Buy Limit order with lot size',
      },
      {
        id: 'sell_limit',
        label: 'Sell Limit',
        shortLabel: 'Sell Lmt',
        category: 'trading',
        creationMode: 'single',
        defaultText: 'SELL LIMIT',
        hint: 'Click a price level to place a draggable Sell Limit order with lot size',
      },
      {
        id: 'stop_loss',
        label: 'Stop Loss',
        shortLabel: 'SL',
        category: 'trading',
        creationMode: 'single',
        defaultText: 'STOP LOSS',
        hint: 'Click to mark a Stop Loss invalidation level',
      },
      {
        id: 'take_profit',
        label: 'Take Profit',
        shortLabel: 'TP',
        category: 'trading',
        creationMode: 'single',
        defaultText: 'TAKE PROFIT',
        hint: 'Click to mark a Take Profit target level',
      },
    ],
  },
];

export const TOOL_BY_ID: Record<ActiveToolId, DrawingToolDefinition> = TOOL_CATEGORIES.flatMap(
  (c) => c.tools
).reduce((acc, tool) => {
  acc[tool.id] = tool;
  return acc;
}, {} as Record<ActiveToolId, DrawingToolDefinition>);

export function isCursorTool(tool: ActiveToolId): boolean {
  return tool === 'crosshair' || tool === 'cursor' || tool === 'eraser';
}

export function isFibonacciTool(type: DrawingType): boolean {
  return (
    type === 'fib_retracement' ||
    type === 'fib_extension' ||
    type === 'trend_fib_extension' ||
    type === 'fib_channel' ||
    type === 'fib_time_zone'
  );
}

export function isPositionTool(type: DrawingType): boolean {
  return type === 'long_position' || type === 'short_position';
}

export function isLimitOrderTool(type: DrawingType): boolean {
  return type === 'buy_limit' || type === 'sell_limit';
}

export function getToolDefaultStyle(
  type: DrawingType,
  userDefaultStyle: DrawingStyle = DEFAULT_DRAWING_STYLE
): DrawingStyle {
  const base: DrawingStyle = { ...userDefaultStyle };
  switch (type) {
    case 'buy_limit':
      return { ...base, color: '#10B981', fillColor: '#064E3B', lineWidth: 1.75, lineStyle: 'dashed', extendRight: true };
    case 'sell_limit':
      return { ...base, color: '#EF4444', fillColor: '#7F1D1D', lineWidth: 1.75, lineStyle: 'dashed', extendRight: true };
    case 'entry_price':
      return { ...base, color: '#38BDF8', fillColor: '#38BDF8', lineStyle: 'solid', extendRight: true };
    case 'stop_loss':
      return { ...base, color: '#EF4444', fillColor: '#EF4444', lineStyle: 'dashed', extendRight: true };
    case 'take_profit':
      return { ...base, color: '#10B981', fillColor: '#10B981', lineStyle: 'dashed', extendRight: true };
    case 'long_position':
      return { ...base, color: '#10B981', fillColor: '#10B981', fillOpacity: 0.16 };
    case 'short_position':
      return { ...base, color: '#EF4444', fillColor: '#EF4444', fillOpacity: 0.16 };
    case 'ray':
    case 'horizontal_ray':
      return { ...base, extendRight: true };
    case 'extended_line':
      return { ...base, extendLeft: true, extendRight: true };
    case 'price_range':
    case 'date_range':
    case 'date_price_range':
    case 'measure':
      return { ...base, color: '#38BDF8', fillColor: '#38BDF8', fillOpacity: 0.14 };
    case 'note':
    case 'callout':
    case 'price_label':
      return { ...base, color: '#F59E0B', fillColor: '#0F172A', fillOpacity: 0.9 };
    case 'text':
      return { ...base, color: '#E2E8F0', fillColor: '#0F172A', fillOpacity: 0.65 };
    case 'fib_retracement':
    case 'fib_extension':
    case 'trend_fib_extension':
    case 'fib_channel':
    case 'fib_time_zone':
      return { ...base, color: '#38BDF8', lineWidth: 1.25, fillOpacity: 0.08 };
    default:
      return base;
  }
}

export function getDefaultFibLevelsForType(type: DrawingType): FibLevelConfig[] | undefined {
  if (type === 'fib_retracement') {
    return DEFAULT_FIB_RETRACEMENT_LEVELS.map((l) => ({ ...l }));
  }
  if (type === 'fib_extension' || type === 'trend_fib_extension') {
    return DEFAULT_FIB_EXTENSION_LEVELS.map((l) => ({ ...l }));
  }
  if (type === 'fib_channel') {
    return DEFAULT_FIB_CHANNEL_LEVELS.map((l) => ({ ...l }));
  }
  return undefined;
}

export function generateDrawingId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `drw_${Date.now().toString(36)}_${rand}`;
}

export function createNewDrawing(params: {
  uid: string;
  symbol: MarketSymbol;
  timeframe: Timeframe;
  type: DrawingType;
  anchors: ChartPoint[];
  defaultStyle?: DrawingStyle;
  accountBalance?: number;
  riskPercent?: number;
  existingCount?: number;
}): ChartDrawing {
  const {
    uid,
    symbol,
    timeframe,
    type,
    anchors,
    defaultStyle = DEFAULT_DRAWING_STYLE,
    accountBalance = 10000,
    riskPercent = 1.0,
    existingCount = 0,
  } = params;
  const now = Date.now();
  const def = TOOL_BY_ID[type];
  const categoryLabel =
    TOOL_CATEGORIES.find((c) => c.id === def.category)?.label ?? 'Drawings';

  return {
    id: generateDrawingId(),
    uid,
    symbol,
    timeframe,
    type,
    name: `${def.label} ${existingCount + 1}`,
    group: categoryLabel,
    anchors,
    style: getToolDefaultStyle(type, defaultStyle),
    fibLevels: getDefaultFibLevelsForType(type),
    positionConfig: isPositionTool(type)
      ? { accountBalance, riskPercent }
      : isLimitOrderTool(type)
      ? { accountBalance, riskPercent, quantity: 0.1 }
      : undefined,
    text: def.defaultText ?? '',
    visible: true,
    locked: false,
    createdAt: now,
    updatedAt: now,
  };
}
