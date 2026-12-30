import React from 'react';
import { RotateCcw } from 'lucide-react';
import { ALL_TIMEFRAMES, type Timeframe } from '../../ict/types';
import {
  DEFAULT_MSNR_SETTINGS,
  type MSNRChartOverlayConfig,
  type MSNRLevelColors,
  type MSNRSettings,
} from '../../msnr/types';

interface MSNRSettingsPanelProps {
  settings: MSNRSettings;
  onChange: (next: MSNRSettings) => void;
}

const COLOR_FIELDS: ReadonlyArray<{ key: keyof MSNRLevelColors; label: string }> = [
  { key: 'aLevelFresh', label: 'A-Level (Fresh)' },
  { key: 'aLevelUnfresh', label: 'A-Level (Unfresh)' },
  { key: 'vLevelFresh', label: 'V-Level (Fresh)' },
  { key: 'vLevelUnfresh', label: 'V-Level (Unfresh)' },
  { key: 'gapBull', label: 'Bullish Gap' },
  { key: 'gapBear', label: 'Bearish Gap' },
  { key: 'rbs', label: 'RBS Flip' },
  { key: 'sbr', label: 'SBR Flip' },
  { key: 'entry', label: 'Entry Line' },
  { key: 'stopLoss', label: 'Stop Loss Line' },
  { key: 'takeProfit', label: 'Take Profit Lines' },
];

const OVERLAY_FIELDS: ReadonlyArray<{ key: keyof MSNRChartOverlayConfig; label: string }> = [
  { key: 'aLevels', label: 'Show A-Levels' },
  { key: 'vLevels', label: 'Show V-Levels' },
  { key: 'gapLevels', label: 'Show Gap Levels' },
  { key: 'rbsSbr', label: 'Show RBS / SBR Flips' },
  { key: 'unfreshLevels', label: 'Show Unfresh Levels' },
  { key: 'storylineBanner', label: 'Show Storyline Banner' },
  { key: 'signalLevels', label: 'Show Entry / SL / TP1-3' },
  { key: 'signalMarkers', label: 'Show BUY / SELL Markers' },
];

