import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildInitialPositionAnchors,
  computeExtendedSegment,
  computePositionMetrics,
  computeRotatedRectCorners,
  formatTimeDuration,
  getLineDashArray,
  projectPoint,
  snapToCandleOHLC,
  translateDrawing,
  updateDrawingAnchor,
} from '../../drawing/geometry';
import {
  createNewDrawing,
  FIB_TIME_ZONE_SEQUENCE,
  isCursorTool,
  TOOL_BY_ID,
} from '../../drawing/tools';
import type {
  ActiveToolId,
  ChartDrawing,
  ChartPoint,
  CoordinateProjector,
  DrawingStyle,
  DrawingType,
  PixelPoint,
} from '../../drawing/types';
import type { Candle, MarketSymbol, Timeframe } from '../../ict/types';

interface DrawingOverlaySVGProps {
  projector: CoordinateProjector;
  renderTick: number; // Incremented on pan/zoom/resize via rAF
  symbol: MarketSymbol;
  timeframe: Timeframe;
  uid: string;
  decimals: number;
  intervalSec: number;
  candles: Candle[];
  drawings: ChartDrawing[];
  allHidden: boolean;
  allLocked: boolean;
  magnetEnabled: boolean;
  activeTool: ActiveToolId;
  selectedDrawingId: string | null;
  defaultStyle: DrawingStyle;
  accountBalance: number;
  riskPercent: number;
  onSelectDrawing: (id: string | null) => void;
  onOpenSettings: (id: string) => void;
  onCreateDrawing: (drawing: ChartDrawing) => void;
  onUpdateDrawingLive: (drawing: ChartDrawing) => void;
  onCommitDrawingLive: (drawing: ChartDrawing) => void;
  onDeleteDrawing: (id: string) => void;
  onResetToCrosshair: () => void;
}

interface ActiveDragState {
  mode: 'move' | 'anchor';
  drawingId: string;
  anchorIndex?: number;
  startChartPoint: ChartPoint;
  originalDrawing: ChartDrawing;
  latestDrawing: ChartDrawing;
  moved: boolean;
}

interface DraftDrawingState {
  type: DrawingType;
  anchors: ChartPoint[];
  cursorPoint: ChartPoint;
  isDraggingCreate: boolean;
  pointerDownPixel: PixelPoint;
}

