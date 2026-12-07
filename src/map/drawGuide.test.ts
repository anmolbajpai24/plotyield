import { describe, expect, it } from 'vitest';
import {
  CLOSE_MIN_CORNERS,
  DRAW_TIP_KEY,
  drawHint,
  drawKeys,
  drawStep,
  hasSeenDrawTip,
  markDrawTipSeen,
  placedCorners,
} from './drawGuide';

const drawing = (committed: unknown) => ({
  geometry: { type: 'Polygon' },
  properties: { mode: 'polygon', currentlyDrawing: true, committedCoordinateCount: committed, provisionalCoordinateCount: 9 },
});
const finished = { geometry: { type: 'Polygon' }, properties: { mode: 'polygon' } };
const point = { geometry: { type: 'Point' }, properties: { closingPoint: true } };

describe('drawing hint follows the corners placed', () => {
  it.each([
    [0, 'first', 'Click to place the first corner'],
    [1, 'more', 'Keep adding corners'],
    [2, 'more', 'Keep adding corners'],
    [3, 'close', 'Double-click or click the first corner to close'],
    [12, 'close', 'Double-click or click the first corner to close'],
  ] as const)('%i corners → %s', (n, step, text) => {
    expect(drawStep(n)).toBe(step);
    expect(drawHint(n)).toBe(text);
  });

  it('a plot can be closed from three corners, and only then does Enter close it', () => {
    expect(CLOSE_MIN_CORNERS).toBe(3);
    expect(drawKeys(2)).toBe('Esc to cancel');
    expect(drawKeys(3)).toBe('Enter to close · Esc to cancel');
  });
});

describe('placedCorners reads terra-draw’s committed count', () => {
  it('counts only the polygon being drawn, never the provisional corner under the mouse', () => {
    expect(placedCorners([finished, point, drawing(4)])).toBe(4);
  });
  it('is 0 when nothing is being drawn or the count is missing or invalid', () => {
    expect(placedCorners([])).toBe(0);
    expect(placedCorners([finished, point])).toBe(0);
    expect(placedCorners([drawing(undefined)])).toBe(0);
    expect(placedCorners([drawing(Number.NaN)])).toBe(0);
    expect(placedCorners([drawing(-1)])).toBe(0);
  });
});

describe('the first-time tip is remembered', () => {
  const memory = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };
  it('is not seen until marked, then stays seen', () => {
    const s = memory();
    expect(hasSeenDrawTip(s)).toBe(false);
    markDrawTipSeen(s);
    expect(s.m.get(DRAW_TIP_KEY)).toBe('1');
    expect(hasSeenDrawTip(s)).toBe(true);
  });
  it('treats missing or failing storage as not seen, without throwing', () => {
    const broken = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    };
    expect(hasSeenDrawTip(null)).toBe(false);
    expect(() => markDrawTipSeen(null)).not.toThrow();
    expect(hasSeenDrawTip(broken)).toBe(false);
    expect(() => markDrawTipSeen(broken)).not.toThrow();
  });
});
