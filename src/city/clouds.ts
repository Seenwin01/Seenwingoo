/**
 * Drifting clouds over the (static) photographed sky: a dome that follows the camera, shaded with
 * layered noise that slides slowly with the wind. Thin and broken on a fine day, thicker and greyer
 * in rain, warm at sunset, faint at night. Drawn behind everything, unaffected by fog.
 */
import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p;
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uCover;
uniform float uOpacity;
uniform vec3 uLit;
uniform vec3 uShade;
uniform vec3 uSunDir;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
void main() {
  if (vDir.y < 0.02) discard;
  // project onto a flat cloud deck: clouds bunch up towards the horizon like real ones
  vec2 uv = vDir.xz / (vDir.y + 0.12) * 1.6;
  vec2 wind = vec2(uTime * 0.012, uTime * 0.005);
  float n = fbm(uv + wind);
  float detail = fbm(uv * 2.7 - wind * 1.6);
  float d = smoothstep(1.0 - uCover, 1.0 - uCover + 0.28, n * 0.8 + detail * 0.3);
  // fade towards the horizon (haze) and near the zenith edge artefacts
  float horizon = smoothstep(0.02, 0.22, vDir.y);
  float a = d * horizon * uOpacity;
  if (a < 0.01) discard;
  // lit on the sun side and the thin edges, shaded in thick cores
  float sunSide = 0.55 + 0.45 * max(dot(normalize(vDir), normalize(uSunDir)), 0.0);
  vec3 col = mix(uLit, uShade, smoothstep(0.35, 1.0, d) * 0.8) * sunSide;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

export class Clouds {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  constructor(radius = 250) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uCover: { value: 0.42 },
        uOpacity: { value: 0.75 },
        uLit: { value: new THREE.Color('#ffffff') },
        uShade: { value: new THREE.Color('#c3cad2') },
        uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3) },
      },
      // drawn in the opaque pass *first* (renderOrder), blended over the sky, then the city covers it
      transparent: false,
      blending: THREE.NormalBlending,
      depthWrite: false,
      depthTest: false,
      side: THREE.BackSide,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), this.mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
  }

  /** time of day: 0 day … 1 night; sunset adds warmth; rain 0–1 */
  update(dt: number, camera: THREE.Camera, sunDir: THREE.Vector3, night: number, sunset: boolean, rain: number) {
    const u = this.mat.uniforms;
    u.uTime.value += dt * (1 + rain * 1.5);
    this.mesh.position.copy(camera.position);
    u.uSunDir.value.copy(sunDir);
    const cover = 0.42 + rain * 0.45;
    u.uCover.value += (cover - u.uCover.value) * Math.min(1, dt * 0.5);
    u.uOpacity.value = (0.62 + rain * 0.3) * (1 - night * 0.8);
    const lit = sunset ? new THREE.Color('#ffd2a8') : new THREE.Color('#ffffff');
    lit.lerp(new THREE.Color('#8b939c'), rain * 0.7).lerp(new THREE.Color('#2a3140'), night);
    u.uLit.value.copy(lit);
    u.uShade.value.copy(new THREE.Color(sunset ? '#b8969a' : '#c3cad2').lerp(new THREE.Color('#5d646c'), rain).lerp(new THREE.Color('#151a24'), night));
  }
}
