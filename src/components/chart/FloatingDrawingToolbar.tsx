import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Lock,
  PaintBucket,
  Plus,
  Settings2,
  Trash2,
  Unlock,
} from 'lucide-react';
import { TOOL_BY_ID } from '../../drawing/tools';
import type {
  ChartDrawing,
  DrawingStyle,
  DrawingTemplate,
  DrawingType,
  LineStyleType,
} from '../../drawing/types';

interface FloatingDrawingToolbarProps {
  drawing: ChartDrawing;
  allLocked: boolean;
  templates: DrawingTemplate[];
  onUpdateStyle: (patch: Partial<DrawingStyle>) => void;
  onUpdateLotSize?: (lot: number) => void;
  onToggleLock: () => void;
  onToggleVisible: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onOpenSettings: () => void;
  onApplyTemplate: (template: DrawingTemplate) => void;
  onSaveTemplate: (name: string) => void;
}

const QUICK_COLORS = [
  '#38BDF8',
  '#10B981',
  '#EF4444',
  '#F59E0B',
  '#A855F7',
  '#EC4899',
  '#F8FAFC',
  '#94A3B8',
];

const LINE_WIDTHS = [1, 1.5, 2, 3, 4];

const LINE_STYLES: ReadonlyArray<{ id: LineStyleType; label: string; dash?: string }> = [
  { id: 'solid', label: 'Solid' },
  { id: 'dashed', label: 'Dashed', dash: '6 4' },
  { id: 'dotted', label: 'Dotted', dash: '2 3' },
];

function supportsFill(type: DrawingType): boolean {
  return (
    type === 'rectangle' ||
    type === 'rotated_rectangle' ||
    type === 'circle' ||
    type === 'ellipse' ||
    type === 'triangle' ||
    type === 'parallel_channel' ||
    type === 'price_range' ||
    type === 'date_range' ||
    type === 'date_price_range' ||
    type === 'measure' ||
    type === 'note' ||
    type === 'callout' ||
    type === 'text' ||
    type === 'fib_retracement' ||
    type === 'fib_extension' ||
    type === 'trend_fib_extension' ||
    type === 'long_position' ||
    type === 'short_position'
  );
}

type PopoverKey = 'color' | 'fill' | 'width' | 'style' | 'templates' | null;

