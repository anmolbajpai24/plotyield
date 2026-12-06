/**
 * Aerial photo ground for the 3D viewer: Esri World Imagery tiles around the site, stitched into
 * one texture and draped on a grid whose vertices are the tile corners projected into the
 * contract frame (so the photo lines up with the plot and the BMA buildings).
 */
import * as THREE from 'three';
import type { LocalFrame } from '../contracts/engine';
import { fromUtm, toUtm } from '../engine/geom';
import type { XY } from './sceneModel';

export const IMAGERY_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';
export const IMAGERY_CREDIT = 'Imagery © Esri, Maxar, Earthstar Geographics';
const TILE_PX = 256;

/** Fractional slippy-map tile coordinates of a lng/lat at zoom z. */
export function lngLatToTile([lng, lat]: [number, number], z: number): XY {
  const n = 2 ** z;
  const r = (lat * Math.PI) / 180;
  return [((lng + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n];
}

export function tileToLngLat(x: number, y: number, z: number): [number, number] {
  const n = 2 ** z;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [(x / n) * 360 - 180, lat];
}

export interface TileRange { z: number; x0: number; y0: number; n: number }

/** Square block of tiles at zoom z covering `radius` metres around the local point `centre`. */
export function tileRange(frame: LocalFrame, centre: XY, radius: number, z: number): TileRange {
  const ll = fromUtm([frame.originUtm[0] + centre[0], frame.originUtm[1] + centre[1]]) as [number, number];
  const [tx, ty] = lngLatToTile(ll, z);
  const tileM = (40075016.7 * Math.cos((ll[1] * Math.PI) / 180)) / 2 ** z;
  const half = Math.ceil(radius / tileM);
  return { z, x0: Math.floor(tx) - half, y0: Math.floor(ty) - half, n: half * 2 + 1 };
}

/** Grid over the tile block, vertices at tile corners in the contract frame (three.js axes). */
export function groundGeometry(frame: LocalFrame, r: TileRange, height: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= r.n; j++) {
    for (let i = 0; i <= r.n; i++) {
      const [x, y] = toUtm(tileToLngLat(r.x0 + i, r.y0 + j, r.z));
      pos.push(x - frame.originUtm[0], height, -(y - frame.originUtm[1]));
      uv.push(i / r.n, 1 - j / r.n);
    }
  }
  const w = r.n + 1;
  for (let j = 0; j < r.n; j++) {
    for (let i = 0; i < r.n; i++) {
      const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function loadImage(url: string, signal: AbortSignal): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const done = (ok: boolean) => resolve(ok ? img : null);
    img.onload = () => done(true);
    img.onerror = () => done(false);
    signal.addEventListener('abort', () => { img.src = ''; done(false); }, { once: true });
    img.src = url;
  });
}

/** Stitched tile block as one texture, or null if most tiles failed. */
export async function loadMosaic(r: TileRange, signal: AbortSignal): Promise<THREE.CanvasTexture | null> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = r.n * TILE_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#7d8468';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const jobs: Promise<boolean>[] = [];
  for (let j = 0; j < r.n; j++) {
    for (let i = 0; i < r.n; i++) {
      jobs.push(loadImage(`${IMAGERY_URL}/${r.z}/${r.y0 + j}/${r.x0 + i}`, signal).then((img) => {
        if (!img) return false;
        ctx.drawImage(img, i * TILE_PX, j * TILE_PX, TILE_PX, TILE_PX);
        return true;
      }));
    }
  }
  const ok = (await Promise.all(jobs)).filter(Boolean).length;
  if (signal.aborted || ok < jobs.length / 2) return null;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
