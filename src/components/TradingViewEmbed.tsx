import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import type { MarketSymbol, Timeframe } from '../ict/types';
import { ThemeToggleButton, useTheme } from '../context/ThemeContext';

interface TradingViewEmbedProps {
  symbol: MarketSymbol;
  timeframe: Timeframe;
}

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

function mapToTradingViewSymbol(symbol: MarketSymbol): string {
  switch (symbol) {
    case 'XAUUSD':
      return 'OANDA:XAUUSD';
    case 'EURUSD':
      return 'OANDA:EURUSD';
    case 'GBPUSD':
      return 'OANDA:GBPUSD';
    case 'USDJPY':
      return 'OANDA:USDJPY';
    case 'BTCUSDT':
      return 'BINANCE:BTCUSDT';
    case 'US500':
      return 'OANDA:SPX500USD';
    case 'NAS100':
      return 'OANDA:NAS100USD';
  }
}

function mapToTradingViewInterval(tf: Timeframe): string {
  switch (tf) {
    case '1m':
      return '1';
    case '5m':
      return '5';
    case '15m':
      return '15';
    case '30m':
      return '30';
    case '1H':
      return '60';
    case '2H':
      return '120';
    case '4H':
      return '240';
    case '1D':
      return 'D';
    case '1W':
      return 'W';
    case '1M':
      return 'M';
  }
}

export const TradingViewEmbed: React.FC<TradingViewEmbedProps> = ({
  symbol,
  timeframe,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const loadedKeyRef = useRef<string | null>(null);

  const { theme } = useTheme();
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isFallbackFullscreen, setIsFallbackFullscreen] = useState(false);

  const isFullscreen = isNativeFullscreen || isFallbackFullscreen;
  const tvSymbol = mapToTradingViewSymbol(symbol);
  const tvInterval = mapToTradingViewInterval(timeframe);

  // Mount/re-mount TradingView widget ONLY when symbol, timeframe, or theme changes (never on fullscreen toggle)
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const widgetKey = `${tvSymbol}:${tvInterval}:${theme}`;
    if (loadedKeyRef.current === widgetKey && container.childElementCount > 0) {
      return;
    }

    loadedKeyRef.current = widgetKey;
    container.innerHTML = '';

    const widgetHost = document.createElement('div');
    widgetHost.className = 'tradingview-widget-container__widget h-full w-full';
    container.appendChild(widgetHost);

    const script = document.createElement('script');
    script.src =
      'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.type = 'text/javascript';
    script.async = true;
    script.innerHTML = JSON.stringify({
      autosize: true,
      symbol: tvSymbol,
      interval: tvInterval,
      timezone: 'Etc/UTC',
      theme,
      style: '1',
      locale: 'en',
      backgroundColor: theme === 'light' ? 'rgba(255, 255, 255, 1)' : 'rgba(11, 17, 32, 1)',
      gridColor: theme === 'light' ? 'rgba(203, 213, 225, 0.6)' : 'rgba(30, 41, 59, 0.45)',
      hide_top_toolbar: false,
      hide_legend: false,
      allow_symbol_change: false,
      save_image: false,
      calendar: false,
      support_host: 'https://www.tradingview.com',
    });

    container.appendChild(script);

    return () => {
      loadedKeyRef.current = null;
      container.innerHTML = '';
    };
  }, [tvSymbol, tvInterval, theme]);

  // Synchronize Browser Fullscreen API and ESC key
  useEffect(() => {
    const doc = document as WebkitDocument;
    const handleFullscreenChange = () => {
      const fsEl = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
      const active = fsEl === wrapperRef.current;
      setIsNativeFullscreen(active);
      if (!active) {
        setIsFallbackFullscreen(false);
      }
      // Notify embedded TradingView iframe to recalculate dimensions cleanly
      window.dispatchEvent(new Event('resize'));
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFallbackFullscreen) {
        setIsFallbackFullscreen(false);
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFallbackFullscreen]);

  // Prevent background page scroll while in CSS fallback fullscreen
  useEffect(() => {
    if (!isFallbackFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.dispatchEvent(new Event('resize'));
    return () => {
      document.body.style.overflow = prevOverflow;
      window.dispatchEvent(new Event('resize'));
    };
  }, [isFallbackFullscreen]);

  const handleToggleFullscreen = async () => {
    const wrapper = wrapperRef.current as WebkitElement | null;
    const doc = document as WebkitDocument;
    if (!wrapper) return;

    if (isFullscreen) {
      if (doc.fullscreenElement) {
        try {
          await doc.exitFullscreen();
        } catch {
          // ignore
        }
      } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
        try {
          await doc.webkitExitFullscreen();
        } catch {
          // ignore
        }
      }
      setIsNativeFullscreen(false);
      setIsFallbackFullscreen(false);
      window.dispatchEvent(new Event('resize'));
      return;
    }

    try {
      if (wrapper.requestFullscreen) {
        await wrapper.requestFullscreen();
        return;
      }
      if (wrapper.webkitRequestFullscreen) {
        await wrapper.webkitRequestFullscreen();
        return;
      }
    } catch {
      // Fallback for iOS Safari / restricted iframes
    }
    setIsFallbackFullscreen(true);
  };

  return (
    <div
      ref={wrapperRef}
      data-testid="tradingview-wrapper"
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      className={
        isFallbackFullscreen
          ? 'fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#0B1120]'
          : isNativeFullscreen
          ? 'flex h-full w-full flex-col overflow-hidden bg-[#0B1120]'
          : 'relative flex flex-col overflow-hidden rounded-md border border-slate-800 bg-[#0B1120]'
      }
    >
      {/* Top Toolbar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0F172A]/90 px-3 py-1.5 text-xs text-slate-300 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono font-semibold text-slate-100 whitespace-nowrap">
            {tvSymbol}
          </span>
          <span className="font-mono text-sky-400 whitespace-nowrap">{timeframe}</span>
          <span className="hidden sm:inline truncate text-[11px] text-slate-400">
            · TradingView Display Widget
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <ThemeToggleButton compact />
          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen (ESC)' : 'Fullscreen chart'}
            className="inline-flex items-center justify-center rounded border border-slate-700/80 bg-slate-900/90 p-1.5 text-slate-300 hover:border-emerald-500/50 hover:bg-slate-800 hover:text-emerald-400 transition-colors shrink-0"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Responsive Widget Surface */}
      <div
        className={
          isFullscreen
            ? 'relative flex-1 min-h-0 w-full'
            : 'relative h-[460px] w-full'
        }
      >
        <div
          ref={containerRef}
          className="tradingview-widget-container h-full w-full"
          data-testid="tradingview-embed"
        />
      </div>
    </div>
  );
};
