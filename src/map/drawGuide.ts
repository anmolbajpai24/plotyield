// Plain-language guidance while a plot is being drawn: a one-time tip, a hint that follows the
// number of corners placed, and the remembered "seen the tip" flag. Pure helpers, so they are
// testable without a map; MapView wires them to terra-draw.

/** localStorage key: set once the user has dismissed the first-time drawing tip. */
export const DRAW_TIP_KEY = 'gm.drawTipSeen.v1';

export const DRAW_TIP_TEXT = 'Click to place each corner. Double-click or click the first corner to finish.';

/** A plot needs at least this many corners before it can be closed. */
export const CLOSE_MIN_CORNERS = 3;

export type DrawStep = 'first' | 'more' | 'close';

export function drawStep(placed: number): DrawStep {
  if (placed <= 0) return 'first';
  return placed < CLOSE_MIN_CORNERS ? 'more' : 'close';
}

const HINTS: Record<DrawStep, string> = {
  first: 'Click to place the first corner',
  more: 'Keep adding corners',
  close: 'Double-click or click the first corner to close',
};

export function drawHint(placed: number): string {
  return HINTS[drawStep(placed)];
}

/** Keyboard reminder shown beside the buttons. Enter only closes once a plot can be closed. */
export function drawKeys(placed: number): string {
  return placed >= CLOSE_MIN_CORNERS ? 'Enter to close · Esc to cancel' : 'Esc to cancel';
}

interface DrawFeatureLike {
  geometry: { type: string };
  properties?: Record<string, unknown> | null;
}

/**
 * Corners the user has actually placed in the polygon being drawn. terra-draw marks that feature
 * `currentlyDrawing` and counts committed coordinates separately from the provisional one that
 * follows the mouse, so the count never includes the corner under the cursor.
 */
export function placedCorners(features: readonly DrawFeatureLike[]): number {
  for (const f of features) {
    const p = f.properties;
    if (f.geometry.type === 'Polygon' && p && p.currentlyDrawing === true) {
      const n = p.committedCoordinateCount;
      return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }
  }
  return 0;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/** localStorage when the browser allows it; null in private modes or locked-down embeds. */
export function browserStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Unknown (no storage, or storage throws) counts as not seen: the tip simply shows again. */
export function hasSeenDrawTip(storage: StorageLike | null = browserStorage()): boolean {
  try {
    return storage?.getItem(DRAW_TIP_KEY) === '1';
  } catch {
    return false;
  }
}

export function markDrawTipSeen(storage: StorageLike | null = browserStorage()): void {
  try {
    storage?.setItem(DRAW_TIP_KEY, '1');
  } catch {
    // Storage full or blocked: nothing to remember, the tip shows again next time.
  }
}
