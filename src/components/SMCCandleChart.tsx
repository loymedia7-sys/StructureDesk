import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  LineSeries,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type SeriesType,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  AlertTriangle,
  Check,
  Copy,
  Layers,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  RotateCcw,
  Save,
  Settings2,
  Trash2,
  Undo2,
} from 'lucide-react';
import { getSymbolContractSpec } from '../ict/risk';
import { timeframeSeconds } from '../ict/candles';
import {
  classifyCandleUpdate,
  computeCanvasDimensions,
  getDatasetIdentityKey,
  shiftVisibleLogicalRange,
} from '../ict/chartState';
import {
  ALL_TIMEFRAMES,
  type Candle,
  type ICTEngineAnalysis,
  type MarketSymbol,
  type StructuredSetupPayload,
  type Timeframe,
} from '../ict/types';
import {
  createHistoryState,
  duplicateDrawing,
  projectTimeToXWithExtrapolation,
  pushHistory,
  redoHistory,
  undoHistory,
  unprojectXToTimeWithExtrapolation,
} from '../drawing/geometry';
import {
  loadChartDrawings,
  loadDefaultDrawingStyle,
  saveDefaultDrawingStyle,
  syncChartDrawings,
} from '../drawing/storage';
import { isCursorTool, TOOL_BY_ID } from '../drawing/tools';
import type {
  ActiveToolId,
  ChartDrawing,
  ChartSeriesType,
  CoordinateProjector,
  DrawingHistoryState,
  DrawingStyle,
} from '../drawing/types';
import { DrawingToolbar } from './chart/DrawingToolbar';
import { DrawingOverlaySVG } from './chart/DrawingOverlaySVG';
import { DrawingPropertiesPanel } from './chart/DrawingPropertiesPanel';
import { ThemeToggleButton, useTheme, type ThemeMode } from '../context/ThemeContext';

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
  onSelectSymbol?: (symbol: MarketSymbol) => void;
  onSelectTimeframe?: (tf: Timeframe) => void;
  userId?: string | null;
  accountBalance?: number;
  riskPercent?: number;
  candles: Candle[];
  formingCandle?: Candle | null;
  liveQuote?: { bid: number; ask: number } | null;
  isLiveStream?: boolean;
  lastTickTime?: number | null;
  feedWarning?: string | null;
  feedProvider?: string;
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

const SYMBOLS: MarketSymbol[] = ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'BTCUSDT'];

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

