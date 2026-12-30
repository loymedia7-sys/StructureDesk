import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronLeft,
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
  Pin,
  Plus,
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
  X,
} from 'lucide-react';
import { TOOL_BY_ID, TOOL_CATEGORIES } from '../../drawing/tools';
import type {
  ActiveToolId,
  DrawingTemplate,
  DrawingToolCategory,
} from '../../drawing/types';

interface DrawingToolbarProps {
  activeTool: ActiveToolId;
  onSelectTool: (tool: ActiveToolId) => void;
  magnetEnabled: boolean;
  onToggleMagnet: () => void;
  stayInDrawingMode: boolean;
  onToggleStayInDrawingMode: () => void;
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
  templates: DrawingTemplate[];
  hasSelectedDrawing: boolean;
  onApplyTemplate: (template: DrawingTemplate) => void;
  onSaveTemplate: (name: string) => void;
  onDeleteTemplate: (templateId: string) => void;
  compact?: boolean;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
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
    case 'buy_limit':
      return <ArrowUpRight className={`${className} text-emerald-400`} />;
    case 'sell_limit':
      return <ArrowDownRight className={`${className} text-rose-400`} />;
    case 'entry_price':
      return <ArrowRight className={className} />;
    case 'stop_loss':
      return <ArrowDownRight className={className} />;
    case 'take_profit':
      return <ArrowUpRight className={className} />;
  }
}

