import React from 'react';
import type { OrderFlowDataQuality } from '../../orderflow/types';

interface DataQualityBadgeProps {
  quality: OrderFlowDataQuality;
  provider?: string;
  compact?: boolean;
}

export const DataQualityBadge: React.FC<DataQualityBadgeProps> = ({
  quality,
  provider,
  compact = false,
}) => {
  const config: Record<
    OrderFlowDataQuality,
    { label: string; shortLabel: string; cls: string; title: string }
  > = {
    real_exchange: {
      label: 'REAL EXCHANGE',
      shortLabel: 'REAL',
      cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      title: provider
        ? `Real centralized exchange order flow from ${provider}`
        : 'Real centralized exchange order flow',
    },
    proxy_exchange: {
      label: 'EXCHANGE PROXY',
      shortLabel: 'PROXY',
      cls: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
      title: provider
        ? `Centralized tokenized-gold exchange proxy (${provider}). Spot XAUUSD is OTC without a single global order book.`
        : 'Centralized exchange proxy feed (Spot XAUUSD is OTC)',
    },
    estimated_ohlcv: {
      label: 'ESTIMATED (OHLCV)',
      shortLabel: 'EST',
      cls: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
      title: provider
        ? `Deterministic calculation estimated from OHLCV candles (${provider}) — not trade-level bid/ask volume.`
        : 'Estimated deterministically from OHLCV candles — not trade-level bid/ask volume.',
    },
    unavailable: {
      label: 'UNAVAILABLE',
      shortLabel: 'N/A',
      cls: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
      title: provider
        ? `Required trade-level or L2 order book data unavailable from ${provider}.`
        : 'Required order flow data unavailable from active provider.',
    },
  };

  const c = config[quality];
  return (
    <span
      title={c.title}
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold tracking-wider whitespace-nowrap ${c.cls}`}
    >
      {compact ? c.shortLabel : c.label}
    </span>
  );
};
