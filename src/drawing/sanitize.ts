import type { MarketSymbol, Timeframe } from '../ict/types';
import type { ChartDrawing } from './types';
import { DEFAULT_DRAWING_STYLE } from './tools';

export const LOCAL_DRAWINGS_PREFIX = 'structuredesk_drawings_v1';
const MAX_ANCHORS = 200;

export function getLocalDrawingsKey(
  uid: string | null,
  symbol: MarketSymbol,
  timeframe: Timeframe
): string {
  return `${LOCAL_DRAWINGS_PREFIX}:${uid || 'local'}:${symbol}:${timeframe}`;
}

/**
 * Downsample long freehand strokes while preserving start & end points so payloads stay bounded.
 */
export function simplifyAnchors(anchors: ChartDrawing['anchors']): ChartDrawing['anchors'] {
  if (anchors.length <= MAX_ANCHORS) {
    return anchors.map((a) => ({
      time: Math.round(Number(a.time) || 0),
      price: Number(a.price) || 0,
    }));
  }
  const result: ChartDrawing['anchors'] = [];
  const step = (anchors.length - 1) / (MAX_ANCHORS - 1);
  for (let i = 0; i < MAX_ANCHORS; i++) {
    const idx = Math.min(anchors.length - 1, Math.round(i * step));
    const pt = anchors[idx];
    result.push({
      time: Math.round(Number(pt.time) || 0),
      price: Number(pt.price) || 0,
    });
  }
  return result;
}

/**
 * Sanitize a ChartDrawing so it strictly adheres to firebase-blueprint.json and firestore.rules
 * (no undefined values, bounded strings, bounded arrays).
 */
export function sanitizeDrawingForStorage(
  drawing: ChartDrawing,
  uid: string
): Record<string, unknown> {
  const safeId = drawing.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const payload: Record<string, unknown> = {
    id: safeId,
    uid,
    symbol: String(drawing.symbol).slice(0, 16),
    timeframe: String(drawing.timeframe).slice(0, 8),
    type: String(drawing.type).slice(0, 40),
    name: String(drawing.name || drawing.type).slice(0, 80),
    group: String(drawing.group || 'Drawings').slice(0, 60),
    anchors: simplifyAnchors(drawing.anchors),
    style: {
      color: String(drawing.style.color || DEFAULT_DRAWING_STYLE.color).slice(0, 32),
      lineWidth: Math.max(1, Math.min(8, Number(drawing.style.lineWidth) || 1.75)),
      lineStyle:
        drawing.style.lineStyle === 'dashed' || drawing.style.lineStyle === 'dotted'
          ? drawing.style.lineStyle
          : 'solid',
      fillColor: String(drawing.style.fillColor || DEFAULT_DRAWING_STYLE.fillColor).slice(0, 32),
      fillOpacity: Math.max(0, Math.min(1, Number(drawing.style.fillOpacity) || 0)),
      fontSize: Math.max(9, Math.min(28, Number(drawing.style.fontSize) || 12)),
      fontStyle:
        drawing.style.fontStyle === 'bold' || drawing.style.fontStyle === 'italic'
          ? drawing.style.fontStyle
          : 'normal',
      extendLeft: Boolean(drawing.style.extendLeft),
      extendRight: Boolean(drawing.style.extendRight),
      showPrice: Boolean(drawing.style.showPrice),
      showTime: Boolean(drawing.style.showTime),
      showLabels: Boolean(drawing.style.showLabels),
      showPercentages: Boolean(drawing.style.showPercentages),
    },
    text: String(drawing.text || '').slice(0, 500),
    visible: Boolean(drawing.visible),
    locked: Boolean(drawing.locked),
    createdAt: Number(drawing.createdAt) || Date.now(),
    updatedAt: Number(drawing.updatedAt) || Date.now(),
  };

  if (Array.isArray(drawing.fibLevels) && drawing.fibLevels.length > 0) {
    payload.fibLevels = drawing.fibLevels.slice(0, 20).map((lvl, idx) => ({
      id: String(lvl.id || `lvl-${idx}`).slice(0, 40),
      level: Number(lvl.level) || 0,
      color: String(lvl.color || '#38BDF8').slice(0, 32),
      enabled: Boolean(lvl.enabled),
    }));
  }

  if (drawing.positionConfig) {
    const qty = Number(drawing.positionConfig.quantity);
    payload.positionConfig = {
      accountBalance: Math.max(1, Number(drawing.positionConfig.accountBalance) || 10000),
      riskPercent: Math.max(0.05, Math.min(100, Number(drawing.positionConfig.riskPercent) || 1)),
      ...(Number.isFinite(qty) && qty > 0
        ? { quantity: Math.max(0.01, Math.min(10000, Number(qty.toFixed(2)))) }
        : {}),
    };
  }

  return payload;
}

/**
 * Deduplicate and merge remote Firestore drawings with local cache, preferring latest updatedAt.
 */
export function mergeDrawingsById(
  remote: ChartDrawing[],
  local: ChartDrawing[]
): ChartDrawing[] {
  const byId = new Map<string, ChartDrawing>();
  for (const item of local) {
    byId.set(item.id, item);
  }
  for (const item of remote) {
    const existing = byId.get(item.id);
    if (!existing || item.updatedAt >= existing.updatedAt) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
}
