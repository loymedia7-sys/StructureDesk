import type { Candle } from '../ict/types';
import type {
  ChartDrawing,
  ChartPoint,
  CoordinateProjector,
  DrawingHistoryState,
  LineStyleType,
  PixelPoint,
  PositionMetrics,
} from './types';
import { generateDrawingId } from './tools';

/**
 * Snap a chart point to the nearest candle's closest OHLC value (Magnet Mode).
 */
export function snapToCandleOHLC(
  point: ChartPoint,
  candles: Candle[],
  maxTimeDiffSec: number,
  maxPriceDiff: number
): ChartPoint {
  if (candles.length === 0) return point;

  // Binary search for closest candle by timestamp
  let lo = 0;
  let hi = candles.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time < point.time) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  let bestIdx = lo;
  if (
    lo > 0 &&
    Math.abs(candles[lo - 1].time - point.time) <
      Math.abs(candles[lo].time - point.time)
  ) {
    bestIdx = lo - 1;
  }

  const nearest = candles[bestIdx];
  if (!nearest) return point;

  const timeDist = Math.abs(nearest.time - point.time);
  if (timeDist > maxTimeDiffSec * 1.6) {
    return point;
  }

  const candidates = [nearest.open, nearest.high, nearest.low, nearest.close];
  let bestPrice = point.price;
  let minDiff = Infinity;
  for (const val of candidates) {
    const diff = Math.abs(val - point.price);
    if (diff < minDiff) {
      minDiff = diff;
      bestPrice = val;
    }
  }

  if (minDiff <= maxPriceDiff) {
    return { time: nearest.time, price: bestPrice };
  }

  // Still snap horizontally to candle timestamp if close enough
  return { time: nearest.time, price: point.price };
}

/**
 * Extrapolate screen X for timestamps outside the currently rendered bars
 * using two known visible candles so drawings stay smoothly anchored while panning/zooming.
 */
export function projectTimeToXWithExtrapolation(
  time: number,
  candles: Candle[],
  intervalSec: number,
  timeToX: (t: number) => number | null
): number | null {
  const direct = timeToX(time);
  if (direct !== null && Number.isFinite(direct)) {
    return direct;
  }
  if (candles.length < 2 || intervalSec <= 0) return null;

  // Find two candles that have valid screen coordinates to compute px-per-second slope
  let firstAnchor: { time: number; x: number } | null = null;
  let lastAnchor: { time: number; x: number } | null = null;

  const step = Math.max(1, Math.floor(candles.length / 40));
  for (let i = 0; i < candles.length; i += step) {
    const c = candles[i];
    const x = timeToX(c.time);
    if (x !== null && Number.isFinite(x)) {
      if (!firstAnchor) firstAnchor = { time: c.time, x };
      lastAnchor = { time: c.time, x };
    }
  }
  // Always check last candle too
  const tail = candles[candles.length - 1];
  const tailX = timeToX(tail.time);
  if (tailX !== null && Number.isFinite(tailX)) {
    if (!firstAnchor) firstAnchor = { time: tail.time, x: tailX };
    lastAnchor = { time: tail.time, x: tailX };
  }

  if (!firstAnchor || !lastAnchor || firstAnchor.time === lastAnchor.time) {
    return null;
  }

  // Estimate bar spacing using bar index ratio (handles weekend gaps better than pure raw seconds)
  const pxPerSec =
    (lastAnchor.x - firstAnchor.x) / (lastAnchor.time - firstAnchor.time);
  if (!Number.isFinite(pxPerSec) || pxPerSec === 0) return null;

  return lastAnchor.x + (time - lastAnchor.time) * pxPerSec;
}

/**
 * Unproject screen X to Unix timestamp even when pointer is to the right of the latest candle.
 */
export function unprojectXToTimeWithExtrapolation(
  x: number,
  candles: Candle[],
  intervalSec: number,
  xToTime: (px: number) => number | null,
  timeToX: (t: number) => number | null
): number | null {
  const direct = xToTime(x);
  if (direct !== null && Number.isFinite(direct)) {
    return direct;
  }
  if (candles.length < 2 || intervalSec <= 0) return null;

  let firstAnchor: { time: number; x: number } | null = null;
  let lastAnchor: { time: number; x: number } | null = null;
  const step = Math.max(1, Math.floor(candles.length / 30));
  for (let i = 0; i < candles.length; i += step) {
    const c = candles[i];
    const cx = timeToX(c.time);
    if (cx !== null && Number.isFinite(cx)) {
      if (!firstAnchor) firstAnchor = { time: c.time, x: cx };
      lastAnchor = { time: c.time, x: cx };
    }
  }
  const tail = candles[candles.length - 1];
  const tailX = timeToX(tail.time);
  if (tailX !== null && Number.isFinite(tailX)) {
    if (!firstAnchor) firstAnchor = { time: tail.time, x: tailX };
    lastAnchor = { time: tail.time, x: tailX };
  }

  if (!firstAnchor || !lastAnchor || firstAnchor.x === lastAnchor.x) {
    return null;
  }

  const secPerPx =
    (lastAnchor.time - firstAnchor.time) / (lastAnchor.x - firstAnchor.x);
  if (!Number.isFinite(secPerPx)) return null;

  const stepSec = Math.max(1, intervalSec);
  const deltaBars = Math.round(((x - lastAnchor.x) * secPerPx) / stepSec);
  return lastAnchor.time + deltaBars * stepSec;
}