export const DrawingOverlaySVG: React.FC<DrawingOverlaySVGProps> = ({
  projector,
  renderTick,
  symbol,
  timeframe,
  uid,
  decimals,
  intervalSec,
  candles,
  drawings,
  allHidden,
  allLocked,
  magnetEnabled,
  activeTool,
  selectedDrawingId,
  defaultStyle,
  accountBalance,
  riskPercent,
  onSelectDrawing,
  onOpenSettings,
  onCreateDrawing,
  onUpdateDrawingLive,
  onCommitDrawingLive,
  onDeleteDrawing,
  onResetToCrosshair,
}) => {
  // Touching renderTick ensures fresh projection on chart zoom/scroll/resize
  void renderTick;

  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<ActiveDragState | null>(null);
  const draftRef = useRef<DraftDrawingState | null>(null);
  const rafPreviewRef = useRef<number>(0);
  const longPressTimerRef = useRef<number | null>(null);
  const [draftSnapshot, setDraftSnapshot] = useState<DraftDrawingState | null>(null);
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);

  const isDrawingMode = !isCursorTool(activeTool);
  const isEraser = activeTool === 'eraser';

  // Clear unfinished draft if tool changes
  useEffect(() => {
    draftRef.current = null;
    setDraftSnapshot(null);
  }, [activeTool, symbol, timeframe]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafPreviewRef.current);
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const scheduleDraftPaint = useCallback(() => {
    cancelAnimationFrame(rafPreviewRef.current);
    rafPreviewRef.current = requestAnimationFrame(() => {
      setDraftSnapshot(draftRef.current ? { ...draftRef.current } : null);
    });
  }, []);

  const getLocalPixel = useCallback((clientX: number, clientY: number): PixelPoint | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  }, []);

  const pixelToChartPoint = useCallback(
    (px: PixelPoint, applyMagnet = magnetEnabled): ChartPoint | null => {
      const time = projector.xToTime(px.x);
      const price = projector.yToPrice(px.y);
      if (time === null || price === null || !Number.isFinite(time) || !Number.isFinite(price)) {
        return null;
      }
      const raw: ChartPoint = { time: Math.round(time), price };
      if (!applyMagnet || candles.length === 0) return raw;

      const topPrice = projector.yToPrice(0);
      const botPrice = projector.yToPrice(projector.height);
      const visibleRange =
        topPrice !== null && botPrice !== null ? Math.abs(topPrice - botPrice) : Math.abs(price) * 0.02;
      const maxPriceDiff = Math.max(visibleRange * 0.045, 1e-6);

      return snapToCandleOHLC(raw, candles, Math.max(intervalSec, 60), maxPriceDiff);
    },
    [projector, magnetEnabled, candles, intervalSec]
  );

  const finalizeDraft = useCallback(
    (type: DrawingType, anchors: ChartPoint[]) => {
      const created = createNewDrawing({
        uid,
        symbol,
        timeframe,
        type,
        anchors,
        defaultStyle,
        accountBalance,
        riskPercent,
        existingCount: drawings.length,
      });
      draftRef.current = null;
      setDraftSnapshot(null);
      onCreateDrawing(created);
      onSelectDrawing(created.id);
      if (type === 'text' || type === 'note' || type === 'callout') {
        setInlineEditId(created.id);
      }
      onResetToCrosshair();
    },
    [
      uid,
      symbol,
      timeframe,
      defaultStyle,
      accountBalance,
      riskPercent,
      drawings.length,
      onCreateDrawing,
      onSelectDrawing,
      onResetToCrosshair,
    ]
  );

  // Keyboard Enter finishes polyline/path; Escape cancels draft
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && draftRef.current) {
        draftRef.current = null;
        setDraftSnapshot(null);
        return;
      }
      if (e.key === 'Enter' && draftRef.current) {
        const d = draftRef.current;
        const mode = TOOL_BY_ID[d.type]?.creationMode;
        if (mode === 'poly' && d.anchors.length >= 2) {
          e.preventDefault();
          finalizeDraft(d.type, d.anchors);
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [finalizeDraft]);

  // Global window pointer move/up for smooth dragging of existing drawings / handles
  useEffect(() => {
    const handleWindowMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;

      const px = getLocalPixel(e.clientX, e.clientY);
      if (!px) return;
      const pt = pixelToChartPoint(px, drag.mode === 'anchor' && magnetEnabled);
      if (!pt) return;

      let nextDrawing: ChartDrawing;
      if (drag.mode === 'move') {
        const dt = pt.time - drag.startChartPoint.time;
        const dp = pt.price - drag.startChartPoint.price;
        if (Math.abs(dt) > 0 || Math.abs(dp) > 0) drag.moved = true;
        nextDrawing = translateDrawing(drag.originalDrawing, dt, dp);
      } else {
        drag.moved = true;
        nextDrawing = updateDrawingAnchor(drag.originalDrawing, drag.anchorIndex ?? 0, pt);
      }

      drag.latestDrawing = nextDrawing;
      cancelAnimationFrame(rafPreviewRef.current);
      rafPreviewRef.current = requestAnimationFrame(() => {
        onUpdateDrawingLive(nextDrawing);
      });
    };

    const handleWindowUp = () => {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      if (drag.moved) {
        onCommitDrawingLive(drag.latestDrawing);
      }
    };

    window.addEventListener('pointermove', handleWindowMove);
    window.addEventListener('pointerup', handleWindowUp);
    window.addEventListener('pointercancel', handleWindowUp);
    return () => {
      window.removeEventListener('pointermove', handleWindowMove);
      window.removeEventListener('pointerup', handleWindowUp);
      window.removeEventListener('pointercancel', handleWindowUp);
    };
  }, [getLocalPixel, pixelToChartPoint, magnetEnabled, onUpdateDrawingLive, onCommitDrawingLive]);

  const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDrawingMode) {
      // Clicking empty area deselects drawing
      if (e.target === svgRef.current && selectedDrawingId) {
        onSelectDrawing(null);
      }
      return;
    }

    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();

    const px = getLocalPixel(e.clientX, e.clientY);
    if (!px) return;
    const pt = pixelToChartPoint(px);
    if (!pt) return;

    const toolType = activeTool as DrawingType;
    const mode = TOOL_BY_ID[toolType]?.creationMode ?? 'two-point';

    if (mode === 'single') {
      finalizeDraft(toolType, [pt]);
      return;
    }

    if (mode === 'freehand') {
      e.currentTarget.setPointerCapture(e.pointerId);
      draftRef.current = {
        type: toolType,
        anchors: [pt],
        cursorPoint: pt,
        isDraggingCreate: true,
        pointerDownPixel: px,
      };
      scheduleDraftPaint();
      return;
    }

    if (mode === 'poly') {
      if (!draftRef.current) {
        draftRef.current = {
          type: toolType,
          anchors: [pt],
          cursorPoint: pt,
          isDraggingCreate: false,
          pointerDownPixel: px,
        };
      } else {
        const last = draftRef.current.anchors[draftRef.current.anchors.length - 1];
        const lastPx = last ? projectPoint(last, projector) : null;
        if (lastPx && Math.hypot(lastPx.x - px.x, lastPx.y - px.y) < 10 && draftRef.current.anchors.length >= 2) {
          finalizeDraft(toolType, draftRef.current.anchors);
          return;
        }
        draftRef.current = {
          ...draftRef.current,
          anchors: [...draftRef.current.anchors, pt],
          cursorPoint: pt,
        };
      }
      scheduleDraftPaint();
      return;
    }

    if (mode === 'three-point') {
      if (!draftRef.current) {
        e.currentTarget.setPointerCapture(e.pointerId);
        draftRef.current = {
          type: toolType,
          anchors: [pt],
          cursorPoint: pt,
          isDraggingCreate: true,
          pointerDownPixel: px,
        };
        scheduleDraftPaint();
      } else if (draftRef.current.anchors.length === 1) {
        draftRef.current = {
          ...draftRef.current,
          anchors: [draftRef.current.anchors[0], pt],
          cursorPoint: pt,
          isDraggingCreate: false,
        };
        scheduleDraftPaint();
      } else {
        finalizeDraft(toolType, [
          draftRef.current.anchors[0],
          draftRef.current.anchors[1],
          pt,
        ]);
      }
      return;
    }

    if (mode === 'position') {
      e.currentTarget.setPointerCapture(e.pointerId);
      draftRef.current = {
        type: toolType,
        anchors: [pt],
        cursorPoint: pt,
        isDraggingCreate: true,
        pointerDownPixel: px,
      };
      scheduleDraftPaint();
      return;
    }

    // Standard two-point tool: supports both click-drag-release AND click-move-click
    if (!draftRef.current) {
      e.currentTarget.setPointerCapture(e.pointerId);
      draftRef.current = {
        type: toolType,
        anchors: [pt],
        cursorPoint: pt,
        isDraggingCreate: true,
        pointerDownPixel: px,
      };
      scheduleDraftPaint();
    } else {
      finalizeDraft(toolType, [draftRef.current.anchors[0], pt]);
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const draft = draftRef.current;
    if (!draft) return;

    const px = getLocalPixel(e.clientX, e.clientY);
    if (!px) return;
    const pt = pixelToChartPoint(px, draft.type !== 'brush' && magnetEnabled);
    if (!pt) return;

    if (draft.type === 'brush' && draft.isDraggingCreate) {
      const last = draft.anchors[draft.anchors.length - 1];
      const lastPx = last ? projectPoint(last, projector) : null;
      if (!lastPx || Math.hypot(px.x - lastPx.x, px.y - lastPx.y) >= 4) {
        draft.anchors = [...draft.anchors, pt];
      }
    }

    draft.cursorPoint = pt;
    scheduleDraftPaint();
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const draft = draftRef.current;
    if (!draft || !draft.isDraggingCreate) return;

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const px = getLocalPixel(e.clientX, e.clientY);
    const pt = px ? pixelToChartPoint(px, draft.type !== 'brush' && magnetEnabled) : draft.cursorPoint;
    const finalPt = pt ?? draft.cursorPoint;
    const dist = px
      ? Math.hypot(px.x - draft.pointerDownPixel.x, px.y - draft.pointerDownPixel.y)
      : 0;

    const mode = TOOL_BY_ID[draft.type]?.creationMode ?? 'two-point';

    if (mode === 'freehand') {
      const pts = draft.anchors.length >= 2 ? draft.anchors : [draft.anchors[0], finalPt];
      finalizeDraft(draft.type, pts);
      return;
    }

    if (mode === 'position') {
      const topP = projector.yToPrice(0);
      const botP = projector.yToPrice(projector.height);
      const visiblePriceSpan =
        topP !== null && botP !== null ? Math.abs(topP - botP) : Math.abs(draft.anchors[0].price) * 0.02;
      const anchors = buildInitialPositionAnchors({
        direction: draft.type === 'short_position' ? 'short' : 'long',
        start: draft.anchors[0],
        dragEnd: dist > 10 ? finalPt : undefined,
        intervalSec: Math.max(intervalSec, 60),
        fallbackRangePrice: visiblePriceSpan,
      });
      finalizeDraft(draft.type, anchors);
      return;
    }

    if (mode === 'three-point') {
      if (dist > 10) {
        draft.anchors = [draft.anchors[0], finalPt];
      }
      draft.isDraggingCreate = false;
      scheduleDraftPaint();
      return;
    }

    // Two-point tool: if user dragged (> 10px), complete immediately; otherwise stay in click-click mode
    if (dist > 10) {
      finalizeDraft(draft.type, [draft.anchors[0], finalPt]);
    } else {
      draft.isDraggingCreate = false;
      scheduleDraftPaint();
    }
  };

  const handleSvgDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const draft = draftRef.current;
    if (draft && TOOL_BY_ID[draft.type]?.creationMode === 'poly' && draft.anchors.length >= 2) {
      e.preventDefault();
      e.stopPropagation();
      finalizeDraft(draft.type, draft.anchors);
    }
  };

  const startDrawingBodyDrag = (
    e: React.PointerEvent<SVGElement>,
    drawing: ChartDrawing
  ) => {
    e.stopPropagation();

    if (isEraser) {
      if (!allLocked && !drawing.locked) {
        onDeleteDrawing(drawing.id);
      }
      return;
    }
    if (isDrawingMode) return;

    onSelectDrawing(drawing.id);

    // Touch long-press opens drawing settings
    if (e.pointerType === 'touch') {
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = window.setTimeout(() => {
        onOpenSettings(drawing.id);
      }, 520);
    }

    if (allLocked || drawing.locked) return;

    const px = getLocalPixel(e.clientX, e.clientY);
    if (!px) return;
    const pt = pixelToChartPoint(px, false);
    if (!pt) return;

    dragRef.current = {
      mode: 'move',
      drawingId: drawing.id,
      startChartPoint: pt,
      originalDrawing: drawing,
      latestDrawing: drawing,
      moved: false,
    };
  };

  const startAnchorDrag = (
    e: React.PointerEvent<SVGElement>,
    drawing: ChartDrawing,
    anchorIndex: number
  ) => {
    e.stopPropagation();
    if (isDrawingMode || isEraser) return;
    if (allLocked || drawing.locked) return;

    const px = getLocalPixel(e.clientX, e.clientY);
    if (!px) return;
    const pt = pixelToChartPoint(px, magnetEnabled);
    if (!pt) return;

    dragRef.current = {
      mode: 'anchor',
      drawingId: drawing.id,
      anchorIndex,
      startChartPoint: pt,
      originalDrawing: drawing,
      latestDrawing: drawing,
      moved: false,
    };
  };

  // Build preview drawing object from draftSnapshot
  const previewDrawing: ChartDrawing | null = (() => {
    if (!draftSnapshot) return null;
    const { type, anchors, cursorPoint } = draftSnapshot;
    let previewAnchors: ChartPoint[];
    if (type === 'long_position' || type === 'short_position') {
      const topP = projector.yToPrice(0);
      const botP = projector.yToPrice(projector.height);
      const visibleSpan =
        topP !== null && botP !== null ? Math.abs(topP - botP) : Math.abs(anchors[0].price) * 0.02;
      previewAnchors = buildInitialPositionAnchors({
        direction: type === 'short_position' ? 'short' : 'long',
        start: anchors[0],
        dragEnd: cursorPoint,
        intervalSec: Math.max(intervalSec, 60),
        fallbackRangePrice: visibleSpan,
      });
    } else if (type === 'brush') {
      previewAnchors = anchors;
    } else {
      previewAnchors = [...anchors, cursorPoint];
    }

    return {
      ...createNewDrawing({
        uid,
        symbol,
        timeframe,
        type,
        anchors: previewAnchors,
        defaultStyle,
        accountBalance,
        riskPercent,
      }),
      id: '__preview__',
    };
  })();

  const formatPrice = (p: number) => p.toFixed(decimals);
  const formatTimeShort = (t: number) => {
    const d = new Date(t * 1000);
    return `${d.toISOString().slice(5, 10)} ${d.toISOString().slice(11, 16)}`;
  };

  const renderDrawingElement = (drawing: ChartDrawing, isPreview: boolean) => {
    if (!drawing.visible && !isPreview) return null;

    const pts = drawing.anchors.map((a) => projectPoint(a, projector));
    if (pts.some((p) => p === null)) return null;
    const validPts = pts as PixelPoint[];
    if (validPts.length === 0) return null;

    const isSelected = !isPreview && drawing.id === selectedDrawingId;
    const { style } = drawing;
    const dash = getLineDashArray(style.lineStyle);
    const fontWeight = style.fontStyle === 'bold' ? 700 : 500;
    const fontStyleCss = style.fontStyle === 'italic' ? 'italic' : 'normal';
    const hitPointerClass =
      isPreview || isDrawingMode
        ? 'pointer-events-none'
        : isEraser
        ? 'pointer-events-auto cursor-pointer'
        : 'pointer-events-auto cursor-move';

    const commonBodyHandlers = isPreview
      ? {}
      : {
          onPointerDown: (e: React.PointerEvent<SVGElement>) =>
            startDrawingBodyDrag(e, drawing),
          onDoubleClick: (e: React.MouseEvent<SVGElement>) => {
            e.stopPropagation();
            onSelectDrawing(drawing.id);
            if (
              drawing.type === 'text' ||
              drawing.type === 'note' ||
              drawing.type === 'callout'
            ) {
              setInlineEditId(drawing.id);
            } else {
              onOpenSettings(drawing.id);
            }
          },
        };

    const p0 = validPts[0];
    const p1 = validPts[1] ?? p0;
    const p2 = validPts[2] ?? p1;
    const w = projector.width;
    const h = projector.height;
    const priceAxisWidth = 68;
    const plotRight = Math.max(40, w - priceAxisWidth);

    const arrowMarkerId = `arrow-${drawing.id}`;
    const arrowStartMarkerId = `arrow-start-${drawing.id}`;

    let shapeContent: React.ReactNode = null;

    switch (drawing.type) {
      case 'trend_line':
      case 'ray':
      case 'extended_line':
      case 'arrow':
      case 'double_arrow': {
        const extL = drawing.type === 'extended_line' || style.extendLeft;
        const extR =
          drawing.type === 'ray' ||
          drawing.type === 'extended_line' ||
          style.extendRight;
        const [s, e] = computeExtendedSegment(p0, p1, w, h, extL, extR);
        const midX = (p0.x + p1.x) / 2;
        const midY = (p0.y + p1.y) / 2;
        shapeContent = (
          <>
            {(drawing.type === 'arrow' || drawing.type === 'double_arrow') && (
              <defs>
                <marker
                  id={arrowMarkerId}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill={style.color} />
                </marker>
                {drawing.type === 'double_arrow' && (
                  <marker
                    id={arrowStartMarkerId}
                    viewBox="0 0 10 10"
                    refX="2"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto"
                  >
                    <path d="M 10 1 L 0 5 L 10 9 z" fill={style.color} />
                  </marker>
                )}
              </defs>
            )}
            <line
              x1={s.x}
              y1={s.y}
              x2={e.x}
              y2={e.y}
              stroke="transparent"
              strokeWidth={14}
              className={hitPointerClass}
              {...commonBodyHandlers}
            />
            <line
              x1={s.x}
              y1={s.y}
              x2={e.x}
              y2={e.y}
              stroke={style.color}
              strokeWidth={style.lineWidth}
              strokeDasharray={dash}
              markerEnd={
                drawing.type === 'arrow' || drawing.type === 'double_arrow'
                  ? `url(#${arrowMarkerId})`
                  : undefined
              }
              markerStart={
                drawing.type === 'double_arrow' ? `url(#${arrowStartMarkerId})` : undefined
              }
              className="pointer-events-none"
            />
            {style.showLabels && drawing.text && (
              <text
                x={midX}
                y={midY - 8}
                fill={style.color}
                fontSize={style.fontSize}
                fontWeight={fontWeight}
                fontStyle={fontStyleCss}
                textAnchor="middle"
                className="pointer-events-none select-none font-mono"
              >
                {drawing.text}
              </text>
            )}
          </>
        );
        break;
      }

      case 'horizontal_line':
      case 'horizontal_ray':
      case 'entry_price':
      case 'stop_loss':
      case 'take_profit': {
        const isRay =
          drawing.type === 'horizontal_ray' ||
          drawing.type === 'entry_price' ||
          drawing.type === 'stop_loss' ||
          drawing.type === 'take_profit';
        const x1 = isRay && !style.extendLeft ? p0.x : 0;
        const x2 = plotRight;
        const tagText =
          drawing.text ||
          (drawing.type === 'entry_price'
            ? 'ENTRY'
            : drawing.type === 'stop_loss'
            ? 'SL'
            : drawing.type === 'take_profit'
            ? 'TP'
            : '');
        const priceStr = formatPrice(drawing.anchors[0].price);

        shapeContent = (
          <>
            <line
              x1={x1}
              y1={p0.y}
              x2={x2}
              y2={p0.y}
              stroke="transparent"
              strokeWidth={14}
              className={hitPointerClass}
              {...commonBodyHandlers}
            />
            <line
              x1={x1}
              y1={p0.y}
              x2={x2}
              y2={p0.y}
              stroke={style.color}
              strokeWidth={style.lineWidth}
              strokeDasharray={dash}
              className="pointer-events-none"
            />
            {style.showPrice && (
              <g className="pointer-events-none">
                <rect
                  x={plotRight - 2}
                  y={p0.y - 9}
                  width={66}
                  height={18}
                  rx={3}
                  fill={style.color}
                />
                <text
                  x={plotRight + 31}
                  y={p0.y + 4}
                  fill="#0B1120"
                  fontSize={10}
                  fontWeight={700}
                  textAnchor="middle"
                  className="font-mono"
                >
                  {priceStr}
                </text>
              </g>
            )}
            {style.showLabels && tagText && (
              <g className="pointer-events-none">
                <rect
                  x={Math.max(8, x1 + 6)}
                  y={p0.y - 19}
                  width={Math.max(46, tagText.length * 7.2 + 12)}
                  height={16}
                  rx={3}
                  fill="#0F172A"
                  stroke={style.color}
                  strokeWidth={0.8}
                />
                <text
                  x={Math.max(14, x1 + 12)}
                  y={p0.y - 8}
                  fill={style.color}
                  fontSize={10}
                  fontWeight={600}
                  className="font-mono"
                >
                  {tagText}
                </text>
              </g>
            )}
          </>
        );
        break;
      }

      case 'vertical_line': {
        shapeContent = (
          <>
            <line
              x1={p0.x}
              y1={0}
              x2={p0.x}
              y2={h}
              stroke="transparent"
              strokeWidth={14}
              className={hitPointerClass}
              {...commonBodyHandlers}
            />
            <line
              x1={p0.x}
              y1={0}
              x2={p0.x}
              y2={h}
              stroke={style.color}
              strokeWidth={style.lineWidth}
              strokeDasharray={dash}
              className="pointer-events-none"
            />
            {style.showTime && (
              <g className="pointer-events-none">
                <rect
                  x={p0.x - 42}
                  y={h - 22}
                  width={84}
                  height={18}
                  rx={3}
                  fill={style.color}
                />
                <text
                  x={p0.x}
                  y={h - 9}
                  fill="#0B1120"
                  fontSize={9.5}
                  fontWeight={700}
                  textAnchor="middle"
                  className="font-mono"
                >
                  {formatTimeShort(drawing.anchors[0].time)}
                </text>
              </g>
            )}
          </>
        );
        break;
      }

      case 'cross_line': {
        shapeContent = (
          <>
            <line
              x1={0}
              y1={p0.y}
              x2={plotRight}
              y2={p0.y}
              stroke="transparent"
              strokeWidth={14}
              className={hitPointerClass}
              {...commonBodyHandlers}
            />
            <line
              x1={p0.x}
              y1={0}
              x2={p0.x}
              y2={h}
              stroke="transparent"
              strokeWidth={14}
              className={hitPointerClass}
              {...commonBodyHandlers}
            />
            <line
              x1={0}
              y1={p0.y}
              x2={plotRight}
              y2={p0.y}
              stroke={style.color}
              strokeWidth={style.lineWidth}
              strokeDasharray={dash}
              className="pointer-events-none"
            />
            <line
              x1={p0.x}
              y1={0}
              x2={p0.x}
              y2={h}
              stroke={style.color}
              strokeWidth={style.lineWidth}
              strokeDasharray={dash}
              className="pointer-events-none"
            />
            {style.showPrice && (
              <text
                x={p0.x + 8}
                y={p0.y - 6}
                fill={style.color}
                fontSize={10}
                className="pointer-events-none font-mono"
              >
                {formatPrice(drawing.anchors[0].price)}
              </text>
            )}
          </>
        );
        break;
      }

      case 'parallel_channel': {
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;
        const ox = p2.x - p0.x;
        const oy = p2.y - p0.y;
        const p3 = { x: p1.x + ox, y: p1.y + oy };
        const midA = { x: p0.x + ox / 2, y: p0.y + oy / 2 };
        const midB = { x: p1.x + ox / 2, y: p1.y + oy / 2 };
        const poly = `${p0.x},${p0.y} ${p1.x},${p1.y} ${p3.x},${p3.y} ${p2.x},${p2.y}`;
        void dx;
        void dy;
        shapeContent = (
          <>
            <polygon
              points={poly}
              fill={style.fillColor}
              fillOpacity={style.fillOpacity}
              className={hitPointerClass}
              {...commonBodyHandlers}
            />
            <line
              x1={p0.x}
              y1={p0.y}
              x2={p1.x}
              y2={p1.y}
              stroke={style.color}
              strokeWidth={style.lineWidth}
              strokeDasharray={dash}
              className="pointer-events-none"
            />
            <line
              x1={p2.x}
              y1={p2.y}
              x2={p3.x}
              y2={p3.y}
              stroke={style.color}
              strokeWidth={style.lineWidth}
              strokeDasharray={dash}
              className="pointer-events-none"
            />
            <line
              x1={midA.x}
              y1={midA.y}
              x2={midB.x}
              y2={midB.y}
              stroke={style.color}
              strokeOpacity={0.55}
              strokeWidth={1}
              strokeDasharray="4 4"
              className="pointer-events-none"
            />
          </>
        );
        break;
      }

      case 'fib_retracement':
      case 'fib_extension':
      case 'trend_fib_extension': {
        const levels = (drawing.fibLevels ?? []).filter((l) => l.enabled);
        const isThreePt = drawing.type === 'trend_fib_extension' && drawing.anchors.length >= 3;
        const aPrice = drawing.anchors[0].price;
        const bPrice = drawing.anchors[1]?.price ?? aPrice;
        const cPrice = isThreePt ? drawing.anchors[2].price : bPrice;
        const diff = bPrice - aPrice;

        const leftX = style.extendLeft
          ? 0
          : Math.min(p0.x, p1.x, isThreePt ? p2.x : p1.x);
        const rightX = style.extendRight
          ? plotRight
          : Math.max(p0.x, p1.x, isThreePt ? p2.x : p1.x, Math.min(p0.x, p1.x) + 120);

        const levelYs = levels
          .map((lvl) => {
            const levelPrice = isThreePt
              ? cPrice + diff * lvl.level
              : drawing.type === 'fib_extension'
              ? aPrice + diff * lvl.level
              : bPrice - diff * lvl.level;
            const y = projector.priceToY(levelPrice);
            return y !== null ? { lvl, levelPrice, y } : null;
          })
          .filter(Boolean) as Array<{ lvl: (typeof levels)[number]; levelPrice: number; y: number }>;

        shapeContent = (
          <>
            {/* Trend diagonal reference */}
            <line
              x1={p0.x}
              y1={p0.y}
              x2={p1.x}
              y2={p1.y}
              stroke={style.color}
              strokeWidth={1}
              strokeDasharray="4 4"
              strokeOpacity={0.6}
              className="pointer-events-none"
            />
            {isThreePt && (
              <line
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={style.color}
                strokeWidth={1}
                strokeDasharray="4 4"
                strokeOpacity={0.6}
                className="pointer-events-none"
              />
            )}

            {/* Shaded bands between consecutive enabled Fib levels */}
            {levelYs.map((item, i) => {
              const next = levelYs[i + 1];
              if (!next) return null;
              const yTop = Math.min(item.y, next.y);
              const bandH = Math.abs(next.y - item.y);
              return (
                <rect
                  key={`band-${item.lvl.id}`}
                  x={leftX}
                  y={yTop}
                  width={Math.max(10, rightX - leftX)}
                  height={bandH}
                  fill={item.lvl.color}
                  fillOpacity={Math.max(0.04, style.fillOpacity * 0.7)}
                  className={hitPointerClass}
                  {...commonBodyHandlers}
                />
              );
            })}

            {/* Level lines + Price & Percentage labels */}
            {levelYs.map(({ lvl, levelPrice, y }) => (
              <g key={lvl.id}>
                <line
                  x1={leftX}
                  y1={y}
                  x2={rightX}
                  y2={y}
                  stroke="transparent"
                  strokeWidth={10}
                  className={hitPointerClass}
                  {...commonBodyHandlers}
                />
                <line
                  x1={leftX}
                  y1={y}
                  x2={rightX}
                  y2={y}
                  stroke={lvl.color}
                  strokeWidth={style.lineWidth}
                  strokeDasharray={dash}
                  className="pointer-events-none"
                />
                {style.showLabels && (
                  <text
                    x={leftX + 6}
                    y={y - 3}
                    fill={lvl.color}
                    fontSize={Math.max(9.5, style.fontSize - 1)}
                    fontWeight={fontWeight}
                    className="pointer-events-none font-mono select-none"
                  >
                    {style.showPercentages ? `${(lvl.level * 100).toFixed(1)}%` : lvl.level}
                    {style.showPrice ? ` (${formatPrice(levelPrice)})` : ''}
                  </text>
                )}
              </g>
            ))}
          </>
        );
        break;
      }

      case 'fib_channel': {
        const levels = (drawing.fibLevels ?? []).filter((l) => l.enabled);
        const ox = p2.x - p0.x;
        const oy = p2.y - p0.y;
        shapeContent = (
          <>
            {levels.map((lvl) => {
              const s = { x: p0.x + ox * lvl.level, y: p0.y + oy * lvl.level };
              const e = { x: p1.x + ox * lvl.level, y: p1.y + oy * lvl.level };
              return (
                <g key={lvl.id}>
                  <line
                    x1={s.x}
                    y1={s.y}
                    x2={e.x}
                    y2={e.y}
                    stroke="transparent"
                    strokeWidth={12}
                    className={hitPointerClass}
                    {...commonBodyHandlers}
                  />
                  <line
                    x1={s.x}
                    y1={s.y}
                    x2={e.x}
                    y2={e.y}
                    stroke={lvl.color}
                    strokeWidth={style.lineWidth}
                    strokeDasharray={dash}
                    className="pointer-events-none"
                  />
                  {style.showLabels && (
                    <text
                      x={e.x + 4}
                      y={e.y + 3}
                      fill={lvl.color}
                      fontSize={10}
                      className="pointer-events-none font-mono"
                    >
                      {lvl.level}
                    </text>
                  )}
                </g>
              );
            })}
          </>
        );
        break;
      }

      case 'fib_time_zone': {
        const dt = drawing.anchors[1]
          ? drawing.anchors[1].time - drawing.anchors[0].time
          : intervalSec * 5;
        const safeDt = dt === 0 ? intervalSec * 5 : dt;
        shapeContent = (
          <>
            {FIB_TIME_ZONE_SEQUENCE.map((fibNum) => {
              const t = drawing.anchors[0].time + safeDt * fibNum;
              const x = projector.timeToX(t);
              if (x === null || x < -40 || x > w + 40) return null;
              return (
                <g key={`tz-${fibNum}`}>
                  <line
                    x1={x}
                    y1={0}
                    x2={x}
                    y2={h}
                    stroke="transparent"
                    strokeWidth={10}
                    className={hitPointerClass}
                    {...commonBodyHandlers}
                  />
                  <line
                    x1={x}
                    y1={0}
                    x2={x}
                    y2={h}
                    stroke={style.color}
                    strokeWidth={fibNum <= 1 ? style.lineWidth : 1}
                    strokeDasharray={fibNum <= 1 ? dash : '3 3'}
                    strokeOpacity={0.75}
                    className="pointer-events-none"
                  />
                  {style.showLabels && (
                    <text
                      x={x + 4}
                      y={16}
                      fill={style.color}
                      fontSize={10}
                      className="pointer-events-none font-mono"
                    >
                      {fibNum}
                    </text>
                  )}
                </g>
              );
            })}
          </>
        );
        break;
      }

      case 'rectangle': {
        const x = Math.min(p0.x, p1.x);
        const y = Math.min(p0.y, p1.y);
        const rw = Math.max(4, Math.abs(p1.x - p0.x));
        const rh = Math.max(4, Math.abs(p1.y - p0.y));
        const rightEdge = style.extendRight ? plotRight : x + rw;
        const leftEdge = style.extendLeft ? 0 : x;

        shapeContent = (
          <>
            <rect
              x={leftEdge}
              y={y}
              width={Math.max(4, rightEdge - leftEdge)}
              height={rh}
              fill={style.fillColor}
              fillOpacity={style.fillOpacity}
              stroke={style.color}
              strokeWidth={style.lineWidth}
              strokeDasharray={dash}
              className={hitPointerClass}
              {...commonBodyHandlers}
            />
            {style.showLabels && drawing.text && (
              <text
                x={leftEdge + 6}
                y={y + style.fontSize + 4}
                fill={style.color}
                fontSize={style.fontSize}
                fontWeight={fontWeight}
                fontStyle={fontStyleCss}
                className="pointer-events-none font-mono"
              >
                {drawing.text}
              </text>
            )}
          </>
        );
        break;
      }

      case 'rotated_rectangle': {
        const corners = computeRotatedRectCorners(p0, p1, p2);
        const poly = corners.map((c) => `${c.x},${c.y}`).join(' ');
        shapeContent = (
          <polygon
            points={poly}
            fill={style.fillColor}
            fillOpacity={style.fillOpacity}
            stroke={style.color}
            strokeWidth={style.lineWidth}
            strokeDasharray={dash}
            className={hitPointerClass}
            {...commonBodyHandlers}
          />
        );
        break;
      }

      case 'circle': {
        const r = Math.max(4, Math.hypot(p1.x - p0.x, p1.y - p0.y));
        shapeContent = (
          <circle
            cx={p0.x}
            cy={p0.y}
            r={r}
            fill={style.fillColor}
            fillOpacity={style.fillOpacity}
            stroke={style.color}
            strokeWidth={style.lineWidth}
            strokeDasharray={dash}
            className={hitPointerClass}
            {...commonBodyHandlers}
          />
        );
        break;
      }

      case 'ellipse': {
        const cx = (p0.x + p1.x) / 2;
        const cy = (p0.y + p1.y) / 2;
        const rx = Math.max(4, Math.abs(p1.x - p0.x) / 2);
        const ry = Math.max(4, Math.abs(p1.y - p0.y) / 2);
        shapeContent = (
          <ellipse
            cx={cx}
            cy={cy}
            rx={rx}
            ry={ry}
            fill={style.fillColor}
            fillOpacity={style.fillOpacity}
            stroke={style.color}
            strokeWidth={style.lineWidth}
            strokeDasharray={dash}
            className={hitPointerClass}
            {...commonBodyHandlers}
          />
        );
        break;
      }

      case 'triangle': {
        const poly = `${p0.x},${p0.y} ${p1.x},${p1.y} ${p2.x},${p2.y}`;
        shapeContent = (
          <polygon
            points={poly}
            fill={style.fillColor}
            fillOpacity={style.fillOpacity}
            stroke={style.color}
            strokeWidth={style.lineWidth}
            strokeDasharray={dash}
            className={hitPointerClass}
            {...commonBodyHandlers}
          />
        );
        break;
      }

      case 'polyline':
      case 'path':
      case 'brush': {
        const pathD = validPts
          .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
          .join(' ');
        shapeContent = (
          <>
            {drawing.type === 'path' && (
              <defs>
                <marker
                  id={arrowMarkerId}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill={style.color} />
                </marker>
              </defs>
            )}
            <path
              d={pathD}
              fill="none"
              stroke="transparent"
              strokeWidth={14}
              strokeLinecap="round"
              strokeLinejoin="round"
              className={hitPointerClass}
              {...commonBodyHandlers}
            />
            <path
              d={pathD}
              fill="none"
              stroke={style.color}
              strokeWidth={style.lineWidth}
              strokeDasharray={dash}
              strokeLinecap="round"
              strokeLinejoin="round"
              markerEnd={drawing.type === 'path' ? `url(#${arrowMarkerId})` : undefined}
              className="pointer-events-none"
            />
          </>
        );
        break;
      }

      case 'text':
      case 'note':
      case 'price_label': {
        const label =
          drawing.type === 'price_label'
            ? formatPrice(drawing.anchors[0].price)
            : drawing.text || (drawing.type === 'note' ? 'Note' : 'Text');
        const boxW = Math.max(64, label.length * (style.fontSize * 0.62) + 18);
        const boxH = style.fontSize + 14;
        shapeContent = (
          <g className={hitPointerClass} {...commonBodyHandlers}>
            {(drawing.type === 'note' || drawing.type === 'price_label' || isSelected) && (
              <rect
                x={p0.x}
                y={p0.y - boxH / 2}
                width={boxW}
                height={boxH}
                rx={4}
                fill={style.fillColor}
                fillOpacity={Math.max(0.75, style.fillOpacity)}
                stroke={style.color}
                strokeWidth={1.2}
              />
            )}
            <text
              x={p0.x + 9}
              y={p0.y + style.fontSize * 0.35}
              fill={style.color}
              fontSize={style.fontSize}
              fontWeight={fontWeight}
              fontStyle={fontStyleCss}
              className="select-none font-mono"
            >
              {label}
            </text>
          </g>
        );
        break;
      }

      case 'callout': {
        const label = drawing.text || 'Key Level';
        const boxW = Math.max(78, label.length * (style.fontSize * 0.62) + 20);
        const boxH = style.fontSize + 16;
        shapeContent = (
          <>
            <line
              x1={p0.x}
              y1={p0.y}
              x2={p1.x}
              y2={p1.y}
              stroke={style.color}
              strokeWidth={style.lineWidth}
              strokeDasharray={dash}
              className={hitPointerClass}
              {...commonBodyHandlers}
            />
            <circle cx={p0.x} cy={p0.y} r={3} fill={style.color} className="pointer-events-none" />
            <g className={hitPointerClass} {...commonBodyHandlers}>
              <rect
                x={p1.x - boxW / 2}
                y={p1.y - boxH / 2}
                width={boxW}
                height={boxH}
                rx={4}
                fill={style.fillColor}
                fillOpacity={0.92}
                stroke={style.color}
                strokeWidth={1.2}
              />
              <text
                x={p1.x}
                y={p1.y + style.fontSize * 0.35}
                fill={style.color}
                fontSize={style.fontSize}
                fontWeight={fontWeight}
                fontStyle={fontStyleCss}
                textAnchor="middle"
                className="select-none font-mono"
              >
                {label}
              </text>
            </g>
          </>
        );
        break;
      }

      case 'price_range':
      case 'date_range':
      case 'date_price_range':
      case 'measure': {
        const x = Math.min(p0.x, p1.x);
        const y = Math.min(p0.y, p1.y);
        const rw = Math.max(6, Math.abs(p1.x - p0.x));
        const rh = Math.max(6, Math.abs(p1.y - p0.y));
        const dPrice = (drawing.anchors[1]?.price ?? drawing.anchors[0].price) - drawing.anchors[0].price;
        const pct = drawing.anchors[0].price !== 0 ? (dPrice / drawing.anchors[0].price) * 100 : 0;
        const dTime = Math.abs((drawing.anchors[1]?.time ?? drawing.anchors[0].time) - drawing.anchors[0].time);
        const bars = Math.max(1, Math.round(dTime / Math.max(intervalSec, 60)));
        const isPos = dPrice >= 0;
        const accent =
          drawing.type === 'date_range'
            ? style.color
            : isPos
            ? '#10B981'
            : '#EF4444';

        const summary =
          drawing.type === 'price_range'
            ? `${dPrice >= 0 ? '+' : ''}${formatPrice(dPrice)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`
            : drawing.type === 'date_range'
            ? `${bars} bars · ${formatTimeDuration(dTime)}`
            : `${dPrice >= 0 ? '+' : ''}${formatPrice(dPrice)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${bars}b (${formatTimeDuration(dTime)})`;

        const pillW = Math.max(110, summary.length * 6.4 + 16);
        const pillX = Math.max(6, Math.min(plotRight - pillW - 4, x + rw / 2 - pillW / 2));
        const pillY = y + rh + 6 > h - 24 ? Math.max(6, y - 24) : y + rh + 6;

        shapeContent = (
          <>
            <rect
              x={x}
              y={y}
              width={rw}
              height={rh}
              fill={accent}
              fillOpacity={Math.max(0.1, style.fillOpacity)}
              stroke={accent}
              strokeWidth={1.25}
              strokeDasharray={dash}
              className={hitPointerClass}
              {...commonBodyHandlers}
            />
            <line
              x1={x + rw / 2}
              y1={y}
              x2={x + rw / 2}
              y2={y + rh}
              stroke={accent}
              strokeWidth={1}
              strokeOpacity={0.5}
              className="pointer-events-none"
            />
            <line
              x1={x}
              y1={y + rh / 2}
              x2={x + rw}
              y2={y + rh / 2}
              stroke={accent}
              strokeWidth={1}
              strokeOpacity={0.5}
              className="pointer-events-none"
            />
            <g className="pointer-events-none">
              <rect
                x={pillX}
                y={pillY}
                width={pillW}
                height={18}
                rx={3}
                fill="#0F172A"
                stroke={accent}
                strokeWidth={1}
              />
              <text
                x={pillX + pillW / 2}
                y={pillY + 12.5}
                fill={accent}
                fontSize={10}
                fontWeight={600}
                textAnchor="middle"
                className="font-mono"
              >
                {summary}
              </text>
            </g>
          </>
        );
        break;
      }

      case 'long_position':
      case 'short_position': {
        const metrics = computePositionMetrics(drawing);
        const leftX = Math.min(p0.x, p1.x);
        const rightX = Math.max(p0.x + 90, p1.x);
        const boxW = Math.max(90, rightX - leftX);
        const entryY = p0.y;
        const tpY = p1.y;
        const slY = p2.y;

        const tpTop = Math.min(entryY, tpY);
        const tpHeight = Math.max(4, Math.abs(tpY - entryY));
        const slTop = Math.min(entryY, slY);
        const slHeight = Math.max(4, Math.abs(slY - entryY));

        shapeContent = (
          <>
            {/* Reward Zone (Emerald) */}
            <rect
              x={leftX}
              y={tpTop}
              width={boxW}
              height={tpHeight}
              fill="#10B981"
              fillOpacity={Math.max(0.14, style.fillOpacity)}
              stroke="#10B981"
              strokeWidth={1}
              className={hitPointerClass}
              {...commonBodyHandlers}
            />
            {/* Risk Zone (Rose) */}
            <rect
              x={leftX}
              y={slTop}
              width={boxW}
              height={slHeight}
              fill="#EF4444"
              fillOpacity={Math.max(0.14, style.fillOpacity)}
              stroke="#EF4444"
              strokeWidth={1}
              className={hitPointerClass}
              {...commonBodyHandlers}
            />
            {/* Entry Line */}
            <line
              x1={leftX}
              y1={entryY}
              x2={leftX + boxW}
              y2={entryY}
              stroke="#38BDF8"
              strokeWidth={1.6}
              className="pointer-events-none"
            />

            {/* TP / Entry / SL Readouts */}
            <g className="pointer-events-none font-mono">
              <rect
                x={leftX + 4}
                y={tpTop + 3}
                width={Math.min(boxW - 8, 220)}
                height={16}
                rx={2}
                fill="rgba(6, 78, 59, 0.85)"
              />
              <text x={leftX + 8} y={tpTop + 14} fill="#6EE7B7" fontSize={10} fontWeight={600}>
                TP {formatPrice(metrics.takeProfit)} (+${metrics.potentialProfit.toFixed(0)} · {metrics.rewardPercentMove >= 0 ? '+' : ''}{metrics.rewardPercentMove.toFixed(2)}%)
              </text>

              <rect
                x={leftX + 4}
                y={entryY - 9}
                width={Math.min(boxW - 8, 220)}
                height={18}
                rx={2}
                fill="rgba(15, 23, 42, 0.92)"
                stroke="#38BDF8"
                strokeWidth={0.8}
              />
              <text x={leftX + 8} y={entryY + 3.5} fill="#E2E8F0" fontSize={10} fontWeight={700}>
                {metrics.direction.toUpperCase()} {formatPrice(metrics.entryPrice)} · R:R 1:{metrics.rrRatio.toFixed(2)}
              </text>

              <rect
                x={leftX + 4}
                y={slTop + slHeight - 19}
                width={Math.min(boxW - 8, 220)}
                height={16}
                rx={2}
                fill="rgba(127, 29, 29, 0.85)"
              />
              <text
                x={leftX + 8}
                y={slTop + slHeight - 8}
                fill="#FCA5A5"
                fontSize={10}
                fontWeight={600}
              >
                SL {formatPrice(metrics.stopLoss)} (-${metrics.potentialLoss.toFixed(0)} · {metrics.riskPercentMove.toFixed(2)}%)
              </text>
            </g>
          </>
        );
        break;
      }
    }

    // Render draggable anchor handles when drawing is selected (skip for dense brush strokes)
    const showHandles = isSelected && !allLocked && !drawing.locked && drawing.type !== 'brush';
    const handleLabels =
      drawing.type === 'long_position' || drawing.type === 'short_position'
        ? ['Drag Entry', 'Drag Take Profit', 'Drag Stop Loss']
        : [];

    return (
      <g key={drawing.id} opacity={isPreview ? 0.88 : 1}>
        {shapeContent}
        {showHandles &&
          validPts.map((pt, idx) => (
            <g key={`${drawing.id}-h-${idx}`}>
              {/* Larger invisible hit area for touch/mobile editing */}
              <circle
                cx={pt.x}
                cy={pt.y}
                r={12}
                fill="transparent"
                className="pointer-events-auto cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => startAnchorDrag(e, drawing, idx)}
              >
                {handleLabels[idx] ? <title>{handleLabels[idx]}</title> : null}
              </circle>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={4.5}
                fill="#0B1120"
                stroke={
                  idx === 1 && (drawing.type === 'long_position' || drawing.type === 'short_position')
                    ? '#10B981'
                    : idx === 2 && (drawing.type === 'long_position' || drawing.type === 'short_position')
                    ? '#EF4444'
                    : '#38BDF8'
                }
                strokeWidth={2}
                className="pointer-events-none"
              />
            </g>
          ))}
      </g>
    );
  };

  const inlineEditDrawing = inlineEditId
    ? drawings.find((d) => d.id === inlineEditId) ?? null
    : null;
  const inlineEditAnchor = inlineEditDrawing
    ? projectPoint(
        inlineEditDrawing.anchors[inlineEditDrawing.type === 'callout' ? 1 : 0] ??
          inlineEditDrawing.anchors[0],
        projector
      )
    : null;

  return (
    <>
      <svg
        ref={svgRef}
        data-testid="drawing-overlay-svg"
        width={projector.width}
        height={projector.height}
        className={`absolute inset-0 z-20 overflow-hidden ${
          isDrawingMode
            ? 'pointer-events-auto cursor-crosshair touch-none'
            : 'pointer-events-none'
        }`}
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onDoubleClick={handleSvgDoubleClick}
      >
        {!allHidden && drawings.map((d) => renderDrawingElement(d, false))}
        {previewDrawing && renderDrawingElement(previewDrawing, true)}
      </svg>

      {/* Inline quick text editor for Text / Note / Callout annotations */}
      {inlineEditDrawing && inlineEditAnchor && (
        <div
          style={{
            left: Math.max(8, Math.min(projector.width - 220, inlineEditAnchor.x)),
            top: Math.max(8, Math.min(projector.height - 64, inlineEditAnchor.y - 20)),
          }}
          className="absolute z-30 flex items-center gap-1 rounded-md border border-sky-500/60 bg-[#0F172A] p-1.5 shadow-xl"
        >
          <input
            type="text"
            autoFocus
            value={inlineEditDrawing.text}
            maxLength={500}
            aria-label="Edit drawing annotation text"
            onChange={(e) =>
              onUpdateDrawingLive({
                ...inlineEditDrawing,
                text: e.target.value,
                updatedAt: Date.now(),
              })
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') {
                onCommitDrawingLive(inlineEditDrawing);
                setInlineEditId(null);
              }
            }}
            onBlur={() => {
              onCommitDrawingLive(inlineEditDrawing);
              setInlineEditId(null);
            }}
            className="w-44 rounded border border-slate-700 bg-[#0B1120] px-2 py-0.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
          />
        </div>
      )}
    </>
  );
};
