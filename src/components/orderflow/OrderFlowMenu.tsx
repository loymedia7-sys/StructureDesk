import React, { useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown, SlidersHorizontal, X } from 'lucide-react';
import type { MarketSymbol } from '../../ict/types';
import type {
  CVDSessionReset,
  FootprintDisplayMode,
  OrderFlowDataQuality,
  OrderFlowDataSourcePreference,
  OrderFlowSettings,
  OrderFlowViews,
  VolumeProfileMode,
} from '../../orderflow/types';
import { DataQualityBadge } from './DataQualityBadge';

interface OrderFlowMenuProps {
  symbol: MarketSymbol;
  settings: OrderFlowSettings;
  activeQuality: OrderFlowDataQuality;
  activeProvider: string;
  onUpdateSettings: (updater: (prev: OrderFlowSettings) => OrderFlowSettings) => void;
}

const VIEW_ITEMS: ReadonlyArray<{
  key: keyof OrderFlowViews;
  label: string;
  sub: string;
}> = [
  { key: 'candlestick', label: 'Candlestick', sub: 'Primary OHLC candles' },
  { key: 'candleBubbles', label: 'Candle Lot Circles', sub: 'Buy/Sell lot order bubbles on each bar' },
  { key: 'limitOrders', label: 'Buy / Sell Limit Walls', sub: 'Live resting L2 limit orders on chart' },
  { key: 'footprint', label: 'Footprint', sub: 'Bid × Ask / Delta per bar' },
  { key: 'volumeProfile', label: 'Volume Profile', sub: 'POC, VAH, VAL & histogram' },
  { key: 'cvd', label: 'CVD', sub: 'Cumulative Volume Delta panel' },
  { key: 'dom', label: 'DOM', sub: 'Live Depth of Market ladder' },
  { key: 'liquidityHeatmap', label: 'Liquidity Heatmap', sub: 'Resting L2 liquidity bands' },
  { key: 'signals', label: 'Order Flow Signals', sub: 'Imbalance, absorption & div' },
  { key: 'confluence', label: 'OF + MSNR Confluence', sub: 'Combined structure & flow panel' },
];

