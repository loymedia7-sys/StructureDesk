import React from 'react';
import { Activity, AlertCircle, CheckCircle2, Layers, ShieldAlert, TrendingDown, TrendingUp } from 'lucide-react';
import type {
  FootprintResult,
  OrderFlowMSNRConfluence,
  OrderFlowSignal,
  VolumeProfileResult,
} from '../../orderflow/types';
import { DataQualityBadge } from './DataQualityBadge';

interface OrderFlowConfluencePanelProps {
  confluence: OrderFlowMSNRConfluence;
  signals: OrderFlowSignal[];
  footprint: FootprintResult;
  volumeProfile: VolumeProfileResult;
  decimals: number;
}

export const OrderFlowConfluencePanel: React.FC<OrderFlowConfluencePanelProps> = React.memo(
  ({ confluence, signals, footprint, volumeProfile, decimals }) => {
    const biasColor =
      confluence.overallBias === 'bullish'
        ? 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10'
        : confluence.overallBias === 'bearish'
        ? 'text-rose-400 border-rose-500/40 bg-rose-500/10'
        : 'text-slate-300 border-slate-700 bg-slate-800/60';

    return (
      <section
        aria-label="Order Flow and MSNR Confluence Analysis"
        data-testid="orderflow-confluence-panel"
        className="border-t border-slate-800/90 bg-[#0D1424] px-3 py-2.5 text-xs text-slate-200 space-y-2.5"
      >
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="h-3.5 w-3.5 text-sky-400" />
            <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-100">
              Order Flow + MSNR & Structure Confluence
            </span>
            <DataQualityBadge quality={confluence.dataQualitySummary} />
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px]">
            <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${biasColor}`}>
              {confluence.overallBias === 'bullish' ? (
                <TrendingUp className="h-3 w-3" />
              ) : confluence.overallBias === 'bearish' ? (
                <TrendingDown className="h-3 w-3" />
              ) : (
                <Activity className="h-3 w-3" />
              )}
              {confluence.overallBias.toUpperCase()} · {confluence.confluenceScore}%
            </span>
          </div>
        </div>

        <p className="text-[11px] text-slate-400 leading-snug">{confluence.summary}</p>

        {/* Structure / MSNR / Order Flow Breakdown Grid */}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
          {confluence.items.map((item) => {
            const statusStyle =
              item.status === 'aligned'
                ? 'border-emerald-500/30 bg-emerald-950/20'
                : item.status === 'conflicting'
                ? 'border-rose-500/30 bg-rose-950/20'
                : item.status === 'unavailable'
                ? 'border-amber-500/30 bg-amber-950/20'
                : 'border-slate-800 bg-[#0B1120]/70';

            return (
              <div
                key={item.id}
                className={`rounded border px-2.5 py-2 space-y-0.5 ${statusStyle}`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-mono text-[10.5px] font-semibold text-slate-100 truncate">
                    {item.title}
                  </span>
                  {item.status === 'aligned' ? (
                    <CheckCircle2 className="h-3 w-3 text-emerald-400 shrink-0" />
                  ) : item.status === 'unavailable' ? (
                    <ShieldAlert className="h-3 w-3 text-amber-400 shrink-0" />
                  ) : (
                    <AlertCircle className="h-3 w-3 text-slate-500 shrink-0" />
                  )}
                </div>
                <p className="text-[10.5px] text-slate-400 leading-snug">{item.detail}</p>
              </div>
            );
          })}
        </div>

        {/* Active Order Flow Signals Strip + Volume Profile Key Levels */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
              Signals:
            </span>
            {signals.length === 0 ? (
              <span className="text-[10.5px] text-slate-500">
                No active imbalances, absorption, or divergences in current window.
              </span>
            ) : (
              signals.slice(0, 6).map((sig) => (
                <span
                  key={sig.id}
                  title={sig.detail}
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                    sig.direction === 'bullish'
                      ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      : sig.direction === 'bearish'
                      ? 'border-rose-500/35 bg-rose-500/10 text-rose-300'
                      : 'border-sky-500/35 bg-sky-500/10 text-sky-300'
                  }`}
                >
                  {sig.label}
                </span>
              ))
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-slate-400">
            {volumeProfile.pocPrice !== null && (
              <span>
                POC <strong className="text-amber-300">{volumeProfile.pocPrice.toFixed(decimals)}</strong>
              </span>
            )}
            {footprint.coveredTradeCount > 0 && (
              <span>
                Footprint Trades <strong className="text-sky-300">{footprint.coveredTradeCount}</strong>
              </span>
            )}
          </div>
        </div>
      </section>
    );
  }
);

OrderFlowConfluencePanel.displayName = 'OrderFlowConfluencePanel';
