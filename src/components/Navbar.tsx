import React from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { ThemeToggleButton } from "../context/ThemeContext";

export const Navbar: React.FC = () => {
  const { user, loading } = useAuth();

  if (!loading && user) {
    return null; // When logged in, WorkspaceView's TopBar is the sole header
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0B1120]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 sm:h-16 max-w-[1440px] items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6">
        <Link
          to="/"
          className="flex items-center gap-2 font-display text-base sm:text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded"
        >
          <span className="sd-logo-chip inline-flex items-center">
            <img src="/logo.png" alt="StructureDesk Logo" className="h-6 sm:h-7 w-auto object-contain" />
          </span>
          <span>StructureDesk</span>
        </Link>

        <nav aria-label="Main navigation" className="flex items-center gap-3 overflow-x-auto no-scrollbar">
          <Link
            to="/about"
            className="text-xs sm:text-sm font-medium text-slate-300 hover:text-sky-400 transition-colors whitespace-nowrap"
          >
            <span className="sm:hidden">About</span>
            <span className="hidden sm:inline">About &amp; Beta</span>
          </Link>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <ThemeToggleButton compact />
          {loading ? (
            <div className="h-8 w-16 sm:w-20 animate-pulse rounded bg-slate-800" />
          ) : (
            <Link
              to="/login"
              className="rounded-md bg-emerald-500 px-3 py-1.5 sm:px-4 sm:py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 transition-colors whitespace-nowrap"
            >
              Sign In
            </Link>
          )}
        </div>
      </div>
    </header>
  );
};
