import React, { useMemo } from 'react';
import { AlertCircle, RotateCcw, TrendingDown, TrendingUp } from 'lucide-react';
import type { CVDResult, OrderFlowSettings } from '../../orderflow/types';
import { DataQualityBadge } from './DataQualityBadge';

interface CVDPanelProps {
  cvd: CVDResult;
  settings: OrderFlowSettings;
  onChangeDisplayMode: (mode: 'line' | 'histogram') => void;
  onResetCvd: () => void;
  onClearReset: () => void;
  hasManualReset: boolean;
}

function fmtVol(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(2)}K`;
  return v.toFixed(2);
}

export const CVDPanel: React.FC<CVDPanelProps> = React.memo(
  ({
    cvd,
    settings,
    onChangeDisplayMode,
    onResetCvd,
    onClearReset,
    hasManualReset,
  }) => {
    const svgWidth = 800;
    const svgHeight = 112;
    const padTop = 10;
    const padBot = 14;
    const plotH = svgHeight - padTop - padBot;

    const chartData = useMemo(() => {
      const pts = cvd.points.slice(-140);
      if (pts.length === 0) return null;

      let minCvd = 0;
      let maxCvd = 0;
      let maxAbsDelta = 1e-6;
      for (const p of pts) {
        if (p.cvd < minCvd) minCvd = p.cvd;
        if (p.cvd > maxCvd) maxCvd = p.cvd;
        const ad = Math.abs(p.delta);
        if (ad > maxAbsDelta) maxAbsDelta = ad;
      }
      const span = Math.max(maxCvd - minCvd, 1e-6);
      const yForCvd = (val: number) => padTop + ((maxCvd - val) / span) * plotH;
      const zeroY = yForCvd(0);

      const stepX = pts.length > 1 ? svgWidth / (pts.length - 1) : svgWidth;
      const polyline = pts
        .map((p, idx) => `${(idx * stepX).toFixed(1)},${yForCvd(p.cvd).toFixed(1)}`)
        .join(' ');

      const areaPath =
        pts.length >= 2
          ? `M 0,${zeroY.toFixed(1)} ` +
            pts.map((p, idx) => `L ${(idx * stepX).toFixed(1)},${yForCvd(p.cvd).toFixed(1)}`).join(' ') +
            ` L ${((pts.length - 1) * stepX).toFixed(1)},${zeroY.toFixed(1)} Z`
          : '';

      const bars = pts.map((p, idx) => {
        const x = idx * stepX;
        const barH = Math.max(1.5, (Math.abs(p.delta) / maxAbsDelta) * (plotH * 0.42));
        const y = p.delta >= 0 ? zeroY - barH : zeroY;
        return { x, y, h: barH, positive: p.delta >= 0, reset: p.sessionReset, time: p.time };
      });

      const divByTime = new Map(cvd.divergences.map((d) => [d.time, d]));
      const divMarkers = pts
        .map((p, idx) => {
          const d = divByTime.get(p.time);
          if (!d) return null;
          return { x: idx * stepX, y: yForCvd(p.cvd), direction: d.direction, summary: d.summary };
        })
        .filter(Boolean) as Array<{
        x: number;
        y: number;
        direction: 'bullish' | 'bearish';
        summary: string;
      }>;

      return { pts, zeroY, polyline, areaPath, bars, divMarkers, stepX, minCvd, maxCvd };
    }, [cvd.points, cvd.divergences]);

    const latestDiv = cvd.divergences[cvd.divergences.length - 1] ?? null;

    return (
      <section
        aria-label="Cumulative Volume Delta panel"
        data-testid="orderflow-cvd-panel"
        className="border-t border-slate-800/90 bg-[#0B1120] px-3 py-2 font-mono text-[11px] text-slate-300"
      >
        {/* Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-semibold text-slate-100">CVD & Delta</span>
            <DataQualityBadge quality={cvd.quality} provider={cvd.provider} />
            <span className="hidden sm:inline truncate text-[10px] text-slate-400">
              {cvd.provider}
            </span>
            {cvd.quality !== 'unavailable' && (
              <>
                <span
                  className={
                    cvd.latestCvd >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'
                  }
                >
                  CVD {cvd.latestCvd >= 0 ? '+' : ''}
                  {fmtVol(cvd.latestCvd)}
                </span>
                <span className="text-slate-400">
                  Bar Δ{' '}
                  <span className={cvd.latestDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                    {cvd.latestDelta >= 0 ? '+' : ''}
                    {fmtVol(cvd.latestDelta)}
                  </span>
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {latestDiv && (
              <span
                title={latestDiv.summary}
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                  latestDiv.direction === 'bullish'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                }`}
              >
                {latestDiv.direction === 'bullish' ? (
                  <TrendingUp className="h-3 w-3" />
                ) : (
                  <TrendingDown className="h-3 w-3" />
                )}
                {latestDiv.direction === 'bullish' ? 'Bull Div' : 'Bear Div'}
              </span>
            )}

            <div className="flex items-center rounded border border-slate-800 bg-[#0F172A] p-0.5 text-[10px]">
              <button
                type="button"
                onClick={() => onChangeDisplayMode('line')}
                className={`rounded px-1.5 py-0.5 transition-colors ${
                  settings.cvdDisplayMode === 'line'
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Line
              </button>
              <button
                type="button"
                onClick={() => onChangeDisplayMode('histogram')}
                className={`rounded px-1.5 py-0.5 transition-colors ${
                  settings.cvdDisplayMode === 'histogram'
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Hist
              </button>
            </div>

            <button
              type="button"
              onClick={hasManualReset ? onClearReset : onResetCvd}
              title={hasManualReset ? 'Restore full CVD window' : 'Reset CVD from recent bars'}
              className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/90 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-sky-500/50 hover:text-sky-300"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{hasManualReset ? 'Full' : 'Reset'}</span>
            </button>
          </div>
        </div>

        {/* Body: Unavailable message OR crisp responsive SVG CVD Chart */}
        {cvd.quality === 'unavailable' || !chartData ? (
          <div className="flex items-center gap-2 rounded border border-dashed border-slate-800 bg-[#0F172A]/60 px-3 py-3 text-[11px] text-slate-400">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              {cvd.unavailableReason ??
                'Classified buy/sell trade volume is unavailable for this instrument.'}
            </span>
          </div>
        ) : (
          <div className="relative h-28 w-full overflow-hidden rounded border border-slate-800/80 bg-[#0D1424]/70">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              preserveAspectRatio="none"
              className="h-full w-full"
            >
              {/* Zero line */}
              <line
                x1={0}
                y1={chartData.zeroY}
                x2={svgWidth}
                y2={chartData.zeroY}
                stroke="rgba(148, 163, 184, 0.3)"
                strokeWidth={1}
                strokeDasharray="4 4"
              />

              {/* Session reset vertical markers */}
              {chartData.bars.map((b, i) =>
                b.reset ? (
                  <line
                    key={`rst-${i}`}
                    x1={b.x}
                    y1={0}
                    x2={b.x}
                    y2={svgHeight}
                    stroke="rgba(56, 189, 248, 0.35)"
                    strokeWidth={1}
                    strokeDasharray="2 3"
                  />
                ) : null
              )}

              {/* Delta Histogram Bars */}
              {chartData.bars.map((b, i) => (
                <rect
                  key={`bar-${i}`}
                  x={Math.max(0, b.x - Math.max(1.5, chartData.stepX * 0.32))}
                  y={b.y}
                  width={Math.max(2, chartData.stepX * 0.64)}
                  height={b.h}
                  fill={
                    b.positive
                      ? settings.colors.positiveDelta
                      : settings.colors.negativeDelta
                  }
                  fillOpacity={settings.cvdDisplayMode === 'histogram' ? 0.78 : 0.28}
                />
              ))}

              {/* CVD Cumulative Line + subtle area */}
              {settings.cvdDisplayMode === 'line' && chartData.polyline && (
                <>
                  <path
                    d={chartData.areaPath}
                    fill={
                      cvd.latestCvd >= 0
                        ? settings.colors.positiveDelta
                        : settings.colors.negativeDelta
                    }
                    fillOpacity={0.12}
                  />
                  <polyline
                    fill="none"
                    stroke={
                      cvd.latestCvd >= 0
                        ? settings.colors.positiveDelta
                        : settings.colors.negativeDelta
                    }
                    strokeWidth={1.8}
                    points={chartData.polyline}
                  />
                </>
              )}

              {/* Price/CVD Divergence Dots */}
              {chartData.divMarkers.map((dm, idx) => (
                <circle
                  key={`div-${idx}`}
                  cx={dm.x}
                  cy={dm.y}
                  r={3.8}
                  fill={
                    dm.direction === 'bullish'
                      ? settings.colors.positiveDelta
                      : settings.colors.negativeDelta
                  }
                  stroke="#0B1120"
                  strokeWidth={1.4}
                >
                  <title>{dm.summary}</title>
                </circle>
              ))}
            </svg>

            {/* Right-side min/max labels */}
            <div className="pointer-events-none absolute right-1.5 top-1 text-[9.5px] text-slate-400">
              {fmtVol(chartData.maxCvd)}
            </div>
            <div className="pointer-events-none absolute right-1.5 bottom-1 text-[9.5px] text-slate-400">
              {fmtVol(chartData.minCvd)}
            </div>
            <div className="pointer-events-none absolute left-1.5 bottom-1 text-[9.5px] text-slate-500">
              Session Reset: {settings.cvdSessionReset.replace('_', ' ').toUpperCase()} · Buy{' '}
              {fmtVol(cvd.sessionTotalBuy)} / Sell {fmtVol(cvd.sessionTotalSell)}
            </div>
          </div>
        )}
      </section>
    );
  }
);

CVDPanel.displayName = 'CVDPanel';
