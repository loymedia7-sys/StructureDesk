import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  sanitizeMSNRId,
  sanitizeMSNRSettings,
  upsertMSNRSignalRecord,
} from './sanitize';
import {
  DEFAULT_MSNR_SETTINGS,
  type MSNRHistoricalSignalRecord,
  type MSNRSettings,
} from './types';

const LOCAL_SETTINGS_KEY = 'structuredesk_msnr_settings_v1';
const LOCAL_SIGNALS_KEY = 'structuredesk_msnr_signals_v1';

export function loadLocalMSNRSettings(): MSNRSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_MSNR_SETTINGS };
  try {
    const raw = window.localStorage.getItem(LOCAL_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_MSNR_SETTINGS };
    return sanitizeMSNRSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_MSNR_SETTINGS };
  }
}

export function saveLocalMSNRSettings(settings: MSNRSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

export async function loadMSNRSettings(userId: string | null | undefined): Promise<MSNRSettings> {
  const local = loadLocalMSNRSettings();
  if (!userId) return local;
  try {
    const ref = doc(db, 'users', userId, 'msnrSettings', 'config');
    const snap = await getDoc(ref);
    if (!snap.exists()) return local;
    const merged = sanitizeMSNRSettings(snap.data());
    saveLocalMSNRSettings(merged);
    return merged;
  } catch {
    return local;
  }
}

export async function saveMSNRSettings(
  userId: string | null | undefined,
  settings: MSNRSettings
): Promise<void> {
  const clean = sanitizeMSNRSettings(settings);
  saveLocalMSNRSettings(clean);
  if (!userId) return;
  try {
    const ref = doc(db, 'users', userId, 'msnrSettings', 'config');
    await setDoc(ref, {
      uid: userId,
      ...clean,
      updatedAt: Date.now(),
    });
  } catch (err) {
    console.warn('[MSNR] Failed to sync settings to Firestore:', err);
  }
}

export function loadLocalMSNRSignals(): MSNRHistoricalSignalRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_SIGNALS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MSNRHistoricalSignalRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalMSNRSignals(records: MSNRHistoricalSignalRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_SIGNALS_KEY, JSON.stringify(records.slice(0, 200)));
  } catch {
    // ignore
  }
}

export async function loadMSNRSignals(
  userId: string | null | undefined
): Promise<MSNRHistoricalSignalRecord[]> {
  const local = loadLocalMSNRSignals();
  if (!userId) return local;
  try {
    const colRef = collection(db, 'users', userId, 'msnrSignals');
    const snap = await getDocs(colRef);
    const remote: MSNRHistoricalSignalRecord[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as MSNRHistoricalSignalRecord;
      if (data && typeof data.setupId === 'string') {
        remote.push(data);
      }
    });
    let merged = [...remote];
    for (const loc of local) {
      merged = upsertMSNRSignalRecord(merged, loc);
    }
    merged.sort((a, b) => b.confirmationTime - a.confirmationTime);
    saveLocalMSNRSignals(merged);
    return merged;
  } catch {
    return local;
  }
}

export async function persistMSNRSignalRecord(
  userId: string | null | undefined,
  record: MSNRHistoricalSignalRecord
): Promise<void> {
  const current = loadLocalMSNRSignals();
  const next = upsertMSNRSignalRecord(current, record);
  saveLocalMSNRSignals(next);

  if (!userId) return;
  try {
    const safeId = sanitizeMSNRId(record.setupId);
    const ref = doc(db, 'users', userId, 'msnrSignals', safeId);
    await setDoc(ref, {
      ...record,
      id: safeId,
      setupId: safeId,
      uid: userId,
    });
  } catch (err) {
    console.warn('[MSNR] Failed to sync MSNR signal record to Firestore:', err);
  }
}

export async function deleteMSNRSignalRecord(
  userId: string | null | undefined,
  setupId: string
): Promise<void> {
  const current = loadLocalMSNRSignals();
  saveLocalMSNRSignals(current.filter((r) => r.setupId !== setupId));
  if (!userId) return;
  try {
    const safeId = sanitizeMSNRId(setupId);
    await deleteDoc(doc(db, 'users', userId, 'msnrSignals', safeId));
  } catch (err) {
    console.warn('[MSNR] Failed to delete MSNR signal record from Firestore:', err);
  }
}
