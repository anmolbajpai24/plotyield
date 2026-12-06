/**
 * Procedural facade textures. Each canvas is one structural bay (BAY_M wide) by one storey; the
 * extruded walls carry UVs in metres, so a texture repeat of 1/bay by 1/storey puts one window
 * per bay per floor. Canvas bottom is floor level.
 */
import * as THREE from 'three';

export const BAY_M = 4;
export type FacadeKind = 'residential' | 'podium' | 'retail' | 'context';
const PX = 256;

interface FacadeSet { map: THREE.Texture; rough: THREE.Texture; glow: THREE.Texture }
const cache = new Map<FacadeKind, FacadeSet>();

/** Fraction of the canvas height (from the bottom) where caps read their colour: the slab band. */
export const CAP_T = 0.05;

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = PX;
  return [c, c.getContext('2d')!];
}

/** y measured from the floor (0) to the ceiling (1), in canvas pixels. */
const Y = (f: number) => PX * (1 - f);

function draw(kind: FacadeKind, layer: 'map' | 'rough' | 'glow'): HTMLCanvasElement {
  const [c, g] = canvas();
  const wall = { map: kind === 'context' ? '#e7e3dc' : '#f7f1e6', rough: '#d0d0d0', glow: '#000000' }[layer];
  const glass = { map: kind === 'context' ? '#9aa6ae' : '#6f8796', rough: '#262626', glow: '#ffc98a' }[layer];
  g.fillStyle = wall;
  g.fillRect(0, 0, PX, PX);
  const rect = (x0: number, f0: number, x1: number, f1: number, col: string) => {
    g.fillStyle = col;
    g.fillRect(PX * x0, Y(f1), PX * (x1 - x0), Y(f0) - Y(f1));
  };
  if (kind === 'residential' || kind === 'context') {
    const [lo, hi] = kind === 'context' ? [0.3, 0.8] : [0.16, 0.9];
    if (layer === 'map' && kind === 'residential') {
      const grad = g.createLinearGradient(0, Y(hi), 0, Y(lo));
      grad.addColorStop(0, '#8fa6b4');
      grad.addColorStop(1, '#5d7483');
      g.fillStyle = grad;
      g.fillRect(PX * 0.07, Y(hi), PX * 0.86, Y(lo) - Y(hi));
    } else rect(0.07, lo, 0.93, hi, glass);
    if (layer !== 'glow') {
      rect(0.495, lo, 0.505, hi, wall);
      if (kind === 'residential') {
        // Balcony: a glass balustrade band with a light top rail.
        if (layer === 'map') { g.fillStyle = 'rgba(225, 236, 240, 0.45)'; g.fillRect(PX * 0.07, Y(0.46), PX * 0.86, Y(lo) - Y(0.46)); }
        rect(0.05, 0.455, 0.95, 0.475, layer === 'map' ? '#fbf8f2' : wall);
        rect(0, 0, 1, 0.1, layer === 'map' ? '#efe6d6' : wall);
      }
    }
  } else if (kind === 'podium') {
    rect(0, 0.08, 1, 0.92, layer === 'glow' ? '#000' : layer === 'map' ? '#cdb48d' : '#bdbdbd');
    for (let f = 0.14; f < 0.9; f += 0.085) rect(0, f, 1, f + 0.035, layer === 'map' ? '#efe0c6' : wall);
  } else {
    rect(0.04, 0.06, 0.96, 0.94, glass);
    if (layer !== 'glow') for (const x of [0.33, 0.66]) rect(x - 0.008, 0.06, x + 0.008, 0.94, layer === 'map' ? '#3d4a52' : wall);
    if (layer !== 'glow') rect(0.04, 0.72, 0.96, 0.735, layer === 'map' ? '#3d4a52' : wall);
  }
  // Slab band at the bottom of every storey; the caps of each extrusion sample it too.
  if (layer !== 'glow') rect(0, 0, 1, 0.09, layer === 'map' ? (kind === 'context' ? '#dcd7cf' : '#f2eadc') : wall);
  return c;
}

function tex(c: HTMLCanvasElement, srgb: boolean): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function facadeSet(kind: FacadeKind): FacadeSet {
  let s = cache.get(kind);
  if (!s) {
    s = { map: tex(draw(kind, 'map'), true), rough: tex(draw(kind, 'rough'), false), glow: tex(draw(kind, 'glow'), true) };
    cache.set(kind, s);
  }
  return s;
}

/** Wall UVs are (metres along the wall, 1 - metres up). Map that to one bay by one storey. */
function fit(t: THREE.Texture, storey: number): THREE.Texture {
  const c = t.clone();
  c.repeat.set(1 / BAY_M, -1 / storey);
  c.offset.set(0, 1 / storey);
  c.needsUpdate = true;
  return c;
}

export function facadeMaterial(kind: FacadeKind, storey: number, opts: { tint?: number } = {}): THREE.MeshStandardMaterial {
  const s = facadeSet(kind);
  const maps = { map: fit(s.map, storey), roughnessMap: fit(s.rough, storey), emissiveMap: fit(s.glow, storey) };
  const material = new THREE.MeshStandardMaterial({
    color: opts.tint ?? 0xffffff,
    ...maps,
    roughness: 1,
    metalness: 0,
    emissive: 0xffffff,
    emissiveIntensity: 0,
  });
  // These per-material clones are owned; the shared source textures in cache are not.
  material.addEventListener('dispose', () => Object.values(maps).forEach((t) => t.dispose()));
  return material;
}

export function facadeKindOf(use: string): FacadeKind | null {
  if (use === 'residential') return 'residential';
  if (use === 'parking') return 'podium';
  if (use === 'retail' || use === 'amenity' || use === 'lobby') return 'retail';
  return null;
}
