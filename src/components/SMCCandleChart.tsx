import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { Maximize2, Minimize2, RotateCcw } from 'lucide-react';
import { getSymbolContractSpec } from '../ict/risk';
import {
  classifyCandleUpdate,
  computeCanvasDimensions,
  getDatasetIdentityKey,
  shiftVisibleLogicalRange,
} from '../ict/chartState';
import type {
  Candle,
  ICTEngineAnalysis,
  MarketSymbol,
  StructuredSetupPayload,
  Timeframe,
} from '../ict/types';

export interface OverlayVisibility {
  fvg: boolean;
  orderBlocks: boolean;
  structure: boolean;
  liquidity: boolean;
  dealingRange: boolean;
}

interface SMCCandleChartProps {
  symbol: MarketSymbol;
  timeframe?: Timeframe;
  candles: Candle[];
  formingCandle?: Candle | null;
  liveQuote?: { bid: number; ask: number } | null;
  isLiveStream?: boolean;
  lastTickTime?: number | null;
  analysis: ICTEngineAnalysis;
  setup: StructuredSetupPayload | null;
  overlays: OverlayVisibility;
  onToggleOverlay?: (key: keyof OverlayVisibility) => void;
}

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

const OVERLAY_TOGGLE_ITEMS: ReadonlyArray<{
  key: keyof OverlayVisibility;
  label: string;
}> = [
  { key: 'fvg', label: 'FVG' },
  { key: 'orderBlocks', label: 'OB' },
  { key: 'structure', label: 'BOS/CHoCH' },
  { key: 'liquidity', label: 'Sweeps' },
  { key: 'dealingRange', label: 'OTE' },
];

