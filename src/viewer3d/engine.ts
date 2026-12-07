/**
 * Three.js renderer for the 3D result viewer. Draws a SceneModel (plot, envelope, designs) and
 * ContextData (neighbours, roads) with sun shadows, three camera views and a two-design compare
 * mode. Renders on demand; only the orbit view runs a continuous loop.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Status } from '../contracts/engine';
import type { ContextData } from './context';
import type { Prism, SceneDesign, SceneModel, XY } from './sceneModel';
import { sunPosition, sunVector, type SunPosition } from './sun';
import { CAP_T, facadeKindOf, facadeMaterial } from './facade';
import { groundGeometry, loadMosaic, tileRange } from './ground';
import { makeSky, skyColours } from './sky';

export type ViewKind = 'aerial' | 'street' | 'orbit';

export interface ViewerOptions {
  view: ViewKind;
  compare: boolean;
  /** Design shown in single view, and the left design in compare mode. */
  primaryId: string | null;
  /** Right design in compare mode. */
  secondaryId: string | null;
  showEnvelope: boolean;
  showContext: boolean;
  sunDate: Date;
  /** Full-screen presentation: aerial photo ground at full strength, context drawn as a city. */
  explore?: boolean;
  /** False for a plot with no real map location: no aerial photo is drawn under it. */
  imagery?: boolean;
}

export interface ViewerStats {
  siteKey: string;
  designs: number;
  shownDesigns: string[];
  compare: boolean;
  view: ViewKind;
  buildings: number;
  roads: number;
  envelopeBands: number;
  triangles: number;
  lastRenderMs: number;
  frames: number;
  contextVisible: boolean;
  roadsVisible: boolean;
  envelopeVisible: boolean;
  cameraDistance_m: number;
  cameraMoving: boolean;
  designHeights: { id: string; drawn_m: number; checked_m: number }[];
  glowMaterialCount: number;
  sun: SunPosition;
  imagery: 'none' | 'loading' | 'ready' | 'failed';
}

const STATUS_COLOUR: Record<Status, number> = { Pass: 0x2f8f5b, Conditional: 0xd08a00, Unknown: 0x7d8796, Fail: 0xc0392b };
// The selected design is the hero: warm whites and sand, against faded grey neighbours.
const USE_COLOUR: Record<string, number> = {
  residential: 0xfff7ea,
  parking: 0xe9d3ae,
  retail: 0xf0b97a,
  amenity: 0xf0b97a,
  lobby: 0xf0b97a,
  'roof-structure': 0xd59a5c,
};
const DEFAULT_USE_COLOUR = 0xfaecd6;
const FLOOR_LINE_COLOUR = 0x9a6b3c;
const CONTEXT_FADED_OPACITY = 0.45;
const CONTEXT_STOREY_M = 3;
const IMAGERY_RADIUS_M = 700;
const FLIGHT_MS = 1300;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const MIN_EYE_M = 1.2;

/** Contract frame (x east, y north, z up) to three.js (x east, y up, z south). */
const v3 = (p: XY, h: number) => new THREE.Vector3(p[0], h, -p[1]);

/** Extruded prism. Wall UVs are metres (along, 1 - up); caps are pointed at the facade's slab band for `storey`. */
function prismGeometry(pr: Prism, storey = pr.top - pr.base): THREE.BufferGeometry | null {
  if (pr.top - pr.base <= 0.01 || pr.outer.length < 3) return null;
  const shape = new THREE.Shape(pr.outer.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of pr.holes) if (h.length >= 3) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(shape, { depth: pr.top - pr.base, bevelEnabled: false, curveSegments: 1 });
  const n = g.getAttribute('normal'), uv = g.getAttribute('uv');
  const capV = 1 - CAP_T * storey;
  for (let i = 0; i < n.count; i++) if (Math.abs(n.getZ(i)) > 0.9) uv.setXY(i, 0.5, capV);
  g.rotateX(-Math.PI / 2);
  g.translate(0, pr.base, 0);
  return g;
}

