import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, logFirestoreError, OperationType } from '../lib/firebase';
import type { MarketSymbol, Timeframe } from '../ict/types';
import type { ChartDrawing, DrawingStyle } from './types';
import { DEFAULT_DRAWING_STYLE } from './tools';
import {
  getLocalDrawingsKey,
  mergeDrawingsById,
  sanitizeDrawingForStorage,
  simplifyAnchors,
} from './sanitize';

export {
  getLocalDrawingsKey,
  mergeDrawingsById,
  sanitizeDrawingForStorage,
  simplifyAnchors,
};

const DEFAULT_STYLE_STORAGE_KEY = 'structuredesk_drawing_default_style_v1';

export function loadDrawingsFromLocalStorage(
  uid: string | null,
  symbol: MarketSymbol,
  timeframe: Timeframe
): ChartDrawing[] {
  try {
    const raw = localStorage.getItem(getLocalDrawingsKey(uid, symbol, timeframe));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ChartDrawing =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        Array.isArray(item.anchors) &&
        item.anchors.length > 0
    );
  } catch {
    return [];
  }
}

export function saveDrawingsToLocalStorage(
  uid: string | null,
  symbol: MarketSymbol,
  timeframe: Timeframe,
  drawings: ChartDrawing[]
): void {
  try {
    localStorage.setItem(
      getLocalDrawingsKey(uid, symbol, timeframe),
      JSON.stringify(drawings)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadDefaultDrawingStyle(): DrawingStyle {
  try {
    const raw = localStorage.getItem(DEFAULT_STYLE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DRAWING_STYLE };
    const parsed = JSON.parse(raw) as Partial<DrawingStyle>;
    return { ...DEFAULT_DRAWING_STYLE, ...parsed };
  } catch {
    return { ...DEFAULT_DRAWING_STYLE };
  }
}

export function saveDefaultDrawingStyle(style: DrawingStyle): void {
  try {
    localStorage.setItem(DEFAULT_STYLE_STORAGE_KEY, JSON.stringify(style));
  } catch {
    // ignore
  }
}

export interface LoadDrawingsResult {
  drawings: ChartDrawing[];
  source: 'firestore' | 'local';
  error?: string;
}

/**
 * Load drawings for a specific user, symbol, and timeframe from Firestore
 * (users/{uid}/chartDrawings/{drawingId}) with safe localStorage fallback.
 */
export async function loadChartDrawings(params: {
  uid: string | null;
  symbol: MarketSymbol;
  timeframe: Timeframe;
}): Promise<LoadDrawingsResult> {
  const { uid, symbol, timeframe } = params;
  const local = loadDrawingsFromLocalStorage(uid, symbol, timeframe);

  if (!uid) {
    return { drawings: local, source: 'local' };
  }

  const colPath = `users/${uid}/chartDrawings`;
  try {
    const colRef = collection(db, 'users', uid, 'chartDrawings');
    const q = query(
      colRef,
      where('symbol', '==', symbol),
      where('timeframe', '==', timeframe)
    );
    const snap = await getDocs(q);
    const remote: ChartDrawing[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Partial<ChartDrawing>;
      if (data && typeof data.type === 'string' && Array.isArray(data.anchors) && data.anchors.length > 0) {
        remote.push({
          id: docSnap.id,
          uid: data.uid || uid,
          symbol: (data.symbol as MarketSymbol) || symbol,
          timeframe: (data.timeframe as Timeframe) || timeframe,
          type: data.type,
          name: data.name || data.type,
          group: data.group || 'Drawings',
          anchors: data.anchors,
          style: { ...DEFAULT_DRAWING_STYLE, ...(data.style || {}) },
          fibLevels: data.fibLevels,
          positionConfig: data.positionConfig,
          text: data.text || '',
          visible: data.visible !== false,
          locked: Boolean(data.locked),
          createdAt: typeof data.createdAt === 'number' ? data.createdAt : Date.now(),
          updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.now(),
        });
      }
    });

    // Firestore is authoritative when reachable; keep local cache synced
    const sorted = remote.sort((a, b) => a.createdAt - b.createdAt);
    saveDrawingsToLocalStorage(uid, symbol, timeframe, sorted);
    return { drawings: sorted, source: 'firestore' };
  } catch (error) {
    logFirestoreError(error, OperationType.LIST, colPath);
    return {
      drawings: local,
      source: 'local',
      error: 'Using local backup storage (Firestore unavailable or permission denied).',
    };
  }
}

export interface SyncDrawingsResult {
  syncedToCloud: boolean;
  error?: string;
}

/**
 * Persist current drawing set to localStorage immediately and sync diffs (upserts & deletes)
 * to Firestore under users/{uid}/chartDrawings/{drawingId}.
 * Never touches user profile or subscription documents.
 */
export async function syncChartDrawings(params: {
  uid: string | null;
  symbol: MarketSymbol;
  timeframe: Timeframe;
  previousSynced: ChartDrawing[];
  current: ChartDrawing[];
}): Promise<SyncDrawingsResult> {
  const { uid, symbol, timeframe, previousSynced, current } = params;

  saveDrawingsToLocalStorage(uid, symbol, timeframe, current);

  if (!uid) {
    return { syncedToCloud: false };
  }

  const prevById = new Map(previousSynced.map((d) => [d.id, d]));
  const currById = new Map(current.map((d) => [d.id, d]));

  const toUpsert: ChartDrawing[] = [];
  for (const item of current) {
    const prev = prevById.get(item.id);
    if (!prev || prev.updatedAt !== item.updatedAt) {
      toUpsert.push(item);
    }
  }

  const toDelete: string[] = [];
  for (const prev of previousSynced) {
    if (!currById.has(prev.id)) {
      toDelete.push(prev.id);
    }
  }

  if (toUpsert.length === 0 && toDelete.length === 0) {
    return { syncedToCloud: true };
  }

  try {
    await Promise.all([
      ...toUpsert.map((item) => {
        const sanitized = sanitizeDrawingForStorage(item, uid);
        const safeId = String(sanitized.id);
        const ref = doc(db, 'users', uid, 'chartDrawings', safeId);
        return setDoc(ref, sanitized);
      }),
      ...toDelete.map((id) => {
        const ref = doc(db, 'users', uid, 'chartDrawings', id);
        return deleteDoc(ref);
      }),
    ]);
    return { syncedToCloud: true };
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, `users/${uid}/chartDrawings`);
    return {
      syncedToCloud: false,
      error: 'Saved locally; cloud sync encountered a permissions or network error.',
    };
  }
}
