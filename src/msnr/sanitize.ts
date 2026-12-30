import {
  DEFAULT_MSNR_COLORS,
  DEFAULT_MSNR_OVERLAY_VISIBILITY,
  DEFAULT_MSNR_SETTINGS,
  DEFAULT_MSNR_TIMEFRAME_PAIRS,
  type MSNRHistoricalSignalRecord,
  type MSNRSettings,
  type MSNRSignal,
} from './types';

export function sanitizeMSNRId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `msnr_${Date.now()}`;
}

export function sanitizeMSNRSettings(raw: unknown): MSNRSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_MSNR_SETTINGS };
  }
  const obj = raw as Partial<MSNRSettings>;
  const clamp = (val: unknown, fallback: number, min: number, max: number) =>
    typeof val === 'number' && Number.isFinite(val)
      ? Math.max(min, Math.min(max, val))
      : fallback;

  return {
    analysisTimeframe: obj.analysisTimeframe ?? DEFAULT_MSNR_SETTINGS.analysisTimeframe,
    storylineTimeframe: obj.storylineTimeframe ?? DEFAULT_MSNR_SETTINGS.storylineTimeframe,
    entryConfirmationTimeframe:
      obj.entryConfirmationTimeframe ?? DEFAULT_MSNR_SETTINGS.entryConfirmationTimeframe,
    timeframePairs:
      Array.isArray(obj.timeframePairs) && obj.timeframePairs.length > 0
        ? obj.timeframePairs.slice(0, 10)
        : DEFAULT_MSNR_TIMEFRAME_PAIRS,
    minSetupScore: clamp(obj.minSetupScore, DEFAULT_MSNR_SETTINGS.minSetupScore, 30, 95),
    minRR: clamp(obj.minRR, DEFAULT_MSNR_SETTINGS.minRR, 1.0, 5.0),
    atrPeriod: Math.round(clamp(obj.atrPeriod, DEFAULT_MSNR_SETTINGS.atrPeriod, 5, 50)),
    atrSafetyBuffer: clamp(obj.atrSafetyBuffer, DEFAULT_MSNR_SETTINGS.atrSafetyBuffer, 0.05, 2.0),
    gapStrengthThreshold: clamp(
      obj.gapStrengthThreshold,
      DEFAULT_MSNR_SETTINGS.gapStrengthThreshold,
      0.8,
      3.5
    ),
    requireFreshLevel:
      typeof obj.requireFreshLevel === 'boolean'
        ? obj.requireFreshLevel
        : DEFAULT_MSNR_SETTINGS.requireFreshLevel,
    maxRetestsAllowed: Math.round(
      clamp(obj.maxRetestsAllowed, DEFAULT_MSNR_SETTINGS.maxRetestsAllowed, 0, 5)
    ),
    levelTouchToleranceAtr: clamp(
      obj.levelTouchToleranceAtr,
      DEFAULT_MSNR_SETTINGS.levelTouchToleranceAtr,
      0.05,
      0.75
    ),
    signalNotifications:
      typeof obj.signalNotifications === 'boolean'
        ? obj.signalNotifications
        : DEFAULT_MSNR_SETTINGS.signalNotifications,
    overlayVisibility: {
      ...DEFAULT_MSNR_OVERLAY_VISIBILITY,
      ...(obj.overlayVisibility ?? {}),
    },
    colors: {
      ...DEFAULT_MSNR_COLORS,
      ...(obj.colors ?? {}),
    },
  };
}

export function buildHistoricalRecordFromSignal(
  signal: MSNRSignal,
  uid?: string
): MSNRHistoricalSignalRecord | null {
  if (
    (signal.action !== 'BUY' && signal.action !== 'SELL') ||
    signal.entryPrice === null ||
    signal.stopLoss === null ||
    signal.tp1 === null ||
    signal.tp2 === null ||
    signal.tp3 === null ||
    signal.rrRatio === null ||
    !signal.level ||
    signal.confirmationCandleTime === null
  ) {
    return null;
  }

  const safeId = sanitizeMSNRId(signal.setupId);
  const now = new Date().toISOString();

  return {
    id: safeId,
    ...(uid ? { uid } : {}),
    setupId: safeId,
    strategy: 'MSNR',
    source: 'live',
    symbol: signal.symbol,
    action: signal.action,
    analysisTimeframe: signal.analysisTimeframe,
    storylineTimeframe: signal.storylineTimeframe,
    entryConfirmationTimeframe: signal.entryConfirmationTimeframe,
    storylineDirection: signal.storylineDirection,
    levelType: signal.level.type,
    levelFlip: signal.level.flipType,
    levelFresh: signal.level.fresh,
    levelPrice: signal.level.price,
    entryPrice: signal.entryPrice,
    stopLoss: signal.stopLoss,
    tp1: signal.tp1,
    tp2: signal.tp2,
    tp3: signal.tp3,
    rrRatio: signal.rrRatio,
    qualityScore: signal.qualityScore,
    qualityLabel: signal.qualityLabel,
    lifecycleStatus: signal.lifecycleStatus,
    session: signal.session,
    confirmationTime: signal.confirmationCandleTime,
    createdAt: signal.detectedAt || now,
    updatedAt: now,
    outcome:
      signal.lifecycleStatus === 'TP reached'
        ? 'win'
        : signal.lifecycleStatus === 'SL reached'
        ? 'loss'
        : signal.lifecycleStatus === 'Setup invalidated'
        ? 'invalidated'
        : 'open',
    realizedR:
      signal.lifecycleStatus === 'TP reached'
        ? signal.rrRatio
        : signal.lifecycleStatus === 'SL reached'
        ? -1
        : null,
  };
}

/**
 * Deduplicates MSNR signal records by unique deterministic `setupId`
 * while preserving the newest lifecycle status.
 */
export function upsertMSNRSignalRecord(
  existing: MSNRHistoricalSignalRecord[],
  incoming: MSNRHistoricalSignalRecord
): MSNRHistoricalSignalRecord[] {
  const idx = existing.findIndex((r) => r.setupId === incoming.setupId);
  if (idx === -1) {
    return [incoming, ...existing].slice(0, 200);
  }
  const prev = existing[idx];
  const merged: MSNRHistoricalSignalRecord = {
    ...prev,
    lifecycleStatus: incoming.lifecycleStatus,
    outcome: incoming.outcome ?? prev.outcome,
    realizedR: incoming.realizedR ?? prev.realizedR,
    updatedAt: incoming.updatedAt,
  };
  const copy = [...existing];
  copy[idx] = merged;
  return copy;
}
