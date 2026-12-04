import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Circle,
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  GitCommitHorizontal,
  Layers,
  Lock,
  Magnet,
  MessageSquare,
  Minus,
  MousePointer2,
  MoveDiagonal,
  Paintbrush,
  PenTool,
  Redo2,
  Ruler,
  SlidersHorizontal,
  Square,
  StickyNote,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Triangle,
  Type as TypeIcon,
  Undo2,
  Unlock,
  Waypoints,
} from 'lucide-react';
import {
  TOOL_BY_ID,
  TOOL_CATEGORIES,
} from '../../drawing/tools';
import type { ActiveToolId, DrawingToolCategory } from '../../drawing/types';

interface DrawingToolbarProps {
  activeTool: ActiveToolId;
  onSelectTool: (tool: ActiveToolId) => void;
  magnetEnabled: boolean;
  onToggleMagnet: () => void;
  allLocked: boolean;
  onToggleLockAll: () => void;
  allHidden: boolean;
  onToggleHideAll: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  drawingCount: number;
  onDeleteAll: () => void;
  compact?: boolean;
}

export function renderToolIcon(toolId: ActiveToolId, className = 'h-4 w-4') {
  switch (toolId) {
    case 'crosshair':
      return <Crosshair className={className} />;
    case 'cursor':
      return <MousePointer2 className={className} />;
    case 'eraser':
      return <Eraser className={className} />;
    case 'trend_line':
    case 'ray':
    case 'extended_line':
      return <MoveDiagonal className={className} />;
    case 'horizontal_line':
    case 'horizontal_ray':
      return <Minus className={className} />;
    case 'vertical_line':
      return <GitCommitHorizontal className={`${className} rotate-90`} />;
    case 'cross_line':
      return <Crosshair className={className} />;
    case 'parallel_channel':
      return <Layers className={className} />;
    case 'fib_retracement':
    case 'fib_extension':
    case 'trend_fib_extension':
    case 'fib_channel':
    case 'fib_time_zone':
      return <SlidersHorizontal className={className} />;
    case 'rectangle':
    case 'rotated_rectangle':
      return <Square className={className} />;
    case 'circle':
    case 'ellipse':
      return <Circle className={className} />;
    case 'triangle':
      return <Triangle className={className} />;
    case 'polyline':
      return <PenTool className={className} />;
    case 'path':
      return <Waypoints className={className} />;
    case 'brush':
      return <Paintbrush className={className} />;
    case 'arrow':
      return <ArrowUpRight className={className} />;
    case 'double_arrow':
      return <ArrowLeftRight className={className} />;
    case 'text':
      return <TypeIcon className={className} />;
    case 'note':
      return <StickyNote className={className} />;
    case 'callout':
      return <MessageSquare className={className} />;
    case 'price_label':
      return <Tag className={className} />;
    case 'price_range':
    case 'date_range':
    case 'date_price_range':
    case 'measure':
      return <Ruler className={className} />;
    case 'long_position':
      return <TrendingUp className={className} />;
    case 'short_position':
      return <TrendingDown className={className} />;
    case 'entry_price':
      return <ArrowRight className={className} />;
    case 'stop_loss':
      return <ArrowDownRight className={className} />;
    case 'take_profit':
      return <ArrowUpRight className={className} />;
  }
}

