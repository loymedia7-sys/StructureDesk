import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Eye,
  EyeOff,
  Folder,
  Lock,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  DEFAULT_FIB_CHANNEL_LEVELS,
  DEFAULT_FIB_EXTENSION_LEVELS,
  DEFAULT_FIB_RETRACEMENT_LEVELS,
  isFibonacciTool,
  isPositionTool,
  TOOL_BY_ID,
} from '../../drawing/tools';
import { computePositionMetrics } from '../../drawing/geometry';
import type {
  ChartDrawing,
  DrawingStyle,
  DrawingTemplate,
  FibLevelConfig,
  FontWeightStyle,
  LineStyleType,
} from '../../drawing/types';

interface DrawingPropertiesPanelProps {
  activeTab: 'settings' | 'tree';
  onChangeTab: (tab: 'settings' | 'tree') => void;
  onClose: () => void;
  drawings: ChartDrawing[];
  selectedDrawingId: string | null;
  onSelectDrawing: (id: string | null) => void;
  onUpdateDrawing: (id: string, updater: (d: ChartDrawing) => ChartDrawing) => void;
  onDuplicateDrawing: (id: string) => void;
  onDeleteDrawing: (id: string) => void;
  onSaveDefaultStyle: (style: DrawingStyle) => void;
  templates: DrawingTemplate[];
  onApplyTemplate: (template: DrawingTemplate) => void;
  onSaveTemplate: (name: string) => void;
  onDeleteTemplate: (templateId: string) => void;
  decimals: number;
}

const COLOR_SWATCHES = [
  '#38BDF8',
  '#10B981',
  '#EF4444',
  '#F59E0B',
  '#A855F7',
  '#EC4899',
  '#E2E8F0',
  '#94A3B8',
];

