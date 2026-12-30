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
 * Compute median pixel spacing per bar across visible adjacent non-gap candles.
 * Ignoring weekend/holiday gaps prevents massive horizontal jump distortion on FX & Gold charts.
 */
function computeLocalPxPerBar(
  candles: Candle[],
  intervalSec: number,
  timeToX: (t: number) => number | null
): {
  pxPerBar: number;
  anchors: Array<{ index: number; time: number; x: number }>;
} | null {
  if (candles.length < 2 || intervalSec <= 0) return null;

  const anchors: Array<{ index: number; time: number; x: number }> = [];
  const maxSamples = 120;
  const step = Math.max(1, Math.floor(candles.length / maxSamples));

  for (let i = 0; i < candles.length; i += step) {
    const c = candles[i];
    const x = timeToX(c.time);
    if (x !== null && Number.isFinite(x)) {
      anchors.push({ index: i, time: c.time, x });
    }
  }
  const tailIdx = candles.length - 1;
  if (anchors.length === 0 || anchors[anchors.length - 1].index !== tailIdx) {
    const tail = candles[tailIdx];
    const tailX = timeToX(tail.time);
    if (tailX !== null && Number.isFinite(tailX)) {
      anchors.push({ index: tailIdx, time: tail.time, x: tailX });
    }
  }

  if (anchors.length < 2) return null;

  // Measure spacing from consecutive candles directly (gap-free!)
  const spacings: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const dt = candles[i].time - candles[i - 1].time;
    if (dt <= 0 || dt > intervalSec * 2.5) continue;
    const x1 = timeToX(candles[i - 1].time);
    const x2 = timeToX(candles[i].time);
    if (x1 !== null && x2 !== null && Number.isFinite(x1) && Number.isFinite(x2) && x2 > x1) {
      spacings.push((x2 - x1) / (dt / intervalSec));
      if (spacings.length >= 40) break;
    }
  }

  let pxPerBar = 0;
  if (spacings.length > 0) {
    spacings.sort((a, b) => a - b);
    pxPerBar = spacings[Math.floor(spacings.length / 2)];
  } else {
    const first = anchors[0];
    const last = anchors[anchors.length - 1];
    const indexSpan = last.index - first.index;
    if (indexSpan > 0 && last.x > first.x) {
      pxPerBar = (last.x - first.x) / indexSpan;
    } else if (last.time > first.time && last.x > first.x) {
      pxPerBar = ((last.x - first.x) / (last.time - first.time)) * intervalSec;
    }
  }

  if (!Number.isFinite(pxPerBar) || pxPerBar <= 0) return null;
  return { pxPerBar, anchors };
}

/**
 * Project any Unix timestamp smoothly to screen X using:
 * 1. Exact Lightweight Charts coordinate on candle timestamps,
 * 2. Piecewise-linear interpolation between bracketing candles (smooth sub-bar & gap-safe),
 * 3. Gap-free local bar spacing extrapolation beyond the first/last bar.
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

  // Binary search for first candle with c.time >= time
  let lo = 0;
  let hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time < time) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  // Case A: timestamp falls strictly between two candles -> piecewise-linear interpolation
  if (lo > 0 && lo < candles.length) {
    const cPrev = candles[lo - 1];
    const cNext = candles[lo];
    const xPrev = timeToX(cPrev.time);
    const xNext = timeToX(cNext.time);
    const dt = cNext.time - cPrev.time;
    if (
      dt > 0 &&
      xPrev !== null &&
      xNext !== null &&
      Number.isFinite(xPrev) &&
      Number.isFinite(xNext)
    ) {
      const frac = (time - cPrev.time) / dt;
      return xPrev + frac * (xNext - xPrev);
    }
  }

  const metrics = computeLocalPxPerBar(candles, intervalSec, timeToX);
  if (!metrics) return null;
  const { pxPerBar, anchors } = metrics;

  // Case B: timestamp is beyond the latest candle (right whitespace)
  if (lo >= candles.length) {
    const ref = anchors[anchors.length - 1];
    return ref.x + ((time - ref.time) / intervalSec) * pxPerBar;
  }

  // Case C: timestamp is before the earliest candle (left whitespace)
  if (lo === 0) {
    const ref = anchors[0];
    return ref.x + ((time - ref.time) / intervalSec) * pxPerBar;
  }

  // Case D: inside dataset but one bracketing candle was offscreen -> interpolate between visible anchors
  for (let i = 1; i < anchors.length; i++) {
    const aPrev = anchors[i - 1];
    const aNext = anchors[i];
    if (time >= aPrev.time && time <= aNext.time && aNext.time > aPrev.time) {
      const frac = (time - aPrev.time) / (aNext.time - aPrev.time);
      return aPrev.x + frac * (aNext.x - aPrev.x);
    }
  }

  const ref = time >= anchors[anchors.length - 1].time ? anchors[anchors.length - 1] : anchors[0];
  return ref.x + ((time - ref.time) / intervalSec) * pxPerBar;
}

/**
 * Unproject screen X smoothly to a continuous Unix timestamp (sub-bar smooth, gap-safe,
 * and seamlessly extrapolating into right/left whitespace without discrete bar freezing).
 */