export const DrawingToolbar: React.FC<DrawingToolbarProps> = React.memo(
  ({
    activeTool,
    onSelectTool,
    magnetEnabled,
    onToggleMagnet,
    stayInDrawingMode,
    onToggleStayInDrawingMode,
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
    templates,
    hasSelectedDrawing,
    onApplyTemplate,
    onSaveTemplate,
    onDeleteTemplate,
    compact = false,
    collapsed = false,
    onToggleCollapse,
  }) => {
    const toolbarRef = useRef<HTMLDivElement>(null);
    const [openCategory, setOpenCategory] = useState<DrawingToolCategory | null>(null);
    const [templatesOpen, setTemplatesOpen] = useState(false);
    const [newTemplateName, setNewTemplateName] = useState('');
    const [appliedToastId, setAppliedToastId] = useState<string | null>(null);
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
          setTemplatesOpen(false);
          setConfirmClear(false);
        }
      };
      const handleKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setOpenCategory(null);
          setTemplatesOpen(false);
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

    if (collapsed) {
      return (
        <div
          className="absolute left-2 top-2 z-30 flex items-center"
          data-testid="drawing-toolbar-collapsed"
        >
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expand drawing toolbar"
            title="Show drawing toolbar"
            className="inline-flex items-center gap-1 rounded-md border border-slate-700/90 bg-[#0D1424]/95 px-2 py-1.5 text-[11px] font-medium text-slate-200 shadow-lg backdrop-blur-sm hover:border-sky-500/60 hover:text-sky-300 transition-colors"
          >
            {renderToolIcon(activeTool, 'h-3.5 w-3.5 text-sky-400')}
            <ChevronRight className="h-3 w-3 text-slate-400" />
          </button>
        </div>
      );
    }

    const activeCategory = TOOL_BY_ID[activeTool]?.category;

    const handleSaveNewTemplate = (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = newTemplateName.trim();
      if (!trimmed) return;
      onSaveTemplate(trimmed);
      setNewTemplateName('');
    };

    const customTemplates = templates.filter((t) => !t.isBuiltIn);
    const builtInTemplates = templates.filter((t) => t.isBuiltIn);
    const openCategoryIdx = openCategory
      ? TOOL_CATEGORIES.findIndex((c) => c.id === openCategory)
      : -1;
    const openCategoryDef = openCategoryIdx >= 0 ? TOOL_CATEGORIES[openCategoryIdx] : null;
    const openCategoryAlignBottom = openCategoryIdx >= 4;

    return (
      <aside
        ref={toolbarRef}
        aria-label="Chart drawing tools"
        data-testid="drawing-toolbar"
        className={`absolute left-0 top-0 bottom-0 z-30 md:static flex h-full flex-col border-r border-slate-800/90 bg-[#0D1424]/95 md:bg-[#0D1424] shadow-xl md:shadow-none select-none shrink-0 ${
          compact ? 'w-9 sm:w-10' : 'w-10 sm:w-11'
        }`}
      >
        {/* Scrollable inner icon rail so all tools remain reachable on short mobile charts */}
        <div className="flex flex-1 min-h-0 flex-col items-center justify-between w-full overflow-y-auto no-scrollbar py-1.5">
          {/* Top section: 6 grouped drawing tool categories + drawing modes */}
          <div className="flex flex-col items-center gap-0.5 w-full px-1 shrink-0">
            {TOOL_CATEGORIES.map((category) => {
              const currentToolInCat = categorySelection[category.id];
              const isCatActive = activeCategory === category.id;
              const isOpen = openCategory === category.id;
              const currentDef = TOOL_BY_ID[currentToolInCat];

              return (
                <div key={category.id} className="flex w-full items-center justify-center">
                  <button
                    type="button"
                    aria-label={`${category.label}: ${currentDef.label}`}
                    title={`${currentDef.label}${currentDef.shortcut ? ` (${currentDef.shortcut})` : ''} — click again or chevron for ${category.label}`}
                    aria-expanded={isOpen}
                    onClick={() => {
                      setTemplatesOpen(false);
                      setConfirmClear(false);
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
                        setTemplatesOpen(false);
                        setConfirmClear(false);
                        setOpenCategory((prev) => (prev === category.id ? null : category.id));
                      }}
                      className="absolute right-0 bottom-0 flex h-3 w-3 items-center justify-center text-slate-500 group-hover:text-slate-200"
                    >
                      <ChevronRight className="h-2.5 w-2.5" />
                    </span>
                  </button>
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
              className={`flex h-7 w-8 items-center justify-center rounded transition-colors ${
                magnetEnabled
                  ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
              }`}
            >
              <Magnet className="h-3.5 w-3.5" />
            </button>

            {/* Stay in Drawing Mode */}
            <button
              type="button"
              onClick={onToggleStayInDrawingMode}
              aria-pressed={stayInDrawingMode}
              aria-label={stayInDrawingMode ? 'Disable stay in drawing mode' : 'Enable stay in drawing mode'}
              title={
                stayInDrawingMode
                  ? 'Stay in Drawing Mode: ON (draw continuously)'
                  : 'Stay in Drawing Mode: OFF (returns to crosshair)'
              }
              className={`flex h-7 w-8 items-center justify-center rounded transition-colors ${
                stayInDrawingMode
                  ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
            </button>

            {/* Drawing Templates Trigger */}
            <button
              type="button"
              onClick={() => {
                setOpenCategory(null);
                setConfirmClear(false);
                setTemplatesOpen((prev) => !prev);
              }}
              aria-expanded={templatesOpen}
              aria-label="Drawing templates"
              title="Drawing Templates (Apply or Save Presets)"
              data-testid="toolbar-templates-btn"
              className={`flex h-7 w-8 items-center justify-center rounded transition-colors ${
                templatesOpen
                  ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
            </button>

            {/* Lock All Drawings */}
            <button
              type="button"
              onClick={onToggleLockAll}
              aria-pressed={allLocked}
              aria-label={allLocked ? 'Unlock all drawings' : 'Lock all drawings'}
              title={allLocked ? 'Unlock all drawings' : 'Lock all drawings'}
              className={`flex h-7 w-8 items-center justify-center rounded transition-colors ${
                allLocked
                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
              }`}
            >
              {allLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            </button>

            {/* Hide/Show All Drawings */}
            <button
              type="button"
              onClick={onToggleHideAll}
              aria-pressed={allHidden}
              aria-label={allHidden ? 'Show all drawings' : 'Hide all drawings'}
              title={allHidden ? 'Show all drawings' : 'Hide all drawings'}
              className={`flex h-7 w-8 items-center justify-center rounded transition-colors ${
                allHidden
                  ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
              }`}
            >
              {allHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>

          {/* Bottom section: Undo / Redo / Remove All / Collapse */}
          <div className="flex flex-col items-center gap-0.5 w-full px-1 pt-1.5 mt-1 border-t border-slate-800/80 shrink-0">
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

            <button
              type="button"
              disabled={drawingCount === 0}
              onClick={() => {
                setOpenCategory(null);
                setTemplatesOpen(false);
                setConfirmClear((prev) => !prev);
              }}
              aria-label="Remove all drawings"
              title="Remove all drawings on this chart"
              className="flex h-7 w-8 items-center justify-center rounded text-slate-400 hover:bg-rose-950/60 hover:text-rose-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>

            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="Collapse drawing toolbar"
                title="Collapse drawing toolbar"
                data-testid="collapse-toolbar-btn"
                className="flex h-6 w-8 items-center justify-center rounded text-slate-500 hover:bg-slate-800/80 hover:text-slate-200 transition-colors"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Category Dropdown Flyout (rendered outside scrolling rail so it never clips) */}
        {openCategoryDef && (
          <div
            role="menu"
            aria-label={openCategoryDef.label}
            className={`fixed left-11 top-20 z-50 w-56 max-w-[calc(100vw-3.5rem)] max-h-[68dvh] overflow-y-auto sm:absolute sm:left-full sm:ml-1.5 sm:max-h-[65vh] ${
              openCategoryAlignBottom ? 'sm:top-auto sm:bottom-2' : 'sm:top-2'
            } rounded-md border border-slate-700/90 bg-[#0F172A] p-1.5 shadow-2xl shadow-black/70`}
          >
            <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 border-b border-slate-800 mb-1">
              <span>{openCategoryDef.label}</span>
              <button
                type="button"
                onClick={() => setOpenCategory(null)}
                aria-label="Close tool menu"
                className="sm:hidden rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
            <div className="flex flex-col gap-0.5">
              {openCategoryDef.tools.map((tool) => {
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
                        [openCategoryDef.id]: tool.id,
                      }));
                      setOpenCategory(null);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                      selected
                        ? 'bg-sky-500/20 text-sky-300 font-medium'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="shrink-0">
                        {renderToolIcon(tool.id, 'h-3.5 w-3.5')}
                      </span>
                      <span className="truncate">{tool.label}</span>
                    </span>
                    {tool.shortcut && (
                      <span className="shrink-0 font-mono text-[9.5px] text-slate-500">
                        {tool.shortcut}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Drawing Templates Popover (rendered outside scrolling rail) */}
        {templatesOpen && (
          <div
            role="dialog"
            aria-label="Drawing templates"
            data-testid="drawing-templates-popover"
            className="fixed left-11 top-20 z-50 w-64 max-w-[calc(100vw-3.5rem)] max-h-[72dvh] overflow-y-auto sm:absolute sm:left-full sm:top-auto sm:bottom-2 sm:ml-1.5 rounded-md border border-slate-700/90 bg-[#0F172A] p-2.5 shadow-2xl shadow-black/70"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-1.5 mb-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                Drawing Templates
              </span>
              <button
                type="button"
                onClick={() => setTemplatesOpen(false)}
                aria-label="Close templates menu"
                className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>

            <p className="text-[10px] text-slate-400 mb-2">
              {hasSelectedDrawing
                ? 'Click a template to style the selected drawing.'
                : 'Click a template to set active style for new drawings.'}
            </p>

            {/* Save new template form */}
            <form onSubmit={handleSaveNewTemplate} className="flex items-center gap-1 mb-2.5">
              <input
                type="text"
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
                maxLength={60}
                placeholder="New template name..."
                aria-label="New template name"
                className="min-w-0 flex-1 rounded border border-slate-700 bg-[#0B1120] px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newTemplateName.trim()}
                title={
                  hasSelectedDrawing
                    ? 'Save selected drawing style as template'
                    : 'Save current default style as template'
                }
                className="inline-flex items-center gap-0.5 rounded bg-sky-500/20 border border-sky-500/40 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/30 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
              >
                <Plus className="h-3 w-3" />
                Save
              </button>
            </form>

            <div className="max-h-56 overflow-y-auto space-y-2 pr-0.5">
              {customTemplates.length > 0 && (
                <div>
                  <div className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    My Templates ({customTemplates.length})
                  </div>
                  <div className="space-y-1">
                    {customTemplates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className="flex items-center gap-1 rounded border border-slate-800 bg-[#0B1120]/70 hover:border-sky-500/40 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onApplyTemplate(tpl);
                            setAppliedToastId(tpl.id);
                            window.setTimeout(() => setAppliedToastId(null), 900);
                          }}
                          className="flex flex-1 items-center gap-2 px-2 py-1.5 text-left text-[11px] text-slate-200 hover:text-white min-w-0"
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0 border border-white/20"
                            style={{ backgroundColor: tpl.style.color }}
                          />
                          <span className="truncate flex-1">{tpl.name}</span>
                          {appliedToastId === tpl.id && (
                            <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTemplate(tpl.id)}
                          aria-label={`Delete template ${tpl.name}`}
                          title="Delete template"
                          className="p-1.5 text-slate-500 hover:text-rose-400 shrink-0"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  Pro Presets
                </div>
                <div className="space-y-1">
                  {builtInTemplates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => {
                        onApplyTemplate(tpl);
                        setAppliedToastId(tpl.id);
                        window.setTimeout(() => setAppliedToastId(null), 900);
                      }}
                      className="flex w-full items-center gap-2 rounded border border-slate-800/80 bg-[#0B1120]/50 px-2 py-1.5 text-left text-[11px] text-slate-200 hover:border-sky-500/40 hover:bg-slate-800/70 hover:text-white transition-colors"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0 border border-white/20"
                        style={{ backgroundColor: tpl.style.color }}
                      />
                      <span className="truncate flex-1">{tpl.name}</span>
                      <span className="text-[9.5px] font-mono text-slate-500 shrink-0">
                        {tpl.style.lineWidth}px
                      </span>
                      {appliedToastId === tpl.id && (
                        <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Remove All Confirmation Popover (rendered outside scrolling rail) */}
        {confirmClear && drawingCount > 0 && (
          <div className="fixed left-11 bottom-16 z-50 w-44 max-w-[calc(100vw-3.5rem)] sm:absolute sm:left-full sm:bottom-2 sm:ml-1.5 rounded-md border border-slate-700 bg-[#0F172A] p-2.5 shadow-xl">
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
                Remove All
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
      </aside>
    );
  }
);

DrawingToolbar.displayName = 'DrawingToolbar';
