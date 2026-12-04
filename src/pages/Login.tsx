import React, { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Shield } from "lucide-react";

interface LocationState {
  from?: { pathname?: string };
}

export const Login: React.FC = () => {
  const { user, loading: authLoading, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LocationState | null;
  const redirectPath =
    state?.from?.pathname && state.from.pathname !== "/login"
      ? state.from.pathname
      : "/signal";

  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Never flash the login form while Firebase restores the persisted browser session
  if (authLoading) {
    return (
      <div
        className="flex min-h-[85vh] items-center justify-center bg-[#050807] text-slate-300"
        data-testid="auth-loading"
      >
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-500/30 border-t-emerald-400" />
          <div className="font-mono text-xs text-slate-400">
            Restoring your StructureDesk session...
          </div>
        </div>
      </div>
    );
  }

  // Already signed in on this browser -> go straight to /signal
  if (user) {
    return <Navigate to={redirectPath} replace />;
  }

  const handleGoogleLogin = async () => {
    setError("");
    setSubmitting(true);
    try {
      await loginWithGoogle();
      navigate(redirectPath, { replace: true });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Google sign-in failed. Please try again.";
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-[85vh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0F172A]/90 p-8 shadow-2xl backdrop-blur-md space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <Shield className="h-6 w-6" />
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-100">
            Sign In to StructureDesk
          </h1>
          <p className="text-xs text-slate-400">
            Access institutional ICT setups, real-time feeds, and Gemini AI analysis with your Google account.
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={submitting}
          onClick={handleGoogleLogin}
          className="w-full flex items-center justify-center gap-3 rounded-xl bg-white px-4 py-3.5 text-xs font-semibold text-slate-900 hover:bg-slate-100 transition-all shadow-md disabled:opacity-60"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            />
          </svg>
          <span>{submitting ? "Signing in..." : "Continue with Google"}</span>
        </button>

        <p className="text-center text-[11px] text-slate-500">
          Your session stays signed in on this browser until you sign out.
        </p>
      </div>
    </div>
  );
};