export function projectPoint(
  point: ChartPoint,
  projector: CoordinateProjector
): PixelPoint | null {
  const x = projector.timeToX(point.time);
  const y = projector.priceToY(point.price);
  if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) {
    return null;
  }
  return { x, y };
}

/**
 * Extend a line segment (p1 -> p2) to the chart viewport boundaries on left and/or right.
 */
export function computeExtendedSegment(
  p1: PixelPoint,
  p2: PixelPoint,
  width: number,
  height: number,
  extendLeft: boolean,
  extendRight: boolean
): [PixelPoint, PixelPoint] {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) return [p1, p2];

  const diag = Math.hypot(width, height) * 2.5;
  const ux = dx / len;
  const uy = dy / len;

  const start: PixelPoint = extendLeft
    ? { x: p1.x - ux * diag, y: p1.y - uy * diag }
    : p1;
  const end: PixelPoint = extendRight
    ? { x: p2.x + ux * diag, y: p2.y + uy * diag }
    : p2;

  return [start, end];
}

/**
 * Compute default 3 anchors for a Long or Short trading position drawing:
 * anchors[0] = { time: startTime, price: entryPrice }
 * anchors[1] = { time: endTime,   price: takeProfit }
 * anchors[2] = { time: endTime,   price: stopLoss }
 */
export function buildInitialPositionAnchors(params: {
  direction: 'long' | 'short';
  start: ChartPoint;
  dragEnd?: ChartPoint;
  intervalSec: number;
  fallbackRangePrice: number;
}): ChartPoint[] {
  const { direction, start, dragEnd, intervalSec, fallbackRangePrice } = params;
  const defaultSpanSec = Math.max(intervalSec * 14, 60);
  const endTime =
    dragEnd && dragEnd.time > start.time + intervalSec * 2
      ? dragEnd.time
      : start.time + defaultSpanSec;

  const minUnit = Math.max(fallbackRangePrice * 0.06, Math.abs(start.price) * 0.0008, 1e-5);
  let tpPrice: number;
  let slPrice: number;

  if (direction === 'long') {
    const dragDist = dragEnd ? dragEnd.price - start.price : 0;
    if (dragDist > minUnit * 0.3) {
      tpPrice = dragEnd!.price;
      slPrice = start.price - dragDist / 2;
    } else {
      tpPrice = start.price + minUnit * 2;
      slPrice = start.price - minUnit;
    }
  } else {
    const dragDist = dragEnd ? start.price - dragEnd.price : 0;
    if (dragDist > minUnit * 0.3) {
      tpPrice = dragEnd!.price;
      slPrice = start.price + dragDist / 2;
    } else {
      tpPrice = start.price - minUnit * 2;
      slPrice = start.price + minUnit;
    }
  }

  return [
    { time: start.time, price: start.price },
    { time: endTime, price: tpPrice },
    { time: endTime, price: slPrice },
  ];
}

/**
 * Compute live risk/reward and potential profit/loss metrics for Long/Short position tools.
 */
export function computePositionMetrics(drawing: ChartDrawing): PositionMetrics {
  const direction = drawing.type === 'short_position' ? 'short' : 'long';
  const entry = drawing.anchors[0]?.price ?? 0;
  const tp = drawing.anchors[1]?.price ?? entry;
  const sl = drawing.anchors[2]?.price ?? entry;

  const riskDistance = direction === 'long' ? entry - sl : sl - entry;
  const rewardDistance = direction === 'long' ? tp - entry : entry - tp;
  const valid = riskDistance > 0 && rewardDistance > 0;

  const safeRisk = Math.max(Math.abs(riskDistance), 1e-9);
  const safeReward = Math.max(Math.abs(rewardDistance), 0);
  const rrRatio = valid ? Number((rewardDistance / riskDistance).toFixed(2)) : Number((safeReward / safeRisk).toFixed(2));

  const balance = drawing.positionConfig?.accountBalance ?? 10000;
  const riskPct = drawing.positionConfig?.riskPercent ?? 1.0;
  const riskAmount = Number(((balance * riskPct) / 100).toFixed(2));
  const potentialLoss = riskAmount;
  const potentialProfit = Number((riskAmount * rrRatio).toFixed(2));

  const riskPercentMove = entry !== 0 ? (riskDistance / entry) * 100 : 0;
  const rewardPercentMove = entry !== 0 ? (rewardDistance / entry) * 100 : 0;

  return {
    direction,
    entryPrice: entry,
    stopLoss: sl,
    takeProfit: tp,
    riskDistance,
    rewardDistance,
    riskPercentMove,
    rewardPercentMove,
    rrRatio,
    riskAmount,
    potentialProfit,
    potentialLoss,
    valid,
  };
}

export function getLineDashArray(style: LineStyleType): string | undefined {
  if (style === 'dashed') return '7 5';
  if (style === 'dotted') return '2 4';
  return undefined;
}

