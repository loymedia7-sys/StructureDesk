import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import {
  ADMIN_EMAIL,
  auth,
  authPersistenceReady,
  db,
  googleProvider,
  logFirestoreError,
  OperationType,
} from "../lib/firebase";
import {
  buildExistingUserUpdatePayload,
  buildNewUserProfilePayload,
  getSignInSessionKey,
  LAST_RECORDED_SIGNIN_KEY,
  shouldRecordNewLoginEvent,
  type ExistingUserProfile,
} from "../lib/authSession";

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isAdmin: boolean;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (e: string, p: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

function readLastRecordedSignInKey(): string | null {
  try {
    return localStorage.getItem(LAST_RECORDED_SIGNIN_KEY);
  } catch {
    return null;
  }
}

function writeLastRecordedSignInKey(key: string | null) {
  try {
    if (key) {
      localStorage.setItem(LAST_RECORDED_SIGNIN_KEY, key);
    } else {
      localStorage.removeItem(LAST_RECORDED_SIGNIN_KEY);
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const recordedSessionKeyRef = useRef<string | null>(readLastRecordedSignInKey());
  const inFlightSyncRef = useRef<Set<string>>(new Set());

  const syncUserProfile = useCallback(
    async (u: User, options: { isExplicitSignIn: boolean }) => {
      const identity = {
        uid: u.uid,
        displayName: u.displayName,
        email: u.email,
        photoURL: u.photoURL,
        lastSignInTime: u.metadata?.lastSignInTime ?? null,
      };
      const sessionKey = getSignInSessionKey(identity);
      const shouldRecordLogin = shouldRecordNewLoginEvent({
        isExplicitSignIn: options.isExplicitSignIn,
        sessionKey,
        lastRecordedKey: recordedSessionKeyRef.current,
      });

      const lockKey = `${u.uid}:${shouldRecordLogin ? "login" : "restore"}`;
      if (inFlightSyncRef.current.has(lockKey)) {
        return;
      }
      inFlightSyncRef.current.add(lockKey);

      if (shouldRecordLogin) {
        // Reserve immediately so concurrent callbacks (e.g. onAuthStateChanged firing
        // right after signInWithPopup) can never double-count or write a duplicate event.
        recordedSessionKeyRef.current = sessionKey;
        writeLastRecordedSignInKey(sessionKey);
      }

      const userPath = `users/${u.uid}`;
      try {
        const userRef = doc(db, "users", u.uid);
        const snap = await getDoc(userRef);

        if (!snap.exists()) {
          const newProfile = buildNewUserProfilePayload(identity, serverTimestamp());
          await setDoc(userRef, newProfile);
        } else {
          const existing = snap.data() as ExistingUserProfile;
          const patch = buildExistingUserUpdatePayload({
            user: identity,
            existing,
            recordLogin: shouldRecordLogin,
            timestamp: serverTimestamp(),
            incrementOne: increment(1),
          });
          if (patch) {
            await setDoc(userRef, patch, { merge: true });
          }
        }

        if (shouldRecordLogin) {
          try {
            await addDoc(collection(db, "events"), {
              type: "login",
              uid: u.uid,
              email: u.email || "",
              name: u.displayName || u.email?.split("@")[0] || "Trader",
              path: window.location.pathname,
              createdAt: serverTimestamp(),
            });
          } catch (eventErr) {
            logFirestoreError(eventErr, OperationType.CREATE, "events");
          }
        }
      } catch (err) {
        // Never break authentication if Firestore is temporarily unreachable or denied
        logFirestoreError(err, OperationType.WRITE, userPath);
      } finally {
        inFlightSyncRef.current.delete(lockKey);
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    authPersistenceReady.finally(() => {
      if (cancelled) return;
      unsubscribe = onAuthStateChanged(auth, (u) => {
        if (cancelled) return;
        setUser(u);
        setLoading(false);
        if (u) {
          // Restored or refreshed session: ensure profile exists & display info is current
          // without incrementing loginCount or writing duplicate login events.
          void syncUserProfile(u, { isExplicitSignIn: false });
        }
      });
    });

    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [syncUserProfile]);

  const loginWithGoogle = useCallback(async () => {
    await authPersistenceReady;
    const cred = await signInWithPopup(auth, googleProvider);
    if (cred.user) {
      setUser(cred.user);
      setLoading(false);
      await syncUserProfile(cred.user, { isExplicitSignIn: true });
    }
  }, [syncUserProfile]);

  const loginWithEmail = useCallback(
    async (email: string, pass: string) => {
      await authPersistenceReady;
      const cred = await signInWithEmailAndPassword(auth, email, pass);
      if (cred.user) {
        setUser(cred.user);
        setLoading(false);
        await syncUserProfile(cred.user, { isExplicitSignIn: true });
      }
    },
    [syncUserProfile]
  );

  const logout = useCallback(async () => {
    await signOut(auth);
    recordedSessionKeyRef.current = null;
    writeLastRecordedSignInKey(null);
    setUser(null);
  }, []);

  const isAdmin = Boolean(
    user?.email && user.email.trim().toLowerCase() === ADMIN_EMAIL
  );

  return (
    <AuthContext.Provider
      value={{ user, loading, isAdmin, loginWithGoogle, loginWithEmail, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
