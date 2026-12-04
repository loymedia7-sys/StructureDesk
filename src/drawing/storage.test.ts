import test from 'node:test';
import assert from 'node:assert/strict';
import { createNewDrawing } from './tools';
import {
  mergeDrawingsById,
  sanitizeDrawingForStorage,
  simplifyAnchors,
} from './sanitize';

test('simplifyAnchors downsamples long brush strokes to at most 200 anchors while keeping endpoints', () => {
  const raw = Array.from({ length: 450 }, (_, idx) => ({
    time: 1700000000 + idx * 60,
    price: 2630 + idx * 0.1,
  }));
  const simplified = simplifyAnchors(raw);
  assert.equal(simplified.length, 200);
  assert.equal(simplified[0].time, raw[0].time);
  assert.equal(simplified[simplified.length - 1].time, raw[raw.length - 1].time);
});

test('sanitizeDrawingForStorage strips undefined keys and enforces schema bounds', () => {
  const drawing = createNewDrawing({
    uid: 'user_123',
    symbol: 'XAUUSD',
    timeframe: '15m',
    type: 'trend_line',
    anchors: [
      { time: 1700000000, price: 2630 },
      { time: 1700000900, price: 2645 },
    ],
  });
  drawing.name = 'A'.repeat(120);
  drawing.text = 'T'.repeat(700);

  const payload = sanitizeDrawingForStorage(drawing, 'user_123');
  assert.equal(payload.uid, 'user_123');
  assert.equal((payload.name as string).length, 80);
  assert.equal((payload.text as string).length, 500);
  assert.equal('fibLevels' in payload, false);
  assert.equal('positionConfig' in payload, false);
});

test('mergeDrawingsById deduplicates by id and keeps the newest updatedAt copy', () => {
  const d1Old = createNewDrawing({
    uid: 'u1',
    symbol: 'XAUUSD',
    timeframe: '5m',
    type: 'horizontal_line',
    anchors: [{ time: 1700000000, price: 2630 }],
  });
  d1Old.id = 'drw_1';
  d1Old.updatedAt = 1000;

  const d1New = { ...d1Old, name: 'Updated Support', updatedAt: 2000 };
  const merged = mergeDrawingsById([d1New], [d1Old]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].name, 'Updated Support');
});