export function distancePointToSegment(
  p: PixelPoint,
  a: PixelPoint,
  b: PixelPoint
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

/**
 * Translate every anchor of a drawing by (deltaTime, deltaPrice) when dragging the drawing body.
 */
export function translateDrawing(
  drawing: ChartDrawing,
  deltaTime: number,
  deltaPrice: number
): ChartDrawing {
  return {
    ...drawing,
    anchors: drawing.anchors.map((pt) => ({
      time: Math.round(pt.time + deltaTime),
      price: pt.price + deltaPrice,
    })),
    updatedAt: Date.now(),
  };
}

/**
 * Update a single anchor point by index (with synced right-edge time for Long/Short position tools).
 */
export function updateDrawingAnchor(
  drawing: ChartDrawing,
  anchorIndex: number,
  nextPoint: ChartPoint
): ChartDrawing {
  const nextAnchors = drawing.anchors.map((a) => ({ ...a }));
  if (anchorIndex < 0 || anchorIndex >= nextAnchors.length) return drawing;

  if (drawing.type === 'long_position' || drawing.type === 'short_position') {
    if (anchorIndex === 0) {
      // Moving entry handle updates entry price & start time
      nextAnchors[0] = nextPoint;
    } else if (anchorIndex === 1) {
      // Moving TP handle updates TP price & right-edge time for both TP & SL
      nextAnchors[1] = nextPoint;
      if (nextAnchors[2]) {
        nextAnchors[2] = { ...nextAnchors[2], time: nextPoint.time };
      }
    } else if (anchorIndex === 2) {
      // Moving SL handle updates SL price & right-edge time for both TP & SL
      nextAnchors[2] = nextPoint;
      if (nextAnchors[1]) {
        nextAnchors[1] = { ...nextAnchors[1], time: nextPoint.time };
      }
    }
  } else {
    nextAnchors[anchorIndex] = nextPoint;
  }

  return {
    ...drawing,
    anchors: nextAnchors,
    updatedAt: Date.now(),
  };
}

/**
 * Duplicate a drawing with a slight time/price offset so it is clearly visible next to the original.
 */
export function duplicateDrawing(
  drawing: ChartDrawing,
  offsetTimeSec: number,
  offsetPrice: number
): ChartDrawing {
  const now = Date.now();
  return {
    ...drawing,
    id: generateDrawingId(),
    name: `${drawing.name} (Copy)`,
    locked: false,
    anchors: drawing.anchors.map((pt) => ({
      time: Math.round(pt.time + offsetTimeSec),
      price: pt.price + offsetPrice,
    })),
    fibLevels: drawing.fibLevels?.map((l) => ({ ...l })),
    positionConfig: drawing.positionConfig ? { ...drawing.positionConfig } : undefined,
    style: { ...drawing.style },
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Format duration between two Unix timestamps in seconds.
 */
export function formatTimeDuration(seconds: number): string {
  const abs = Math.abs(Math.round(seconds));
  if (abs < 3600) {
    return `${Math.max(1, Math.round(abs / 60))}m`;
  }
  if (abs < 86400) {
    const h = Math.floor(abs / 3600);
    const m = Math.round((abs % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(abs / 86400);
  const h = Math.round((abs % 86400) / 3600);
  return h > 0 ? `${d}d ${h}h` : `${d}d`;
}

/**
 * Pure Undo/Redo history helpers (capped at 50 snapshots).
 */
const MAX_HISTORY = 50;

export function createHistoryState(initial: ChartDrawing[] = []): DrawingHistoryState {
  return {
    past: [],
    present: initial,
    future: [],
  };
}

export function pushHistory(
  state: DrawingHistoryState,
  nextPresent: ChartDrawing[]
): DrawingHistoryState {
  const past = [...state.past, state.present].slice(-MAX_HISTORY);
  return {
    past,
    present: nextPresent,
    future: [],
  };
}

export function undoHistory(state: DrawingHistoryState): DrawingHistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future].slice(0, MAX_HISTORY),
  };
}

export function redoHistory(state: DrawingHistoryState): DrawingHistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  return {
    past: [...state.past, state.present].slice(-MAX_HISTORY),
    present: next,
    future: state.future.slice(1),
  };
}

/**
 * Compute the 4 corners of a rotated rectangle defined by base edge P1-P2 and height anchor P3.
 */
export function computeRotatedRectCorners(
  p1: PixelPoint,
  p2: PixelPoint,
  p3: PixelPoint
): [PixelPoint, PixelPoint, PixelPoint, PixelPoint] {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) {
    return [p1, p2, p3, p1];
  }
  // Unit perpendicular vector
  const nx = -dy / len;
  const ny = dx / len;
  // Signed distance of P3 from line P1->P2
  const signedDist = (p3.x - p1.x) * nx + (p3.y - p1.y) * ny;
  const ox = nx * signedDist;
  const oy = ny * signedDist;
  return [
    p1,
    p2,
    { x: p2.x + ox, y: p2.y + oy },
    { x: p1.x + ox, y: p1.y + oy },
  ];
}