export const DrawingToolbar: React.FC<DrawingToolbarProps> = ({
  activeTool,
  onSelectTool,
  magnetEnabled,
  onToggleMagnet,
  allLocked,
  onToggleLockAll,
  allHidden,
  onToggleHideAll,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  drawingCount,
  onDeleteAll,
  compact = false,
}) => {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [openCategory, setOpenCategory] = useState<DrawingToolCategory | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  // Track last-used tool per category so the left rail always shows the trader's preferred tool
  const [categorySelection, setCategorySelection] = useState<
    Record<DrawingToolCategory, ActiveToolId>
  >({
    cursor: 'crosshair',
    trend: 'trend_line',
    fibonacci: 'fib_retracement',
    shapes: 'rectangle',
    annotations: 'text',
    trading: 'long_position',
  });

  useEffect(() => {
    const def = TOOL_BY_ID[activeTool];
    if (def) {
      setCategorySelection((prev) =>
        prev[def.category] === activeTool ? prev : { ...prev, [def.category]: activeTool }
      );
    }
  }, [activeTool]);

  useEffect(() => {
    const handleOutside = (e: PointerEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenCategory(null);
        setConfirmClear(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenCategory(null);
        setConfirmClear(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  const activeCategory = TOOL_BY_ID[activeTool]?.category;

  return (
    <aside
      ref={toolbarRef}
      aria-label="Chart drawing tools"
      data-testid="drawing-toolbar"
      className={`relative z-30 flex flex-col items-center justify-between border-r border-slate-800/90 bg-[#0D1424] py-1.5 select-none shrink-0 ${
        compact ? 'w-9' : 'w-10 sm:w-11'
      }`}
    >
      {/* Top section: 6 grouped drawing tool categories */}
      <div className="flex flex-col items-center gap-1 w-full px-1">
        {TOOL_CATEGORIES.map((category) => {
          const currentToolInCat = categorySelection[category.id];
          const isCatActive = activeCategory === category.id;
          const isOpen = openCategory === category.id;
          const currentDef = TOOL_BY_ID[currentToolInCat];

          return (
            <div key={category.id} className="relative flex w-full items-center justify-center">
              <button
                type="button"
                aria-label={`${category.label}: ${currentDef.label}`}
                title={`${currentDef.label} — click again or chevron for ${category.label}`}
                aria-expanded={isOpen}
                onClick={() => {
                  if (isCatActive) {
                    setOpenCategory((prev) => (prev === category.id ? null : category.id));
                  } else {
                    onSelectTool(currentToolInCat);
                    setOpenCategory(null);
                  }
                }}
                className={`group relative flex h-8 w-8 items-center justify-center rounded transition-colors ${
                  isCatActive
                    ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                    : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
                }`}
              >
                {renderToolIcon(currentToolInCat, 'h-4 w-4')}
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label={`Open ${category.label} menu`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenCategory((prev) => (prev === category.id ? null : category.id));
                  }}
                  className="absolute right-0 bottom-0 flex h-3 w-3 items-center justify-center text-slate-500 group-hover:text-slate-200"
                >
                  <ChevronRight className="h-2.5 w-2.5" />
                </span>
              </button>

              {/* Category Dropdown Flyout */}
              {isOpen && (
                <div
                  role="menu"
                  aria-label={category.label}
                  className="absolute left-full top-0 ml-1.5 z-50 w-56 max-h-[70vh] overflow-y-auto rounded-md border border-slate-700/90 bg-[#0F172A] p-1.5 shadow-2xl shadow-black/70"
                >
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 border-b border-slate-800 mb-1">
                    {category.label}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {category.tools.map((tool) => {
                      const selected = activeTool === tool.id;
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onSelectTool(tool.id);
                            setCategorySelection((prev) => ({
                              ...prev,
                              [category.id]: tool.id,
                            }));
                            setOpenCategory(null);
                          }}
                          className={`flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                            selected
                              ? 'bg-sky-500/20 text-sky-300 font-medium'
                              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                          }`}
                        >
                          <span className="shrink-0">
                            {renderToolIcon(tool.id, 'h-3.5 w-3.5')}
                          </span>
                          <span className="truncate">{tool.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        <div className="my-1 h-px w-6 bg-slate-800" />

        {/* Magnet Mode (OHLC Snap) */}
        <button
          type="button"
          onClick={onToggleMagnet}
          aria-pressed={magnetEnabled}
          aria-label={magnetEnabled ? 'Disable magnet OHLC snapping' : 'Enable magnet OHLC snapping'}
          title="Magnet Mode (Snap to Candle OHLC)"
          className={`flex h-8 w-8 items-center justify-center rounded transition-colors ${
            magnetEnabled
              ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
              : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
          }`}
        >
          <Magnet className="h-4 w-4" />
        </button>

        {/* Lock All Drawings */}
        <button
          type="button"
          onClick={onToggleLockAll}
          aria-pressed={allLocked}
          aria-label={allLocked ? 'Unlock all drawings' : 'Lock all drawings'}
          title={allLocked ? 'Unlock all drawings' : 'Lock all drawings'}
          className={`flex h-8 w-8 items-center justify-center rounded transition-colors ${
            allLocked
              ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
              : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
          }`}
        >
          {allLocked ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
        </button>

        {/* Hide/Show All Drawings */}
        <button
          type="button"
          onClick={onToggleHideAll}
          aria-pressed={allHidden}
          aria-label={allHidden ? 'Show all drawings' : 'Hide all drawings'}
          title={allHidden ? 'Show all drawings' : 'Hide all drawings'}
          className={`flex h-8 w-8 items-center justify-center rounded transition-colors ${
            allHidden
              ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
              : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
          }`}
        >
          {allHidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>

      {/* Bottom section: Undo / Redo / Delete All */}
      <div className="flex flex-col items-center gap-1 w-full px-1 pt-1 border-t border-slate-800/80">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo drawing action"
          title="Undo (Ctrl+Z)"
          className="flex h-7 w-8 items-center justify-center rounded text-slate-400 hover:bg-slate-800/80 hover:text-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo drawing action"
          title="Redo (Ctrl+Y)"
          className="flex h-7 w-8 items-center justify-center rounded text-slate-400 hover:bg-slate-800/80 hover:text-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>

        <div className="relative">
          <button
            type="button"
            disabled={drawingCount === 0}
            onClick={() => setConfirmClear((prev) => !prev)}
            aria-label="Delete all drawings"
            title="Delete all drawings on this chart"
            className="flex h-7 w-8 items-center justify-center rounded text-slate-400 hover:bg-rose-950/60 hover:text-rose-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>

          {confirmClear && drawingCount > 0 && (
            <div className="absolute bottom-0 left-full ml-1.5 z-50 w-44 rounded-md border border-slate-700 bg-[#0F172A] p-2.5 shadow-xl">
              <p className="text-[11px] text-slate-200 font-medium">
                Remove {drawingCount} drawing{drawingCount === 1 ? '' : 's'}?
              </p>
              <div className="mt-2 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onDeleteAll();
                    setConfirmClear(false);
                  }}
                  className="flex-1 rounded bg-rose-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-rose-500"
                >
                  Clear All
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