export const MSNRSettingsPanel: React.FC<MSNRSettingsPanelProps> = ({
  settings,
  onChange,
}) => {
  const update = <K extends keyof MSNRSettings>(key: K, value: MSNRSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            MSNR Strategy Parameters &amp; Visual Preferences
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Independent MSNR configuration synced automatically to your profile.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_MSNR_SETTINGS })}
          className="inline-flex items-center gap-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-300"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset MSNR Defaults
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Core Timeframes & Signal Thresholds */}
        <section className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Timeframes &amp; Signal Thresholds
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">Storyline TF</span>
              <select
                value={settings.storylineTimeframe}
                onChange={(e) => update('storylineTimeframe', e.target.value as Timeframe)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100"
              >
                {ALL_TIMEFRAMES.map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">Analysis TF</span>
              <select
                value={settings.analysisTimeframe}
                onChange={(e) => update('analysisTimeframe', e.target.value as Timeframe)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100"
              >
                {ALL_TIMEFRAMES.map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">Entry Confirm TF</span>
              <select
                value={settings.entryConfirmationTimeframe}
                onChange={(e) => update('entryConfirmationTimeframe', e.target.value as Timeframe)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100"
              >
                {ALL_TIMEFRAMES.map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">Min Quality Score</span>
              <input
                type="number"
                min={30}
                max={95}
                value={settings.minSetupScore}
                onChange={(e) => update('minSetupScore', Number(e.target.value) || 70)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">Min Risk-to-Reward</span>
              <input
                type="number"
                min={1}
                max={5}
                step={0.1}
                value={settings.minRR}
                onChange={(e) => update('minRR', Number(e.target.value) || 1.5)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">ATR Safety Buffer</span>
              <input
                type="number"
                min={0.05}
                max={2}
                step={0.05}
                value={settings.atrSafetyBuffer}
                onChange={(e) => update('atrSafetyBuffer', Number(e.target.value) || 0.35)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">Gap Strength (× Avg)</span>
              <input
                type="number"
                min={0.8}
                max={3.5}
                step={0.05}
                value={settings.gapStrengthThreshold}
                onChange={(e) => update('gapStrengthThreshold', Number(e.target.value) || 1.35)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">Max Retests Allowed</span>
              <input
                type="number"
                min={0}
                max={5}
                step={1}
                value={settings.maxRetestsAllowed}
                onChange={(e) =>
                  update('maxRetestsAllowed', Math.max(0, Math.min(5, Number(e.target.value))))
                }
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-500 dark:text-slate-400">ATR Period</span>
              <input
                type="number"
                min={5}
                max={50}
                step={1}
                value={settings.atrPeriod}
                onChange={(e) => update('atrPeriod', Number(e.target.value) || 14)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-4 pt-1 text-xs">
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={settings.requireFreshLevel}
                onChange={(e) => update('requireFreshLevel', e.target.checked)}
                className="rounded border-slate-400 dark:border-slate-700 text-sky-500"
              />
              <span>Require Fresh Level Only</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={settings.signalNotifications}
                onChange={(e) => update('signalNotifications', e.target.checked)}
                className="rounded border-slate-400 dark:border-slate-700 text-sky-500"
              />
              <span>Enable Signal Notifications</span>
            </label>
          </div>
        </section>

        {/* Configurable Multi-Timeframe Storyline Relationships */}
        <section className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Multi-Timeframe Storyline Relationships
          </div>
          <div className="space-y-2">
            {settings.timeframePairs.map((pair, idx) => (
              <div
                key={pair.id}
                className="flex items-center justify-between gap-2 text-xs border-b border-slate-100 dark:border-slate-800/70 pb-2 last:border-b-0 last:pb-0"
              >
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pair.enabled}
                    onChange={(e) => {
                      const next = settings.timeframePairs.map((p, i) =>
                        i === idx ? { ...p, enabled: e.target.checked } : p
                      );
                      update('timeframePairs', next);
                    }}
                    className="rounded border-slate-400 dark:border-slate-700 text-sky-500"
                  />
                  <span className="font-mono text-slate-700 dark:text-slate-300">Pair #{idx + 1}</span>
                </label>

                <div className="flex items-center gap-2 font-mono">
                  <select
                    aria-label={`Higher timeframe for pair ${idx + 1}`}
                    value={pair.htf}
                    onChange={(e) => {
                      const htf = e.target.value as Timeframe;
                      const next = settings.timeframePairs.map((p, i) =>
                        i === idx ? { ...p, htf, id: `${htf}-${p.ltf}` } : p
                      );
                      update('timeframePairs', next);
                    }}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-slate-900 dark:text-slate-100"
                  >
                    {ALL_TIMEFRAMES.map((tf) => (
                      <option key={tf} value={tf}>
                        {tf}
                      </option>
                    ))}
                  </select>
                  <span className="text-slate-400">→</span>
                  <select
                    aria-label={`Lower confirmation timeframe for pair ${idx + 1}`}
                    value={pair.ltf}
                    onChange={(e) => {
                      const ltf = e.target.value as Timeframe;
                      const next = settings.timeframePairs.map((p, i) =>
                        i === idx ? { ...p, ltf, id: `${p.htf}-${ltf}` } : p
                      );
                      update('timeframePairs', next);
                    }}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-slate-900 dark:text-slate-100"
                  >
                    {ALL_TIMEFRAMES.map((tf) => (
                      <option key={tf} value={tf}>
                        {tf}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Enabled / Disabled Level Types */}
        <section className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Chart Overlay Visibility
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            {OVERLAY_FIELDS.map(({ key, label }) => (
              <label
                key={key}
                className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-200"
              >
                <input
                  type="checkbox"
                  checked={settings.overlayVisibility[key]}
                  onChange={(e) =>
                    update('overlayVisibility', {
                      ...settings.overlayVisibility,
                      [key]: e.target.checked,
                    })
                  }
                  className="rounded border-slate-400 dark:border-slate-700 text-sky-500"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </section>

        {/* Configurable Level Colors */}
        <section className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            MSNR Level &amp; Signal Colors
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 text-xs">
            {COLOR_FIELDS.map(({ key, label }) => (
              <label
                key={key}
                className="flex items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-800 px-2 py-1.5 text-slate-700 dark:text-slate-200"
              >
                <span className="truncate">{label}</span>
                <input
                  type="color"
                  value={settings.colors[key]}
                  onChange={(e) =>
                    update('colors', {
                      ...settings.colors,
                      [key]: e.target.value,
                    })
                  }
                  className="h-5 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                />
              </label>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