export const DrawingPropertiesPanel: React.FC<DrawingPropertiesPanelProps> = React.memo(({
  activeTab,
  onChangeTab,
  onClose,
  drawings,
  selectedDrawingId,
  onSelectDrawing,
  onUpdateDrawing,
  onDuplicateDrawing,
  onDeleteDrawing,
  onSaveDefaultStyle,
  templates,
  onApplyTemplate,
  onSaveTemplate,
  onDeleteTemplate,
  decimals,
}) => {
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [savedDefaultToast, setSavedDefaultToast] = useState(false);
  const [newTplName, setNewTplName] = useState('');
  const [appliedTplId, setAppliedTplId] = useState<string | null>(null);

  const selected = useMemo(
    () => drawings.find((d) => d.id === selectedDrawingId) ?? null,
    [drawings, selectedDrawingId]
  );

  const groups = useMemo(() => {
    const set = new Set<string>();
    for (const d of drawings) {
      set.add(d.group || 'Drawings');
    }
    return Array.from(set).sort();
  }, [drawings]);

  const filteredDrawings = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return drawings.filter((d) => {
      if (groupFilter !== 'ALL' && (d.group || 'Drawings') !== groupFilter) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.group.toLowerCase().includes(q) ||
        TOOL_BY_ID[d.type]?.label.toLowerCase().includes(q) ||
        d.text.toLowerCase().includes(q)
      );
    });
  }, [drawings, groupFilter, searchTerm]);

  const updateStyle = (patch: Partial<DrawingStyle>) => {
    if (!selected) return;
    onUpdateDrawing(selected.id, (d) => ({
      ...d,
      style: { ...d.style, ...patch },
      updatedAt: Date.now(),
    }));
  };

  const updateFibLevel = (idx: number, patch: Partial<FibLevelConfig>) => {
    if (!selected || !selected.fibLevels) return;
    onUpdateDrawing(selected.id, (d) => {
      const next = (d.fibLevels ?? []).map((lvl, i) =>
        i === idx ? { ...lvl, ...patch } : lvl
      );
      return { ...d, fibLevels: next, updatedAt: Date.now() };
    });
  };

  const addFibLevel = () => {
    if (!selected) return;
    onUpdateDrawing(selected.id, (d) => {
      const existing = d.fibLevels ?? [];
      if (existing.length >= 20) return d;
      const nextVal = existing.length > 0 ? Number((existing[existing.length - 1].level + 0.25).toFixed(3)) : 0.5;
      return {
        ...d,
        fibLevels: [
          ...existing,
          {
            id: `lvl_${Date.now().toString(36)}`,
            level: nextVal,
            color: '#38BDF8',
            enabled: true,
          },
        ],
        updatedAt: Date.now(),
      };
    });
  };

  const removeFibLevel = (idx: number) => {
    if (!selected) return;
    onUpdateDrawing(selected.id, (d) => ({
      ...d,
      fibLevels: (d.fibLevels ?? []).filter((_, i) => i !== idx),
      updatedAt: Date.now(),
    }));
  };

  const resetFibLevels = () => {
    if (!selected) return;
    const preset =
      selected.type === 'fib_channel'
        ? DEFAULT_FIB_CHANNEL_LEVELS
        : selected.type === 'fib_extension' || selected.type === 'trend_fib_extension'
        ? DEFAULT_FIB_EXTENSION_LEVELS
        : DEFAULT_FIB_RETRACEMENT_LEVELS;
    onUpdateDrawing(selected.id, (d) => ({
      ...d,
      fibLevels: preset.map((l) => ({ ...l })),
      updatedAt: Date.now(),
    }));
  };

  const posMetrics = selected && isPositionTool(selected.type)
    ? computePositionMetrics(selected)
    : null;

  return (
    <aside
      aria-label="Drawing settings and object tree"
      data-testid="drawing-properties-panel"
      className="absolute right-0 top-0 bottom-0 z-40 md:static md:z-auto flex h-full w-[86vw] max-w-[300px] md:w-72 flex-col border-l border-slate-800 bg-[#0D1424] text-xs text-slate-200 shadow-2xl md:shadow-none shrink-0 overflow-hidden"
    >
      {/* Header Tabs */}
      <div className="flex items-center justify-between border-b border-slate-800 px-2 py-1.5 shrink-0">
        <div className="flex items-center gap-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'settings'}
            onClick={() => onChangeTab('settings')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
              activeTab === 'settings'
                ? 'bg-sky-500/20 text-sky-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            Settings
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tree'}
            onClick={() => onChangeTab('tree')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
              activeTab === 'tree'
                ? 'bg-sky-500/20 text-sky-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Folder className="h-3.5 w-3.5" />
            Object Tree ({drawings.length})
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close drawing panel"
          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {activeTab === 'tree' ? (
          <div className="space-y-3">
            {/* Search & Group Filter */}
            <div className="space-y-2">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter drawings..."
                aria-label="Filter drawings"
                className="w-full rounded border border-slate-700/80 bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
              {groups.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setGroupFilter('ALL')}
                    className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                      groupFilter === 'ALL'
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                        : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    All ({drawings.length})
                  </button>
                  {groups.map((grp) => (
                    <button
                      key={grp}
                      type="button"
                      onClick={() => setGroupFilter(grp)}
                      className={`rounded px-2 py-0.5 text-[10px] font-medium truncate max-w-[120px] ${
                        groupFilter === grp
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                          : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {grp}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filteredDrawings.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-800 p-4 text-center text-[11px] text-slate-500">
                {drawings.length === 0
                  ? 'No drawings yet on this symbol & timeframe. Pick a tool on the left toolbar to draw.'
                  : 'No drawings match your filter.'}
              </div>
            ) : (
              <div className="space-y-1.5">
                {filteredDrawings.map((item) => {
                  const isSel = item.id === selectedDrawingId;
                  return (
                    <div
                      key={item.id}
                      className={`rounded-md border p-2 transition-colors ${
                        isSel
                          ? 'border-sky-500/60 bg-sky-500/10'
                          : 'border-slate-800 bg-[#0B1120]/70 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectDrawing(item.id)}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left"
                        >
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.style.color }}
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-slate-100">
                              {item.name}
                            </p>
                            <p className="truncate text-[10px] text-slate-400">
                              {item.group} · {TOOL_BY_ID[item.type]?.shortLabel ?? item.type}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            aria-label={`Edit settings for ${item.name}`}
                            title="Edit settings"
                            onClick={() => {
                              onSelectDrawing(item.id);
                              onChangeTab('settings');
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                          >
                            <Settings2 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            aria-label={`${item.visible ? 'Hide' : 'Show'} ${item.name}`}
                            title={item.visible ? 'Hide' : 'Show'}
                            onClick={() =>
                              onUpdateDrawing(item.id, (d) => ({
                                ...d,
                                visible: !d.visible,
                                updatedAt: Date.now(),
                              }))
                            }
                            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                          >
                            {item.visible ? (
                              <Eye className="h-3 w-3" />
                            ) : (
                              <EyeOff className="h-3 w-3 text-rose-400" />
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={`${item.locked ? 'Unlock' : 'Lock'} ${item.name}`}
                            title={item.locked ? 'Unlock' : 'Lock'}
                            onClick={() =>
                              onUpdateDrawing(item.id, (d) => ({
                                ...d,
                                locked: !d.locked,
                                updatedAt: Date.now(),
                              }))
                            }
                            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                          >
                            {item.locked ? (
                              <Lock className="h-3 w-3 text-amber-400" />
                            ) : (
                              <Unlock className="h-3 w-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={`Duplicate ${item.name}`}
                            title="Duplicate"
                            onClick={() => onDuplicateDrawing(item.id)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                          >
                            <Copy className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${item.name}`}
                            title="Delete"
                            onClick={() => onDeleteDrawing(item.id)}
                            className="rounded p-1 text-slate-400 hover:bg-rose-950/70 hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : !selected ? (
          <div className="rounded-md border border-dashed border-slate-800 p-4 text-center text-[11px] text-slate-400 space-y-2">
            <p>Select a drawing on the chart (or double-click it) to customize its style, coordinates, text, or Fibonacci levels.</p>
            {drawings.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeTab('tree')}
                className="rounded bg-slate-800 px-3 py-1 text-xs font-medium text-sky-300 hover:bg-slate-700"
              >
                Browse Object Tree ({drawings.length})
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Identity & Quick Actions */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                  {TOOL_BY_ID[selected.type]?.label ?? selected.type}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onDuplicateDrawing(selected.id)}
                    aria-label="Duplicate selected drawing"
                    title="Duplicate (Ctrl+D)"
                    className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDrawing(selected.id, (d) => ({
                        ...d,
                        locked: !d.locked,
                        updatedAt: Date.now(),
                      }))
                    }
                    aria-label={selected.locked ? 'Unlock drawing' : 'Lock drawing'}
                    title={selected.locked ? 'Unlock' : 'Lock'}
                    className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                  >
                    {selected.locked ? (
                      <Lock className="h-3 w-3 text-amber-400" />
                    ) : (
                      <Unlock className="h-3 w-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateDrawing(selected.id, (d) => ({
                        ...d,
                        visible: !d.visible,
                        updatedAt: Date.now(),
                      }))
                    }
                    aria-label={selected.visible ? 'Hide drawing' : 'Show drawing'}
                    title={selected.visible ? 'Hide' : 'Show'}
                    className="rounded border border-slate-700 p-1 text-slate-300 hover:bg-slate-800"
                  >
                    {selected.visible ? (
                      <Eye className="h-3 w-3" />
                    ) : (
                      <EyeOff className="h-3 w-3 text-rose-400" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteDrawing(selected.id)}
                    aria-label="Delete selected drawing"
                    title="Delete (Del)"
                    className="rounded border border-rose-500/40 p-1 text-rose-400 hover:bg-rose-950/60"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">Name</label>
                  <input
                    type="text"
                    value={selected.name}
                    maxLength={80}
                    onChange={(e) =>
                      onUpdateDrawing(selected.id, (d) => ({
                        ...d,
                        name: e.target.value,
                        updatedAt: Date.now(),
                      }))
                    }
                    className="w-full rounded border border-slate-700 bg-[#0B1120] px-2 py-1 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">Group</label>
                  <input
                    type="text"
                    value={selected.group}
                    maxLength={60}
                    onChange={(e) =>
                      onUpdateDrawing(selected.id, (d) => ({
                        ...d,
                        group: e.target.value,
                        updatedAt: Date.now(),
                      }))
                    }
                    className="w-full rounded border border-slate-700 bg-[#0B1120] px-2 py-1 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Stroke Color, Width, Line Style */}
            <div className="space-y-2 border-t border-slate-800 pt-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Line & Fill Style
              </p>

              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] text-slate-300">Line Color</label>
                <div className="flex items-center gap-1">
                  {COLOR_SWATCHES.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Line color ${c}`}
                      onClick={() => updateStyle({ color: c })}
                      className={`h-4 w-4 rounded-full border ${
                        selected.style.color === c ? 'border-white scale-110' : 'border-slate-700'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <input
                    type="color"
                    aria-label="Custom line color"
                    value={selected.style.color}
                    onChange={(e) => updateStyle({ color: e.target.value })}
                    className="h-5 w-6 cursor-pointer rounded border border-slate-700 bg-transparent"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">
                    Width ({selected.style.lineWidth}px)
                  </label>
                  <input
                    type="range"
                    min={1}
                    max={6}
                    step={0.5}
                    value={selected.style.lineWidth}
                    onChange={(e) => updateStyle({ lineWidth: Number(e.target.value) })}
                    className="w-full accent-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">Line Style</label>
                  <select
                    value={selected.style.lineStyle}
                    onChange={(e) => updateStyle({ lineStyle: e.target.value as LineStyleType })}
                    className="w-full rounded border border-slate-700 bg-[#0B1120] px-2 py-1 text-xs text-slate-100"
                  >
                    <option value="solid">Solid</option>
                    <option value="dashed">Dashed</option>
                    <option value="dotted">Dotted</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] text-slate-300">Fill</label>
                  <input
                    type="color"
                    aria-label="Background fill color"
                    value={selected.style.fillColor}
                    onChange={(e) => updateStyle({ fillColor: e.target.value })}
                    className="h-6 w-10 cursor-pointer rounded border border-slate-700 bg-transparent"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">
                    Opacity ({Math.round(selected.style.fillOpacity * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={selected.style.fillOpacity}
                    onChange={(e) => updateStyle({ fillOpacity: Number(e.target.value) })}
                    className="w-full accent-sky-400"
                  />
                </div>
              </div>
            </div>

            {/* Text & Typography */}
            <div className="space-y-2 border-t border-slate-800 pt-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Label & Text
              </p>
              <textarea
                rows={2}
                maxLength={500}
                value={selected.text}
                placeholder="Optional label or annotation text..."
                onChange={(e) =>
                  onUpdateDrawing(selected.id, (d) => ({
                    ...d,
                    text: e.target.value,
                    updatedAt: Date.now(),
                  }))
                }
                className="w-full rounded border border-slate-700 bg-[#0B1120] px-2 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">
                    Text Size ({selected.style.fontSize}px)
                  </label>
                  <input
                    type="range"
                    min={9}
                    max={24}
                    step={1}
                    value={selected.style.fontSize}
                    onChange={(e) => updateStyle({ fontSize: Number(e.target.value) })}
                    className="w-full accent-sky-400"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">Font Style</label>
                  <select
                    value={selected.style.fontStyle}
                    onChange={(e) =>
                      updateStyle({ fontStyle: e.target.value as FontWeightStyle })
                    }
                    className="w-full rounded border border-slate-700 bg-[#0B1120] px-2 py-1 text-xs text-slate-100"
                  >
                    <option value="normal">Regular</option>
                    <option value="bold">Bold</option>
                    <option value="italic">Italic</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Extensions & Readout Flags */}
            <div className="space-y-1.5 border-t border-slate-800 pt-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Display & Extensions
              </p>
              <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-300">
                {(
                  [
                    ['extendLeft', 'Extend Left'],
                    ['extendRight', 'Extend Right'],
                    ['showPrice', 'Show Price'],
                    ['showTime', 'Show Time'],
                    ['showLabels', 'Show Labels'],
                    ['showPercentages', 'Show %'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selected.style[key]}
                      onChange={(e) => updateStyle({ [key]: e.target.checked })}
                      className="rounded border-slate-700 bg-[#0B1120] text-sky-400"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Trading Position Parameters (Long / Short) */}
            {posMetrics && (
              <div className="space-y-2 border-t border-slate-800 pt-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                  {posMetrics.direction === 'long' ? 'Long Position' : 'Short Position'} Parameters
                </p>
                <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                  <div className="rounded bg-slate-900/90 p-1.5 border border-slate-800">
                    <div className="text-slate-400">R:R</div>
                    <div className="text-sky-300 font-semibold">1 : {posMetrics.rrRatio.toFixed(2)}</div>
                  </div>
                  <div className="rounded bg-emerald-950/40 p-1.5 border border-emerald-500/30">
                    <div className="text-emerald-400/80">Profit</div>
                    <div className="text-emerald-300 font-semibold">
                      +${posMetrics.potentialProfit.toFixed(0)}
                    </div>
                  </div>
                  <div className="rounded bg-rose-950/40 p-1.5 border border-rose-500/30">
                    <div className="text-rose-400/80">Loss</div>
                    <div className="text-rose-300 font-semibold">
                      -${posMetrics.potentialLoss.toFixed(0)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-1.5 font-mono">
                  <label className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-sky-300">Entry</span>
                    <input
                      type="number"
                      step="any"
                      value={Number(selected.anchors[0]?.price.toFixed(decimals) ?? 0)}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isFinite(val)) return;
                        onUpdateDrawing(selected.id, (d) => {
                          const next = d.anchors.map((a) => ({ ...a }));
                          if (next[0]) next[0].price = val;
                          return { ...d, anchors: next, updatedAt: Date.now() };
                        });
                      }}
                      className="w-28 rounded border border-slate-700 bg-[#0B1120] px-2 py-0.5 text-right text-slate-100"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-emerald-400">Take Profit</span>
                    <input
                      type="number"
                      step="any"
                      value={Number(selected.anchors[1]?.price.toFixed(decimals) ?? 0)}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isFinite(val)) return;
                        onUpdateDrawing(selected.id, (d) => {
                          const next = d.anchors.map((a) => ({ ...a }));
                          if (next[1]) next[1].price = val;
                          return { ...d, anchors: next, updatedAt: Date.now() };
                        });
                      }}
                      className="w-28 rounded border border-slate-700 bg-[#0B1120] px-2 py-0.5 text-right text-slate-100"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-rose-400">Stop Loss</span>
                    <input
                      type="number"
                      step="any"
                      value={Number(selected.anchors[2]?.price.toFixed(decimals) ?? 0)}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isFinite(val)) return;
                        onUpdateDrawing(selected.id, (d) => {
                          const next = d.anchors.map((a) => ({ ...a }));
                          if (next[2]) next[2].price = val;
                          return { ...d, anchors: next, updatedAt: Date.now() };
                        });
                      }}
                      className="w-28 rounded border border-slate-700 bg-[#0B1120] px-2 py-0.5 text-right text-slate-100"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <label className="text-[10px] text-slate-400">
                      Account ($)
                      <input
                        type="number"
                        min={100}
                        step={100}
                        value={selected.positionConfig?.accountBalance ?? 10000}
                        onChange={(e) => {
                          const val = Math.max(1, Number(e.target.value) || 10000);
                          onUpdateDrawing(selected.id, (d) => ({
                            ...d,
                            positionConfig: {
                              accountBalance: val,
                              riskPercent: d.positionConfig?.riskPercent ?? 1,
                            },
                            updatedAt: Date.now(),
                          }));
                        }}
                        className="mt-0.5 w-full rounded border border-slate-700 bg-[#0B1120] px-1.5 py-0.5 text-slate-100"
                      />
                    </label>
                    <label className="text-[10px] text-slate-400">
                      Risk (%)
                      <input
                        type="number"
                        min={0.1}
                        max={25}
                        step={0.25}
                        value={selected.positionConfig?.riskPercent ?? 1}
                        onChange={(e) => {
                          const val = Math.max(0.05, Number(e.target.value) || 1);
                          onUpdateDrawing(selected.id, (d) => ({
                            ...d,
                            positionConfig: {
                              accountBalance: d.positionConfig?.accountBalance ?? 10000,
                              riskPercent: val,
                            },
                            updatedAt: Date.now(),
                          }));
                        }}
                        className="mt-0.5 w-full rounded border border-slate-700 bg-[#0B1120] px-1.5 py-0.5 text-slate-100"
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* Buy Limit / Sell Limit Order Settings */}
            {(selected.type === 'buy_limit' || selected.type === 'sell_limit') && (
              <div className="space-y-2 border-t border-slate-800 pt-3">
                <p
                  className={`text-[10px] font-semibold uppercase tracking-wider ${
                    selected.type === 'buy_limit' ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {selected.type === 'buy_limit' ? 'Buy Limit Order' : 'Sell Limit Order'}
                </p>
                <div className="space-y-1.5 font-mono text-[11px]">
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Limit Price</span>
                    <input
                      type="number"
                      step={Math.pow(10, -decimals)}
                      value={Number(selected.anchors[0]?.price ?? 0).toFixed(decimals)}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          onUpdateDrawing(selected.id, (d) => ({
                            ...d,
                            anchors: [{ ...d.anchors[0], price: v }],
                            updatedAt: Date.now(),
                          }));
                        }
                      }}
                      className="w-28 rounded border border-slate-700 bg-[#0B1120] px-2 py-0.5 text-right text-slate-100"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-slate-400">Lot Size</span>
                    <input
                      type="number"
                      min={0.01}
                      max={10000}
                      step={0.01}
                      value={selected.positionConfig?.quantity ?? 0.1}
                      onChange={(e) => {
                        const v = Math.max(0.01, Number(e.target.value) || 0.01);
                        onUpdateDrawing(selected.id, (d) => ({
                          ...d,
                          positionConfig: {
                            accountBalance: d.positionConfig?.accountBalance ?? 10000,
                            riskPercent: d.positionConfig?.riskPercent ?? 1,
                            quantity: Number(v.toFixed(2)),
                          },
                          updatedAt: Date.now(),
                        }));
                      }}
                      className="w-28 rounded border border-slate-700 bg-[#0B1120] px-2 py-0.5 text-right text-slate-100"
                    />
                  </label>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {[0.01, 0.05, 0.1, 0.25, 0.5, 1.0].map((presetLot) => (
                      <button
                        key={presetLot}
                        type="button"
                        onClick={() =>
                          onUpdateDrawing(selected.id, (d) => ({
                            ...d,
                            positionConfig: {
                              accountBalance: d.positionConfig?.accountBalance ?? 10000,
                              riskPercent: d.positionConfig?.riskPercent ?? 1,
                              quantity: presetLot,
                            },
                            updatedAt: Date.now(),
                          }))
                        }
                        className={`rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                          (selected.positionConfig?.quantity ?? 0.1) === presetLot
                            ? 'border-sky-500/60 bg-sky-500/20 text-sky-300'
                            : 'border-slate-800 bg-[#0B1120] text-slate-400 hover:text-slate-100'
                        }`}
                      >
                        {presetLot.toFixed(2)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Fibonacci Levels Editor */}
            {isFibonacciTool(selected.type) && selected.fibLevels && (
              <div className="space-y-2 border-t border-slate-800 pt-3">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-400">
                    Fibonacci Levels
                  </p>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={addFibLevel}
                      title="Add Fib level"
                      className="inline-flex items-center gap-0.5 rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
                    >
                      <Plus className="h-2.5 w-2.5" /> Add
                    </button>
                    <button
                      type="button"
                      onClick={resetFibLevels}
                      title="Reset Fib levels"
                      className="inline-flex items-center gap-0.5 rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                  {selected.fibLevels.map((lvl, idx) => (
                    <div key={lvl.id} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={lvl.enabled}
                        aria-label={`Enable Fib level ${lvl.level}`}
                        onChange={(e) => updateFibLevel(idx, { enabled: e.target.checked })}
                        className="rounded border-slate-700 bg-[#0B1120] text-sky-400"
                      />
                      <input
                        type="number"
                        step="0.001"
                        value={lvl.level}
                        aria-label={`Fib level ${idx + 1} value`}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) updateFibLevel(idx, { level: v });
                        }}
                        className="w-20 rounded border border-slate-700 bg-[#0B1120] px-1.5 py-0.5 font-mono text-[11px] text-slate-100"
                      />
                      <input
                        type="color"
                        value={lvl.color}
                        aria-label={`Fib level ${lvl.level} color`}
                        onChange={(e) => updateFibLevel(idx, { color: e.target.value })}
                        className="h-5 w-6 cursor-pointer rounded border border-slate-700 bg-transparent"
                      />
                      <button
                        type="button"
                        onClick={() => removeFibLevel(idx)}
                        aria-label={`Remove Fib level ${lvl.level}`}
                        className="ml-auto rounded p-0.5 text-slate-500 hover:text-rose-400"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Drawing Templates */}
            <div className="space-y-2 border-t border-slate-800 pt-3">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <Bookmark className="h-3 w-3 text-sky-400" />
                <span>Drawing Templates</span>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = newTplName.trim();
                  if (!clean) return;
                  onSaveTemplate(clean);
                  setNewTplName('');
                }}
                className="flex items-center gap-1"
              >
                <input
                  type="text"
                  value={newTplName}
                  onChange={(e) => setNewTplName(e.target.value)}
                  maxLength={60}
                  placeholder="Save current style as..."
                  className="min-w-0 flex-1 rounded border border-slate-700 bg-[#0B1120] px-2 py-1 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newTplName.trim()}
                  className="inline-flex items-center gap-0.5 rounded border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-40"
                >
                  <Plus className="h-3 w-3" />
                  Save
                </button>
              </form>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                {templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="flex items-center gap-1 rounded border border-slate-800 bg-[#0B1120]/70 hover:border-sky-500/40"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onApplyTemplate(tpl);
                        setAppliedTplId(tpl.id);
                        window.setTimeout(() => setAppliedTplId(null), 900);
                      }}
                      className="flex flex-1 items-center gap-2 px-2 py-1 text-left text-[11px] text-slate-200 hover:text-white min-w-0"
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: tpl.style.color }}
                      />
                      <span className="truncate flex-1">{tpl.name}</span>
                      {appliedTplId === tpl.id && (
                        <Check className="h-3 w-3 text-emerald-400 shrink-0" />
                      )}
                    </button>
                    {!tpl.isBuiltIn && (
                      <button
                        type="button"
                        onClick={() => onDeleteTemplate(tpl.id)}
                        aria-label={`Delete template ${tpl.name}`}
                        className="p-1 text-slate-500 hover:text-rose-400 shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Save as Default Style */}
            <div className="border-t border-slate-800 pt-3">
              <button
                type="button"
                onClick={() => {
                  onSaveDefaultStyle(selected.style);
                  setSavedDefaultToast(true);
                  window.setTimeout(() => setSavedDefaultToast(false), 1800);
                }}
                className="w-full rounded border border-slate-700 bg-slate-900 py-1.5 text-[11px] font-medium text-slate-200 hover:border-sky-500/50 hover:text-sky-300 transition-colors"
              >
                {savedDefaultToast ? 'Saved as Default Style' : 'Save as Default Style'}
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});

DrawingPropertiesPanel.displayName = 'DrawingPropertiesPanel';