function merged(geoms: (THREE.BufferGeometry | null)[]): THREE.BufferGeometry | null {
  const ok = geoms.filter((g): g is THREE.BufferGeometry => !!g);
  if (ok.length === 0) return null;
  const m = ok.length === 1 ? ok[0]! : mergeGeometries(ok, false);
  if (ok.length > 1) ok.forEach((g) => g.dispose());
  return m;
}

function ringSegments(rings: { ring: XY[]; z: number }[]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const { ring, z } of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      pos.push(a[0], z, -a[1], b[0], z, -b[1]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

function roadRibbons(roads: ContextData['roads']): THREE.BufferGeometry | null {
  const pos: number[] = [];
  for (const r of roads) {
    const h = r.width_m / 2;
    for (let i = 0; i + 1 < r.line.length; i++) {
      const a = r.line[i]!, b = r.line[i + 1]!;
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len === 0) continue;
      const nx = (-dy / len) * h, ny = (dx / len) * h;
      // Extend each segment by half a width so joints overlap instead of leaving gaps.
      const ex = (dx / len) * h * 0.5, ey = (dy / len) * h * 0.5;
      const p1: XY = [a[0] - ex + nx, a[1] - ey + ny], p2: XY = [a[0] - ex - nx, a[1] - ey - ny];
      const p3: XY = [b[0] + ex - nx, b[1] + ey - ny], p4: XY = [b[0] + ex + nx, b[1] + ey + ny];
      for (const p of [p1, p2, p3, p1, p3, p4]) pos.push(p[0], 0.04, -p[1]);
    }
  }
  if (pos.length === 0) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
  g.clear();
}

interface DesignNode {
  design: SceneDesign;
  group: THREE.Group;
  label: HTMLDivElement;
  labelPos: THREE.Vector3;
}

export class ViewerEngine {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, 1, 8000);
  private controls: OrbitControls;
  private sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
  private hemi = new THREE.HemisphereLight(0xdfefff, 0xb9ad98, 1.1);
  private sky = makeSky(5000);
  private plainGround: THREE.Mesh;
  private imageryGroup = new THREE.Group();
  private imagery: ViewerStats['imagery'] = 'none';
  private imageryKey = '';
  private imageryAbort: AbortController | null = null;
  private glowMaterials: THREE.MeshStandardMaterial[] = [];
  private flight: { p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; start: number; orbitAfter: boolean } | null = null;
  private interacting = false;
  // Plain wheel gestures belong to the page; Ctrl/Cmd+wheel explicitly zooms the scene.
  private wheelIntent = (e: WheelEvent) => { this.controls.enableZoom = e.ctrlKey || e.metaKey; };
  private pointerIntent = () => { this.controls.enableZoom = true; };
  private settleUntil = 0;
  private contextGroup = new THREE.Group();
  private roadGroup = new THREE.Group();
  private siteGroup = new THREE.Group();
  private envelopeGroup = new THREE.Group();
  private designNodes: DesignNode[] = [];
  private contextMaterial: THREE.MeshStandardMaterial | null = null;
  private envelopeShell: THREE.Mesh | null = null;
  private envelopeEdges: THREE.LineSegments | null = null;
  private model: SceneModel | null = null;
  private context: ContextData = { buildings: [], roads: [], notes: [] };
  private opts: ViewerOptions;
  private framedKey = '';
  private pending = false;
  private disposed = false;
  private resizeObs: ResizeObserver;
  private sunPos: SunPosition = { azimuthDeg: 0, elevationDeg: 0 };
  private lastRenderMs = 0;
  private frames = 0;

  /** Called when state shown outside the canvas changes on its own (the aerial photo finishing). */
  onStatsChange: (() => void) | null = null;

  constructor(private host: HTMLElement, private labels: HTMLElement, opts: ViewerOptions) {
    this.opts = opts;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    host.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0xd6e6f2);
    this.scene.fog = new THREE.Fog(0xd6e6f2, 900, 2600);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    pmrem.dispose();
    this.scene.add(this.sky, this.hemi, this.sun, this.sun.target, this.imageryGroup);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshStandardMaterial({ color: 0xe8e3d8, roughness: 1 }));
    ground.rotateX(-Math.PI / 2);
    ground.position.y = -0.4;
    ground.receiveShadow = true;
    this.plainGround = ground;
    this.scene.add(ground, this.roadGroup, this.contextGroup, this.siteGroup, this.envelopeGroup);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.renderer.domElement.addEventListener('wheel', this.wheelIntent, { capture: true, passive: true });
    this.renderer.domElement.addEventListener('pointerdown', this.pointerIntent, true);
    // Street view looks up at the building from eye height, so the camera may sit below its
    // target; the ground is enforced by keeping the camera at least 1.2 m up instead.
    this.controls.maxPolarAngle = Math.PI * 0.92;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 3000;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.09;
    this.controls.addEventListener('change', () => {
      if (this.camera.position.y < MIN_EYE_M) this.camera.position.y = MIN_EYE_M;
      this.requestRender();
    });
    this.controls.addEventListener('start', () => {
      this.flight = null;
      this.interacting = true;
      if (this.opts.view === 'orbit') this.controls.autoRotate = false;
      this.updateLoop();
    });
    this.controls.addEventListener('end', () => {
      this.interacting = false;
      // Let the damping glide out, then stop drawing.
      this.settleUntil = performance.now() + 900;
      this.updateLoop();
    });

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    this.resize();
  }

  setOptions(opts: ViewerOptions) {
    const viewChanged = opts.view !== this.opts.view || !!opts.explore !== !!this.opts.explore;
    this.opts = opts;
    this.envelopeGroup.visible = opts.showEnvelope;
    this.contextGroup.visible = opts.showContext;
    this.roadGroup.visible = opts.showContext;
    if (opts.explore === false) {
      this.flight = null;
      this.controls.autoRotate = false;
    }
    this.applySun();
    if (viewChanged && opts.explore !== false) this.applyView();
    this.loadImagery();
    this.updateLoop();
    this.requestRender();
  }

  setContext(ctx: ContextData) {
    this.context = ctx;
    disposeGroup(this.contextGroup);
    disposeGroup(this.roadGroup);
    this.glowMaterials = this.glowMaterials.filter((m) => m !== this.contextMaterial);
    this.contextMaterial = null;
    const existing = ctx.buildings.filter((b) => !b.onPlot);
    const onPlot = ctx.buildings.filter((b) => b.onPlot);
    const mk = (list: typeof existing) => merged(list.map((b) => prismGeometry({ outer: b.outer, holes: [], base: 0, top: b.height_m }, CONTEXT_STOREY_M)));
    const g = mk(existing);
    if (g) {
      this.contextMaterial = facadeMaterial('context', CONTEXT_STOREY_M);
      this.glowMaterials.push(this.contextMaterial);
      const mesh = new THREE.Mesh(g, this.contextMaterial);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.contextGroup.add(mesh);
    }
    const gp = mk(onPlot);
    if (gp) {
      // Structures recorded on the plot itself: drawn as ghosts, since every design assumes they are cleared.
      this.contextGroup.add(new THREE.Mesh(gp, new THREE.MeshBasicMaterial({ color: 0xb04a3a, transparent: true, opacity: 0.18, depthWrite: false })));
    }
    const rg = roadRibbons(ctx.roads);
    if (rg) {
      const roads = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ color: 0x70757c, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      roads.receiveShadow = true;
      this.roadGroup.add(roads);
    }
    this.roadsOverPhoto();
    this.applySun();
    this.requestRender();
  }

  setModel(model: SceneModel) {
    this.model = model;
    disposeGroup(this.siteGroup);
    disposeGroup(this.envelopeGroup);
    this.envelopeShell = null;
    this.envelopeEdges = null;
    this.glowMaterials = this.contextMaterial ? [this.contextMaterial] : [];
    for (const n of this.designNodes) { disposeGroup(n.group); this.scene.remove(n.group); n.label.remove(); }
    this.designNodes = [];

    if (model.plot) {
      const shape = new THREE.Shape(model.plot.map(([x, y]) => new THREE.Vector2(x, y)));
      const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color: 0xf3e3c3, roughness: 1, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      fill.rotateX(-Math.PI / 2);
      fill.position.y = 0.08;
      fill.receiveShadow = true;
      const outline = new THREE.LineSegments(ringSegments([{ ring: model.plot, z: 0.25 }]), new THREE.LineBasicMaterial({ color: 0xff8a2a }));
      const frontage = new THREE.LineSegments(
        ringSegments(model.frontages.map((f) => ({ ring: [f.a, f.b], z: 0.3 }))),
        new THREE.LineBasicMaterial({ color: 0x1f5fbf }),
      );
      this.siteGroup.add(fill, outline, frontage);
    }

    if (model.envelope && model.envelope.bands.length) {
      const g = merged(model.envelope.bands.map(prismGeometry));
      if (g) {
        const colour = STATUS_COLOUR[model.envelope.status];
        const shell = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide }));
        shell.renderOrder = 2;
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.3, depthWrite: false }));
        edges.renderOrder = 3;
        this.envelopeShell = shell;
        this.envelopeEdges = edges;
        this.envelopeGroup.add(shell, edges);
      }
    }

    for (const d of model.designs) this.designNodes.push(this.buildDesign(d));

    if (model.siteKey !== this.framedKey) {
      const first = this.framedKey === '';
      this.framedKey = model.siteKey;
      this.applyView(first ? 'intro' : 'fly');
    }
    this.loadImagery();
    this.applySun();
    this.requestRender();
  }

  private buildDesign(d: SceneDesign): DesignNode {
    const group = new THREE.Group();
    // Basements are below the opaque ground sheet. Draw them as transparent x-ray volumes so
    // their below-grade extent is visible without pretending that the ground has been cut away.
    const basementGeoms = d.basements.flatMap((p) => {
      const g = prismGeometry(p, p.top - p.base);
      return g ? [g] : [];
    });
    const basementGeom = merged(basementGeoms);
    if (basementGeom) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x315d7a, transparent: true, opacity: 0.28, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(basementGeom, mat);
      mesh.renderOrder = 4;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(basementGeom, 20), new THREE.LineBasicMaterial({ color: 0x173d55, transparent: true, opacity: 0.55, depthTest: false }));
      edges.renderOrder = 5;
      group.add(mesh, edges);
    }
    // One material per facade and storey height, so every floor gets exactly one row of windows.
    const byKey = new Map<string, { mat: () => THREE.MeshStandardMaterial; geoms: THREE.BufferGeometry[] }>();
    for (const p of d.plates) {
      const storey = Math.round((p.top - p.base) * 20) / 20;
      const g = prismGeometry(p, storey);
      if (!g) continue;
      const kind = facadeKindOf(p.use);
      const key = `${kind ?? p.use}:${storey}`;
      const colour = USE_COLOUR[p.use] ?? DEFAULT_USE_COLOUR;
      const entry = byKey.get(key) ?? {
        mat: () => (kind ? facadeMaterial(kind, storey) : new THREE.MeshStandardMaterial({ color: colour, roughness: 0.7 })),
        geoms: [],
      };
      entry.geoms.push(g);
      byKey.set(key, entry);
    }
    for (const { mat, geoms } of byKey.values()) {
      const g = merged(geoms);
      if (!g) continue;
      const m = mat();
      m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 1;
      if (m.emissiveMap) this.glowMaterials.push(m);
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    // Draw only evaluated plates: decorative parapets would add unchecked height and shadows.
    // Floor lines: the slab edge at the top of every plate, plus the ground-floor outline.
    const rings = d.plates.flatMap((p) => [{ ring: p.outer, z: p.top }, ...(p.base <= 0.01 ? [{ ring: p.outer, z: 0.02 }] : [])]);
    group.add(new THREE.LineSegments(ringSegments(rings), new THREE.LineBasicMaterial({ color: FLOOR_LINE_COLOUR, transparent: true, opacity: 0.55 })));
    this.scene.add(group);

    const label = document.createElement('div');
    label.className = 'v3d-label';
    label.dataset.testid = `v3d-label-${d.id}`;
    const title = document.createElement('strong');
    title.textContent = d.title;
    label.appendChild(title);
    for (const f of d.facts) {
      const row = document.createElement('span');
      row.textContent = `${f.label.replace(/ \(.*\)$/, '')}: ${f.value.replace(' above site grade', '')}`;
      label.appendChild(row);
    }
    const counts = document.createElement('span');
    counts.className = 'v3d-label-counts';
    const fact = (id: string) => d.facts.find((f) => f.id === id)?.value.replace(' above site grade', '') ?? '';
    const sub = document.createElement('em');
    sub.className = 'v3d-label-sub';
    sub.textContent = [fact('storeys') && `${fact('storeys')} storeys`, fact('height'), fact('units') && `${fact('units')} units`].filter(Boolean).join(' · ');
    label.appendChild(sub);
    counts.textContent = `${d.counts.Pass} pass · ${d.counts.Fail} fail · ${d.counts.Conditional} conditional · ${d.counts.Unknown} unknown`;
    label.appendChild(counts);
    this.labels.appendChild(label);
    return { design: d, group, label, labelPos: v3(d.labelAt, d.topHeight_m + 3) };
  }

  private maxHeight(): number {
    return Math.max(25, ...this.designNodes.map((n) => n.design.topHeight_m));
  }

  /** Main road frontage: the widest one, else the first. */
  private mainFrontage() {
    const fs = this.model?.frontages ?? [];
    return [...fs].sort((a, b) => (b.width_m ?? 0) - (a.width_m ?? 0))[0] ?? null;
  }

  applyView(mode: 'fly' | 'intro' | 'jump' = 'fly') {
    const m = this.model;
    if (!m) return;
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone();
    const [cx, cy] = m.centre;
    const R = m.radius, H = this.maxHeight();
    const f = this.mainFrontage();
    const out: XY = f ? f.outward : [0, -1];
    const along: XY = [-out[1], out[0]];
    this.controls.autoRotate = false;
    this.camera.fov = 45;
    if (this.opts.view === 'street' && f) {
      const mid: XY = [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2];
      const across = (f.width_m ?? 12) + 3;
      const eye: XY = [mid[0] + out[0] * across + along[0] * R * 0.7, mid[1] + out[1] * across + along[1] * R * 0.7];
      this.camera.fov = 62;
      this.camera.position.copy(v3(eye, 1.6));
      this.controls.target.copy(v3([cx, cy], Math.min(H * 0.45, 40)));
    } else {
      // Look down at about 48° from the road side, high enough to clear the neighbours.
      const target = v3([cx, cy], H * 0.3);
      const dist = R * 2.3 + H * 1.6;
      const elev = ((this.opts.explore ? 56 : 48) * Math.PI) / 180;
      const dir: XY = [out[0] * 0.8 + along[0] * 0.6, out[1] * 0.8 + along[1] * 0.6];
      const horiz = Math.cos(elev) * dist;
      this.camera.position.copy(v3([cx + dir[0] * horiz, cy + dir[1] * horiz], H * 0.3 + Math.sin(elev) * dist));
      this.controls.target.copy(target);
    }
    this.controls.autoRotateSpeed = 0.9;
    const orbitAfter = this.opts.view === 'orbit';
    if (mode !== 'jump') {
      const p1 = this.camera.position.clone(), t1 = this.controls.target.clone();
      const from = mode === 'intro' ? t1.clone().add(p1.clone().sub(t1).multiplyScalar(2.6)).setY(p1.y * 3.2) : p0;
      this.flight = { p0: from, t0: mode === 'intro' ? t1.clone() : t0, p1, t1, start: performance.now(), orbitAfter };
      this.camera.position.copy(from);
      this.controls.target.copy(this.flight.t0);
    } else this.controls.autoRotate = orbitAfter;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.updateLoop();
    this.requestRender();
  }

  /** Recorded road right-of-way stays visible over the photo, as a translucent band. */
  private roadsOverPhoto() {
    const photo = this.imagery === 'ready';
    this.roadGroup.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!mat) return;
      if (mat.transparent !== photo) mat.needsUpdate = true;
      mat.transparent = photo;
      mat.opacity = photo ? 0.35 : 1;
      mat.depthWrite = !photo;
    });
  }

  /** Advances a camera flight; true while one is running. */
  private stepFlight(now: number): boolean {
    const f = this.flight;
    if (!f) return false;
    const t = Math.min(1, (now - f.start) / FLIGHT_MS), k = ease(t);
    this.camera.position.lerpVectors(f.p0, f.p1, k);
    this.controls.target.lerpVectors(f.t0, f.t1, k);
    if (t >= 1) {
      this.flight = null;
      this.controls.autoRotate = f.orbitAfter && this.opts.view === 'orbit';
    }
    return true;
  }

  /** Aerial photo under the site, loaded once per site. */
  private loadImagery() {
    const m = this.model;
    const key = m?.frame && m.plot && this.opts.imagery !== false ? m.siteKey : '';
    if (key === this.imageryKey) return;
    this.imageryKey = key;
    this.imageryAbort?.abort();
    this.imageryGroup.traverse((o) => ((o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined)?.map?.dispose());
    disposeGroup(this.imageryGroup);
    this.imagery = 'none';
    this.plainGround.visible = true;
    this.roadsOverPhoto();
    if (!key || !m?.frame || typeof document === 'undefined') return;
    const frame = m.frame, centre = m.centre;
    const ctl = new AbortController();
    this.imageryAbort = ctl;
    this.imagery = 'loading';
    const near = tileRange(frame, centre, IMAGERY_RADIUS_M, 18);
    const far = tileRange(frame, centre, 3500, 15);
    Promise.all([loadMosaic(near, ctl.signal), loadMosaic(far, ctl.signal)]).then(([tn, tf]) => {
      if (ctl.signal.aborted || this.disposed) { tn?.dispose(); tf?.dispose(); return; }
      if (!tn) { this.imagery = 'failed'; tf?.dispose(); this.onStatsChange?.(); return; }
      const mk = (tex: THREE.Texture, r: typeof near, y: number, order: number) => {
        const mesh = new THREE.Mesh(groundGeometry(frame, r, y), new THREE.MeshStandardMaterial({ map: tex, roughness: 1, color: 0xf2f2f2, polygonOffset: true, polygonOffsetFactor: order, polygonOffsetUnits: order }));
        mesh.receiveShadow = true;
        this.imageryGroup.add(mesh);
      };
      mk(tn, near, 0, 0);
      if (tf) mk(tf, far, -0.2, 2);
      this.imagery = 'ready';
      this.plainGround.visible = false;
      this.roadsOverPhoto();
      this.requestRender();
      this.onStatsChange?.();
    }).catch(() => { this.imagery = 'failed'; this.onStatsChange?.(); });
  }

  private applySun() {
    const m = this.model;
    const lat = m?.frame?.origin.lat ?? 13.7563, lon = m?.frame?.origin.lon ?? 100.5018;
    this.sunPos = sunPosition(this.opts.sunDate, lat, lon);
    const [ex, ny, up] = sunVector(this.sunPos);
    const [cx, cy] = m?.centre ?? [0, 0];
    const day = this.sunPos.elevationDeg > 0;
    this.sun.visible = day;
    this.hemi.intensity = day ? 1.1 : 0.22;
    this.scene.environmentIntensity = day ? 0.35 : 0.06;
    const sky = skyColours(this.sunPos.elevationDeg);
    this.sky.material.uniforms.top!.value.copy(sky.top);
    this.sky.material.uniforms.horizon!.value.copy(sky.horizon);
    (this.scene.fog as THREE.Fog).color.copy(sky.horizon);
    (this.scene.background as THREE.Color).copy(sky.horizon);
    this.sun.color.setHex(this.sunPos.elevationDeg < 12 ? 0xffd2a0 : 0xfff4e0);
    const glow = this.sunPos.elevationDeg < -2 ? 1 : this.sunPos.elevationDeg < 6 ? 0.4 : 0;
    for (const mat of this.glowMaterials) mat.emissiveIntensity = glow;
    const extent = (m?.radius ?? 100) + this.maxHeight() * 1.6 + 120;
    const dist = 1500;
    this.sun.position.set(cx + ex * dist, Math.max(up, 0.02) * dist, -(cy + ny * dist));
    this.sun.target.position.copy(v3([cx, cy], 0));
    const cam = this.sun.shadow.camera;
    cam.left = -extent; cam.right = extent; cam.top = extent; cam.bottom = -extent;
    cam.near = 10; cam.far = dist * 2;
    cam.updateProjectionMatrix();
  }

  private loopOn = false;
  private wantLoop(now: number): boolean {
    if (this.opts.explore === false) return false;
    return !!this.flight || this.interacting || now < this.settleUntil || (this.opts.view === 'orbit' && this.controls.autoRotate);
  }

  private updateLoop() {
    if (this.disposed || this.loopOn || !this.wantLoop(performance.now())) return;
    this.loopOn = true;
    this.renderer.setAnimationLoop(() => {
      const now = performance.now();
      this.stepFlight(now);
      this.controls.update();
      this.renderNow();
      // Stop outside the frame callback: three.js queues the next frame after the callback returns.
      if (!this.wantLoop(now)) setTimeout(() => {
        if (this.loopOn && !this.wantLoop(performance.now())) { this.loopOn = false; this.renderer.setAnimationLoop(null); }
      }, 0);
    });
  }

  requestRender() {
    if (this.pending || this.disposed || this.loopOn) return;
    this.pending = true;
    requestAnimationFrame(() => { this.pending = false; if (!this.disposed) this.renderNow(); });
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.requestRender();
  }

  private shown(): [DesignNode | null, DesignNode | null] {
    const find = (id: string | null) => this.designNodes.find((n) => n.design.id === id) ?? null;
    const primary = find(this.opts.primaryId) ?? this.designNodes[0] ?? null;
    if (!this.opts.compare) return [primary, null];
    const secondary = find(this.opts.secondaryId) ?? this.designNodes.find((n) => n !== primary) ?? null;
    return [primary, secondary];
  }

  renderNow() {
    const t0 = performance.now();
    const w = this.renderer.domElement.clientWidth || this.host.clientWidth;
    const h = this.renderer.domElement.clientHeight || this.host.clientHeight;
    const [a, b] = this.shown();
    const panes: { node: DesignNode | null; x: number; width: number }[] = this.opts.compare && b ? [{ node: a, x: 0, width: w / 2 }, { node: b, x: w / 2, width: w / 2 }] : [{ node: a, x: 0, width: w }];
    this.emphasise(panes.some((p) => p.node));
    this.renderer.setScissorTest(panes.length > 1);
    let triangles = 0;
    for (const n of this.designNodes) n.label.style.display = 'none';
    for (const p of panes) {
      for (const n of this.designNodes) n.group.visible = n === p.node;
      this.camera.aspect = p.width / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setViewport(p.x, 0, p.width, h);
      this.renderer.setScissor(p.x, 0, p.width, h);
      this.renderer.render(this.scene, this.camera);
      triangles += this.renderer.info.render.triangles;
      if (p.node) this.placeLabel(p.node, p.x, p.width, h);
    }
    this.renderer.setScissorTest(false);
    this.lastRenderMs = performance.now() - t0;
    this.frames++;
    this.triangles = triangles;
  }
  private triangles = 0;

  /** With a design on screen: neighbours fade and the envelope becomes a light outline. */
  private emphasise(hasDesign: boolean) {
    if (this.contextMaterial) {
      if (this.contextMaterial.transparent !== hasDesign) this.contextMaterial.needsUpdate = true;
      this.contextMaterial.transparent = hasDesign;
      this.contextMaterial.opacity = hasDesign ? (this.opts.explore ? 0.62 : CONTEXT_FADED_OPACITY) : 1;
      this.contextMaterial.color.setHex(hasDesign && this.opts.explore ? 0xc4c7c9 : 0xffffff);
    }
    if (this.envelopeShell) this.envelopeShell.visible = !hasDesign;
    if (this.envelopeEdges) (this.envelopeEdges.material as THREE.LineBasicMaterial).opacity = hasDesign ? 0.22 : 0.3;
  }

  private placeLabel(n: DesignNode, x: number, width: number, h: number) {
    const v = n.labelPos.clone().project(this.camera);
    if (v.z > 1 || v.z < -1) return;
    const px = x + ((v.x + 1) / 2) * width, py = ((1 - v.y) / 2) * h;
    if (px < x || px > x + width || py < 0 || py > h) return;
    n.label.style.display = '';
    // Keep the whole tag inside its pane, so it is not cut off at the screen or split edge.
    const half = n.label.offsetWidth / 2 + 6;
    const cx = half * 2 < width ? Math.min(Math.max(px, x + half), x + width - half) : px;
    n.label.style.transform = `translate(-50%, -100%) translate(${cx.toFixed(1)}px, ${py.toFixed(1)}px)`;
  }

  stats(): ViewerStats {
    const [a, b] = this.shown();
    return {
      siteKey: this.model?.siteKey ?? '',
      designs: this.designNodes.length,
      shownDesigns: [a, b].filter((n): n is DesignNode => !!n).map((n) => n.design.id),
      compare: this.opts.compare && !!b,
      view: this.opts.view,
      buildings: this.context.buildings.length,
      roads: this.context.roads.length,
      envelopeBands: this.model?.envelope?.bands.length ?? 0,
      triangles: this.triangles,
      lastRenderMs: this.lastRenderMs,
      frames: this.frames,
      contextVisible: this.contextGroup.visible,
      roadsVisible: this.roadGroup.visible,
      envelopeVisible: this.envelopeGroup.visible,
      cameraDistance_m: this.camera.position.distanceTo(this.controls.target),
      cameraMoving: !!this.flight || this.interacting,
      designHeights: this.designNodes.map((n) => ({ id: n.design.id, drawn_m: new THREE.Box3().setFromObject(n.group).max.y, checked_m: n.design.topHeight_m })),
      glowMaterialCount: this.glowMaterials.length,
      sun: this.sunPos,
      imagery: this.imagery,
    };
  }

  dispose() {
    this.disposed = true;
    this.imageryAbort?.abort();
    this.renderer.setAnimationLoop(null);
    this.resizeObs.disconnect();
    this.controls.dispose();
    this.glowMaterials = [];
    this.contextMaterial = null;
    this.renderer.domElement.removeEventListener('wheel', this.wheelIntent, true);
    this.renderer.domElement.removeEventListener('pointerdown', this.pointerIntent, true);
    for (const n of this.designNodes) { disposeGroup(n.group); n.label.remove(); }
    disposeGroup(this.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
