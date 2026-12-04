export interface AuthUserIdentity {
  uid: string;
  displayName?: string | null;
  email?: string | null;
  photoURL?: string | null;
  lastSignInTime?: string | null;
}

export interface ExistingUserProfile {
  name?: string;
  email?: string;
  photo?: string;
  status?: string;
  subscriptionPlan?: string;
  tokenBalance?: number;
  loginCount?: number;
  createdAt?: unknown;
  lastLogin?: unknown;
}

export const LAST_RECORDED_SIGNIN_KEY = 'structuredesk_last_recorded_signin_v1';

/**
 * Computes a deterministic session key for a genuine Firebase sign-in.
 * Firebase Auth keeps `metadata.lastSignInTime` constant across page refreshes
 * and browser restarts for the same persisted session, and only updates it on a
 * genuine new sign-in.
 */
export function getSignInSessionKey(user: AuthUserIdentity): string {
  return `${user.uid}:${user.lastSignInTime ?? 'unknown'}`;
}

/**
 * Decides whether a login event and loginCount increment should be recorded.
 * Prevents double-counting when both explicit login and onAuthStateChanged fire,
 * or when a persisted session is restored across refreshes/reopens.
 */
export function shouldRecordNewLoginEvent(params: {
  isExplicitSignIn: boolean;
  sessionKey: string;
  lastRecordedKey: string | null;
}): boolean {
  if (!params.isExplicitSignIn) {
    return false;
  }
  if (params.lastRecordedKey && params.lastRecordedKey === params.sessionKey) {
    return false;
  }
  return true;
}

/**
 * Builds the initial Firestore document payload for a brand-new user.
 */
export function buildNewUserProfilePayload<TStamp>(
  user: AuthUserIdentity,
  timestamp: TStamp
) {
  return {
    uid: user.uid,
    name: user.displayName || user.email?.split('@')[0] || 'Trader',
    email: user.email || '',
    photo: user.photoURL || '',
    status: 'active' as const,
    subscriptionPlan: 'free' as const,
    tokenBalance: 500,
    loginCount: 1,
    lastLogin: timestamp,
    createdAt: timestamp,
  };
}

/**
 * Builds a non-destructive update payload for an existing user.
 * Preserves subscriptionPlan, tokenBalance, status, and createdAt.
 * Returns null if no write is needed (e.g. restored session with unchanged profile).
 */
export function buildExistingUserUpdatePayload<TStamp, TInc>(params: {
  user: AuthUserIdentity;
  existing: ExistingUserProfile;
  recordLogin: boolean;
  timestamp: TStamp;
  incrementOne: TInc;
}): Record<string, unknown> | null {
  const { user, existing, recordLogin, timestamp, incrementOne } = params;
  const resolvedName = user.displayName || existing.name || user.email?.split('@')[0] || 'Trader';
  const resolvedEmail = user.email || existing.email || '';
  const resolvedPhoto = user.photoURL || existing.photo || '';

  const patch: Record<string, unknown> = {};

  if (resolvedName !== existing.name) {
    patch.name = resolvedName;
  }
  if (resolvedEmail !== existing.email) {
    patch.email = resolvedEmail;
  }
  if (resolvedPhoto !== existing.photo) {
    patch.photo = resolvedPhoto;
  }

  // Ensure missing legacy defaults are backfilled without overwriting existing values
  if (!existing.status) {
    patch.status = 'active';
  }
  if (!existing.subscriptionPlan) {
    patch.subscriptionPlan = 'free';
  }
  if (typeof existing.tokenBalance !== 'number') {
    patch.tokenBalance = 500;
  }

  if (recordLogin) {
    patch.lastLogin = timestamp;
    patch.loginCount = incrementOne;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}
