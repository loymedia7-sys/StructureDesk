import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExistingUserUpdatePayload,
  buildNewUserProfilePayload,
  getSignInSessionKey,
  shouldRecordNewLoginEvent,
} from './authSession';

test('getSignInSessionKey combines uid and lastSignInTime stably', () => {
  const key1 = getSignInSessionKey({ uid: 'u1', lastSignInTime: 'Thu, 03 Dec 2026 10:00:00 GMT' });
  const key2 = getSignInSessionKey({ uid: 'u1', lastSignInTime: 'Thu, 03 Dec 2026 10:00:00 GMT' });
  const key3 = getSignInSessionKey({ uid: 'u1', lastSignInTime: 'Fri, 04 Dec 2026 08:00:00 GMT' });

  assert.equal(key1, key2);
  assert.notEqual(key1, key3);
});

test('shouldRecordNewLoginEvent prevents duplicates and ignores restored sessions', () => {
  const key = 'u1:Thu, 03 Dec 2026 10:00:00 GMT';

  // Restored session on page refresh / reopen -> never record
  assert.equal(
    shouldRecordNewLoginEvent({ isExplicitSignIn: false, sessionKey: key, lastRecordedKey: null }),
    false
  );

  // Genuine explicit sign-in -> record once
  assert.equal(
    shouldRecordNewLoginEvent({ isExplicitSignIn: true, sessionKey: key, lastRecordedKey: null }),
    true
  );

  // Duplicate call for the exact same sign-in timestamp -> ignore
  assert.equal(
    shouldRecordNewLoginEvent({ isExplicitSignIn: true, sessionKey: key, lastRecordedKey: key }),
    false
  );

  // Later sign-in after logout with a new timestamp -> record again
  const nextKey = 'u1:Fri, 04 Dec 2026 08:00:00 GMT';
  assert.equal(
    shouldRecordNewLoginEvent({ isExplicitSignIn: true, sessionKey: nextKey, lastRecordedKey: key }),
    true
  );
});

test('buildNewUserProfilePayload sets all required fields with defaults', () => {
  const payload = buildNewUserProfilePayload(
    {
      uid: 'uid-123',
      displayName: 'Alex Trader',
      email: 'alex@example.com',
      photoURL: 'https://example.com/a.png',
    },
    'TS_NOW'
  );

  assert.deepEqual(payload, {
    uid: 'uid-123',
    name: 'Alex Trader',
    email: 'alex@example.com',
    photo: 'https://example.com/a.png',
    status: 'active',
    subscriptionPlan: 'free',
    tokenBalance: 500,
    loginCount: 1,
    lastLogin: 'TS_NOW',
    createdAt: 'TS_NOW',
  });
});

test('buildExistingUserUpdatePayload preserves subscription and tokens and avoids writes on unchanged restored sessions', () => {
  const existing = {
    name: 'Alex Trader',
    email: 'alex@example.com',
    photo: 'https://example.com/a.png',
    status: 'active',
    subscriptionPlan: 'premium',
    tokenBalance: 2450,
    loginCount: 7,
  };

  // Restored session with no profile change -> null (no Firestore write!)
  const restored = buildExistingUserUpdatePayload({
    user: {
      uid: 'uid-123',
      displayName: 'Alex Trader',
      email: 'alex@example.com',
      photoURL: 'https://example.com/a.png',
    },
    existing,
    recordLogin: false,
    timestamp: 'TS_NOW',
    incrementOne: 'INC_1',
  });
  assert.equal(restored, null);

  // Genuine new sign-in -> increments loginCount & updates lastLogin, preserves subscriptionPlan & tokenBalance
  const newLogin = buildExistingUserUpdatePayload({
    user: {
      uid: 'uid-123',
      displayName: 'Alex Pro',
      email: 'alex@example.com',
      photoURL: 'https://example.com/a.png',
    },
    existing,
    recordLogin: true,
    timestamp: 'TS_NOW',
    incrementOne: 'INC_1',
  });
  assert.deepEqual(newLogin, {
    name: 'Alex Pro',
    lastLogin: 'TS_NOW',
    loginCount: 'INC_1',
  });
  assert.equal('subscriptionPlan' in (newLogin ?? {}), false);
  assert.equal('tokenBalance' in (newLogin ?? {}), false);
});