const CHART_SERIES_TYPES: ReadonlyArray<{ id: ChartSeriesType; label: string }> = [
  { id: 'candlestick', label: 'Candles' },
  { id: 'hollow', label: 'Hollow' },
  { id: 'bar', label: 'Bars' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
];

function createPrimarySeries(
  chart: IChartApi,
  chartType: ChartSeriesType,
  decimals: number
): ISeriesApi<SeriesType> {
  const priceFormat = {
    type: 'price' as const,
    precision: decimals,
    minMove: Math.pow(10, -decimals),
  };

  if (chartType === 'hollow') {
    return chart.addSeries(CandlestickSeries, {
      upColor: 'rgba(16, 185, 129, 0.05)',
      downColor: '#EF4444',
      borderVisible: true,
      borderUpColor: '#10B981',
      borderDownColor: '#EF4444',
      wickUpColor: '#10B981',
      wickDownColor: '#EF4444',
      priceFormat,
    });
  }
  if (chartType === 'bar') {
    return chart.addSeries(BarSeries, {
      upColor: '#10B981',
      downColor: '#EF4444',
      thinBars: false,
      priceFormat,
    });
  }
  if (chartType === 'line') {
    return chart.addSeries(LineSeries, {
      color: '#38BDF8',
      lineWidth: 2,
      priceFormat,
    });
  }
  if (chartType === 'area') {
    return chart.addSeries(AreaSeries, {
      lineColor: '#10B981',
      topColor: 'rgba(16, 185, 129, 0.32)',
      bottomColor: 'rgba(16, 185, 129, 0.02)',
      lineWidth: 2,
      priceFormat,
    });
  }

  return chart.addSeries(CandlestickSeries, {
    upColor: '#10B981',
    downColor: '#EF4444',
    borderVisible: false,
    wickUpColor: '#10B981',
    wickDownColor: '#EF4444',
    priceFormat,
  });
}

function getChartThemeOptions(theme: ThemeMode) {
  if (theme === 'light') {
    return {
      layout: {
        attributionLogo: false,
        background: { type: ColorType.Solid, color: '#FFFFFF' },
        textColor: '#334155',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(203, 213, 225, 0.65)' },
        horzLines: { color: 'rgba(203, 213, 225, 0.65)' },
      },
      crosshair: {
        vertLine: { color: 'rgba(71, 85, 105, 0.45)', labelBackgroundColor: '#334155' },
        horzLine: { color: 'rgba(71, 85, 105, 0.45)', labelBackgroundColor: '#334155' },
      },
      rightPriceScale: {
        borderColor: 'rgba(203, 213, 225, 0.95)',
      },
      timeScale: {
        borderColor: 'rgba(203, 213, 225, 0.95)',
        timeVisible: true,
        secondsVisible: false,
      },
    };
  }
  return {
    layout: {
      attributionLogo: false,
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
  };
}

function toSeriesDatum(c: Candle, chartType: ChartSeriesType) {
  if (chartType === 'line' || chartType === 'area') {
    return {
      time: c.time as UTCTimestamp,
      value: c.close,
    };
  }
  return {
    time: c.time as UTCTimestamp,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  };
}

export const SMCCandleChart: React.FC<SMCCandleChartProps> = ({
  symbol,
  timeframe = '5m',
  onSelectSymbol,
  onSelectTimeframe,
  userId = null,
  accountBalance = 10000,
  riskPercent = 1.0,
  candles,
  formingCandle = null,
  liveQuote = null,
  isLiveStream = false,
  lastTickTime = null,
  feedWarning = null,
  feedProvider,
  analysis,
  setup,
  overlays,
  onToggleOverlay,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<SeriesType> | null>(null);

  // Refs holding latest state so chart callbacks and ResizeObserver never force chart recreation
  const candlesRef = useRef<Candle[]>(candles);
  const formingCandleRef = useRef<Candle | null>(formingCandle);
  const analysisRef = useRef<ICTEngineAnalysis>(analysis);
  const setupRef = useRef<StructuredSetupPayload | null>(setup);
  const overlaysRef = useRef<OverlayVisibility>(overlays);
  const chartTypeRef = useRef<ChartSeriesType>('candlestick');
  const candleByTimeRef = useRef<Map<number, Candle>>(new Map());
  const prevCandlesRef = useRef<Candle[]>([]);
  const prevDatasetKeyRef = useRef<string | null>(null);
  const rafIdRef = useRef<number>(0);
  const lastSyncedDrawingsRef = useRef<ChartDrawing[]>([]);
  const saveTimerRef = useRef<number | null>(null);
  const drawingsLoadedForKeyRef = useRef<string | null>(null);

  const { theme } = useTheme();
  const themeRef = useRef<ThemeMode>(theme);
  themeRef.current = theme;

  const [hoverCandle, setHoverCandle] = useState<Candle | null>(null);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isFallbackFullscreen, setIsFallbackFullscreen] = useState(false);
  const [chartType, setChartType] = useState<ChartSeriesType>('candlestick');
  const [surfaceSize, setSurfaceSize] = useState<{ width: number; height: number }>({
    width: 800,
    height: 480,
  });
  const [svgRenderTick, setSvgRenderTick] = useState(0);
  const [utcNow, setUtcNow] = useState(() => new Date().toISOString().slice(11, 19));

  // TradingView-style drawing state
  const [activeTool, setActiveTool] = useState<ActiveToolId>('crosshair');
  const [magnetEnabled, setMagnetEnabled] = useState(false);
  const [allLocked, setAllLocked] = useState(false);
  const [allHidden, setAllHidden] = useState(false);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<'settings' | 'tree'>('tree');
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const [defaultStyle, setDefaultStyle] = useState<DrawingStyle>(() =>
    loadDefaultDrawingStyle()
  );
  const [history, setHistory] = useState<DrawingHistoryState>(() => createHistoryState([]));
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [storageNotice, setStorageNotice] = useState<string | null>(null);

  const drawings = history.present;
  const isFullscreen = isNativeFullscreen || isFallbackFullscreen;
  const spec = getSymbolContractSpec(symbol);
  const intervalSec = timeframeSeconds(timeframe);
  const latest = formingCandle ?? candles[candles.length - 1];

  // Keep refs synchronized with latest props
  candlesRef.current = candles;
  formingCandleRef.current = formingCandle;
  analysisRef.current = analysis;
  setupRef.current = setup;
  overlaysRef.current = overlays;
  chartTypeRef.current = chartType;

  // Live UTC clock in fullscreen bottom status bar
  useEffect(() => {
    if (!isFullscreen) return;
    const id = window.setInterval(() => {
      setUtcNow(new Date().toISOString().slice(11, 19));
    }, 1000);
    return () => window.clearInterval(id);
  }, [isFullscreen]);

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

    setSurfaceSize((prev) =>
      prev.width === width && prev.height === height ? prev : { width, height }
    );
    setSvgRenderTick((t) => (t + 1) % 1000000);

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
    const isLight = themeRef.current === 'light';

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
        ctx.fillStyle = isLight ? 'rgba(245, 158, 11, 0.14)' : 'rgba(245, 158, 11, 0.08)';
        ctx.fillRect(0, topY, rightEdgeX, boxH);
        ctx.fillStyle = isLight ? '#B45309' : 'rgba(245, 158, 11, 0.78)';
        ctx.font = '600 10px "JetBrains Mono", monospace';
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
        const alpha = fvg.mitigated ? 0.08 : 0.2;
        ctx.fillStyle = isBull
          ? `rgba(16, 185, 129, ${alpha})`
          : `rgba(239, 68, 68, ${alpha})`;
        ctx.fillRect(x1, topY, x2 - x1, boxH);

        ctx.strokeStyle = isBull
          ? 'rgba(16, 185, 129, 0.55)'
          : 'rgba(239, 68, 68, 0.55)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x1, topY, x2 - x1, boxH);

        if (!fvg.mitigated) {
          ctx.fillStyle = isBull
            ? isLight ? '#047857' : '#6EE7B7'
            : isLight ? '#B91C1C' : '#FCA5A5';
          ctx.font = '600 10px "JetBrains Mono", monospace';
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
          ? 'rgba(56, 189, 248, 0.14)'
          : 'rgba(249, 115, 22, 0.14)';
        ctx.fillRect(x1, topY, x2 - x1, boxH);

        ctx.strokeStyle = isBull
          ? 'rgba(14, 165, 233, 0.6)'
          : 'rgba(249, 115, 22, 0.6)';
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(x1, topY, x2 - x1, boxH);
        ctx.setLineDash([]);

        ctx.fillStyle = isBull
          ? isLight ? '#0369A1' : '#7DD3FC'
          : isLight ? '#C2410C' : '#FDBA74';
        ctx.font = '600 10px "JetBrains Mono", monospace';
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

    const initialWidth = Math.max(260, Math.floor(container.clientWidth));
    const initialHeight = Math.max(320, Math.floor(container.clientHeight) || 480);

    const chart = createChart(container, {
      width: initialWidth,
      height: initialHeight,
      ...getChartThemeOptions(themeRef.current),
    });

    const series = createPrimarySeries(chart, chartTypeRef.current, spec.decimals);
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

  // 1b. Swap chart series cleanly when user changes Chart Type (Candles / Hollow / Bars / Line / Area)
  useEffect(() => {
    const chart = chartRef.current;
    const oldSeries = seriesRef.current;
    if (!chart || !oldSeries) return;

    const savedRange = chart.timeScale().getVisibleLogicalRange();
    try {
      chart.removeSeries(oldSeries);
    } catch {
      // ignore
    }

    const nextSeries = createPrimarySeries(chart, chartType, spec.decimals);
    seriesRef.current = nextSeries;

    const src = candlesRef.current;
    const formatted = src.map((c) => toSeriesDatum(c, chartType));
    const forming = formingCandleRef.current;
    if (forming && (src.length === 0 || forming.time > src[src.length - 1].time)) {
      formatted.push(toSeriesDatum(forming, chartType));
    }

    try {
      nextSeries.setData(formatted as never);
      if (savedRange) {
        chart.timeScale().setVisibleLogicalRange(savedRange);
      } else {
        chart.timeScale().fitContent();
      }
    } catch {
      // ignore
    }
    scheduleOverlayRedraw();
  }, [chartType, spec.decimals, scheduleOverlayRedraw]);

  // 1c. Dynamically apply Dark / Light theme options to Lightweight Charts without recreating chart
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    try {
      chart.applyOptions(getChartThemeOptions(theme));
      scheduleOverlayRedraw();
    } catch {
      // ignore if chart disposed
    }
  }, [theme, scheduleOverlayRedraw]);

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

    const currentType = chartTypeRef.current;
    const formatWithForming = (source: Candle[]) => {
      const formatted = source.map((c) => toSeriesDatum(c, currentType));
      const forming = formingCandleRef.current;
      if (
        forming &&
        (source.length === 0 || forming.time > source[source.length - 1].time)
      ) {
        formatted.push(toSeriesDatum(forming, currentType));
      }
      return formatted;
    };

    try {
      if (diff.mode === 'reset') {
        series.setData(formatWithForming(candles) as never);
        chart.timeScale().fitContent();
      } else if (diff.mode === 'append' || diff.mode === 'update-last') {
        for (const bar of diff.candlesToUpdate) {
          series.update(toSeriesDatum(bar, currentType) as never);
        }
        const forming = formingCandleRef.current;
        if (
          forming &&
          (candles.length === 0 || forming.time > candles[candles.length - 1].time)
        ) {
          series.update(toSeriesDatum(forming, currentType) as never);
        }
      } else if (diff.mode === 'shifted-window') {
        const savedRange = chart.timeScale().getVisibleLogicalRange();
        series.setData(formatWithForming(candles) as never);
        const anchoredRange = shiftVisibleLogicalRange(savedRange, diff.shiftCount);
        if (anchoredRange) {
          chart.timeScale().setVisibleLogicalRange(anchoredRange);
        }
      }
    } catch {
      const savedRange = chart.timeScale().getVisibleLogicalRange();
      series.setData(formatWithForming(candles) as never);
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
      series.update(toSeriesDatum(formingCandle, chartTypeRef.current) as never);
      scheduleOverlayRedraw();
    } catch {
      // Ignore if chart is re-initializing
    }
  }, [formingCandle, scheduleOverlayRedraw]);

  // 5. Manage Entry / SL / TP / Equilibrium price lines independently (never calls setData or fitContent)
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;

    const priceLines: IPriceLine[] = [];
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
  }, [setup, overlays.dealingRange, analysis.dealingRange, chartType]);

  // 6. Redraw SMC overlays & drawing overlay whenever dependencies or panel/fullscreen layout change
  useEffect(() => {
    scheduleOverlayRedraw();
  }, [analysis, setup, overlays, isFullscreen, panelOpen, scheduleOverlayRedraw]);

  // 7. Load persisted drawings when (userId, symbol, timeframe) changes
  useEffect(() => {
    let cancelled = false;
    const scopeKey = `${userId || 'local'}:${symbol}:${timeframe}`;
    drawingsLoadedForKeyRef.current = null;
    setSelectedDrawingId(null);
    setStorageNotice(null);

    loadChartDrawings({ uid: userId, symbol, timeframe }).then((res) => {
      if (cancelled) return;
      lastSyncedDrawingsRef.current = res.drawings;
      drawingsLoadedForKeyRef.current = scopeKey;
      setHistory(createHistoryState(res.drawings));
      setSaveState('idle');
      if (res.error) setStorageNotice(res.error);
      scheduleOverlayRedraw();
    });

    return () => {
      cancelled = true;
    };
  }, [userId, symbol, timeframe, scheduleOverlayRedraw]);

  // 8. Debounced auto-save to Firestore (users/{uid}/chartDrawings/{drawingId}) + localStorage fallback
  const persistDrawingsNow = useCallback(
    async (items: ChartDrawing[]) => {
      const scopeKey = `${userId || 'local'}:${symbol}:${timeframe}`;
      if (drawingsLoadedForKeyRef.current !== scopeKey) return;

      setSaveState('saving');
      const result = await syncChartDrawings({
        uid: userId,
        symbol,
        timeframe,
        previousSynced: lastSyncedDrawingsRef.current,
        current: items,
      });

      if (result.syncedToCloud || !userId) {
        lastSyncedDrawingsRef.current = items;
        setSaveState('saved');
        setStorageNotice(null);
      } else {
        setSaveState('error');
        if (result.error) setStorageNotice(result.error);
      }
    },
    [userId, symbol, timeframe]
  );

  useEffect(() => {
    const scopeKey = `${userId || 'local'}:${symbol}:${timeframe}`;
    if (drawingsLoadedForKeyRef.current !== scopeKey) return;

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void persistDrawingsNow(drawings);
    }, 650);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [drawings, userId, symbol, timeframe, persistDrawingsNow]);

  // 9. Drawing state mutation helpers with full Undo/Redo support
  const commitDrawings = useCallback((next: ChartDrawing[]) => {
    setHistory((prev) => pushHistory(prev, next));
  }, []);

  const handleCreateDrawing = useCallback(
    (drawing: ChartDrawing) => {
      setHistory((prev) => pushHistory(prev, [...prev.present, drawing]));
    },
    []
  );

  // During active pointer drag, update present in place for smooth 60fps without flooding undo history
  const handleUpdateDrawingLive = useCallback((updated: ChartDrawing) => {
    setHistory((prev) => ({
      ...prev,
      present: prev.present.map((d) => (d.id === updated.id ? updated : d)),
    }));
  }, []);

  // On pointer up, push a clean undo snapshot
  const handleCommitDrawingLive = useCallback((updated: ChartDrawing) => {
    setHistory((prev) =>
      pushHistory(
        prev,
        prev.present.map((d) => (d.id === updated.id ? updated : d))
      )
    );
  }, []);

  const handleUpdateDrawingById = useCallback(
    (id: string, updater: (d: ChartDrawing) => ChartDrawing) => {
      setHistory((prev) =>
        pushHistory(
          prev,
          prev.present.map((d) => (d.id === id ? updater(d) : d))
        )
      );
    },
    []
  );

  const handleDeleteDrawing = useCallback((id: string) => {
    setHistory((prev) =>
      pushHistory(
        prev,
        prev.present.filter((d) => d.id !== id)
      )
    );
    setSelectedDrawingId((cur) => (cur === id ? null : cur));
  }, []);

  const handleDuplicateDrawing = useCallback(
    (id: string) => {
      const target = drawings.find((d) => d.id === id);
      if (!target) return;
      const offsetPrice =
        latest ? Math.max(latest.high - latest.low, Math.abs(latest.close) * 0.001) : 1;
      const copy = duplicateDrawing(target, intervalSec * 3, offsetPrice);
      commitDrawings([...drawings, copy]);
      setSelectedDrawingId(copy.id);
    },
    [drawings, latest, intervalSec, commitDrawings]
  );

  const handleDeleteAllDrawings = useCallback(() => {
    if (drawings.length === 0) return;
    commitDrawings([]);
    setSelectedDrawingId(null);
  }, [drawings.length, commitDrawings]);

  const handleUndo = useCallback(() => {
    setHistory((prev) => undoHistory(prev));
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((prev) => redoHistory(prev));
  }, []);

  const handleSaveDefaultStyle = useCallback((style: DrawingStyle) => {
    setDefaultStyle(style);
    saveDefaultDrawingStyle(style);
  }, []);

  // 10. Keyboard shortcuts: Undo, Redo, Delete, Duplicate, Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (!isCursorTool(activeTool)) {
          setActiveTool('crosshair');
          return;
        }
        if (selectedDrawingId) {
          setSelectedDrawingId(null);
          return;
        }
        if (isFallbackFullscreen) {
          setIsFallbackFullscreen(false);
        }
        return;
      }

      if (isEditingInput) return;

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd' && selectedDrawingId) {
        e.preventDefault();
        handleDuplicateDrawing(selectedDrawingId);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDrawingId) {
        const sel = drawings.find((d) => d.id === selectedDrawingId);
        if (sel && !allLocked && !sel.locked) {
          e.preventDefault();
          handleDeleteDrawing(selectedDrawingId);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeTool,
    selectedDrawingId,
    isFallbackFullscreen,
    drawings,
    allLocked,
    handleUndo,
    handleRedo,
    handleDuplicateDrawing,
    handleDeleteDrawing,
  ]);

  // 11. Browser Fullscreen API synchronization & body scroll lock
  useEffect(() => {
    const doc = document as WebkitDocument;
    const handleFullscreenChange = () => {
      const fsEl = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
      const active = fsEl === wrapperRef.current;
      setIsNativeFullscreen(active);
      if (!active) {
        setIsFallbackFullscreen(false);
      }
      requestAnimationFrame(() => {
        resizeChartToContainer();
        requestAnimationFrame(resizeChartToContainer);
      });
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
    };
  }, [resizeChartToContainer]);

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

  // Build CoordinateProjector backed by Lightweight Charts APIs + offscreen extrapolation
  const projector: CoordinateProjector = useMemo(() => {
    const allBars = formingCandle ? [...candles, formingCandle] : candles;

    const rawTimeToX = (t: number): number | null => {
      const chart = chartRef.current;
      if (!chart) return null;
      const coord = chart.timeScale().timeToCoordinate(t as UTCTimestamp);
      return coord === null ? null : Number(coord);
    };

    const rawXToTime = (x: number): number | null => {
      const chart = chartRef.current;
      if (!chart) return null;
      const t = chart.timeScale().coordinateToTime(x);
      return typeof t === 'number' ? t : null;
    };

    return {
      width: surfaceSize.width,
      height: surfaceSize.height,
      timeToX: (time: number) =>
        projectTimeToXWithExtrapolation(time, allBars, intervalSec, rawTimeToX),
      xToTime: (x: number) =>
        unprojectXToTimeWithExtrapolation(x, allBars, intervalSec, rawXToTime, rawTimeToX),
      priceToY: (price: number) => {
        const series = seriesRef.current;
        if (!series) return null;
        const y = series.priceToCoordinate(price);
        return y === null ? null : Number(y);
      },
      yToPrice: (y: number) => {
        const series = seriesRef.current;
        if (!series) return null;
        const p = series.coordinateToPrice(y);
        return p === null ? null : Number(p);
      },
    };
  }, [candles, formingCandle, intervalSec, surfaceSize.width, surfaceSize.height]);

  const activeBar = hoverCandle ?? latest;
  const selectedDrawing = drawings.find((d) => d.id === selectedDrawingId) ?? null;
  const activeToolDef = TOOL_BY_ID[activeTool];

  return (
    <div
      ref={wrapperRef}
      data-testid="smc-chart-wrapper"
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      data-active-tool={activeTool}
      data-drawing-count={drawings.length}
      className={
        isFallbackFullscreen
          ? 'fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#0B1120]'
          : isNativeFullscreen
          ? 'flex h-full w-full flex-col overflow-hidden bg-[#0B1120]'
          : 'relative flex flex-col overflow-hidden rounded-md border border-slate-800 bg-[#0B1120]'
      }
    >
      {/* TOP BAR: Symbol, Fullscreen Timeframe Selector, Chart Type, Indicators, Undo/Redo, Save, Fullscreen */}
      <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1.5 border-b border-slate-800/90 bg-[#0F172A]/95 px-2.5 py-1.5 font-mono text-[11px] tabular-nums text-slate-300 shrink-0">
        {/* Left: Symbol + Timeframe Selector + OHLC */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
          {isFullscreen && onSelectSymbol ? (
            <select
              aria-label="Select symbol in fullscreen"
              value={symbol}
              onChange={(e) => onSelectSymbol(e.target.value as MarketSymbol)}
              className="rounded border border-slate-700 bg-[#0B1120] px-2 py-0.5 text-xs font-semibold text-slate-100 focus:border-sky-400 focus:outline-none"
            >
              {SYMBOLS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          ) : (
            <span className="font-semibold text-slate-100 whitespace-nowrap">
              {symbol}
              {!isFullscreen && (
                <span className="ml-1.5 text-sky-400">{timeframe}</span>
              )}
            </span>
          )}

          {/* Fullscreen 10-Timeframe Selector (1m..1M) */}
          {isFullscreen && onSelectTimeframe && (
            <div
              role="group"
              aria-label="Fullscreen timeframe selector"
              data-testid="fullscreen-timeframe-selector"
              className="flex items-center gap-0.5 rounded border border-slate-800 bg-[#0B1120] p-0.5 overflow-x-auto max-w-full"
            >
              {ALL_TIMEFRAMES.map((tf) => {
                const active = timeframe === tf;
                return (
                  <button
                    key={tf}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSelectTimeframe(tf)}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                        : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                    }`}
                  >
                    {tf}
                  </button>
                );
              })}
            </div>
          )}

          {/* Chart Type Selector (always accessible in fullscreen; compact in normal mode) */}
          <select
            aria-label="Select chart type"
            value={chartType}
            onChange={(e) => setChartType(e.target.value as ChartSeriesType)}
            className="rounded border border-slate-700/80 bg-[#0B1120] px-1.5 py-0.5 text-[11px] text-slate-200 focus:border-sky-400 focus:outline-none"
          >
            {CHART_SERIES_TYPES.map((ct) => (
              <option key={ct.id} value={ct.id}>
                {ct.label}
              </option>
            ))}
          </select>

          {/* Compact OHLC readout */}
          {activeBar && (
            <div className="hidden xl:flex items-center gap-2 text-[11px]">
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
            </div>
          )}
        </div>

        {/* Right: Indicators, Undo/Redo, Save, Object Tree/Settings, Reset Zoom, Fullscreen */}
        <div className="flex flex-wrap items-center gap-1.5 ml-auto">
          {/* Selected drawing quick actions */}
          {selectedDrawing && (
            <div className="flex items-center gap-1 rounded border border-sky-500/30 bg-sky-950/30 px-1.5 py-0.5">
              <span className="hidden sm:inline max-w-[90px] truncate text-[10px] text-sky-300">
                {selectedDrawing.name}
              </span>
              <button
                type="button"
                aria-label="Open selected drawing settings"
                title="Drawing settings"
                onClick={() => {
                  setPanelTab('settings');
                  setPanelOpen(true);
                }}
                className="rounded p-0.5 text-slate-300 hover:bg-slate-800 hover:text-sky-300"
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Duplicate selected drawing"
                title="Duplicate (Ctrl+D)"
                onClick={() => handleDuplicateDrawing(selectedDrawing.id)}
                className="rounded p-0.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Delete selected drawing"
                title="Delete (Del)"
                onClick={() => handleDeleteDrawing(selectedDrawing.id)}
                className="rounded p-0.5 text-rose-400 hover:bg-rose-950/60"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* SMC Indicators dropdown in fullscreen */}
          {isFullscreen && onToggleOverlay && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setIndicatorsOpen((prev) => !prev)}
                aria-expanded={indicatorsOpen}
                aria-label="Toggle SMC indicators"
                className="inline-flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/90 px-2 py-1 text-[11px] text-slate-200 hover:border-sky-500/50 hover:text-sky-300"
              >
                <Layers className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Indicators</span>
              </button>
              {indicatorsOpen && (
                <div className="absolute right-0 top-full mt-1 z-50 w-44 rounded-md border border-slate-700 bg-[#0F172A] p-2 shadow-xl space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    SMC Overlays
                  </div>
                  {OVERLAY_TOGGLE_ITEMS.map(({ key, label }) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer py-0.5"
                    >
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={overlays[key]}
                        onChange={() => onToggleOverlay(key)}
                        className="rounded border-slate-700 bg-[#0B1120] text-sky-400"
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Undo / Redo */}
          <div className="flex items-center gap-0.5 border-l border-slate-800 pl-1.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={history.past.length === 0}
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              className="rounded border border-slate-700/80 bg-slate-900/90 p-1 text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={history.future.length === 0}
              aria-label="Redo"
              title="Redo (Ctrl+Y)"
              className="rounded border border-slate-700/80 bg-slate-900/90 p-1 text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Save Drawings */}
          <button
            type="button"
            onClick={() => void persistDrawingsNow(drawings)}
            aria-label="Save drawings"
            title={
              saveState === 'saved'
                ? 'Drawings saved'
                : saveState === 'error'
                ? storageNotice || 'Saved locally'
                : 'Save drawings now'
            }
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
              saveState === 'saved'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : saveState === 'error'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                : 'border-slate-700/80 bg-slate-900/90 text-slate-300 hover:border-sky-500/50 hover:text-white'
            }`}
          >
            {saveState === 'saved' ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">
              {saveState === 'saving'
                ? 'Saving...'
                : saveState === 'saved'
                ? 'Saved'
                : 'Save'}
            </span>
          </button>

          {/* Toggle Right Drawing Panel (Object Tree / Settings) */}
          <button
            type="button"
            onClick={() => setPanelOpen((prev) => !prev)}
            aria-pressed={panelOpen}
            aria-label={panelOpen ? 'Hide object tree and settings' : 'Show object tree and settings'}
            title="Object Tree & Drawing Settings"
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition-colors ${
              panelOpen
                ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                : 'border-slate-700/80 bg-slate-900/90 text-slate-300 hover:border-slate-600 hover:text-white'
            }`}
          >
            {panelOpen ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">{drawings.length}</span>
          </button>

          {/* Live Indicator */}
          {isLiveStream && (
            <div className="hidden sm:flex items-center gap-1.5 px-1 text-[11px]">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-emerald-400 font-semibold">LIVE</span>
            </div>
          )}

          {/* Theme Toggle (accessible in both normal & fullscreen modes) */}
          <ThemeToggleButton compact />

          {/* Reset Zoom */}
          <button
            type="button"
            onClick={handleResetZoom}
            aria-label="Reset chart zoom"
            title="Reset zoom"
            className="inline-flex items-center justify-center rounded border border-slate-700/80 bg-slate-900/90 p-1 text-slate-300 hover:border-slate-600 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen (ESC)' : 'Fullscreen chart'}
            className="inline-flex items-center justify-center rounded border border-slate-700/80 bg-slate-900/90 p-1 text-slate-300 hover:border-emerald-500/50 hover:bg-slate-800 hover:text-emerald-400 transition-colors"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Warning banner inside fullscreen if provider doesn't support live timeframe or fallback occurred */}
      {isFullscreen && (feedWarning || storageNotice) && (
        <div className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-950/35 px-3 py-1 text-[11px] text-amber-200 shrink-0">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="truncate">{feedWarning || storageNotice}</span>
        </div>
      )}

      {/* MAIN CHART WORKSPACE ROW: Left Drawing Toolbar + Center Chart & Overlays + Right Panel */}
      <div
        className={
          isFullscreen
            ? 'relative flex flex-1 min-h-0 w-full overflow-hidden'
            : 'relative flex h-[480px] w-full overflow-hidden'
        }
      >
        {/* LEFT: Vertical Drawing Toolbar (always accessible in normal AND fullscreen modes) */}
        <DrawingToolbar
          activeTool={activeTool}
          onSelectTool={setActiveTool}
          magnetEnabled={magnetEnabled}
          onToggleMagnet={() => setMagnetEnabled((m) => !m)}
          allLocked={allLocked}
          onToggleLockAll={() => setAllLocked((l) => !l)}
          allHidden={allHidden}
          onToggleHideAll={() => setAllHidden((h) => !h)}
          canUndo={history.past.length > 0}
          canRedo={history.future.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          drawingCount={drawings.length}
          onDeleteAll={handleDeleteAllDrawings}
          compact={!isFullscreen}
        />

        {/* CENTER: Lightweight Charts Canvas + SMC Canvas + Independent Interactive SVG Drawing Layer */}
        <div
          className="relative flex-1 min-w-0 h-full overflow-hidden"
          data-testid="smc-chart-surface"
        >
          <div ref={containerRef} className="h-full w-full" />
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute inset-0 z-10"
          />
          {/* StructureDesk Brand Logo Badge (replaces default TradingView TV attribution icon) */}
          <div
            aria-hidden="true"
            data-testid="chart-brand-logo"
            className={`pointer-events-none select-none absolute bottom-8 left-3 z-10 flex items-center gap-1.5 rounded-md border px-2 py-1 backdrop-blur-xs transition-colors ${
              theme === 'light'
                ? 'border-slate-700/60 bg-slate-900/90 shadow-sm'
                : 'border-slate-800/70 bg-[#0B1120]/75'
            }`}
          >
            <img
              src="/logo.png"
              alt="StructureDesk"
              className="h-4 w-auto object-contain opacity-90"
            />
          </div>
          <DrawingOverlaySVG
            projector={projector}
            renderTick={svgRenderTick}
            symbol={symbol}
            timeframe={timeframe}
            uid={userId || 'local'}
            decimals={spec.decimals}
            intervalSec={intervalSec}
            candles={candles}
            drawings={drawings}
            allHidden={allHidden}
            allLocked={allLocked}
            magnetEnabled={magnetEnabled}
            activeTool={activeTool}
            selectedDrawingId={selectedDrawingId}
            defaultStyle={defaultStyle}
            accountBalance={accountBalance}
            riskPercent={riskPercent}
            onSelectDrawing={setSelectedDrawingId}
            onOpenSettings={(id) => {
              setSelectedDrawingId(id);
              setPanelTab('settings');
              setPanelOpen(true);
            }}
            onCreateDrawing={handleCreateDrawing}
            onUpdateDrawingLive={handleUpdateDrawingLive}
            onCommitDrawingLive={handleCommitDrawingLive}
            onDeleteDrawing={handleDeleteDrawing}
            onResetToCrosshair={() => setActiveTool('crosshair')}
          />
        </div>

        {/* RIGHT: Collapsible Drawing Properties & Object Tree Panel */}
        {panelOpen && (
          <DrawingPropertiesPanel
            activeTab={panelTab}
            onChangeTab={setPanelTab}
            onClose={() => setPanelOpen(false)}
            drawings={drawings}
            selectedDrawingId={selectedDrawingId}
            onSelectDrawing={setSelectedDrawingId}
            onUpdateDrawing={handleUpdateDrawingById}
            onDuplicateDrawing={handleDuplicateDrawing}
            onDeleteDrawing={handleDeleteDrawing}
            onSaveDefaultStyle={handleSaveDefaultStyle}
            decimals={spec.decimals}
          />
        )}
      </div>

      {/* BOTTOM BAR: UTC Time Scale Info, Price Info, Active Tool Hint */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-800/90 bg-[#0D1424] px-3 py-1 font-mono text-[10.5px] text-slate-400 shrink-0">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
          <span className="text-sky-300 font-medium whitespace-nowrap">
            {activeToolDef?.label ?? 'Crosshair'}
          </span>
          <span className="hidden sm:inline truncate text-slate-400">
            {activeToolDef?.hint}
          </span>
          {magnetEnabled && (
            <span className="rounded bg-amber-500/15 px-1.5 py-0.2 text-amber-300">
              MAGNET
            </span>
          )}
          {allLocked && (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.2 text-emerald-300">
              LOCKED
            </span>
          )}
          {allHidden && (
            <span className="rounded bg-rose-500/15 px-1.5 py-0.2 text-rose-300">
              HIDDEN
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 ml-auto whitespace-nowrap">
          {liveQuote && (
            <span className="hidden md:inline text-slate-300">
              Bid {liveQuote.bid.toFixed(spec.decimals)} · Ask {liveQuote.ask.toFixed(spec.decimals)}
            </span>
          )}
          {isFullscreen && feedProvider && (
            <span className="hidden lg:inline text-slate-500">{feedProvider}</span>
          )}
          <span className="text-slate-300">
            {symbol} · {timeframe} ·{' '}
            {isFullscreen
              ? `${utcNow} UTC`
              : lastTickTime
              ? `${new Date(lastTickTime).toISOString().slice(11, 19)} UTC`
              : activeBar
              ? `${new Date(activeBar.time * 1000).toISOString().slice(11, 16)} UTC`
              : 'UTC'}
          </span>
        </div>
      </div>
    </div>
  );
};