export const OrderFlowMenu: React.FC<OrderFlowMenuProps> = React.memo(
  ({ symbol, settings, activeQuality, activeProvider, onUpdateSettings }) => {
    const rootRef = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState<'views' | 'settings'>('views');

    useEffect(() => {
      if (!open) return;
      const onOutside = (e: PointerEvent) => {
        if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
          setOpen(false);
        }
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setOpen(false);
      };
      document.addEventListener('pointerdown', onOutside);
      window.addEventListener('keydown', onKey);
      return () => {
        document.removeEventListener('pointerdown', onOutside);
        window.removeEventListener('keydown', onKey);
      };
    }, [open]);

    const enabledFlowCount = [
      settings.views.footprint,
      settings.views.candleBubbles,
      settings.views.limitOrders,
      settings.views.volumeProfile,
      settings.views.cvd,
      settings.views.dom,
      settings.views.liquidityHeatmap,
      settings.views.confluence,
    ].filter(Boolean).length;

    const toggleView = (key: keyof OrderFlowViews) => {
      onUpdateSettings((prev) => ({
        ...prev,
        views: {
          ...prev.views,
          [key]: !prev.views[key],
        },
      }));
    };

    return (
      <div ref={rootRef} className="relative">
        <button
          type="button"
          onClick={() => setOpen((p) => !p)}
          aria-expanded={open}
          aria-label="Open Order Flow menu"
          data-testid="orderflow-menu-btn"
          className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
            enabledFlowCount > 0 || open
              ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
              : 'border-slate-700/80 bg-slate-900/90 text-slate-300 hover:border-sky-500/40 hover:text-white'
          }`}
        >
          <Activity className="h-3.5 w-3.5" />
          <span>Order Flow</span>
          {enabledFlowCount > 0 && (
            <span className="rounded bg-sky-500/25 px-1 text-[9.5px] font-bold text-sky-200">
              {enabledFlowCount}
            </span>
          )}
          <ChevronDown className="h-3 w-3 opacity-70" />
        </button>

        {open && (
          <>
            <div
              aria-hidden="true"
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-40 bg-black/50 sm:hidden"
            />
            <div
              role="dialog"
              aria-label="Order Flow views and settings"
              data-testid="orderflow-menu-popover"
              className="fixed inset-x-3 top-14 z-50 flex max-h-[80dvh] flex-col sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-1.5 sm:w-80 sm:max-h-none rounded-md border border-slate-700/90 bg-[#0F172A] shadow-2xl shadow-black/75 overflow-hidden"
            >
              {/* Header Tabs */}
              <div className="flex items-center justify-between border-b border-slate-800 px-2.5 py-1.5 shrink-0">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setTab('views')}
                    className={`rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      tab === 'views'
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Views & Layers
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('settings')}
                    className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                      tab === 'settings'
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    Settings
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close Order Flow menu"
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Active Data Provenance Strip */}
              <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 bg-[#0B1120] px-2.5 py-1.5 shrink-0">
                <span className="truncate text-[10px] text-slate-400">
                  {symbol} · {activeProvider}
                </span>
                <DataQualityBadge quality={activeQuality} provider={activeProvider} compact />
              </div>

              {tab === 'views' ? (
                <div className="flex-1 min-h-0 p-2.5 space-y-2 sm:max-h-[68vh] overflow-y-auto">
                  <div className="space-y-1">
                    {VIEW_ITEMS.map(({ key, label, sub }) => {
                      const active = settings.views[key];
                      return (
                        <label
                          key={key}
                          className={`flex items-center justify-between gap-2 rounded border px-2.5 py-1.5 cursor-pointer transition-colors ${
                            active
                              ? 'border-sky-500/40 bg-sky-500/10'
                              : 'border-slate-800 bg-[#0B1120]/60 hover:border-slate-700'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[11.5px] font-medium text-slate-100">{label}</div>
                            <div className="text-[10px] text-slate-400 truncate">{sub}</div>
                          </div>
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={() => toggleView(key)}
                            className="h-3.5 w-3.5 rounded border-slate-700 bg-[#0B1120] text-sky-400 shrink-0"
                          />
                        </label>
                      );
                    })}
                  </div>

                  {/* Quick Presets */}
                  <div className="border-t border-slate-800 pt-2 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          views: {
                            candlestick: true,
                            footprint: true,
                            candleBubbles: true,
                            limitOrders: true,
                            volumeProfile: true,
                            cvd: true,
                            dom: true,
                            liquidityHeatmap: true,
                            signals: true,
                            confluence: true,
                          },
                        }))
                      }
                      className="flex-1 rounded border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[10.5px] font-medium text-sky-300 hover:bg-sky-500/25"
                    >
                      Enable Pro Suite
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          views: {
                            candlestick: true,
                            footprint: false,
                            candleBubbles: false,
                            limitOrders: false,
                            volumeProfile: false,
                            cvd: false,
                            dom: false,
                            liquidityHeatmap: false,
                            signals: false,
                            confluence: false,
                          },
                        }))
                      }
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10.5px] text-slate-300 hover:bg-slate-800"
                    >
                      Candles Only
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex-1 min-h-0 p-2.5 space-y-3 sm:max-h-[68vh] overflow-y-auto text-[11px]">
                {/* Data Source & Integrity */}
                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                    Data Source & Integrity
                  </p>
                  <label className="block">
                    <span className="text-[10px] text-slate-400">Order Flow Feed (XAUUSD / Global)</span>
                    <select
                      value={settings.dataSource}
                      onChange={(e) =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          dataSource: e.target.value as OrderFlowDataSourcePreference,
                        }))
                      }
                      className="mt-0.5 w-full rounded border border-slate-700 bg-[#0B1120] px-2 py-1 text-[11px] text-slate-100"
                    >
                      <option value="auto">Auto (Binance BTC / OKX XAUT Proxy for Gold)</option>
                      <option value="okx_xaut">OKX XAUT-USDT (Gold Exchange Proxy)</option>
                      <option value="binance_paxg">Binance PAXGUSDT (Gold Exchange Proxy)</option>
                      <option value="strict_otc">Strict OTC Mode (No Gold Proxy)</option>
                    </select>
                  </label>
                  <label className="flex items-start gap-2 rounded border border-slate-800 bg-[#0B1120]/70 p-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.allowOhlcvEstimates}
                      onChange={(e) =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          allowOhlcvEstimates: e.target.checked,
                        }))
                      }
                      className="mt-0.5 rounded border-slate-700 bg-[#0B1120] text-sky-400"
                    />
                    <span className="text-[10px] text-slate-300 leading-snug">
                      Allow clearly labeled <strong>ESTIMATED (OHLCV)</strong> Volume Profile & CVD
                      when trade-level volume is unavailable. (Footprint & DOM never fabricate data.)
                    </span>
                  </label>
                </div>

                {/* Footprint Settings */}
                <div className="space-y-1.5 border-t border-slate-800 pt-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Footprint & Imbalance
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      <span className="text-[10px] text-slate-400">Footprint Style</span>
                      <select
                        value={settings.footprintMode}
                        onChange={(e) =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            footprintMode: e.target.value as FootprintDisplayMode,
                          }))
                        }
                        className="mt-0.5 w-full rounded border border-slate-700 bg-[#0B1120] px-1.5 py-1 text-[11px] text-slate-100"
                      >
                        <option value="bid_ask">Bid × Ask</option>
                        <option value="volume">Volume</option>
                        <option value="delta">Delta</option>
                      </select>
                    </label>
                    <label>
                      <span className="text-[10px] text-slate-400">
                        Imbalance ({settings.imbalancePercent}%)
                      </span>
                      <input
                        type="range"
                        min={150}
                        max={600}
                        step={25}
                        value={settings.imbalancePercent}
                        onChange={(e) =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            imbalancePercent: Number(e.target.value),
                          }))
                        }
                        className="mt-1.5 w-full accent-sky-400"
                      />
                    </label>
                  </div>
                </div>

                {/* Candle Lot Circles & Limit Walls Settings */}
                <div className="space-y-1.5 border-t border-slate-800 pt-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Lot Circles & Resting Limit Walls
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      <span className="text-[10px] text-slate-400">
                        Circle Scale ({settings.bubbleScale.toFixed(1)}x)
                      </span>
                      <input
                        type="range"
                        min={0.5}
                        max={2.0}
                        step={0.1}
                        value={settings.bubbleScale}
                        onChange={(e) =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            bubbleScale: Number(e.target.value),
                          }))
                        }
                        className="mt-1.5 w-full accent-sky-400"
                      />
                    </label>
                    <label>
                      <span className="text-[10px] text-slate-400">
                        Limit Walls ({settings.limitWallLevels}/side)
                      </span>
                      <input
                        type="range"
                        min={2}
                        max={15}
                        step={1}
                        value={settings.limitWallLevels}
                        onChange={(e) =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            limitWallLevels: Number(e.target.value),
                          }))
                        }
                        className="mt-1.5 w-full accent-sky-400"
                      />
                    </label>
                  </div>
                  <label className="block">
                    <span className="text-[10px] text-slate-400">Min Lot Filter (Hide Smaller Circles)</span>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={settings.bubbleMinSize}
                      onChange={(e) =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          bubbleMinSize: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="mt-0.5 w-full rounded border border-slate-700 bg-[#0B1120] px-2 py-1 text-[11px] text-slate-100"
                    />
                  </label>
                </div>

                {/* Volume Profile Settings */}
                <div className="space-y-1.5 border-t border-slate-800 pt-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Volume Profile
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <label>
                      <span className="text-[10px] text-slate-400">Profile Range</span>
                      <select
                        value={settings.volumeProfileMode}
                        onChange={(e) =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            volumeProfileMode: e.target.value as VolumeProfileMode,
                          }))
                        }
                        className="mt-0.5 w-full rounded border border-slate-700 bg-[#0B1120] px-1.5 py-1 text-[11px] text-slate-100"
                      >
                        <option value="visible">Visible Range</option>
                        <option value="session">Session (UTC Day)</option>
                        <option value="fixed">Fixed ({settings.fixedRangeBars} Bars)</option>
                      </select>
                    </label>
                    <label>
                      <span className="text-[10px] text-slate-400">
                        Value Area ({settings.valueAreaPercent}%)
                      </span>
                      <input
                        type="range"
                        min={50}
                        max={90}
                        step={5}
                        value={settings.valueAreaPercent}
                        onChange={(e) =>
                          onUpdateSettings((prev) => ({
                            ...prev,
                            valueAreaPercent: Number(e.target.value),
                          }))
                        }
                        className="mt-1.5 w-full accent-sky-400"
                      />
                    </label>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[10.5px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.showDevelopingPoc}
                      onChange={(e) =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          showDevelopingPoc: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-700 bg-[#0B1120] text-sky-400"
                    />
                    <span>Show Developing POC line</span>
                  </label>
                </div>

                {/* CVD Session Settings */}
                <div className="space-y-1.5 border-t border-slate-800 pt-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    CVD Session Reset
                  </p>
                  <select
                    value={settings.cvdSessionReset}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        cvdSessionReset: e.target.value as CVDSessionReset,
                      }))
                    }
                    className="w-full rounded border border-slate-700 bg-[#0B1120] px-2 py-1 text-[11px] text-slate-100"
                  >
                    <option value="daily_utc">Daily Reset (00:00 UTC)</option>
                    <option value="london">London Session (07:00 UTC)</option>
                    <option value="new_york">New York Session (12:00 UTC)</option>
                    <option value="none">Continuous (No Reset)</option>
                  </select>
                </div>

                {/* Custom Colors */}
                <div className="space-y-1.5 border-t border-slate-800 pt-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Colors (Bid / Ask / Delta / POC)
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                    {(
                      [
                        ['ask', 'Ask / Buy'],
                        ['bid', 'Bid / Sell'],
                        ['positiveDelta', 'Pos Delta'],
                        ['negativeDelta', 'Neg Delta'],
                        ['poc', 'POC Line'],
                        ['valueArea', 'Value Area'],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="flex items-center justify-between gap-1.5">
                        <span className="text-slate-300">{label}</span>
                        <input
                          type="color"
                          value={settings.colors[key]}
                          onChange={(e) =>
                            onUpdateSettings((prev) => ({
                              ...prev,
                              colors: { ...prev.colors, [key]: e.target.value },
                            }))
                          }
                          className="h-5 w-8 cursor-pointer rounded border border-slate-700 bg-transparent"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
          </>
        )}
      </div>
    );
  }
);

OrderFlowMenu.displayName = 'OrderFlowMenu';
