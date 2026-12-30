import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ThemeToggleButton } from '../context/ThemeContext';

export type WorkspaceTab = 'desk' | 'feed' | 'backtest' | 'risk';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onAnalyzeSetup: () => void;
  isAnalyzing: boolean;
}

const NAV_ITEMS: { id: WorkspaceTab; label: string }[] = [
  { id: 'desk', label: 'Signal Desk' },
  { id: 'feed', label: 'Market Feed' },
  { id: 'backtest', label: 'Backtester' },
  { id: 'risk', label: 'Risk & Rules' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  onAnalyzeSetup,
  isAnalyzing,
}) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0B1120]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-12 md:h-14 max-w-[1440px] items-center justify-between gap-2 sm:gap-4 md:gap-8 px-3 sm:px-6">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#desk"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('desk');
          }}
          className="flex items-center gap-2 font-display text-base sm:text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded"
        >
          <span className="sd-logo-chip inline-flex items-center">
            <img src="/logo.png" alt="StructureDesk Logo" className="h-6 sm:h-7 w-auto object-contain" />
          </span>
          <span className="hidden xs:inline sm:inline">StructureDesk</span>
        </a>

        {/* Zone 2 (Desktop md+): Single-line navigation links */}
        <nav aria-label="Workspace sections" className="hidden md:flex items-center gap-6 overflow-x-auto no-scrollbar">
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  isActive
                    ? 'text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-sky-400"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Actions + Theme Toggle + User Profile */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <ThemeToggleButton compact />

          <button
            type="button"
            onClick={onAnalyzeSetup}
            disabled={isAnalyzing}
            className="px-2.5 py-1.5 sm:px-4 sm:py-2 text-[11px] sm:text-xs font-semibold text-slate-950 bg-sky-400 rounded-md hover:bg-sky-300 disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
          >
            {isAnalyzing ? (
              'Grading...'
            ) : (
              <>
                <span className="sm:hidden">AI Grade</span>
                <span className="hidden sm:inline">Grade With AI</span>
              </>
            )}
          </button>

          {user && (
            <div className="flex items-center gap-1.5 sm:gap-2 pl-1.5 sm:pl-2 border-l border-slate-800">
              <img
                src={user.photoURL || "/favicon.png"}
                alt=""
                className="h-6 w-6 sm:h-7 sm:w-7 rounded-full border border-slate-700 object-cover"
                referrerPolicy="no-referrer"
              />
              <button
                type="button"
                onClick={() => logout().then(() => navigate("/"))}
                className="text-[11px] sm:text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap"
              >
                <span className="sm:hidden">Out</span>
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Workspace Navigation Row (< md) */}
      <nav
        aria-label="Mobile workspace sections"
        className="flex md:hidden items-center justify-between gap-1 border-t border-slate-800/70 px-2 overflow-x-auto no-scrollbar"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex-1 py-2 px-2 text-center text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive ? 'text-sky-400 font-semibold' : 'text-slate-400'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-sky-400"
                />
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
};
