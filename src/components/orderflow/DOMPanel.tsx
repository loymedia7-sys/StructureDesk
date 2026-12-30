import React from 'react';
import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import type { OrderBookSnapshot, OrderFlowSettings } from '../../orderflow/types';
import { DataQualityBadge } from './DataQualityBadge';

interface DOMPanelProps {
  dom: OrderBookSnapshot | null;
  decimals: number;
  settings: OrderFlowSettings;
  isLoading: boolean;
  onRefresh: () => void;
  onClose: () => void;
}

function fmtSize(v: number): string {
  if (v >= 1000) return `${(v / 1000).toFixed(2)}K`;
  if (v >= 100) return v.toFixed(1);
  return v.toFixed(3);
}

export const DOMPanel: React.FC<DOMPanelProps> = React.memo(
  ({ dom, decimals, settings, isLoading, onRefresh, onClose }) => {
    const asks = (dom?.asks ?? []).slice(0, 12).reverse(); // Highest ask at top, best ask nearest spread
    const bids = (dom?.bids ?? []).slice(0, 12); // Best bid nearest spread

    const maxLevelSize = Math.max(
      ...asks.map((a) => a.size),
      ...bids.map((b) => b.size),
      1e-6
    );
    const totalDepth = (dom?.totalBidLiquidity ?? 0) + (dom?.totalAskLiquidity ?? 0);
    const bidPct = totalDepth > 0 ? ((dom?.totalBidLiquidity ?? 0) / totalDepth) * 100 : 50;

    return (
      <aside
        aria-label="Depth of Market Order Book"
        data-testid="orderflow-dom-panel"
        className="absolute right-0 top-0 bottom-0 z-40 md:static md:z-auto flex h-full w-[84vw] max-w-[290px] md:w-64 flex-col border-l border-slate-800 bg-[#0D1424] font-mono text-[11px] text-slate-200 shadow-2xl md:shadow-none shrink-0 overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-2.5 py-1.5 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-semibold text-slate-100 text-xs">DOM Book</span>
            {dom && <DataQualityBadge quality={dom.quality} provider={dom.provider} compact />}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh order book"
              title="Refresh L2 Order Book"
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
            >
              <RefreshCw className={`h-3 w-3 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close DOM panel"
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Body */}
        {!dom || dom.quality === 'unavailable' ? (
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            <div className="rounded-md border border-amber-500/30 bg-amber-950/25 p-2.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-amber-300 font-semibold text-[11px]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>L2 Order Book Unavailable</span>
              </div>
              <p className="font-sans text-[11px] leading-relaxed text-slate-300">
                {dom?.note ??
                  'Live Level-2 market depth is not supplied by the active data feed.'}
              </p>
            </div>

            {dom?.bestBid !== null && dom?.bestAsk !== null && dom && (
              <div className="rounded-md border border-slate-800 bg-[#0B1120] p-2.5 space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  Top-of-Book BBO Only
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Best Ask</span>
                  <span style={{ color: settings.colors.bid }} className="font-semibold">
                    {dom.bestAsk.toFixed(decimals)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Best Bid</span>
                  <span style={{ color: settings.colors.ask }} className="font-semibold">
                    {dom.bestBid.toFixed(decimals)}
                  </span>
                </div>
                {dom.spread !== null && (
                  <div className="flex items-center justify-between border-t border-slate-800 pt-1">
                    <span className="text-slate-400">Spread</span>
                    <span className="text-sky-300">{dom.spread.toFixed(decimals)}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Provider Provenance Banner */}
            <div className="border-b border-slate-800/80 bg-[#0B1120]/70 px-2.5 py-1 text-[9.5px] text-slate-400 leading-snug shrink-0">
              <div className="truncate font-medium text-slate-300">{dom.provider}</div>
              {dom.quality === 'proxy_exchange' && (
                <div className="text-sky-400/90">Tokenized Gold Proxy (Spot XAUUSD is OTC)</div>
              )}
            </div>

            {/* Column Headers */}
            <div className="grid grid-cols-3 border-b border-slate-800 px-2.5 py-1 text-[9.5px] uppercase tracking-wider text-slate-500 shrink-0">
              <span>Price</span>
              <span className="text-right">Size</span>
              <span className="text-right">Total</span>
            </div>

            {/* Ladder */}
            <div className="flex-1 overflow-y-auto px-1.5 py-1 space-y-0.5 tabular-nums">
              {/* ASKS (Sellers resting above price) */}
              {asks.map((lvl, idx) => {
                const pct = Math.min(100, (lvl.size / maxLevelSize) * 100);
                return (
                  <div
                    key={`ask-${lvl.price}-${idx}`}
                    className={`relative grid grid-cols-3 items-center rounded px-1.5 py-0.5 text-[10.5px] ${
                      lvl.isLargeWall ? 'ring-1 ring-amber-400/60' : ''
                    }`}
                  >
                    <div
                      className="pointer-events-none absolute inset-y-0 right-0 rounded-r"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: settings.colors.bid,
                        opacity: lvl.isLargeWall ? 0.34 : 0.16,
                      }}
                    />
                    <span
                      className="relative z-10 font-medium"
                      style={{ color: settings.colors.bid }}
                    >
                      {lvl.price.toFixed(decimals)}
                    </span>
                    <span className="relative z-10 text-right text-slate-100">
                      {fmtSize(lvl.size)}
                      {lvl.isLargeWall && (
                        <span className="ml-1 text-[8.5px] font-bold text-amber-300">W</span>
                      )}
                    </span>
                    <span className="relative z-10 text-right text-slate-400">
                      {fmtSize(lvl.cumulative)}
                    </span>
                  </div>
                );
              })}

              {/* Spread / Mid Divider */}
              <div className="my-1 flex items-center justify-between rounded border border-slate-800 bg-[#0B1120] px-2 py-1 text-[10px]">
                <span className="font-semibold text-slate-100">
                  {dom.midPrice !== null ? dom.midPrice.toFixed(decimals) : '—'}
                </span>
                <span className="text-sky-400">
                  Sprd {dom.spread !== null ? dom.spread.toFixed(decimals) : '—'}
                </span>
              </div>

              {/* BIDS (Buyers resting below price) */}
              {bids.map((lvl, idx) => {
                const pct = Math.min(100, (lvl.size / maxLevelSize) * 100);
                return (
                  <div
                    key={`bid-${lvl.price}-${idx}`}
                    className={`relative grid grid-cols-3 items-center rounded px-1.5 py-0.5 text-[10.5px] ${
                      lvl.isLargeWall ? 'ring-1 ring-amber-400/60' : ''
                    }`}
                  >
                    <div
                      className="pointer-events-none absolute inset-y-0 right-0 rounded-r"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: settings.colors.ask,
                        opacity: lvl.isLargeWall ? 0.34 : 0.16,
                      }}
                    />
                    <span
                      className="relative z-10 font-medium"
                      style={{ color: settings.colors.ask }}
                    >
                      {lvl.price.toFixed(decimals)}
                    </span>
                    <span className="relative z-10 text-right text-slate-100">
                      {fmtSize(lvl.size)}
                      {lvl.isLargeWall && (
                        <span className="ml-1 text-[8.5px] font-bold text-amber-300">W</span>
                      )}
                    </span>
                    <span className="relative z-10 text-right text-slate-400">
                      {fmtSize(lvl.cumulative)}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Footer Bid / Ask Liquidity Pressure Gauge */}
            <div className="border-t border-slate-800 bg-[#0B1120] px-2.5 py-1.5 space-y-1 shrink-0">
              <div className="flex items-center justify-between text-[10px]">
                <span style={{ color: settings.colors.ask }}>
                  Bids {bidPct.toFixed(0)}%
                </span>
                <span className="text-slate-400">Ratio {dom.imbalanceRatio.toFixed(2)}x</span>
                <span style={{ color: settings.colors.bid }}>
                  Asks {(100 - bidPct).toFixed(0)}%
                </span>
              </div>
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  style={{
                    width: `${bidPct}%`,
                    backgroundColor: settings.colors.ask,
                  }}
                />
                <div
                  style={{
                    width: `${100 - bidPct}%`,
                    backgroundColor: settings.colors.bid,
                  }}
                />
              </div>
            </div>
          </>
        )}
      </aside>
    );
  }
);

DOMPanel.displayName = 'DOMPanel';
