import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { ADMIN_EMAIL, auth } from "../lib/firebase";
import { Lock, Mail, Shield } from "lucide-react";

export const AdminLogin: React.FC = () => {
  const { user, isAdmin, loginWithGoogle, loginWithEmail, logout } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user && isAdmin) {
      navigate("/admin", { replace: true });
    }
  }, [user, isAdmin, navigate]);

  const handleGoogleAdminLogin = async () => {
    setError("");
    setLoading(true);
    try {
      await loginWithGoogle();
      const signedInEmail = auth.currentUser?.email?.trim().toLowerCase();
      if (signedInEmail !== ADMIN_EMAIL) {
        await logout();
        setError(`Unauthorized account (${signedInEmail || "unknown"}). Please sign in with ${ADMIN_EMAIL}.`);
        return;
      }
      navigate("/admin");
    } catch (err: any) {
      setError(err?.message || "Google sign-in failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (email.trim().toLowerCase() !== ADMIN_EMAIL) {
      setError("Unauthorized email. Only the administrator account can sign in here.");
      return;
    }
    setLoading(true);
    try {
      await loginWithEmail(email.trim(), password);
      navigate("/admin");
    } catch {
      setError("Invalid email/password, or Email/Password sign-in is not enabled in Firebase Console. Use Google Sign-In above or set a password in Firebase Console.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-[85vh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0F172A]/90 p-8 shadow-2xl backdrop-blur-md space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
            <Shield className="h-6 w-6" />
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-100">
            Admin Dashboard Login
          </h1>
          <p className="text-xs text-slate-400">
            Restricted access for administrator ({ADMIN_EMAIL}).
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={loading}
          onClick={handleGoogleAdminLogin}
          className="w-full flex items-center justify-center gap-3 rounded-xl bg-white px-4 py-3 text-xs font-semibold text-slate-900 hover:bg-slate-100 transition-all shadow-md disabled:opacity-60"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24">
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
          <span>Continue with Google (Admin)</span>
        </button>

        <div className="relative flex py-1 items-center">
          <div className="flex-grow border-t border-slate-800" />
          <span className="flex-shrink mx-3 text-[10px] text-slate-500 uppercase tracking-wider font-mono">
            Or Email &amp; Password
          </span>
          <div className="flex-grow border-t border-slate-800" />
        </div>

        <form onSubmit={handleAdminLogin} className="space-y-4">
          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">Admin Email</label>
            <div className="relative">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={ADMIN_EMAIL}
                required
                className="w-full rounded-xl border border-slate-700 bg-[#0B1120] pl-9 pr-3 py-2 text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-300">Password</label>
            <div className="relative">
              <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                required
                className="w-full rounded-xl border border-slate-700 bg-[#0B1120] pl-9 pr-3 py-2 text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-amber-500 px-4 py-3 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors disabled:opacity-60 shadow-lg shadow-amber-500/20"
          >
            Access Admin Command Center
          </button>
        </form>
      </div>
    </div>
  );
};