export const SMCCandleChart: React.FC<SMCCandleChartProps> = ({
  symbol,
  timeframe,
  candles,
  formingCandle = null,
  liveQuote = null,
  isLiveStream = false,
  lastTickTime = null,
  analysis,
  setup,
  overlays,
  onToggleOverlay,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);

  // Refs holding latest state so chart callbacks and ResizeObserver never force chart recreation
  const candlesRef = useRef<Candle[]>(candles);
  const formingCandleRef = useRef<Candle | null>(formingCandle);
  const analysisRef = useRef<ICTEngineAnalysis>(analysis);
  const setupRef = useRef<StructuredSetupPayload | null>(setup);
  const overlaysRef = useRef<OverlayVisibility>(overlays);
  const candleByTimeRef = useRef<Map<number, Candle>>(new Map());
  const prevCandlesRef = useRef<Candle[]>([]);
  const prevDatasetKeyRef = useRef<string | null>(null);
  const rafIdRef = useRef<number>(0);

  const [hoverCandle, setHoverCandle] = useState<Candle | null>(null);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isFallbackFullscreen, setIsFallbackFullscreen] = useState(false);

  const isFullscreen = isNativeFullscreen || isFallbackFullscreen;
  const spec = getSymbolContractSpec(symbol);
  const latest = formingCandle ?? candles[candles.length - 1];

  // Keep refs synchronized with latest props
  candlesRef.current = candles;
  formingCandleRef.current = formingCandle;
  analysisRef.current = analysis;
  setupRef.current = setup;
  overlaysRef.current = overlays;

  const drawOverlay = useCallback(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!chart || !series || !canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const { width, height, backingWidth, backingHeight } = computeCanvasDimensions(
      container.clientWidth,
      container.clientHeight,
      dpr
    );
    if (width <= 0 || height <= 0) return;

    if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
      canvas.width = backingWidth;
      canvas.height = backingHeight;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const currentCandles = candlesRef.current;
    const currentAnalysis = analysisRef.current;
    const currentSetup = setupRef.current;
    const currentOverlays = overlaysRef.current;

    const timeScale = chart.timeScale();
    const rightEdgeX = Math.max(0, width - 72);
    const lastTime =
      formingCandleRef.current?.time ?? currentCandles[currentCandles.length - 1]?.time;
    const lastX = lastTime
      ? timeScale.timeToCoordinate(lastTime as UTCTimestamp) ?? rightEdgeX
      : rightEdgeX;

    // 1. OTE Zone Band (62%-79%)
    if (currentOverlays.dealingRange && currentAnalysis.dealingRange) {
      const dr = currentAnalysis.dealingRange;
      const oteTop =
        currentSetup?.direction === 'short' ? dr.oteBearishTop : dr.oteBullishTop;
      const oteBot =
        currentSetup?.direction === 'short'
          ? dr.oteBearishBottom
          : dr.oteBullishBottom;
      const y1 = series.priceToCoordinate(oteTop);
      const y2 = series.priceToCoordinate(oteBot);
      if (y1 !== null && y2 !== null) {
        const topY = Math.min(y1, y2);
        const boxH = Math.max(2, Math.abs(y2 - y1));
        ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
        ctx.fillRect(0, topY, rightEdgeX, boxH);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.78)';
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.fillText('OTE 62-79%', 10, topY + 11);
      }
    }

    // 2. Fair Value Gaps (recent 5)
    if (currentOverlays.fvg) {
      const visibleFvgs = currentAnalysis.fvgs.slice(-5);
      for (const fvg of visibleFvgs) {
        const x1 = timeScale.timeToCoordinate(fvg.startTime as UTCTimestamp);
        const x2Raw = timeScale.timeToCoordinate(fvg.endTime as UTCTimestamp);
        const yTop = series.priceToCoordinate(fvg.top);
        const yBot = series.priceToCoordinate(fvg.bottom);
        if (x1 === null || yTop === null || yBot === null) continue;
        const x2 = x2Raw !== null ? Math.max(x1 + 24, x2Raw) : Math.max(x1 + 24, lastX);
        const topY = Math.min(yTop, yBot);
        const boxH = Math.max(3, Math.abs(yBot - yTop));

        const isBull = fvg.type === 'bullish';
        const alpha = fvg.mitigated ? 0.07 : 0.2;
        ctx.fillStyle = isBull
          ? `rgba(16, 185, 129, ${alpha})`
          : `rgba(239, 68, 68, ${alpha})`;
        ctx.fillRect(x1, topY, x2 - x1, boxH);

        ctx.strokeStyle = isBull
          ? 'rgba(16, 185, 129, 0.45)'
          : 'rgba(239, 68, 68, 0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x1, topY, x2 - x1, boxH);

        if (!fvg.mitigated) {
          ctx.fillStyle = isBull ? '#6EE7B7' : '#FCA5A5';
          ctx.font = '500 10px "JetBrains Mono", monospace';
          ctx.fillText('FVG', x1 + 4, topY + 11);
        }
      }
    }

    // 3. Order Blocks (recent 4)
    if (currentOverlays.orderBlocks) {
      const visibleObs = currentAnalysis.orderBlocks.slice(-4);
      for (const ob of visibleObs) {
        const x1 = timeScale.timeToCoordinate(ob.time as UTCTimestamp);
        const yTop = series.priceToCoordinate(ob.top);
        const yBot = series.priceToCoordinate(ob.bottom);
        if (x1 === null || yTop === null || yBot === null) continue;
        const x2 = Math.min(rightEdgeX, Math.max(x1 + 45, lastX));
        const topY = Math.min(yTop, yBot);
        const boxH = Math.max(4, Math.abs(yBot - yTop));

        const isBull = ob.type === 'bullish';
        ctx.fillStyle = isBull
          ? 'rgba(56, 189, 248, 0.12)'
          : 'rgba(249, 115, 22, 0.12)';
        ctx.fillRect(x1, topY, x2 - x1, boxH);

        ctx.strokeStyle = isBull
          ? 'rgba(56, 189, 248, 0.5)'
          : 'rgba(249, 115, 22, 0.5)';
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(x1, topY, x2 - x1, boxH);
        ctx.setLineDash([]);

        ctx.fillStyle = isBull ? '#7DD3FC' : '#FDBA74';
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.fillText(`${isBull ? 'Bull' : 'Bear'} OB`, x1 + 4, topY + 11);
      }
    }

    // 4. BOS & CHoCH Structure Break Lines (recent 6)
    if (currentOverlays.structure) {
      const recentEvents = currentAnalysis.structureEvents.slice(-6);
      for (const ev of recentEvents) {
        const originCandle = currentCandles[ev.brokenSwingIndex];
        if (!originCandle) continue;
        const x1 = timeScale.timeToCoordinate(originCandle.time as UTCTimestamp);
        const x2 = timeScale.timeToCoordinate(ev.time as UTCTimestamp);
        const y = series.priceToCoordinate(ev.brokenPrice);
        if (x1 === null || x2 === null || y === null) continue;

        const color =
          ev.type === 'CHoCH'
            ? '#F59E0B'
            : ev.direction === 'bullish'
            ? '#10B981'
            : '#EF4444';

        ctx.strokeStyle = color;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.font = '600 10px "JetBrains Mono", monospace';
        const midX = (x1 + x2) / 2 - 14;
        ctx.fillText(ev.type, midX, ev.direction === 'bullish' ? y - 5 : y + 12);
      }
    }

    // 5. Liquidity Sweeps (recent 3)
    if (currentOverlays.liquidity) {
      const recentSweeps = currentAnalysis.sweeps.slice(-3);
      for (const sw of recentSweeps) {
        const x = timeScale.timeToCoordinate(sw.time as UTCTimestamp);
        const y = series.priceToCoordinate(sw.sweepExtreme);
        if (x === null || y === null) continue;

        const isSellSweep = sw.side === 'sell_side';
        ctx.fillStyle = isSellSweep ? '#10B981' : '#EF4444';
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = '500 10px "JetBrains Mono", monospace';
        const labelX = Math.min(rightEdgeX - 58, Math.max(6, x - 24));
        ctx.fillText(
          isSellSweep ? 'SSL Sweep' : 'BSL Sweep',
          labelX,
          isSellSweep ? y + 14 : y - 8
        );
      }
    }
  }, []);

  const scheduleOverlayRedraw = useCallback(() => {
    cancelAnimationFrame(rafIdRef.current);
    rafIdRef.current = requestAnimationFrame(drawOverlay);
  }, [drawOverlay]);

  const resizeChartToContainer = useCallback(() => {
    const chart = chartRef.current;
    const container = containerRef.current;
    if (!chart || !container) return;

    const width = Math.floor(container.clientWidth);
    const height = Math.floor(container.clientHeight);
    if (width > 0 && height > 0) {
      try {
        chart.applyOptions({ width, height });
        scheduleOverlayRedraw();
      } catch {
        // Ignore if chart disposed mid-frame
      }
    }
  }, [scheduleOverlayRedraw]);

  // 1. Initialize Lightweight Charts instance once and keep it sized dynamically
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;

    const initialWidth = Math.max(300, Math.floor(container.clientWidth));
    const initialHeight = Math.max(320, Math.floor(container.clientHeight) || 460);

    const chart = createChart(container, {
      width: initialWidth,
      height: initialHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#0B1120' },
        textColor: '#94A3B8',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(30, 41, 59, 0.45)' },
        horzLines: { color: 'rgba(30, 41, 59, 0.45)' },
      },
      crosshair: {
        vertLine: { color: 'rgba(148, 163, 184, 0.4)', labelBackgroundColor: '#1E293B' },
        horzLine: { color: 'rgba(148, 163, 184, 0.4)', labelBackgroundColor: '#1E293B' },
      },
      rightPriceScale: {
        borderColor: 'rgba(30, 41, 59, 0.8)',
      },
      timeScale: {
        borderColor: 'rgba(30, 41, 59, 0.8)',
        timeVisible: true,
        secondsVisible: false,
      },
    });

    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#10B981',
      downColor: '#EF4444',
      borderVisible: false,
      wickUpColor: '#10B981',
      wickDownColor: '#EF4444',
      priceFormat: {
        type: 'price',
        precision: spec.decimals,
        minMove: Math.pow(10, -spec.decimals),
      },
    });

    chartRef.current = chart;
    seriesRef.current = series;

    const crosshairHandler = (param: { time?: unknown }) => {
      if (disposed) return;
      if (typeof param.time === 'number') {
        const forming = formingCandleRef.current;
        if (forming && forming.time === param.time) {
          setHoverCandle(forming);
        } else {
          setHoverCandle(candleByTimeRef.current.get(param.time) ?? null);
        }
      } else {
        setHoverCandle(null);
      }
    };
    chart.subscribeCrosshairMove(crosshairHandler);

    const rangeSub = () => {
      if (disposed) return;
      scheduleOverlayRedraw();
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(rangeSub);

    const resizeObserver = new ResizeObserver((entries) => {
      if (disposed) return;
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        const h = Math.floor(entry.contentRect.height);
        if (w > 0 && h > 0) {
          try {
            chart.applyOptions({ width: w, height: h });
            scheduleOverlayRedraw();
          } catch {
            // Ignore if chart disposed mid-frame
          }
        }
      }
    });
    resizeObserver.observe(container);

    const handleWindowResize = () => {
      if (!disposed) {
        resizeChartToContainer();
      }
    };
    window.addEventListener('resize', handleWindowResize);
    window.addEventListener('orientationchange', handleWindowResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafIdRef.current);
      window.removeEventListener('resize', handleWindowResize);
      window.removeEventListener('orientationchange', handleWindowResize);
      resizeObserver.disconnect();
      try {
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(rangeSub);
        chart.unsubscribeCrosshairMove(crosshairHandler);
      } catch {
        // Ignore if already disposed
      }
      chartRef.current = null;
      seriesRef.current = null;
      prevDatasetKeyRef.current = null;
      prevCandlesRef.current = [];
      setTimeout(() => {
        try {
          chart.remove();
        } catch {
          // Ignore already-disposed instance
        }
      }, 0);
    };
  }, [resizeChartToContainer, scheduleOverlayRedraw]);

  // 2. Sync price precision when symbol changes
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    try {
      series.applyOptions({
        priceFormat: {
          type: 'price',
          precision: spec.decimals,
          minMove: Math.pow(10, -spec.decimals),
        },
      });
    } catch {
      // Ignore if chart is disposed
    }
  }, [spec.decimals]);

  // 3. Sync closed candles without resetting manual zoom or scroll during live updates
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series) return;

    const nextMap = new Map<number, Candle>();
    for (const c of candles) {
      nextMap.set(c.time, c);
    }
    candleByTimeRef.current = nextMap;

    const nextKey = getDatasetIdentityKey(symbol, timeframe, candles);
    const diff = classifyCandleUpdate({
      prevKey: prevDatasetKeyRef.current,
      nextKey,
      prevCandles: prevCandlesRef.current,
      nextCandles: candles,
    });

    const formatWithForming = (source: Candle[]) => {
      const formatted = source.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }));
      const forming = formingCandleRef.current;
      if (
        forming &&
        (source.length === 0 || forming.time > source[source.length - 1].time)
      ) {
        formatted.push({
          time: forming.time as UTCTimestamp,
          open: forming.open,
          high: forming.high,
          low: forming.low,
          close: forming.close,
        });
      }
      return formatted;
    };

    try {
      if (diff.mode === 'reset') {
        series.setData(formatWithForming(candles));
        chart.timeScale().fitContent();
      } else if (diff.mode === 'append' || diff.mode === 'update-last') {
        for (const bar of diff.candlesToUpdate) {
          series.update({
            time: bar.time as UTCTimestamp,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
          });
        }
        const forming = formingCandleRef.current;
        if (
          forming &&
          (candles.length === 0 || forming.time > candles[candles.length - 1].time)
        ) {
          series.update({
            time: forming.time as UTCTimestamp,
            open: forming.open,
            high: forming.high,
            low: forming.low,
            close: forming.close,
          });
        }
      } else if (diff.mode === 'shifted-window') {
        const savedRange = chart.timeScale().getVisibleLogicalRange();
        series.setData(formatWithForming(candles));
        const anchoredRange = shiftVisibleLogicalRange(savedRange, diff.shiftCount);
        if (anchoredRange) {
          chart.timeScale().setVisibleLogicalRange(anchoredRange);
        }
      }
    } catch {
      // Fallback safely if incremental update receives out-of-order data
      const savedRange = chart.timeScale().getVisibleLogicalRange();
      series.setData(formatWithForming(candles));
      if (savedRange) {
        chart.timeScale().setVisibleLogicalRange(savedRange);
      } else {
        chart.timeScale().fitContent();
      }
    }

    prevDatasetKeyRef.current = nextKey;
    prevCandlesRef.current = candles;
    scheduleOverlayRedraw();
  }, [symbol, timeframe, candles, scheduleOverlayRedraw]);

  // 4. Smoothly update live forming candle without touching zoom or scroll position
  useEffect(() => {
    const series = seriesRef.current;
    if (!series || !formingCandle) return;
    const currentCandles = candlesRef.current;
    const lastClosed = currentCandles[currentCandles.length - 1];
    if (lastClosed && formingCandle.time < lastClosed.time) return;
    try {
      series.update({
        time: formingCandle.time as UTCTimestamp,
        open: formingCandle.open,
        high: formingCandle.high,
        low: formingCandle.low,
        close: formingCandle.close,
      });
      scheduleOverlayRedraw();
    } catch {
      // Ignore if chart is re-initializing
    }
  }, [formingCandle, scheduleOverlayRedraw]);

  // 5. Manage Entry / SL / TP / Equilibrium price lines independently (never calls setData or fitContent)
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;

    const priceLines: ReturnType<typeof series.createPriceLine>[] = [];
    if (setup) {
      priceLines.push(
        series.createPriceLine({
          price: setup.entry_price,
          color: '#38BDF8',
          lineWidth: 1,
          lineStyle: 0,
          axisLabelVisible: true,
          title: 'ENTRY',
        }),
        series.createPriceLine({
          price: setup.stop_loss,
          color: '#EF4444',
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: 'SL',
        }),
        series.createPriceLine({
          price: setup.take_profit,
          color: '#10B981',
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: 'TP',
        })
      );
    }

    if (overlays.dealingRange && analysis.dealingRange) {
      priceLines.push(
        series.createPriceLine({
          price: analysis.dealingRange.equilibrium,
          color: 'rgba(148, 163, 184, 0.55)',
          lineWidth: 1,
          lineStyle: 3,
          axisLabelVisible: true,
          title: 'EQ 50%',
        })
      );
    }

    return () => {
      try {
        for (const pl of priceLines) {
          series.removePriceLine(pl);
        }
      } catch {
        // Ignore if chart already disposed
      }
    };
  }, [setup, overlays.dealingRange, analysis.dealingRange]);

  // 6. Redraw SMC overlays whenever analysis, setup, overlay visibility, or fullscreen state changes
  useEffect(() => {
    scheduleOverlayRedraw();
  }, [analysis, setup, overlays, isFullscreen, scheduleOverlayRedraw]);

  // 7. Browser Fullscreen API synchronization, ESC key support, and mobile body scroll lock
  useEffect(() => {
    const doc = document as WebkitDocument;
    const handleFullscreenChange = () => {
      const fsEl = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
      const active = fsEl === wrapperRef.current;
      setIsNativeFullscreen(active);
      if (!active) {
        setIsFallbackFullscreen(false);
      }
      // Resize chart on next frames after browser settles fullscreen geometry
      requestAnimationFrame(() => {
        resizeChartToContainer();
        requestAnimationFrame(resizeChartToContainer);
      });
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
  }, [isFallbackFullscreen, resizeChartToContainer]);

  useEffect(() => {
    if (!isFallbackFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => {
      resizeChartToContainer();
      requestAnimationFrame(resizeChartToContainer);
    });
    return () => {
      document.body.style.overflow = prevOverflow;
      requestAnimationFrame(resizeChartToContainer);
    };
  }, [isFallbackFullscreen, resizeChartToContainer]);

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
      requestAnimationFrame(resizeChartToContainer);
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
      // Fallback to CSS viewport fullscreen on iOS Safari or restricted iframes
    }
    setIsFallbackFullscreen(true);
  };

  const handleResetZoom = () => {
    try {
      chartRef.current?.timeScale().fitContent();
      scheduleOverlayRedraw();
    } catch {
      // ignore
    }
  };

  const activeBar = hoverCandle ?? latest;

  return (
    <div
      ref={wrapperRef}
      data-testid="smc-chart-wrapper"
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      className={
        isFallbackFullscreen
          ? 'fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#0B1120]'
          : isNativeFullscreen
          ? 'flex h-full w-full flex-col overflow-hidden bg-[#0B1120]'
          : 'relative flex flex-col overflow-hidden rounded-md border border-slate-800 bg-[#0B1120]'
      }
    >
      {/* OHLC Readout & Fullscreen Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-slate-800/80 bg-[#0F172A]/90 px-3 py-1.5 font-mono text-[11px] tabular-nums text-slate-300 shrink-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold text-slate-100">
            {symbol}
            {timeframe ? <span className="ml-1.5 text-sky-400">{timeframe}</span> : null}
          </span>
          {activeBar && (
            <>
              <span>
                O <span className="text-slate-200">{activeBar.open.toFixed(spec.decimals)}</span>
              </span>
              <span>
                H <span className="text-slate-200">{activeBar.high.toFixed(spec.decimals)}</span>
              </span>
              <span>
                L <span className="text-slate-200">{activeBar.low.toFixed(spec.decimals)}</span>
              </span>
              <span>
                C{' '}
                <span
                  className={
                    activeBar.close >= activeBar.open
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }
                >
                  {activeBar.close.toFixed(spec.decimals)}
                </span>
              </span>
              <span className="hidden sm:inline text-slate-400">
                UTC {new Date(activeBar.time * 1000).toISOString().slice(11, 16)}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 ml-auto">
          {isFullscreen && onToggleOverlay && (
            <div className="flex flex-wrap items-center gap-1 pr-1 border-r border-slate-800">
              {OVERLAY_TOGGLE_ITEMS.map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onToggleOverlay(key)}
                  aria-pressed={overlays[key]}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                    overlays[key]
                      ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                      : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {isLiveStream && (
            <div className="flex items-center gap-2 text-[11px]">
              {liveQuote && (
                <span className="hidden md:inline text-slate-400">
                  Bid {liveQuote.bid.toFixed(spec.decimals)} · Ask {liveQuote.ask.toFixed(spec.decimals)}
                </span>
              )}
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-emerald-400 font-semibold">LIVE</span>
              {lastTickTime && (
                <span className="hidden lg:inline text-slate-400">
                  {new Date(lastTickTime).toISOString().slice(11, 19)} UTC
                </span>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleResetZoom}
            aria-label="Reset chart zoom"
            title="Reset zoom"
            className="inline-flex items-center justify-center rounded border border-slate-700/80 bg-slate-900/90 p-1.5 text-slate-300 hover:border-slate-600 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen (ESC)' : 'Fullscreen chart'}
            className="inline-flex items-center justify-center rounded border border-slate-700/80 bg-slate-900/90 p-1.5 text-slate-300 hover:border-emerald-500/50 hover:bg-slate-800 hover:text-emerald-400 transition-colors"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      <div
        className={
          isFullscreen
            ? 'relative flex-1 min-h-0 w-full'
            : 'relative h-[460px] w-full'
        }
        data-testid="smc-chart-surface"
      >
        <div ref={containerRef} className="h-full w-full" />
        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 z-10"
        />
      </div>
    </div>
  );
};