export const FloatingDrawingToolbar: React.FC<FloatingDrawingToolbarProps> = React.memo(
  ({
    drawing,
    allLocked,
    templates,
    onUpdateStyle,
    onUpdateLotSize,
    onToggleLock,
    onToggleVisible,
    onDuplicate,
    onDelete,
    onOpenSettings,
    onApplyTemplate,
    onSaveTemplate,
  }) => {
    const rootRef = useRef<HTMLDivElement>(null);
    const [openMenu, setOpenMenu] = useState<PopoverKey>(null);
    const [templateName, setTemplateName] = useState('');
    const [appliedId, setAppliedId] = useState<string | null>(null);
    const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const dragStartRef = useRef<{
      pointerX: number;
      pointerY: number;
      originX: number;
      originY: number;
    } | null>(null);

    useEffect(() => {
      const handleOutside = (e: PointerEvent) => {
        if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
          setOpenMenu(null);
        }
      };
      const handleKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setOpenMenu(null);
        }
      };
      document.addEventListener('pointerdown', handleOutside);
      window.addEventListener('keydown', handleKey);
      return () => {
        document.removeEventListener('pointerdown', handleOutside);
        window.removeEventListener('keydown', handleKey);
      };
    }, []);

    useEffect(() => {
      const handleMove = (e: PointerEvent) => {
        const drag = dragStartRef.current;
        if (!drag) return;
        const dx = e.clientX - drag.pointerX;
        const dy = e.clientY - drag.pointerY;
        const maxX = typeof window !== 'undefined' && window.innerWidth < 640 ? 60 : 240;
        setOffset({
          x: Math.max(-maxX, Math.min(maxX, drag.originX + dx)),
          y: Math.max(0, Math.min(260, drag.originY + dy)),
        });
      };
      const handleUp = () => {
        dragStartRef.current = null;
      };
      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
      return () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
      };
    }, []);

    const isLocked = allLocked || drawing.locked;
    const showFill = supportsFill(drawing.type);
    const isLimitOrder = drawing.type === 'buy_limit' || drawing.type === 'sell_limit';
    const toolLabel = TOOL_BY_ID[drawing.type]?.shortLabel ?? drawing.type;

    const handleSaveTpl = (e: React.FormEvent) => {
      e.preventDefault();
      const clean = templateName.trim();
      if (!clean) return;
      onSaveTemplate(clean);
      setTemplateName('');
    };

    return (
      <div
        ref={rootRef}
        data-testid="floating-drawing-toolbar"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: `translate(calc(-50% + ${offset.x}px), ${offset.y}px)`,
        }}
        className="absolute left-1/2 top-2.5 z-30 flex flex-wrap sm:flex-nowrap justify-center max-w-[calc(100%-0.75rem)] items-center gap-0.5 rounded-md border border-slate-700/90 bg-[#0F172A]/95 px-1.5 py-1 text-xs text-slate-200 shadow-2xl shadow-black/60 backdrop-blur-md select-none"
      >
        {/* Drag Grip */}
        <div
          title="Drag toolbar"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            dragStartRef.current = {
              pointerX: e.clientX,
              pointerY: e.clientY,
              originX: offset.x,
              originY: offset.y,
            };
          }}
          className="flex touch-none cursor-grab active:cursor-grabbing items-center px-0.5 text-slate-500 hover:text-slate-300"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </div>

        {/* Selected tool badge */}
        <span className="hidden md:inline-block max-w-[78px] truncate px-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-sky-400">
          {toolLabel}
        </span>

        {isLimitOrder && onUpdateLotSize && (
          <label className="flex items-center gap-1 rounded border border-slate-700 bg-[#0B1120] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
            <span className="text-slate-400">LOT</span>
            <input
              type="number"
              min={0.01}
              max={10000}
              step={0.01}
              disabled={isLocked}
              aria-label="Order lot size"
              value={drawing.positionConfig?.quantity ?? 0.1}
              onChange={(e) => {
                const v = Math.max(0.01, Number(e.target.value) || 0.01);
                onUpdateLotSize(Number(v.toFixed(2)));
              }}
              className="w-12 bg-transparent text-right text-slate-100 focus:outline-none"
            />
          </label>
        )}

        <div className="hidden md:block h-4 w-px bg-slate-800 mx-0.5" />

        {/* Line Color */}
        <div className="sm:relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'color' ? null : 'color'))}
            aria-label="Change line color"
            title="Line Color"
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-slate-800 transition-colors"
          >
            <span
              className="h-3.5 w-3.5 rounded-sm border border-white/30"
              style={{ backgroundColor: drawing.style.color }}
            />
          </button>

          {openMenu === 'color' && (
            <div className="absolute left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0 top-full mt-1.5 z-50 w-44 max-w-[calc(100vw-2rem)] rounded-md border border-slate-700 bg-[#0F172A] p-2 shadow-xl">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Line Color
              </div>
              <div className="grid grid-cols-4 gap-1.5 mb-2">
                {QUICK_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Set color ${c}`}
                    onClick={() => {
                      onUpdateStyle({ color: c });
                      setOpenMenu(null);
                    }}
                    className={`h-6 w-full rounded border transition-transform hover:scale-105 ${
                      drawing.style.color.toLowerCase() === c.toLowerCase()
                        ? 'border-white ring-1 ring-sky-400'
                        : 'border-slate-700'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <label className="flex items-center justify-between gap-2 text-[10.5px] text-slate-300 border-t border-slate-800 pt-1.5">
                <span>Custom</span>
                <input
                  type="color"
                  aria-label="Custom stroke color"
                  value={drawing.style.color}
                  onChange={(e) => onUpdateStyle({ color: e.target.value })}
                  className="h-5 w-10 cursor-pointer rounded border border-slate-700 bg-transparent"
                />
              </label>
            </div>
          )}
        </div>

        {/* Fill Color & Opacity (only for fillable drawings) */}
        {showFill && (
          <div className="sm:relative">
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'fill' ? null : 'fill'))}
              aria-label="Change fill color"
              title="Fill Color & Opacity"
              className="flex h-6 w-6 items-center justify-center rounded hover:bg-slate-800 text-slate-300 transition-colors"
            >
              <PaintBucket
                className="h-3.5 w-3.5"
                style={{ color: drawing.style.fillColor }}
              />
            </button>

            {openMenu === 'fill' && (
              <div className="absolute left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0 top-full mt-1.5 z-50 w-48 max-w-[calc(100vw-2rem)] rounded-md border border-slate-700 bg-[#0F172A] p-2 shadow-xl space-y-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Fill & Opacity
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {QUICK_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Set fill ${c}`}
                      onClick={() => onUpdateStyle({ fillColor: c })}
                      className={`h-5 w-full rounded border ${
                        drawing.style.fillColor.toLowerCase() === c.toLowerCase()
                          ? 'border-white ring-1 ring-sky-400'
                          : 'border-slate-700'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400 mb-0.5">
                    <span>Opacity</span>
                    <span className="font-mono">{Math.round(drawing.style.fillOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={drawing.style.fillOpacity}
                    onChange={(e) => onUpdateStyle({ fillOpacity: Number(e.target.value) })}
                    className="w-full accent-sky-400"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Line Thickness */}
        <div className="sm:relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'width' ? null : 'width'))}
            aria-label="Change line thickness"
            title={`Line Thickness (${drawing.style.lineWidth}px)`}
            className="flex h-6 items-center gap-1 rounded px-1.5 font-mono text-[10.5px] text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <span>{drawing.style.lineWidth}px</span>
          </button>

          {openMenu === 'width' && (
            <div className="absolute left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0 top-full mt-1.5 z-50 w-32 rounded-md border border-slate-700 bg-[#0F172A] p-1 shadow-xl">
              {LINE_WIDTHS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    onUpdateStyle({ lineWidth: w });
                    setOpenMenu(null);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-[11px] transition-colors ${
                    drawing.style.lineWidth === w
                      ? 'bg-sky-500/20 text-sky-300'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span className="font-mono">{w}px</span>
                  <span
                    className="w-12 rounded-full bg-current"
                    style={{ height: `${Math.max(1, w)}px` }}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Line Style (Solid / Dashed / Dotted) */}
        <div className="sm:relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'style' ? null : 'style'))}
            aria-label="Change line style"
            title={`Line Style (${drawing.style.lineStyle})`}
            className="flex h-6 w-7 items-center justify-center rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <svg width="16" height="10" viewBox="0 0 16 10" aria-hidden="true">
              <line
                x1="1"
                y1="5"
                x2="15"
                y2="5"
                stroke="currentColor"
                strokeWidth="2"
                strokeDasharray={
                  drawing.style.lineStyle === 'dashed'
                    ? '4 2.5'
                    : drawing.style.lineStyle === 'dotted'
                    ? '1.5 2.5'
                    : undefined
                }
              />
            </svg>
          </button>

          {openMenu === 'style' && (
            <div className="absolute left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0 top-full mt-1.5 z-50 w-36 rounded-md border border-slate-700 bg-[#0F172A] p-1 shadow-xl">
              {LINE_STYLES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    onUpdateStyle({ lineStyle: st.id });
                    setOpenMenu(null);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-[11px] transition-colors ${
                    drawing.style.lineStyle === st.id
                      ? 'bg-sky-500/20 text-sky-300'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span>{st.label}</span>
                  <svg width="36" height="10" viewBox="0 0 36 10" aria-hidden="true">
                    <line
                      x1="1"
                      y1="5"
                      x2="35"
                      y2="5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeDasharray={st.dash}
                    />
                  </svg>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="hidden sm:block h-4 w-px bg-slate-800 mx-0.5" />

        {/* Templates Quick Menu */}
        <div className="sm:relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'templates' ? null : 'templates'))}
            aria-label="Drawing templates for selected object"
            title="Apply or Save Template"
            className={`flex h-6 w-6 items-center justify-center rounded transition-colors ${
              openMenu === 'templates'
                ? 'bg-sky-500/20 text-sky-300'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
          </button>

          {openMenu === 'templates' && (
            <div className="absolute left-1/2 -translate-x-1/2 sm:left-0 sm:translate-x-0 top-full mt-1.5 z-50 w-56 max-w-[calc(100vw-2rem)] rounded-md border border-slate-700 bg-[#0F172A] p-2 shadow-xl space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Apply Template
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1">
                {templates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      onApplyTemplate(tpl);
                      setAppliedId(tpl.id);
                      window.setTimeout(() => {
                        setAppliedId(null);
                        setOpenMenu(null);
                      }, 450);
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[11px] text-slate-200 hover:bg-slate-800 hover:text-white"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: tpl.style.color }}
                    />
                    <span className="truncate flex-1">{tpl.name}</span>
                    {appliedId === tpl.id && (
                      <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                    )}
                  </button>
                ))}
              </div>
              <form
                onSubmit={handleSaveTpl}
                className="flex items-center gap-1 border-t border-slate-800 pt-2"
              >
                <input
                  type="text"
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  maxLength={60}
                  placeholder="Save style as..."
                  className="min-w-0 flex-1 rounded border border-slate-700 bg-[#0B1120] px-1.5 py-1 text-[10.5px] text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!templateName.trim()}
                  className="inline-flex items-center rounded bg-sky-500/20 px-1.5 py-1 text-[10.5px] text-sky-300 hover:bg-sky-500/30 disabled:opacity-40"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Settings */}
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open full drawing settings"
          title="Settings"
          className="flex h-6 w-6 items-center justify-center rounded text-slate-300 hover:bg-slate-800 hover:text-sky-300 transition-colors"
        >
          <Settings2 className="h-3.5 w-3.5" />
        </button>

        {/* Duplicate */}
        <button
          type="button"
          onClick={onDuplicate}
          aria-label="Duplicate drawing"
          title="Duplicate (Ctrl+D)"
          className="flex h-6 w-6 items-center justify-center rounded text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>

        {/* Lock / Unlock */}
        <button
          type="button"
          onClick={onToggleLock}
          aria-label={drawing.locked ? 'Unlock drawing' : 'Lock drawing'}
          title={drawing.locked ? 'Unlock drawing' : 'Lock drawing'}
          className={`flex h-6 w-6 items-center justify-center rounded transition-colors ${
            drawing.locked
              ? 'bg-amber-500/20 text-amber-300'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          {drawing.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
        </button>

        {/* Hide / Show */}
        <button
          type="button"
          onClick={onToggleVisible}
          aria-label={drawing.visible ? 'Hide drawing' : 'Show drawing'}
          title={drawing.visible ? 'Hide drawing' : 'Show drawing'}
          className={`flex h-6 w-6 items-center justify-center rounded transition-colors ${
            !drawing.visible
              ? 'bg-rose-500/20 text-rose-300'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          {drawing.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </button>

        {/* Delete */}
        <button
          type="button"
          disabled={isLocked}
          onClick={onDelete}
          aria-label="Delete drawing"
          title={isLocked ? 'Unlock drawing to delete' : 'Delete (Del)'}
          className="flex h-6 w-6 items-center justify-center rounded text-rose-400 hover:bg-rose-950/60 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }
);

FloatingDrawingToolbar.displayName = 'FloatingDrawingToolbar';
