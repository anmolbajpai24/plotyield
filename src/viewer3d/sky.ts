/** Gradient sky dome whose colours follow the sun: blue by day, warm near sunrise and sunset, dark at night. */
import * as THREE from 'three';

export interface SkyColours { top: THREE.Color; horizon: THREE.Color; ground: THREE.Color }

const C = (h: number) => new THREE.Color(h);
const DAY = { top: C(0x5f97d1), horizon: C(0xdce8f0) };
const GOLDEN = { top: C(0x6f8fbf), horizon: C(0xf3c99e) };
const NIGHT = { top: C(0x0b1626), horizon: C(0x27354b) };

export function skyColours(elevationDeg: number): SkyColours {
  const mix = (a: typeof DAY, b: typeof DAY, t: number) => ({ top: a.top.clone().lerp(b.top, t), horizon: a.horizon.clone().lerp(b.horizon, t) });
  let s: { top: THREE.Color; horizon: THREE.Color };
  if (elevationDeg >= 18) s = DAY;
  else if (elevationDeg >= 2) s = mix(GOLDEN, DAY, (elevationDeg - 2) / 16);
  else if (elevationDeg >= -6) s = mix(NIGHT, GOLDEN, (elevationDeg + 6) / 8);
  else s = NIGHT;
  return { ...s, ground: s.horizon.clone().multiplyScalar(0.8) };
}

export function makeSky(radius: number): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: DAY.top.clone() }, horizon: { value: DAY.horizon.clone() } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader:
      'uniform vec3 top; uniform vec3 horizon; varying vec3 vDir; void main() { float h = clamp(vDir.y, 0.0, 1.0); gl_FragColor = vec4(mix(horizon, top, pow(h, 0.55)), 1.0); }',
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), mat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return sky;
}
