import type { IChartApi, ISeriesApi, SeriesType, UTCTimestamp } from 'lightweight-charts';
import type {
  CandleLotBubblesResult,
  FootprintResult,
  HeatmapBucketSnapshot,
  OrderBookSnapshot,
  OrderFlowSettings,
  OrderFlowSignal,
  VolumeProfileResult,
} from '../../orderflow/types';
import type { ThemeMode } from '../../context/ThemeContext';

function formatCompactVol(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1000000) return `${(v / 1000000).toFixed(1)}M`;
  if (abs >= 1000) return `${(v / 1000).toFixed(1)}K`;
  if (abs >= 100) return v.toFixed(0);
  if (abs >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface DrawOrderFlowCanvasParams {
  ctx: CanvasRenderingContext2D;
  chart: IChartApi;
  series: ISeriesApi<SeriesType>;
  plotRight: number;
  plotBottom: number;
  decimals: number;
  theme: ThemeMode;
  settings: OrderFlowSettings;
  footprint: FootprintResult;
  candleBubbles: CandleLotBubblesResult;
  dom: OrderBookSnapshot | null;
  volumeProfile: VolumeProfileResult;
  heatmapSnapshots: HeatmapBucketSnapshot[];
  signals: OrderFlowSignal[];
}

/**
 * Render active Order Flow visual layers (Liquidity Heatmap, Resting Buy/Sell Limit Walls,
 * Volume Profile + POC/VAH/VAL + Developing POC, Footprint cells, Candle Lot Order Circles,
 * and Order Flow Signals) directly on the chart overlay canvas at 60fps.
 */
export function drawOrderFlowCanvas(params: DrawOrderFlowCanvasParams): void {
  const {
    ctx,
    chart,
    series,
    plotRight,
    plotBottom,
    decimals,
    theme,
    settings,
    footprint,
    candleBubbles,
    dom,
    volumeProfile,
    heatmapSnapshots,
    signals,
  } = params;

  const isLight = theme === 'light';
  const timeScale = chart.timeScale();
  const { views, colors } = settings;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, plotRight, plotBottom);
  ctx.clip();

  // ─── 1. LIQUIDITY HEATMAP (Real L2 resting liquidity snapshots over time) ───
  if (views.liquidityHeatmap && heatmapSnapshots.length > 0) {
    const colCount = heatmapSnapshots.length;
    const latestSnap = heatmapSnapshots[colCount - 1];
    const recentPrices = [
      ...latestSnap.bids.map((b) => b.price),
      ...latestSnap.asks.map((a) => a.price),
    ];
    let avgBandH = 4;
    if (recentPrices.length >= 2) {
      const yA = series.priceToCoordinate(recentPrices[0]);
      const yB = series.priceToCoordinate(recentPrices[1]);
      if (yA !== null && yB !== null) {
        avgBandH = Math.max(2.5, Math.min(14, Math.abs(yB - yA)));
      }
    }

    // Draw each historical snapshot column right-to-left anchored from latest candle or right edge
    const colW = Math.max(10, Math.min(36, Math.floor((plotRight * 0.45) / Math.max(colCount, 1))));
    const baseRight = plotRight - (views.volumeProfile ? Math.min(140, plotRight * 0.22) : 6);

    for (let i = 0; i < colCount; i++) {
      const snap = heatmapSnapshots[i];
      const timeX = timeScale.timeToCoordinate(snap.timeSec as UTCTimestamp);
      const xStart =
        timeX !== null
          ? timeX - colW / 2
          : baseRight - (colCount - i) * colW;
      if (xStart + colW < 0 || xStart > plotRight) continue;

      const maxSz = Math.max(snap.maxSize, 1e-6);

      for (const bid of snap.bids) {
        const y = series.priceToCoordinate(bid.price);
        if (y === null || y < -10 || y > plotBottom + 10) continue;
        const intensity = Math.min(1, bid.size / maxSz);
        const alpha = 0.08 + intensity * 0.46;
        ctx.fillStyle =
          intensity >= 0.7
            ? `rgba(250, 204, 21, ${Math.min(0.65, alpha + 0.15)})` // Large resting liquidity glow
            : hexToRgba(colors.ask, alpha);
        ctx.fillRect(xStart, y - avgBandH / 2, colW - 1, avgBandH);
      }

      for (const ask of snap.asks) {
        const y = series.priceToCoordinate(ask.price);
        if (y === null || y < -10 || y > plotBottom + 10) continue;
        const intensity = Math.min(1, ask.size / maxSz);
        const alpha = 0.08 + intensity * 0.46;
        ctx.fillStyle =
          intensity >= 0.7
            ? `rgba(251, 146, 60, ${Math.min(0.65, alpha + 0.15)})`
            : hexToRgba(colors.bid, alpha);
        ctx.fillRect(xStart, y - avgBandH / 2, colW - 1, avgBandH);
      }
    }
  }

  // ─── 2. VOLUME PROFILE (Horizontal Histogram + VAH / VAL / POC + Developing POC) ───
  if (views.volumeProfile && volumeProfile.quality !== 'unavailable' && volumeProfile.rows.length > 0) {
    const maxRowVol = Math.max(...volumeProfile.rows.map((r) => r.totalVolume), 1e-9);
    const maxBarWidth = Math.min(132, Math.max(64, plotRight * 0.2));

    // Value Area subtle background band
    if (volumeProfile.vahPrice !== null && volumeProfile.valPrice !== null) {
      const yVah = series.priceToCoordinate(volumeProfile.vahPrice);
      const yVal = series.priceToCoordinate(volumeProfile.valPrice);
      if (yVah !== null && yVal !== null) {
        const topY = Math.min(yVah, yVal);
        const bandH = Math.max(2, Math.abs(yVal - yVah));
        ctx.fillStyle = hexToRgba(colors.valueArea, isLight ? 0.09 : 0.06);
        ctx.fillRect(0, topY, plotRight, bandH);

        // VAH & VAL dashed boundary lines
        ctx.strokeStyle = hexToRgba(colors.valueArea, 0.72);
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(0, yVah);
        ctx.lineTo(plotRight, yVah);
        ctx.moveTo(0, yVal);
        ctx.lineTo(plotRight, yVal);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = '600 9.5px "JetBrains Mono", monospace';
        ctx.fillStyle = colors.valueArea;
        ctx.fillText(`VAH ${volumeProfile.vahPrice.toFixed(decimals)}`, 8, Math.max(12, yVah - 3));
        ctx.fillText(
          `VAL ${volumeProfile.valPrice.toFixed(decimals)}`,
          8,
          Math.min(plotBottom - 4, yVal + 11)
        );
      }
    }

    // Horizontal histogram bars anchored to right edge of plot
    for (const row of volumeProfile.rows) {
      const yTop = series.priceToCoordinate(row.priceHigh);
      const yBot = series.priceToCoordinate(row.priceLow);
      if (yTop === null || yBot === null) continue;
      const top = Math.min(yTop, yBot);
      const h = Math.max(2, Math.abs(yBot - yTop) - 1);
      const totalW = (row.totalVolume / maxRowVol) * maxBarWidth;
      if (totalW < 1) continue;

      const buyFrac = row.totalVolume > 0 ? row.buyVolume / row.totalVolume : 0.5;
      const buyW = totalW * buyFrac;
      const sellW = Math.max(0, totalW - buyW);
      const baseAlpha = row.isPoc ? 0.85 : row.inValueArea ? 0.5 : 0.22;

      // Sell segment (left portion of bar)
      ctx.fillStyle = row.isPoc
        ? hexToRgba(colors.poc, 0.85)
        : hexToRgba(colors.bid, baseAlpha);
      ctx.fillRect(plotRight - totalW, top, sellW, h);

      // Buy segment (right portion adjacent to price axis)
      ctx.fillStyle = row.isPoc
        ? hexToRgba(colors.poc, 0.95)
        : hexToRgba(colors.ask, baseAlpha);
      ctx.fillRect(plotRight - buyW, top, buyW, h);

      // Highlight HVN / LVN indicator ticks on the left edge of the histogram
      if (row.nodeType === 'hvn' && !row.isPoc) {
        ctx.fillStyle = hexToRgba(colors.poc, 0.65);
        ctx.fillRect(plotRight - totalW - 3, top, 2, h);
      }
    }

    // POC Horizontal Line
    if (volumeProfile.pocPrice !== null) {
      const yPoc = series.priceToCoordinate(volumeProfile.pocPrice);
      if (yPoc !== null && yPoc >= 4 && yPoc <= plotBottom - 4) {
        ctx.strokeStyle = colors.poc;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, yPoc);
        ctx.lineTo(plotRight, yPoc);
        ctx.stroke();

        const pocText = `POC ${volumeProfile.pocPrice.toFixed(decimals)}`;
        ctx.font = '700 10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(pocText).width;
        ctx.fillStyle = colors.poc;
        ctx.fillRect(6, yPoc - 14, tw + 8, 13);
        ctx.fillStyle = '#0B1120';
        ctx.fillText(pocText, 10, yPoc - 4);
      }
    }

    // Developing POC stepped path across time
    if (settings.showDevelopingPoc && volumeProfile.developingPoc.length >= 2) {
      ctx.strokeStyle = hexToRgba(colors.poc, 0.72);
      ctx.lineWidth = 1.25;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      let started = false;
      for (const pt of volumeProfile.developingPoc) {
        const x = timeScale.timeToCoordinate(pt.time as UTCTimestamp);
        const y = series.priceToCoordinate(pt.price);
        if (x === null || y === null) continue;
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // ─── 3. FOOTPRINT CHART (Bid x Ask / Volume / Delta inside each covered candle) ───
  if (views.footprint && footprint.quality !== 'unavailable' && footprint.candles.length > 0) {
    // Estimate pixel bar spacing to size footprint cells cleanly
    let barSpacing = 44;
    if (footprint.candles.length >= 2) {
      const a = timeScale.timeToCoordinate(footprint.candles[footprint.candles.length - 2].time as UTCTimestamp);
      const b = timeScale.timeToCoordinate(footprint.candles[footprint.candles.length - 1].time as UTCTimestamp);
      if (a !== null && b !== null && Math.abs(b - a) > 2) {
        barSpacing = Math.abs(b - a);
      }
    }

    const cellW = Math.max(22, Math.min(84, barSpacing * 0.88));
    const showCellText = cellW >= 34;

    for (const fc of footprint.candles) {
      const cx = timeScale.timeToCoordinate(fc.time as UTCTimestamp);
      if (cx === null || cx + cellW / 2 < 0 || cx - cellW / 2 > plotRight) continue;

      const maxRowVol = Math.max(...fc.rows.map((r) => r.totalVolume), 1e-9);
      const yStepSample =
        fc.rows.length >= 2
          ? Math.abs(
              (series.priceToCoordinate(fc.rows[1].price) ?? 0) -
                (series.priceToCoordinate(fc.rows[0].price) ?? 0)
            )
          : 12;
      const rowH = Math.max(7, Math.min(18, yStepSample > 1 ? yStepSample - 1 : 12));
      const leftX = cx - cellW / 2;

      for (const row of fc.rows) {
        const y = series.priceToCoordinate(row.price);
        if (y === null || y < 6 || y > plotBottom - 26) continue;

        const topY = y - rowH / 2;
        const fillStrength = Math.min(0.82, 0.14 + (row.totalVolume / maxRowVol) * 0.62);

        if (settings.footprintMode === 'bid_ask') {
          const halfW = cellW / 2;
          // Left half: Bid (aggressive sells)
          ctx.fillStyle = row.sellImbalance
            ? hexToRgba(colors.sellImbalance, 0.72)
            : hexToRgba(colors.bid, fillStrength * 0.65);
          ctx.fillRect(leftX, topY, halfW - 0.5, rowH);

          // Right half: Ask (aggressive buys)
          ctx.fillStyle = row.buyImbalance
            ? hexToRgba(colors.buyImbalance, 0.72)
            : hexToRgba(colors.ask, fillStrength * 0.65);
          ctx.fillRect(cx + 0.5, topY, halfW - 0.5, rowH);

          if (showCellText && rowH >= 10) {
            ctx.font = row.buyImbalance || row.sellImbalance
              ? '700 8.5px "JetBrains Mono", monospace'
              : '500 8.5px "JetBrains Mono", monospace';
            ctx.fillStyle = isLight ? '#0F172A' : '#F8FAFC';
            ctx.textAlign = 'right';
            ctx.fillText(formatCompactVol(row.bidVolume), cx - 2, y + 3);
            ctx.textAlign = 'left';
            ctx.fillText(formatCompactVol(row.askVolume), cx + 2, y + 3);
          }
        } else if (settings.footprintMode === 'delta') {
          const isPos = row.delta >= 0;
          ctx.fillStyle = hexToRgba(
            isPos ? colors.positiveDelta : colors.negativeDelta,
            fillStrength
          );
          ctx.fillRect(leftX, topY, cellW, rowH);

          if (showCellText && rowH >= 10) {
            ctx.font = '600 8.5px "JetBrains Mono", monospace';
            ctx.fillStyle = isLight ? '#0F172A' : '#F8FAFC';
            ctx.textAlign = 'center';
            ctx.fillText(`${isPos ? '+' : ''}${formatCompactVol(row.delta)}`, cx, y + 3);
          }
        } else {
          // Volume footprint mode
          const barW = Math.max(4, (row.totalVolume / maxRowVol) * cellW);
          ctx.fillStyle = hexToRgba(
            row.delta >= 0 ? colors.ask : colors.bid,
            fillStrength
          );
          ctx.fillRect(leftX, topY, barW, rowH);

          if (showCellText && rowH >= 10) {
            ctx.font = '600 8.5px "JetBrains Mono", monospace';
            ctx.fillStyle = isLight ? '#0F172A' : '#F8FAFC';
            ctx.textAlign = 'center';
            ctx.fillText(formatCompactVol(row.totalVolume), cx, y + 3);
          }
        }

        // Highlight candle POC row with amber outline
        if (row.isPoc) {
          ctx.strokeStyle = colors.poc;
          ctx.lineWidth = 1.3;
          ctx.strokeRect(leftX, topY, cellW, rowH);
        }
      }

      // Candle-level Delta & Total Volume footer badge at bottom of plot
      ctx.textAlign = 'center';
      ctx.font = '600 8.5px "JetBrains Mono", monospace';
      const deltaColor = fc.delta >= 0 ? colors.positiveDelta : colors.negativeDelta;
      ctx.fillStyle = isLight ? 'rgba(248,250,252,0.92)' : 'rgba(11,17,32,0.88)';
      ctx.fillRect(leftX, plotBottom - 24, cellW, 22);
      ctx.strokeStyle = hexToRgba(deltaColor, 0.5);
      ctx.lineWidth = 0.8;
      ctx.strokeRect(leftX, plotBottom - 24, cellW, 22);

      ctx.fillStyle = deltaColor;
      ctx.fillText(
        `${fc.delta >= 0 ? '+' : ''}${formatCompactVol(fc.delta)}`,
        cx,
        plotBottom - 14
      );
      ctx.fillStyle = isLight ? '#475569' : '#94A3B8';
      ctx.fillText(formatCompactVol(fc.totalVolume), cx, plotBottom - 5);
      ctx.textAlign = 'left';
    }
  }

  // ─── 3b. RESTING BUY LIMIT / SELL LIMIT WALLS (Real / Proxy L2 Order Book on Chart) ───
  if (views.limitOrders && dom && dom.quality !== 'unavailable') {
    const maxLevels = Math.max(2, Math.min(15, settings.limitWallLevels || 8));
    const topBids = [...dom.bids]
      .sort((a, b) => (a.isLargeWall === b.isLargeWall ? b.size - a.size : a.isLargeWall ? -1 : 1))
      .slice(0, maxLevels);
    const topAsks = [...dom.asks]
      .sort((a, b) => (a.isLargeWall === b.isLargeWall ? b.size - a.size : a.isLargeWall ? -1 : 1))
      .slice(0, maxLevels);

    const maxWallSize = Math.max(
      ...topBids.map((b) => b.size),
      ...topAsks.map((a) => a.size),
      1e-6
    );
    const wallRightEdge = plotRight - (views.volumeProfile ? Math.min(144, plotRight * 0.22) : 6);
    const wallMaxBarW = Math.min(130, plotRight * 0.22);
    const rayStartX = Math.max(12, wallRightEdge - Math.min(260, plotRight * 0.42));

    const drawLimitLevel = (
      price: number,
      size: number,
      isLargeWall: boolean,
      side: 'buy_limit' | 'sell_limit'
    ) => {
      const y = series.priceToCoordinate(price);
      if (y === null || y < 10 || y > plotBottom - 16) return;

      const isBuy = side === 'buy_limit';
      const accent = isBuy ? colors.ask : colors.bid;
      const strength = Math.max(0.18, Math.min(1, size / maxWallSize));
      const barW = Math.max(18, strength * wallMaxBarW);
      const barH = isLargeWall ? 13 : 9;

      // Subtle shaded liquidity bar anchored to right edge
      ctx.fillStyle = hexToRgba(accent, isLargeWall ? 0.28 : 0.14);
      ctx.fillRect(wallRightEdge - barW, y - barH / 2, barW, barH);

      // Horizontal limit order line
      ctx.strokeStyle = hexToRgba(accent, isLargeWall ? 0.88 : 0.45);
      ctx.lineWidth = isLargeWall ? 1.5 : 1;
      ctx.setLineDash(isLargeWall ? [] : [4, 4]);
      ctx.beginPath();
      ctx.moveTo(rayStartX, y);
      ctx.lineTo(wallRightEdge, y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Pill label: BUY LIMIT · <lots> / SELL LIMIT · <lots>
      const tag = `${isBuy ? 'BUY LIMIT' : 'SELL LIMIT'} · ${formatCompactVol(size)}`;
      ctx.font = isLargeWall
        ? '700 9px "JetBrains Mono", monospace'
        : '500 8.5px "JetBrains Mono", monospace';
      const tw = ctx.measureText(tag).width;
      const pillX = Math.max(8, wallRightEdge - tw - 10);
      ctx.fillStyle = isLight ? 'rgba(255,255,255,0.92)' : 'rgba(11,17,32,0.88)';
      ctx.fillRect(pillX - 3, y - 6.5, tw + 6, 13);
      ctx.strokeStyle = hexToRgba(accent, isLargeWall ? 0.85 : 0.45);
      ctx.lineWidth = 0.85;
      ctx.strokeRect(pillX - 3, y - 6.5, tw + 6, 13);
      ctx.fillStyle = accent;
      ctx.fillText(tag, pillX, y + 3);
    };

    for (const b of topBids) {
      drawLimitLevel(b.price, b.size, b.isLargeWall, 'buy_limit');
    }
    for (const a of topAsks) {
      drawLimitLevel(a.price, a.size, a.isLargeWall, 'sell_limit');
    }
  }

  // ─── 3c. CANDLE LOT ORDER CIRCLES (Per-Candle Buy/Sell Lot Bubbles) ───
  if (views.candleBubbles && candleBubbles.quality !== 'unavailable' && candleBubbles.bubbles.length > 0) {
    const scale = Math.max(0.5, Math.min(2.0, settings.bubbleScale || 1.0));
    const minR = 6 * scale;
    const maxR = 21 * scale;

    for (const b of candleBubbles.bubbles) {
      const cx = timeScale.timeToCoordinate(b.time as UTCTimestamp);
      const cy = series.priceToCoordinate(b.price);
      if (
        cx === null ||
        cy === null ||
        cx < -maxR ||
        cx > plotRight + maxR ||
        cy < 6 ||
        cy > plotBottom - 6
      ) {
        continue;
      }

      const r = minR + Math.sqrt(b.intensity) * (maxR - minR);
      const isBuy = b.side === 'buy';
      const accent = isBuy ? colors.ask : colors.bid;
      const fillAlpha = 0.24 + b.intensity * 0.34;

      // Soft outer halo for large lot orders
      if (b.intensity >= 0.55) {
        ctx.beginPath();
        ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(accent, 0.14);
        ctx.fill();
      }

      // Main circle fill + crisp border
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(accent, fillAlpha);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(accent, 0.92);
      ctx.lineWidth = b.intensity >= 0.65 ? 1.8 : 1.25;
      ctx.stroke();

      // Lot size label centered inside the circle when readable
      if (r >= 9.5) {
        const volText = formatCompactVol(b.totalLots);
        ctx.font =
          r >= 14
            ? '700 9.5px "JetBrains Mono", monospace'
            : '600 8px "JetBrains Mono", monospace';
        ctx.fillStyle = isLight ? '#0F172A' : '#F8FAFC';
        ctx.textAlign = 'center';
        ctx.fillText(volText, cx, cy + 3);
        ctx.textAlign = 'left';
      }
    }
  }

  // ─── 4. ORDER FLOW SIGNAL MARKERS (Absorption, Stacked Imbalance, Exhaustion, CVD Div) ───
  if (views.signals && signals.length > 0) {
    const plotSignals = signals.filter(
      (s) =>
        s.type === 'stacked_imbalance' ||
        s.type === 'absorption' ||
        s.type === 'exhaustion' ||
        s.type === 'delta_divergence'
    );

    for (const sig of plotSignals.slice(0, 12)) {
      const x = timeScale.timeToCoordinate(sig.time as UTCTimestamp);
      const y = series.priceToCoordinate(sig.price);
      if (x === null || y === null || x < 10 || x > plotRight - 10) continue;

      const isBull = sig.direction === 'bullish';
      const accent = isBull ? colors.positiveDelta : colors.negativeDelta;
      const shortTag =
        sig.type === 'stacked_imbalance'
          ? isBull
            ? 'STK+'
            : 'STK-'
          : sig.type === 'absorption'
          ? 'ABS'
          : sig.type === 'exhaustion'
          ? 'EXH'
          : 'DIV';

      const pillY = isBull ? Math.min(plotBottom - 30, y + 12) : Math.max(18, y - 16);
      ctx.font = '700 8.5px "JetBrains Mono", monospace';
      const tw = ctx.measureText(shortTag).width;
      ctx.fillStyle = isLight ? 'rgba(255,255,255,0.92)' : 'rgba(15,23,42,0.9)';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1;
      ctx.fillRect(x - tw / 2 - 4, pillY - 9, tw + 8, 12);
      ctx.strokeRect(x - tw / 2 - 4, pillY - 9, tw + 8, 12);
      ctx.fillStyle = accent;
      ctx.textAlign = 'center';
      ctx.fillText(shortTag, x, pillY);
      ctx.textAlign = 'left';
    }
  }

  ctx.restore();
}