export function unprojectXToTimeWithExtrapolation(
  x: number,
  candles: Candle[],
  intervalSec: number,
  xToTime: (px: number) => number | null,
  timeToX: (t: number) => number | null
): number | null {
  if (!Number.isFinite(x)) return null;

  if (candles.length >= 2 && intervalSec > 0) {
    // Collect candles that currently have finite coordinates and binary-search by X
    const projected: Array<{ time: number; x: number }> = [];
    for (let i = 0; i < candles.length; i++) {
      const cx = timeToX(candles[i].time);
      if (cx !== null && Number.isFinite(cx)) {
        projected.push({ time: candles[i].time, x: cx });
      }
    }

    if (projected.length >= 2) {
      const first = projected[0];
      const last = projected[projected.length - 1];

      // Inside candle X-span -> binary search bracketing bars for smooth sub-bar interpolation
      if (x >= first.x && x <= last.x) {
        let lo = 0;
        let hi = projected.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (projected[mid].x < x) {
            lo = mid + 1;
          } else {
            hi = mid;
          }
        }
        const right = projected[lo];
        if (Math.abs(right.x - x) < 1e-6 || lo === 0) {
          return right.time;
        }
        const left = projected[lo - 1];
        const dx = right.x - left.x;
        if (dx > 0) {
          const frac = (x - left.x) / dx;
          return Math.round(left.time + frac * (right.time - left.time));
        }
        return right.time;
      }

      // Outside candle X-span -> extrapolate cleanly using gap-free median bar spacing
      const metrics = computeLocalPxPerBar(candles, intervalSec, timeToX);
      if (metrics) {
        const { pxPerBar } = metrics;
        if (x > last.x) {
          const barsDelta = (x - last.x) / pxPerBar;
          return Math.round(last.time + barsDelta * intervalSec);
        }
        const barsDelta = (x - first.x) / pxPerBar;
        return Math.round(first.time + barsDelta * intervalSec);
      }
    }
  }

  const direct = xToTime(x);
  if (direct !== null && Number.isFinite(direct)) {
    return direct;
  }
  return null;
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

/**
 * Resize a 2-anchor rectangular/range drawing via any of its 4 corners:
 * cornerIndex: 0 = (a0.time, a0.price), 1 = (a1.time, a1.price),
 *              2 = (a1.time, a0.price), 3 = (a0.time, a1.price)
 */
export function updateRectCornerAnchor(
  drawing: ChartDrawing,
  cornerIndex: number,
  nextPoint: ChartPoint
): ChartDrawing {
  if (drawing.anchors.length < 2) {
    return updateDrawingAnchor(drawing, cornerIndex, nextPoint);
  }
  const a0 = { ...drawing.anchors[0] };
  const a1 = { ...drawing.anchors[1] };

  if (cornerIndex === 0) {
    a0.time = nextPoint.time;
    a0.price = nextPoint.price;
  } else if (cornerIndex === 1) {
    a1.time = nextPoint.time;
    a1.price = nextPoint.price;
  } else if (cornerIndex === 2) {
    // Top/bottom opposite corner: a1.time + a0.price
    a1.time = nextPoint.time;
    a0.price = nextPoint.price;
  } else if (cornerIndex === 3) {
    // Opposite corner: a0.time + a1.price
    a0.time = nextPoint.time;
    a1.price = nextPoint.price;
  }

  return {
    ...drawing,
    anchors: [a0, a1, ...drawing.anchors.slice(2)],
    updatedAt: Date.now(),
  };
}

/**
 * Proportionally scale all anchors of a multi-point/brush drawing from an opposite fixed corner
 * to a dragged corner, enabling smooth resize of Brush strokes and complex shapes.
 */
export function scaleDrawingAnchors(
  drawing: ChartDrawing,
  fixedCorner: ChartPoint,
  oldDragCorner: ChartPoint,
  newDragCorner: ChartPoint
): ChartDrawing {
  const oldDt = oldDragCorner.time - fixedCorner.time;
  const oldDp = oldDragCorner.price - fixedCorner.price;
  const scaleT = Math.abs(oldDt) > 1e-6 ? (newDragCorner.time - fixedCorner.time) / oldDt : 1;
  const scaleP = Math.abs(oldDp) > 1e-9 ? (newDragCorner.price - fixedCorner.price) / oldDp : 1;

  // Clamp scale so shape never collapses to NaN or extreme blowup
  const clampedT = Number.isFinite(scaleT) ? Math.max(-20, Math.min(20, scaleT)) : 1;
  const clampedP = Number.isFinite(scaleP) ? Math.max(-20, Math.min(20, scaleP)) : 1;

  return {
    ...drawing,
    anchors: drawing.anchors.map((pt) => ({
      time: Math.round(fixedCorner.time + (pt.time - fixedCorner.time) * clampedT),
      price: fixedCorner.price + (pt.price - fixedCorner.price) * clampedP,
    })),
    updatedAt: Date.now(),
  };
}

/**
 * Build a smooth SVG quadratic Bezier path from pixel points for silky Brush strokes.
 */
export function buildSmoothSvgPath(points: PixelPoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
  }

  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

