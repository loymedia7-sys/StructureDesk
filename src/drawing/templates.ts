import type { ChartDrawing, DrawingStyle, DrawingTemplate, DrawingType } from './types';
import { DEFAULT_DRAWING_STYLE, DEFAULT_FIB_RETRACEMENT_LEVELS, isFibonacciTool, isPositionTool } from './tools';

const TEMPLATES_STORAGE_PREFIX = 'structuredesk_drawing_templates_v1';

export const BUILT_IN_DRAWING_TEMPLATES: readonly DrawingTemplate[] = [
  {
    id: 'tpl_builtin_demand_zone',
    name: 'Bullish Demand Zone',
    category: 'shapes',
    toolType: 'all',
    style: {
      ...DEFAULT_DRAWING_STYLE,
      color: '#10B981',
      lineWidth: 1.5,
      lineStyle: 'solid',
      fillColor: '#10B981',
      fillOpacity: 0.16,
      extendRight: true,
    },
    isBuiltIn: true,
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: 'tpl_builtin_supply_zone',
    name: 'Bearish Supply Zone',
    category: 'shapes',
    toolType: 'all',
    style: {
      ...DEFAULT_DRAWING_STYLE,
      color: '#EF4444',
      lineWidth: 1.5,
      lineStyle: 'solid',
      fillColor: '#EF4444',
      fillOpacity: 0.16,
      extendRight: true,
    },
    isBuiltIn: true,
    createdAt: 2,
    updatedAt: 2,
  },
  {
    id: 'tpl_builtin_key_trend',
    name: 'Key Structure Trendline',
    category: 'trend',
    toolType: 'all',
    style: {
      ...DEFAULT_DRAWING_STYLE,
      color: '#38BDF8',
      lineWidth: 2,
      lineStyle: 'solid',
      fillColor: '#38BDF8',
      fillOpacity: 0.12,
      extendRight: false,
    },
    isBuiltIn: true,
    createdAt: 3,
    updatedAt: 3,
  },
  {
    id: 'tpl_builtin_liquidity',
    name: 'Liquidity Sweep Level',
    category: 'trend',
    toolType: 'all',
    style: {
      ...DEFAULT_DRAWING_STYLE,
      color: '#F59E0B',
      lineWidth: 1.5,
      lineStyle: 'dashed',
      fillColor: '#F59E0B',
      fillOpacity: 0.12,
      extendRight: true,
      showPrice: true,
      showLabels: true,
    },
    isBuiltIn: true,
    createdAt: 4,
    updatedAt: 4,
  },
  {
    id: 'tpl_builtin_ote_fib',
    name: 'ICT OTE Fib (62-79%)',
    category: 'fibonacci',
    toolType: 'fib_retracement',
    style: {
      ...DEFAULT_DRAWING_STYLE,
      color: '#F59E0B',
      lineWidth: 1.25,
      lineStyle: 'solid',
      fillColor: '#F59E0B',
      fillOpacity: 0.1,
      showLabels: true,
      showPercentages: true,
      showPrice: true,
    },
    fibLevels: DEFAULT_FIB_RETRACEMENT_LEVELS.map((l) => ({
      ...l,
      enabled: [0, 0.5, 0.618, 0.705, 0.786, 1.0].includes(l.level),
      color:
        l.level === 0.705
          ? '#F59E0B'
          : l.level === 0.618 || l.level === 0.786
          ? '#38BDF8'
          : l.color,
    })),
    isBuiltIn: true,
    createdAt: 5,
    updatedAt: 5,
  },
  {
    id: 'tpl_builtin_annotation',
    name: 'High-Contrast Note',
    category: 'annotations',
    toolType: 'all',
    style: {
      ...DEFAULT_DRAWING_STYLE,
      color: '#F8FAFC',
      lineWidth: 1.5,
      lineStyle: 'solid',
      fillColor: '#0F172A',
      fillOpacity: 0.92,
      fontSize: 12,
      fontStyle: 'bold',
    },
    isBuiltIn: true,
    createdAt: 6,
    updatedAt: 6,
  },
];

export function getTemplatesStorageKey(uid: string | null): string {
  return `${TEMPLATES_STORAGE_PREFIX}:${uid || 'local'}`;
}

export function loadCustomDrawingTemplates(uid: string | null): DrawingTemplate[] {
  try {
    const raw = localStorage.getItem(getTemplatesStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DrawingTemplate =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        Boolean(item.style) &&
        !item.isBuiltIn
    );
  } catch {
    return [];
  }
}

export function saveCustomDrawingTemplates(
  uid: string | null,
  templates: DrawingTemplate[]
): void {
  try {
    const customOnly = templates.filter((t) => !t.isBuiltIn).slice(0, 40);
    localStorage.setItem(getTemplatesStorageKey(uid), JSON.stringify(customOnly));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAllDrawingTemplates(uid: string | null): DrawingTemplate[] {
  const custom = loadCustomDrawingTemplates(uid);
  return [...custom, ...BUILT_IN_DRAWING_TEMPLATES];
}

export function createDrawingTemplateFromStyle(params: {
  name: string;
  style: DrawingStyle;
  toolType?: DrawingType | 'all';
  fibLevels?: ChartDrawing['fibLevels'];
  positionConfig?: ChartDrawing['positionConfig'];
}): DrawingTemplate {
  const now = Date.now();
  const cleanName = params.name.trim().slice(0, 60) || 'Custom Template';
  return {
    id: `tpl_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    toolType: params.toolType ?? 'all',
    style: { ...DEFAULT_DRAWING_STYLE, ...params.style },
    fibLevels: params.fibLevels?.map((l) => ({ ...l })),
    positionConfig: params.positionConfig ? { ...params.positionConfig } : undefined,
    isBuiltIn: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function applyTemplateToDrawing(
  drawing: ChartDrawing,
  template: DrawingTemplate
): ChartDrawing {
  const next: ChartDrawing = {
    ...drawing,
    style: { ...drawing.style, ...template.style },
    updatedAt: Date.now(),
  };

  if (isFibonacciTool(drawing.type) && template.fibLevels && template.fibLevels.length > 0) {
    next.fibLevels = template.fibLevels.map((l) => ({ ...l }));
  }

  if (isPositionTool(drawing.type) && template.positionConfig) {
    next.positionConfig = { ...template.positionConfig };
  }

  return next;
}
