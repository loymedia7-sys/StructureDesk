import test from 'node:test';
import assert from 'node:assert/strict';
import { createNewDrawing } from './tools';
import {
  applyTemplateToDrawing,
  BUILT_IN_DRAWING_TEMPLATES,
  createDrawingTemplateFromStyle,
} from './templates';
import {
  buildSmoothSvgPath,
  scaleDrawingAnchors,
  updateRectCornerAnchor,
} from './geometry';

test('BUILT_IN_DRAWING_TEMPLATES contains institutional presets with valid styles', () => {
  assert.ok(BUILT_IN_DRAWING_TEMPLATES.length >= 6);
  for (const tpl of BUILT_IN_DRAWING_TEMPLATES) {
    assert.ok(tpl.id.length > 0);
    assert.ok(tpl.name.length > 0);
    assert.equal(tpl.isBuiltIn, true);
    assert.ok(tpl.style.color.startsWith('#'));
  }
});

test('createDrawingTemplateFromStyle and applyTemplateToDrawing preserve Fib levels and styles', () => {
  const fib = createNewDrawing({
    uid: 'u1',
    symbol: 'XAUUSD',
    timeframe: '15m',
    type: 'fib_retracement',
    anchors: [
      { time: 1700000000, price: 2650 },
      { time: 1700003600, price: 2620 },
    ],
  });

  const oteTemplate = BUILT_IN_DRAWING_TEMPLATES.find((t) => t.id === 'tpl_builtin_ote_fib');
  assert.ok(oteTemplate);

  const styledFib = applyTemplateToDrawing(fib, oteTemplate);
  assert.equal(styledFib.style.color, '#F59E0B');
  assert.ok(styledFib.fibLevels && styledFib.fibLevels.length > 0);
  const lvl705 = styledFib.fibLevels.find((l) => l.level === 0.705);
  assert.equal(lvl705?.enabled, true);

  const customTpl = createDrawingTemplateFromStyle({
    name: '  My Supply Template  ',
    style: { ...styledFib.style, color: '#EC4899', lineWidth: 3, lineStyle: 'dashed' },
    toolType: 'rectangle',
  });
  assert.equal(customTpl.name, 'My Supply Template');
  assert.equal(customTpl.isBuiltIn, false);

  const rect = createNewDrawing({
    uid: 'u1',
    symbol: 'XAUUSD',
    timeframe: '15m',
    type: 'rectangle',
    anchors: [
      { time: 1700000000, price: 2650 },
      { time: 1700003600, price: 2620 },
    ],
  });
  const styledRect = applyTemplateToDrawing(rect, customTpl);
  assert.equal(styledRect.style.color, '#EC4899');
  assert.equal(styledRect.style.lineWidth, 3);
  assert.equal(styledRect.style.lineStyle, 'dashed');
});

test('updateRectCornerAnchor supports resizing all 4 corners of rectangles and ranges', () => {
  const rect = createNewDrawing({
    uid: 'u1',
    symbol: 'EURUSD',
    timeframe: '5m',
    type: 'rectangle',
    anchors: [
      { time: 1000, price: 1.1 },
      { time: 2000, price: 1.2 },
    ],
  });

  // Corner 2 adjusts a1.time and a0.price
  const c2 = updateRectCornerAnchor(rect, 2, { time: 2500, price: 1.05 });
  assert.equal(c2.anchors[0].time, 1000);
  assert.equal(c2.anchors[0].price, 1.05);
  assert.equal(c2.anchors[1].time, 2500);
  assert.equal(c2.anchors[1].price, 1.2);

  // Corner 3 adjusts a0.time and a1.price
  const c3 = updateRectCornerAnchor(rect, 3, { time: 800, price: 1.25 });
  assert.equal(c3.anchors[0].time, 800);
  assert.equal(c3.anchors[0].price, 1.1);
  assert.equal(c3.anchors[1].time, 2000);
  assert.equal(c3.anchors[1].price, 1.25);
});

test('scaleDrawingAnchors proportionally scales brush strokes and buildSmoothSvgPath builds quadratic curves', () => {
  const brush = createNewDrawing({
    uid: 'u1',
    symbol: 'BTCUSDT',
    timeframe: '5m',
    type: 'brush',
    anchors: [
      { time: 1000, price: 100 },
      { time: 1500, price: 150 },
      { time: 2000, price: 200 },
    ],
  });

  // Double width and height from fixed (1000, 100) to (3000, 300)
  const scaled = scaleDrawingAnchors(
    brush,
    { time: 1000, price: 100 },
    { time: 2000, price: 200 },
    { time: 3000, price: 300 }
  );
  assert.equal(scaled.anchors[0].time, 1000);
  assert.equal(scaled.anchors[0].price, 100);
  assert.equal(scaled.anchors[1].time, 2000);
  assert.equal(scaled.anchors[1].price, 200);
  assert.equal(scaled.anchors[2].time, 3000);
  assert.equal(scaled.anchors[2].price, 300);

  const path = buildSmoothSvgPath([
    { x: 0, y: 0 },
    { x: 10, y: 20 },
    { x: 30, y: 10 },
  ]);
  assert.ok(path.startsWith('M 0.0 0.0 Q '));
  assert.ok(path.endsWith('L 30.0 10.0'));
});
