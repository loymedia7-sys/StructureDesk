import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Lock,
  Settings2,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  buildInitialPositionAnchors,
  buildSmoothSvgPath,
  computeExtendedSegment,
  computePositionMetrics,
  computeRotatedRectCorners,
  formatTimeDuration,
  getLineDashArray,
  projectPoint,
  scaleDrawingAnchors,
  snapToCandleOHLC,
  translateDrawing,
  updateDrawingAnchor,
  updateRectCornerAnchor,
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
import type { ThemeMode } from '../../context/ThemeContext';

interface DrawingOverlaySVGProps {
  projector: CoordinateProjector;
  subscribeViewportTick: (listener: () => void) => () => void;
  theme: ThemeMode;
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
  stayInDrawingMode: boolean;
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
  onUpdateDrawingById: (id: string, updater: (d: ChartDrawing) => ChartDrawing) => void;
  onDuplicateDrawing: (id: string) => void;
  onDeleteDrawing: (id: string) => void;
  onResetToCrosshair: () => void;
}

interface ActiveDragState {
  mode: 'move' | 'anchor' | 'rect-corner' | 'brush-scale';
  drawingId: string;
  pointerId: number;
  captureEl: Element | null;
  anchorIndex?: number;
  startPointerPixel: PixelPoint;
  startChartPoint: ChartPoint;
  originalAnchorPixels: PixelPoint[];
  fixedCorner?: ChartPoint;
  oldDragCorner?: ChartPoint;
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

interface ContextMenuState {
  drawingId: string;
  x: number;
  y: number;
}

function supportsFourCornerHandles(type: DrawingType): boolean {
  return (
    type === 'rectangle' ||
    type === 'price_range' ||
    type === 'date_range' ||
    type === 'date_price_range' ||
    type === 'measure'
  );
}

export const DrawingOverlaySVG: React.FC<DrawingOverlaySVGProps> = React.memo(
  ({
    projector,
    subscribeViewportTick,
    theme,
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
    stayInDrawingMode,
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
    onUpdateDrawingById,
    onDuplicateDrawing,
    onDeleteDrawing,
    onResetToCrosshair,
  }) => {
    const clipUid = useId().replace(/:/g, '');
    const plotClipId = `sd-plot-clip-${clipUid}`;

    const svgRef = useRef<SVGSVGElement>(null);
    const dragRef = useRef<ActiveDragState | null>(null);
    const draftRef = useRef<DraftDrawingState | null>(null);
    const rafPreviewRef = useRef<number>(0);
    const longPressTimerRef = useRef<number | null>(null);
    const [viewportTick, setViewportTick] = useState(0);
    const [draftSnapshot, setDraftSnapshot] = useState<DraftDrawingState | null>(null);
    const [inlineEditId, setInlineEditId] = useState<string | null>(null);
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

    // Subscribe directly to chart viewport repaints (pan, zoom, price scale drag, resize)
    // so only this SVG overlay re-renders at 60fps without re-rendering the entire chart shell.
    useEffect(() => {
      return subscribeViewportTick(() => {
        setViewportTick((t) => (t + 1) % 1000000);
      });
    }, [subscribeViewportTick]);

    void viewportTick;

    const isDrawingMode = !isCursorTool(activeTool);
    const isEraser = activeTool === 'eraser';
    const isLight = theme === 'light';

    // Clear unfinished draft & context menu if tool or dataset changes
    useEffect(() => {
      draftRef.current = null;
      setDraftSnapshot(null);
      setContextMenu(null);
    }, [activeTool, symbol, timeframe]);

    useEffect(() => {
      return () => {
        cancelAnimationFrame(rafPreviewRef.current);
        if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
      };
    }, []);

    // Close right-click context menu on outside click or escape
    useEffect(() => {
      if (!contextMenu) return;
      const close = () => setContextMenu(null);
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setContextMenu(null);
      };
      window.addEventListener('pointerdown', close);
      window.addEventListener('keydown', onKey);
      return () => {
        window.removeEventListener('pointerdown', close);
        window.removeEventListener('keydown', onKey);
      };
    }, [contextMenu]);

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
        const botPrice = projector.yToPrice(projector.plotBottom || projector.height);
        const visibleRange =
          topPrice !== null && botPrice !== null
            ? Math.abs(topPrice - botPrice)
            : Math.abs(price) * 0.02;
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
        if (!stayInDrawingMode) {
          onResetToCrosshair();
        }
      },
      [
        uid,
        symbol,
        timeframe,
        defaultStyle,
        accountBalance,
        riskPercent,
        drawings.length,
        stayInDrawingMode,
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

    // Keep drag callbacks in refs so live candle ticks never tear down active window drag listeners
    const pixelToChartPointRef = useRef(pixelToChartPoint);
    const magnetEnabledRef = useRef(magnetEnabled);
    const onUpdateDrawingLiveRef = useRef(onUpdateDrawingLive);
    const onCommitDrawingLiveRef = useRef(onCommitDrawingLive);

    pixelToChartPointRef.current = pixelToChartPoint;
    magnetEnabledRef.current = magnetEnabled;
    onUpdateDrawingLiveRef.current = onUpdateDrawingLive;
    onCommitDrawingLiveRef.current = onCommitDrawingLive;

    // Global window pointer move/up for smooth 60fps dragging of existing drawings / handles
    useEffect(() => {
      const handleWindowMove = (e: PointerEvent) => {
        const drag = dragRef.current;
        if (!drag || e.pointerId !== drag.pointerId) return;

        e.preventDefault();

        const px = getLocalPixel(e.clientX, e.clientY);
        if (!px) return;

        const dx = px.x - drag.startPointerPixel.x;
        const dy = px.y - drag.startPointerPixel.y;
        if (Math.hypot(dx, dy) > 2) {
          drag.moved = true;
          if (longPressTimerRef.current) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
        }

        const toChart = pixelToChartPointRef.current;
        const useMagnet =
          (drag.mode === 'anchor' || drag.mode === 'rect-corner') && magnetEnabledRef.current;

        let nextDrawing: ChartDrawing;
        if (drag.mode === 'move') {
          // Translate every anchor 1:1 in screen pixel space so moving across weekend gaps
          // and between candles stays silky-smooth and locked under the cursor.
          if (drag.originalAnchorPixels.length === drag.originalDrawing.anchors.length) {
            const shiftedAnchors: ChartPoint[] = [];
            let allValid = true;
            for (let i = 0; i < drag.originalAnchorPixels.length; i++) {
              const origPx = drag.originalAnchorPixels[i];
              const shifted = toChart({ x: origPx.x + dx, y: origPx.y + dy }, false);
              if (!shifted) {
                allValid = false;
                break;
              }
              shiftedAnchors.push(shifted);
            }
            if (allValid) {
              nextDrawing = {
                ...drag.originalDrawing,
                anchors: shiftedAnchors,
                updatedAt: Date.now(),
              };
            } else {
              const pt = toChart(px, false);
              if (!pt) return;
              nextDrawing = translateDrawing(
                drag.originalDrawing,
                pt.time - drag.startChartPoint.time,
                pt.price - drag.startChartPoint.price
              );
            }
          } else {
            const pt = toChart(px, false);
            if (!pt) return;
            nextDrawing = translateDrawing(
              drag.originalDrawing,
              pt.time - drag.startChartPoint.time,
              pt.price - drag.startChartPoint.price
            );
          }
        } else {
          const pt = toChart(px, useMagnet);
          if (!pt) return;
          if (drag.mode === 'rect-corner') {
            drag.moved = true;
            nextDrawing = updateRectCornerAnchor(drag.originalDrawing, drag.anchorIndex ?? 0, pt);
          } else if (drag.mode === 'brush-scale' && drag.fixedCorner && drag.oldDragCorner) {
            drag.moved = true;
            nextDrawing = scaleDrawingAnchors(
              drag.originalDrawing,
              drag.fixedCorner,
              drag.oldDragCorner,
              pt
            );
          } else {
            drag.moved = true;
            nextDrawing = updateDrawingAnchor(drag.originalDrawing, drag.anchorIndex ?? 0, pt);
          }
        }

        drag.latestDrawing = nextDrawing;
        cancelAnimationFrame(rafPreviewRef.current);
        rafPreviewRef.current = requestAnimationFrame(() => {
          onUpdateDrawingLiveRef.current(nextDrawing);
        });
      };

      const handleWindowUp = (e: PointerEvent) => {
        if (longPressTimerRef.current) {
          window.clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        const drag = dragRef.current;
        if (!drag || e.pointerId !== drag.pointerId) return;
        dragRef.current = null;
        cancelAnimationFrame(rafPreviewRef.current);
        if (drag.captureEl) {
          try {
            drag.captureEl.releasePointerCapture(drag.pointerId);
          } catch {
            // ignore if already released
          }
        }
        if (drag.moved) {
          onCommitDrawingLiveRef.current(drag.latestDrawing);
        }
      };

      window.addEventListener('pointermove', handleWindowMove, { passive: false });
      window.addEventListener('pointerup', handleWindowUp);
      window.addEventListener('pointercancel', handleWindowUp);
      return () => {
        window.removeEventListener('pointermove', handleWindowMove);
        window.removeEventListener('pointerup', handleWindowUp);
        window.removeEventListener('pointercancel', handleWindowUp);
      };
    }, [getLocalPixel]);

    const handleSvgPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
      setContextMenu(null);
      if (!isDrawingMode) {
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
          if (
            lastPx &&
            Math.hypot(lastPx.x - px.x, lastPx.y - px.y) < 10 &&
            draftRef.current.anchors.length >= 2
          ) {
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
      const pt = px
        ? pixelToChartPoint(px, draft.type !== 'brush' && magnetEnabled)
        : draft.cursorPoint;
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
        const botP = projector.yToPrice(projector.plotBottom || projector.height);
        const visiblePriceSpan =
          topP !== null && botP !== null
            ? Math.abs(topP - botP)
            : Math.abs(draft.anchors[0].price) * 0.02;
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

    const capturePointerSafe = (el: Element | null, pointerId: number): Element | null => {
      if (!el) return null;
      try {
        el.setPointerCapture(pointerId);
        return el;
      } catch {
        return null;
      }
    };

    const startDrawingBodyDrag = (
      e: React.PointerEvent<SVGElement>,
      drawing: ChartDrawing
    ) => {
      e.stopPropagation();
      setContextMenu(null);

      if (e.button === 2 && e.pointerType === 'mouse') {
        onSelectDrawing(drawing.id);
        return;
      }
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      if (isEraser) {
        e.preventDefault();
        if (!allLocked && !drawing.locked) {
          onDeleteDrawing(drawing.id);
        }
        return;
      }
      if (isDrawingMode) return;

      e.preventDefault();
      onSelectDrawing(drawing.id);

      // Touch long-press opens drawing settings (canceled automatically if pointer moves > 2px)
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

      const projectedAnchors = drawing.anchors.map((a) => projectPoint(a, projector));
      const originalAnchorPixels = projectedAnchors.every((p) => p !== null)
        ? (projectedAnchors as PixelPoint[])
        : [];
      const captureEl = capturePointerSafe(e.currentTarget, e.pointerId);

      dragRef.current = {
        mode: 'move',
        drawingId: drawing.id,
        pointerId: e.pointerId,
        captureEl,
        startPointerPixel: px,
        startChartPoint: pt,
        originalAnchorPixels,
        originalDrawing: drawing,
        latestDrawing: drawing,
        moved: false,
      };
    };

    const handleDrawingContextMenu = (
      e: React.MouseEvent<SVGElement>,
      drawing: ChartDrawing
    ) => {
      if (isDrawingMode) return;
      e.preventDefault();
      e.stopPropagation();
      onSelectDrawing(drawing.id);
      const px = getLocalPixel(e.clientX, e.clientY);
      if (!px) return;
      setContextMenu({
        drawingId: drawing.id,
        x: Math.max(8, Math.min(projector.width - 176, px.x)),
        y: Math.max(8, Math.min(projector.height - 190, px.y)),
      });
    };

    const startAnchorDrag = (
      e: React.PointerEvent<SVGElement>,
      drawing: ChartDrawing,
      anchorIndex: number,
      mode: 'anchor' | 'rect-corner' = 'anchor'
    ) => {
      e.stopPropagation();
      setContextMenu(null);
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (isEraser) return;
      if (allLocked || drawing.locked) return;

      e.preventDefault();
      const px = getLocalPixel(e.clientX, e.clientY);
      if (!px) return;
      const pt = pixelToChartPoint(px, magnetEnabled);
      if (!pt) return;

      const captureEl = capturePointerSafe(e.currentTarget, e.pointerId);

      dragRef.current = {
        mode,
        drawingId: drawing.id,
        pointerId: e.pointerId,
        captureEl,
        anchorIndex,
        startPointerPixel: px,
        startChartPoint: pt,
        originalAnchorPixels: [],
        originalDrawing: drawing,
        latestDrawing: drawing,
        moved: false,
      };
    };

    const startBrushScaleDrag = (
      e: React.PointerEvent<SVGElement>,
      drawing: ChartDrawing,
      fixedCorner: ChartPoint,
      dragCorner: ChartPoint
    ) => {
      e.stopPropagation();
      setContextMenu(null);
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (isEraser) return;
      if (allLocked || drawing.locked) return;

      e.preventDefault();
      const px = getLocalPixel(e.clientX, e.clientY);
      if (!px) return;
      const pt = pixelToChartPoint(px, false);
      if (!pt) return;

      const captureEl = capturePointerSafe(e.currentTarget, e.pointerId);

      dragRef.current = {
        mode: 'brush-scale',
        drawingId: drawing.id,
        pointerId: e.pointerId,
        captureEl,
        startPointerPixel: px,
        startChartPoint: pt,
        originalAnchorPixels: [],
        fixedCorner,
        oldDragCorner: dragCorner,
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
        const botP = projector.yToPrice(projector.plotBottom || projector.height);
        const visibleSpan =
          topP !== null && botP !== null
            ? Math.abs(topP - botP)
            : Math.abs(anchors[0].price) * 0.02;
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

    const w = projector.width;
    const h = projector.height;
    const plotRight = Math.max(40, projector.plotRight || w - 68);
    const plotBottom = Math.max(40, projector.plotBottom || h - 26);

    const pillBg = isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 23, 42, 0.92)';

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
          ? 'pointer-events-auto cursor-pointer touch-none'
          : allLocked || drawing.locked
          ? 'pointer-events-auto cursor-pointer touch-none'
          : 'pointer-events-auto cursor-move touch-none';

      const commonBodyHandlers = isPreview
        ? {}
        : {
            onPointerDown: (e: React.PointerEvent<SVGElement>) =>
              startDrawingBodyDrag(e, drawing),
            onMouseDown: (e: React.MouseEvent<SVGElement>) => {
              if (!isDrawingMode) e.stopPropagation();
            },
            onContextMenu: (e: React.MouseEvent<SVGElement>) =>
              handleDrawingContextMenu(e, drawing),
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
      const hasThirdPoint = validPts.length >= 3;
      const p2 = validPts[2] ?? p0;

      const arrowMarkerId = `arrow-${drawing.id}`;
      const arrowStartMarkerId = `arrow-start-${drawing.id}`;

      let shapeContent: React.ReactNode = null;
      let axisOverlayContent: React.ReactNode = null;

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
        case 'buy_limit':
        case 'sell_limit':
        case 'entry_price':
        case 'stop_loss':
        case 'take_profit': {
          const isLimitOrder = drawing.type === 'buy_limit' || drawing.type === 'sell_limit';
          const isRay =
            drawing.type === 'horizontal_ray' ||
            isLimitOrder ||
            drawing.type === 'entry_price' ||
            drawing.type === 'stop_loss' ||
            drawing.type === 'take_profit';
          const x1 = isRay && !style.extendLeft ? p0.x : 0;
          const x2 = plotRight;
          const lotQty = drawing.positionConfig?.quantity ?? 0.1;
          const lotText = `${lotQty.toFixed(2)} LOT`;
          const baseTag =
            drawing.text ||
            (drawing.type === 'buy_limit'
              ? 'BUY LIMIT'
              : drawing.type === 'sell_limit'
              ? 'SELL LIMIT'
              : drawing.type === 'entry_price'
              ? 'ENTRY'
              : drawing.type === 'stop_loss'
              ? 'SL'
              : drawing.type === 'take_profit'
              ? 'TP'
              : '');
          const tagText = isLimitOrder ? `${baseTag} · ${lotText}` : baseTag;
          const priceStr = formatPrice(drawing.anchors[0].price);

          shapeContent = (
            <>
              <line
                x1={x1}
                y1={p0.y}
                x2={x2}
                y2={p0.y}
                stroke="transparent"
                strokeWidth={18}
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
              {style.showLabels && tagText && (
                <g
                  className={isLimitOrder ? hitPointerClass : 'pointer-events-none'}
                  {...(isLimitOrder ? commonBodyHandlers : {})}
                >
                  <rect
                    x={Math.max(8, x1 + 6)}
                    y={isLimitOrder ? p0.y - 10 : p0.y - 19}
                    width={Math.max(54, tagText.length * 6.9 + 14)}
                    height={isLimitOrder ? 20 : 16}
                    rx={3}
                    fill={isLimitOrder ? style.fillColor : pillBg}
                    fillOpacity={isLimitOrder ? 0.94 : 1}
                    stroke={style.color}
                    strokeWidth={isLimitOrder ? 1.2 : 0.8}
                  />
                  <text
                    x={Math.max(14, x1 + 13)}
                    y={isLimitOrder ? p0.y + 3.5 : p0.y - 8}
                    fill={isLimitOrder ? '#F8FAFC' : style.color}
                    fontSize={10}
                    fontWeight={700}
                    className="pointer-events-none select-none font-mono"
                  >
                    {tagText}
                  </text>
                </g>
              )}
            </>
          );

          if (style.showPrice && p0.y >= 4 && p0.y <= plotBottom - 4) {
            const axisW = Math.max(56, w - plotRight);
            axisOverlayContent = (
              <g className="pointer-events-none">
                <rect
                  x={plotRight}
                  y={p0.y - 9}
                  width={axisW}
                  height={18}
                  rx={2}
                  fill={style.color}
                />
                <text
                  x={plotRight + axisW / 2}
                  y={p0.y + 3.5}
                  fill="#0B1120"
                  fontSize={10}
                  fontWeight={700}
                  textAnchor="middle"
                  className="font-mono"
                >
                  {priceStr}
                </text>
              </g>
            );
          }
          break;
        }

        case 'vertical_line': {
          shapeContent = (
            <>
              <line
                x1={p0.x}
                y1={0}
                x2={p0.x}
                y2={plotBottom}
                stroke="transparent"
                strokeWidth={14}
                className={hitPointerClass}
                {...commonBodyHandlers}
              />
              <line
                x1={p0.x}
                y1={0}
                x2={p0.x}
                y2={plotBottom}
                stroke={style.color}
                strokeWidth={style.lineWidth}
                strokeDasharray={dash}
                className="pointer-events-none"
              />
            </>
          );

          if (style.showTime && p0.x >= 4 && p0.x <= plotRight - 4) {
            const pillX = Math.max(4, Math.min(plotRight - 88, p0.x - 42));
            axisOverlayContent = (
              <g className="pointer-events-none">
                <rect
                  x={pillX}
                  y={plotBottom + 2}
                  width={84}
                  height={18}
                  rx={3}
                  fill={style.color}
                />
                <text
                  x={pillX + 42}
                  y={plotBottom + 14.5}
                  fill="#0B1120"
                  fontSize={9.5}
                  fontWeight={700}
                  textAnchor="middle"
                  className="font-mono"
                >
                  {formatTimeShort(drawing.anchors[0].time)}
                </text>
              </g>
            );
          }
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
                y2={plotBottom}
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
                y2={plotBottom}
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
          if (!hasThirdPoint) {
            // Step 1 preview: render crisp base trendline cleanly before 3rd anchor is placed
            shapeContent = (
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
            );
            break;
          }

          const ox = p2.x - p0.x;
          const oy = p2.y - p0.y;
          const [baseS, baseE] = computeExtendedSegment(
            p0,
            p1,
            w,
            h,
            style.extendLeft,
            style.extendRight
          );
          const topS = { x: baseS.x + ox, y: baseS.y + oy };
          const topE = { x: baseE.x + ox, y: baseE.y + oy };
          const midS = { x: baseS.x + ox / 2, y: baseS.y + oy / 2 };
          const midE = { x: baseE.x + ox / 2, y: baseE.y + oy / 2 };
          const poly = `${baseS.x},${baseS.y} ${baseE.x},${baseE.y} ${topE.x},${topE.y} ${topS.x},${topS.y}`;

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
                x1={baseS.x}
                y1={baseS.y}
                x2={baseE.x}
                y2={baseE.y}
                stroke={style.color}
                strokeWidth={style.lineWidth}
                strokeDasharray={dash}
                className="pointer-events-none"
              />
              <line
                x1={topS.x}
                y1={topS.y}
                x2={topE.x}
                y2={topE.y}
                stroke={style.color}
                strokeWidth={style.lineWidth}
                strokeDasharray={dash}
                className="pointer-events-none"
              />
              <line
                x1={midS.x}
                y1={midS.y}
                x2={midE.x}
                y2={midE.y}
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
          if (!hasThirdPoint) {
            shapeContent = (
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
            );
            break;
          }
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
                if (x === null || x < -40 || x > plotRight + 40) return null;
                return (
                  <g key={`tz-${fibNum}`}>
                    <line
                      x1={x}
                      y1={0}
                      x2={x}
                      y2={plotBottom}
                      stroke="transparent"
                      strokeWidth={10}
                      className={hitPointerClass}
                      {...commonBodyHandlers}
                    />
                    <line
                      x1={x}
                      y1={0}
                      x2={x}
                      y2={plotBottom}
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
                pointerEvents={isPreview || isDrawingMode ? 'none' : 'all'}
                className={hitPointerClass}
                {...commonBodyHandlers}
              />
              {!isPreview && !isDrawingMode && (
                <rect
                  x={leftEdge}
                  y={y}
                  width={Math.max(4, rightEdge - leftEdge)}
                  height={rh}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className={hitPointerClass}
                  {...commonBodyHandlers}
                />
              )}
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
          if (!hasThirdPoint) {
            shapeContent = (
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
            );
            break;
          }
          const corners = computeRotatedRectCorners(p0, p1, p2);
          const poly = corners.map((c) => `${c.x},${c.y}`).join(' ');
          shapeContent = (
            <>
              <polygon
                points={poly}
                fill={style.fillColor}
                fillOpacity={style.fillOpacity}
                stroke={style.color}
                strokeWidth={style.lineWidth}
                strokeDasharray={dash}
                pointerEvents={isPreview || isDrawingMode ? 'none' : 'all'}
                className={hitPointerClass}
                {...commonBodyHandlers}
              />
              {!isPreview && !isDrawingMode && (
                <polygon
                  points={poly}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className={hitPointerClass}
                  {...commonBodyHandlers}
                />
              )}
            </>
          );
          break;
        }

        case 'circle': {
          const r = Math.max(4, Math.hypot(p1.x - p0.x, p1.y - p0.y));
          shapeContent = (
            <>
              <circle
                cx={p0.x}
                cy={p0.y}
                r={r}
                fill={style.fillColor}
                fillOpacity={style.fillOpacity}
                stroke={style.color}
                strokeWidth={style.lineWidth}
                strokeDasharray={dash}
                pointerEvents={isPreview || isDrawingMode ? 'none' : 'all'}
                className={hitPointerClass}
                {...commonBodyHandlers}
              />
              {!isPreview && !isDrawingMode && (
                <circle
                  cx={p0.x}
                  cy={p0.y}
                  r={r}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className={hitPointerClass}
                  {...commonBodyHandlers}
                />
              )}
              {(isSelected || isPreview) && (
                <>
                  <line
                    x1={p0.x}
                    y1={p0.y}
                    x2={p1.x}
                    y2={p1.y}
                    stroke={style.color}
                    strokeWidth={1}
                    strokeOpacity={0.5}
                    strokeDasharray="3 3"
                    className="pointer-events-none"
                  />
                  <circle
                    cx={p0.x}
                    cy={p0.y}
                    r={2.5}
                    fill={style.color}
                    className="pointer-events-none"
                  />
                </>
              )}
            </>
          );
          break;
        }

        case 'ellipse': {
          const cx = (p0.x + p1.x) / 2;
          const cy = (p0.y + p1.y) / 2;
          const rx = Math.max(4, Math.abs(p1.x - p0.x) / 2);
          const ry = Math.max(4, Math.abs(p1.y - p0.y) / 2);
          shapeContent = (
            <>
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
                pointerEvents={isPreview || isDrawingMode ? 'none' : 'all'}
                className={hitPointerClass}
                {...commonBodyHandlers}
              />
              {!isPreview && !isDrawingMode && (
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={rx}
                  ry={ry}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className={hitPointerClass}
                  {...commonBodyHandlers}
                />
              )}
            </>
          );
          break;
        }

        case 'triangle': {
          if (!hasThirdPoint) {
            shapeContent = (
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
            );
            break;
          }
          const poly = `${p0.x},${p0.y} ${p1.x},${p1.y} ${p2.x},${p2.y}`;
          shapeContent = (
            <>
              <polygon
                points={poly}
                fill={style.fillColor}
                fillOpacity={style.fillOpacity}
                stroke={style.color}
                strokeWidth={style.lineWidth}
                strokeDasharray={dash}
                pointerEvents={isPreview || isDrawingMode ? 'none' : 'all'}
                className={hitPointerClass}
                {...commonBodyHandlers}
              />
              {!isPreview && !isDrawingMode && (
                <polygon
                  points={poly}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className={hitPointerClass}
                  {...commonBodyHandlers}
                />
              )}
            </>
          );
          break;
        }

        case 'polyline':
        case 'path':
        case 'brush': {
          const pathD =
            drawing.type === 'brush'
              ? buildSmoothSvgPath(validPts)
              : validPts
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
                strokeWidth={18}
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
          const boxW = Math.max(64, label.length * (style.fontSize * 0.64) + 18);
          const boxH = style.fontSize + 14;
          const textFill =
            drawing.type === 'text' && isLight && style.color.toLowerCase() === '#e2e8f0'
              ? '#0F172A'
              : style.color;
          const showVisibleBox =
            drawing.type === 'note' || drawing.type === 'price_label' || isSelected;
          shapeContent = (
            <g className={hitPointerClass} {...commonBodyHandlers}>
              <rect
                x={p0.x}
                y={p0.y - boxH / 2}
                width={boxW}
                height={boxH}
                rx={4}
                fill={showVisibleBox ? style.fillColor : 'transparent'}
                fillOpacity={showVisibleBox ? Math.max(0.75, style.fillOpacity) : 1}
                stroke={showVisibleBox ? textFill : 'transparent'}
                strokeWidth={1.2}
              />
              <text
                x={p0.x + 9}
                y={p0.y + style.fontSize * 0.35}
                fill={textFill}
                fontSize={style.fontSize}
                fontWeight={fontWeight}
                fontStyle={fontStyleCss}
                className="pointer-events-none select-none font-mono"
              >
                {label}
              </text>
            </g>
          );
          break;
        }

        case 'callout': {
          const label = drawing.text || 'Key Level';
          const boxW = Math.max(78, label.length * (style.fontSize * 0.64) + 20);
          const boxH = style.fontSize + 16;
          shapeContent = (
            <>
              <line
                x1={p0.x}
                y1={p0.y}
                x2={p1.x}
                y2={p1.y}
                stroke="transparent"
                strokeWidth={18}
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
              <circle cx={p0.x} cy={p0.y} r={3} fill={style.color} className="pointer-events-none" />
              <g className={hitPointerClass} {...commonBodyHandlers}>
                <rect
                  x={p1.x - boxW / 2}
                  y={p1.y - boxH / 2}
                  width={boxW}
                  height={boxH}
                  rx={4}
                  fill={style.fillColor}
                  fillOpacity={Math.max(0.85, style.fillOpacity)}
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
          const dPrice =
            (drawing.anchors[1]?.price ?? drawing.anchors[0].price) - drawing.anchors[0].price;
          const pct = drawing.anchors[0].price !== 0 ? (dPrice / drawing.anchors[0].price) * 100 : 0;
          const dTime = Math.abs(
            (drawing.anchors[1]?.time ?? drawing.anchors[0].time) - drawing.anchors[0].time
          );
          const bars = Math.max(1, Math.round(dTime / Math.max(intervalSec, 60)));
          const isPos = dPrice >= 0;

          // Respect custom user color when changed from default sky-blue; otherwise directional green/red
          const isDefaultSky = style.color.toLowerCase() === '#38bdf8';
          const accent =
            drawing.type === 'date_range' || !isDefaultSky
              ? style.color
              : isPos
              ? '#10B981'
              : '#EF4444';
          const fillHex =
            style.fillColor.toLowerCase() !== '#38bdf8' ? style.fillColor : accent;

          const summary =
            drawing.type === 'price_range'
              ? `${dPrice >= 0 ? '+' : ''}${formatPrice(dPrice)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`
              : drawing.type === 'date_range'
              ? `${bars} bars · ${formatTimeDuration(dTime)}`
              : `${dPrice >= 0 ? '+' : ''}${formatPrice(dPrice)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${bars}b (${formatTimeDuration(dTime)})`;

          const pillW = Math.max(114, summary.length * 6.5 + 16);
          const pillX = Math.max(6, Math.min(plotRight - pillW - 4, x + rw / 2 - pillW / 2));
          const pillY = y + rh + 6 > plotBottom - 22 ? Math.max(6, y - 24) : y + rh + 6;

          shapeContent = (
            <>
              <rect
                x={x}
                y={y}
                width={rw}
                height={rh}
                fill={fillHex}
                fillOpacity={Math.max(0.1, style.fillOpacity)}
                stroke={accent}
                strokeWidth={Math.max(1, style.lineWidth)}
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
                  fill={pillBg}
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
          const rightX = Math.max(p0.x + 110, p1.x);
          const boxW = Math.max(110, rightX - leftX);
          const entryY = p0.y;
          const tpY = p1.y;
          const slY = p2.y;

          const tpTop = Math.min(entryY, tpY);
          const tpHeight = Math.max(4, Math.abs(tpY - entryY));
          const slTop = Math.min(entryY, slY);
          const slHeight = Math.max(4, Math.abs(slY - entryY));

          const tpLabel =
            boxW >= 180
              ? `TP ${formatPrice(metrics.takeProfit)} (+$${metrics.potentialProfit.toFixed(0)} · ${metrics.rewardPercentMove >= 0 ? '+' : ''}${metrics.rewardPercentMove.toFixed(2)}%)`
              : `TP ${formatPrice(metrics.takeProfit)}`;
          const entryLabel =
            boxW >= 165
              ? `${metrics.direction.toUpperCase()} ${formatPrice(metrics.entryPrice)} · R:R 1:${metrics.rrRatio.toFixed(2)}`
              : `1:${metrics.rrRatio.toFixed(2)}R`;
          const slLabel =
            boxW >= 180
              ? `SL ${formatPrice(metrics.stopLoss)} (-$${metrics.potentialLoss.toFixed(0)} · ${metrics.riskPercentMove.toFixed(2)}%)`
              : `SL ${formatPrice(metrics.stopLoss)}`;

          const posClipId = `pos-clip-${drawing.id}`;

          shapeContent = (
            <>
              <defs>
                <clipPath id={posClipId}>
                  <rect
                    x={leftX + 2}
                    y={Math.min(tpTop, slTop) - 16}
                    width={Math.max(20, boxW - 4)}
                    height={tpHeight + slHeight + 36}
                  />
                </clipPath>
              </defs>
              {/* Reward Zone (Emerald) */}
              <rect
                x={leftX}
                y={tpTop}
                width={boxW}
                height={tpHeight}
                fill="#10B981"
                fillOpacity={Math.max(0.14, style.fillOpacity)}
                stroke="#10B981"
                strokeWidth={Math.max(1, style.lineWidth * 0.75)}
                strokeDasharray={dash}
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
                strokeWidth={Math.max(1, style.lineWidth * 0.75)}
                strokeDasharray={dash}
                className={hitPointerClass}
                {...commonBodyHandlers}
              />
              {/* Entry Line */}
              <line
                x1={leftX}
                y1={entryY}
                x2={leftX + boxW}
                y2={entryY}
                stroke={style.color}
                strokeWidth={Math.max(1.5, style.lineWidth)}
                className="pointer-events-none"
              />

              {/* TP / Entry / SL Readouts clipped cleanly to position box */}
              <g className="pointer-events-none font-mono" clipPath={`url(#${posClipId})`}>
                <rect
                  x={leftX + 4}
                  y={tpTop + 3}
                  width={Math.min(boxW - 8, Math.max(82, tpLabel.length * 6.2 + 12))}
                  height={16}
                  rx={2}
                  fill="rgba(6, 78, 59, 0.88)"
                />
                <text x={leftX + 8} y={tpTop + 14} fill="#6EE7B7" fontSize={10} fontWeight={600}>
                  {tpLabel}
                </text>

                <rect
                  x={leftX + 4}
                  y={entryY - 9}
                  width={Math.min(boxW - 8, Math.max(76, entryLabel.length * 6.3 + 12))}
                  height={18}
                  rx={2}
                  fill="rgba(15, 23, 42, 0.94)"
                  stroke="#38BDF8"
                  strokeWidth={0.8}
                />
                <text x={leftX + 8} y={entryY + 3.5} fill="#E2E8F0" fontSize={10} fontWeight={700}>
                  {entryLabel}
                </text>

                <rect
                  x={leftX + 4}
                  y={slTop + slHeight - 19}
                  width={Math.min(boxW - 8, Math.max(82, slLabel.length * 6.2 + 12))}
                  height={16}
                  rx={2}
                  fill="rgba(127, 29, 29, 0.88)"
                />
                <text
                  x={leftX + 8}
                  y={slTop + slHeight - 8}
                  fill="#FCA5A5"
                  fontSize={10}
                  fontWeight={600}
                >
                  {slLabel}
                </text>
              </g>
            </>
          );

          if ((isSelected || isPreview) && style.showPrice) {
            const axisW = Math.max(56, w - plotRight);
            const badges = [
              { y: tpY, price: metrics.takeProfit, bg: '#10B981', fg: '#022C22' },
              { y: entryY, price: metrics.entryPrice, bg: '#38BDF8', fg: '#082F49' },
              { y: slY, price: metrics.stopLoss, bg: '#EF4444', fg: '#FFFFFF' },
            ];
            axisOverlayContent = (
              <g className="pointer-events-none font-mono">
                {badges.map((b, bIdx) =>
                  b.y >= 4 && b.y <= plotBottom - 4 ? (
                    <g key={`pos-ax-${bIdx}`}>
                      <rect x={plotRight} y={b.y - 8} width={axisW} height={16} rx={2} fill={b.bg} />
                      <text
                        x={plotRight + axisW / 2}
                        y={b.y + 3.5}
                        fill={b.fg}
                        fontSize={9.5}
                        fontWeight={700}
                        textAnchor="middle"
                      >
                        {formatPrice(b.price)}
                      </text>
                    </g>
                  ) : null
                )}
              </g>
            );
          }
          break;
        }
      }

      // Render draggable resize handles when selected and unlocked
      const canEditHandles = isSelected && !allLocked && !drawing.locked;
      const isBrushSelected = canEditHandles && drawing.type === 'brush' && validPts.length >= 2;
      const isFourCornerRect =
        canEditHandles && supportsFourCornerHandles(drawing.type) && validPts.length >= 2;
      const showStandardHandles = canEditHandles && !isBrushSelected && !isFourCornerRect;

      const handleLabels =
        drawing.type === 'long_position' || drawing.type === 'short_position'
          ? ['Drag Entry', 'Drag Take Profit', 'Drag Stop Loss']
          : [];

      // Compute 4-corner handles for Rectangles & Range tools
      const rectCornerPoints: Array<{ pt: PixelPoint; cornerIdx: number }> = isFourCornerRect
        ? [
            { pt: p0, cornerIdx: 0 },
            { pt: p1, cornerIdx: 1 },
            { pt: { x: p1.x, y: p0.y }, cornerIdx: 2 },
            { pt: { x: p0.x, y: p1.y }, cornerIdx: 3 },
          ]
        : [];

      // Compute Brush bounding box & corner scale handles
      let brushBox: {
        minX: number;
        maxX: number;
        minY: number;
        maxY: number;
        corners: Array<{
          px: PixelPoint;
          dragChart: ChartPoint;
          fixedChart: ChartPoint;
        }>;
      } | null = null;

      if (isBrushSelected) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let minTime = Infinity;
        let maxTime = -Infinity;
        let minPrice = Infinity;
        let maxPrice = -Infinity;

        for (let i = 0; i < validPts.length; i++) {
          const vp = validPts[i];
          const ap = drawing.anchors[i];
          if (vp.x < minX) minX = vp.x;
          if (vp.x > maxX) maxX = vp.x;
          if (vp.y < minY) minY = vp.y;
          if (vp.y > maxY) maxY = vp.y;
          if (ap.time < minTime) minTime = ap.time;
          if (ap.time > maxTime) maxTime = ap.time;
          if (ap.price < minPrice) minPrice = ap.price;
          if (ap.price > maxPrice) maxPrice = ap.price;
        }

        const tlChart = { time: minTime, price: maxPrice };
        const trChart = { time: maxTime, price: maxPrice };
        const blChart = { time: minTime, price: minPrice };
        const brChart = { time: maxTime, price: minPrice };

        brushBox = {
          minX: minX - 4,
          maxX: maxX + 4,
          minY: minY - 4,
          maxY: maxY + 4,
          corners: [
            { px: { x: minX - 4, y: minY - 4 }, dragChart: tlChart, fixedChart: brChart },
            { px: { x: maxX + 4, y: minY - 4 }, dragChart: trChart, fixedChart: blChart },
            { px: { x: minX - 4, y: maxY + 4 }, dragChart: blChart, fixedChart: trChart },
            { px: { x: maxX + 4, y: maxY + 4 }, dragChart: brChart, fixedChart: tlChart },
          ],
        };
      }

      return (
        <g key={drawing.id} opacity={isPreview ? 0.88 : 1}>
          <g clipPath={`url(#${plotClipId})`}>
            {shapeContent}

            {/* Locked subtle badge when selected & locked */}
            {isSelected && (allLocked || drawing.locked) && (
              <circle
                cx={p0.x}
                cy={p0.y}
                r={4}
                fill="#F59E0B"
                stroke="#0B1120"
                strokeWidth={1.5}
                className="pointer-events-none"
              />
            )}

            {/* Standard anchor resize handles */}
            {showStandardHandles &&
              validPts.map((pt, idx) => (
                <g key={`${drawing.id}-h-${idx}`}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={14}
                    fill="transparent"
                    className="pointer-events-auto touch-none cursor-grab active:cursor-grabbing"
                    onPointerDown={(e) => startAnchorDrag(e, drawing, idx, 'anchor')}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    {handleLabels[idx] ? <title>{handleLabels[idx]}</title> : null}
                  </circle>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={4.5}
                    fill="#0B1120"
                    stroke={
                      idx === 1 &&
                      (drawing.type === 'long_position' || drawing.type === 'short_position')
                        ? '#10B981'
                        : idx === 2 &&
                          (drawing.type === 'long_position' || drawing.type === 'short_position')
                        ? '#EF4444'
                        : '#38BDF8'
                    }
                    strokeWidth={2}
                    className="pointer-events-none"
                  />
                </g>
              ))}

            {/* 4-corner resize handles for Rectangle & Range tools */}
            {rectCornerPoints.map(({ pt, cornerIdx }) => (
              <g key={`${drawing.id}-rc-${cornerIdx}`}>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={14}
                  fill="transparent"
                  className="pointer-events-auto touch-none cursor-nwse-resize"
                  onPointerDown={(e) => startAnchorDrag(e, drawing, cornerIdx, 'rect-corner')}
                  onMouseDown={(e) => e.stopPropagation()}
                />
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={4.5}
                  fill="#0B1120"
                  stroke="#38BDF8"
                  strokeWidth={2}
                  className="pointer-events-none"
                />
              </g>
            ))}

            {/* Brush bounding box & proportional corner resize handles */}
            {brushBox && (
              <g>
                <rect
                  x={brushBox.minX}
                  y={brushBox.minY}
                  width={Math.max(8, brushBox.maxX - brushBox.minX)}
                  height={Math.max(8, brushBox.maxY - brushBox.minY)}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                  strokeOpacity={0.75}
                  className="pointer-events-none"
                />
                {brushBox.corners.map((c, idx) => (
                  <g key={`${drawing.id}-bs-${idx}`}>
                    <circle
                      cx={c.px.x}
                      cy={c.px.y}
                      r={14}
                      fill="transparent"
                      className="pointer-events-auto touch-none cursor-nwse-resize"
                      onPointerDown={(e) =>
                        startBrushScaleDrag(e, drawing, c.fixedChart, c.dragChart)
                      }
                      onMouseDown={(e) => e.stopPropagation()}
                    />
                    <rect
                      x={c.px.x - 4}
                      y={c.px.y - 4}
                      width={8}
                      height={8}
                      rx={1.5}
                      fill="#0B1120"
                      stroke="#38BDF8"
                      strokeWidth={1.8}
                      className="pointer-events-none"
                    />
                  </g>
                ))}
              </g>
            )}
          </g>

          {/* Axis price & time labels rendered cleanly outside the plot clip */}
          {axisOverlayContent}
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

    const contextDrawing = contextMenu
      ? drawings.find((d) => d.id === contextMenu.drawingId) ?? null
      : null;

    return (
      <>
        <svg
          ref={svgRef}
          data-testid="drawing-overlay-svg"
          width={w}
          height={h}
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
          <defs>
            <clipPath id={plotClipId}>
              <rect x={0} y={0} width={plotRight} height={plotBottom} />
            </clipPath>
          </defs>

          {!allHidden && drawings.map((d) => renderDrawingElement(d, false))}
          {previewDrawing && renderDrawingElement(previewDrawing, true)}
        </svg>

        {/* Inline quick text editor for Text Annotation / Note / Callout */}
        {inlineEditDrawing && inlineEditAnchor && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              left: Math.max(8, Math.min(w - 220, inlineEditAnchor.x)),
              top: Math.max(8, Math.min(h - 64, inlineEditAnchor.y - 20)),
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

        {/* Right-Click Context Menu for Selected Drawing */}
        {contextMenu && contextDrawing && (
          <div
            role="menu"
            data-testid="drawing-context-menu"
            onPointerDown={(e) => e.stopPropagation()}
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="absolute z-40 w-44 rounded-md border border-slate-700 bg-[#0F172A]/95 p-1 text-xs text-slate-200 shadow-2xl shadow-black/70 backdrop-blur-md"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onOpenSettings(contextDrawing.id);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-800 hover:text-sky-300"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Settings...</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onDuplicateDrawing(contextDrawing.id);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-800"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Duplicate</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onUpdateDrawingById(contextDrawing.id, (d) => ({
                  ...d,
                  locked: !d.locked,
                  updatedAt: Date.now(),
                }));
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-800"
            >
              {contextDrawing.locked ? (
                <Unlock className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )}
              <span>{contextDrawing.locked ? 'Unlock' : 'Lock'}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onUpdateDrawingById(contextDrawing.id, (d) => ({
                  ...d,
                  visible: !d.visible,
                  updatedAt: Date.now(),
                }));
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-slate-800"
            >
              {contextDrawing.visible ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              <span>{contextDrawing.visible ? 'Hide' : 'Show'}</span>
            </button>
            <div className="my-1 h-px bg-slate-800" />
            <button
              type="button"
              role="menuitem"
              disabled={allLocked || contextDrawing.locked}
              onClick={() => {
                onDeleteDrawing(contextDrawing.id);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-rose-400 hover:bg-rose-950/60 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>
          </div>
        )}
      </>
    );
  }
);

DrawingOverlaySVG.displayName = 'DrawingOverlaySVG';
