import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { Town } from './plaza';

/*
 * Time of day + weather.
 *  day     real photographed sky (Poly Haven HDRI) when loaded, procedural sky before that
 *  sunset  physical sky with the sun 4° above the horizon: long warm shadows, orange haze
 *  night   dark sky with stars and a faint orange city glow, cool moonlight, street lamps and
 *          shop interiors lit (a few real point lights follow the lamps nearest the player)
 *  rain    streaks around the camera, overcast light, and every street surface slowly turns
 *          dark and glossy so it reflects the sky and the lights — then dries off afterwards
 */

export type TimeOfDay = 'day' | 'sunset' | 'night';

interface Opts {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky: Sky;
  sunDir: THREE.Vector3;
  high: boolean;
}

interface Look {
  sunColor: THREE.Color; sunI: number; sunDir: THREE.Vector3;
  hemiSky: THREE.Color; hemiGround: THREE.Color; hemiI: number;
  exposure: number; envI: number; bgI: number;
  fog: THREE.Color; fogNear: number; fogFar: number;
  night: number;
}

export class Atmosphere {
  time: TimeOfDay = 'day';
  rain = false;
  rainAmt = 0;
  wet = 0;
  /** 0 day … 1 night (for headlights etc.) */
  night = 0;
  private town: Town | null = null;
  private hdri: { bg: THREE.Texture; env: THREE.Texture; sunDir: THREE.Vector3; horizon: THREE.Color } | null = null;
  private envs = new Map<string, THREE.Texture>();
  private lights: THREE.PointLight[] = [];
  private lightTimer = 0;
  private drops: THREE.LineSegments;
  private dropPos: Float32Array;
  private dropSeed: Float32Array;
  private stars: THREE.Points;
  private wetMats: Array<{ m: THREE.MeshStandardMaterial; r: number; c: THREE.Color }> = [];
  private dayLook: Look;
  private skyUniforms: Record<string, { value: unknown }>;

  constructor(private o: Opts) {
    this.skyUniforms = o.sky.material.uniforms as Record<string, { value: unknown }>;
    this.dayLook = this.captureDay();

    // point lights that hop between the street lamps nearest the player (night only)
    const n = o.high ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const l = new THREE.PointLight('#ffcf8f', 0, 26, 2);
      l.position.set(0, -100, 0);
      o.scene.add(l);
      this.lights.push(l);
    }

    // rain: short streaks in a box that travels with the camera
    const N = o.high ? 2600 : 1300;
    this.dropPos = new Float32Array(N * 6);
    this.dropSeed = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      this.dropSeed[i * 3] = (Math.random() - 0.5) * 36;
      this.dropSeed[i * 3 + 1] = Math.random() * 18;
      this.dropSeed[i * 3 + 2] = (Math.random() - 0.5) * 36;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.dropPos, 3));
    this.drops = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#c3cbd6', transparent: true, opacity: 0, depthWrite: false }));
    this.drops.frustumCulled = false;
    this.drops.visible = false;
    o.scene.add(this.drops);

    // stars for the night sky
    const sp = new Float32Array(1600 * 3);
    for (let i = 0; i < 1600; i++) {
      const u = Math.random() * Math.PI * 2, v = Math.acos(Math.random() * 0.95);
      sp.set([Math.cos(u) * Math.sin(v) * 900, Math.cos(v) * 900, Math.sin(u) * Math.sin(v) * 900], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#dfe8ff', size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
    this.stars.visible = false;
    o.scene.add(this.stars);
  }

  private captureDay(): Look {
    const o = this.o;
    const fog = o.scene.fog as THREE.Fog;
    return {
      sunColor: o.sun.color.clone(), sunI: o.sun.intensity, sunDir: o.sunDir.clone(),
      hemiSky: o.hemi.color.clone(), hemiGround: o.hemi.groundColor.clone(), hemiI: o.hemi.intensity,
      exposure: o.renderer.toneMappingExposure, envI: o.scene.environmentIntensity, bgI: o.scene.backgroundIntensity,
      fog: fog.color.clone(), fogNear: fog.near, fogFar: fog.far, night: 0,
    };
  }

  /** Called once the photographed sky is in place (it owns the day look from then on). */
  setHdri(bg: THREE.Texture, env: THREE.Texture, sunDir: THREE.Vector3, horizon: THREE.Color) {
    this.hdri = { bg, env, sunDir: sunDir.clone(), horizon: horizon.clone() };
    this.dayLook = this.captureDay();
    if (this.time !== 'day') this.setTime(this.time, true);
  }

  /** Sharper 2k version of the photographed sky (arrives after the 1k one). */
  setHdriBg(bg: THREE.Texture) {
    if (!this.hdri) return;
    this.hdri.bg = bg;
    if (this.time === 'day') this.o.scene.background = bg;
  }

  setTown(town: Town | null, wetRoots: THREE.Object3D[]) {
    this.town = town;
    this.wetMats = [];
    const seen = new Set<THREE.Material>();
    for (const root of wetRoots)
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          const sm = m as THREE.MeshStandardMaterial;
          if (seen.has(m) || !sm.isMeshStandardMaterial || (m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial || m.userData.noWet) continue;
          seen.add(m);
          this.wetMats.push({ m: sm, r: sm.roughness, c: sm.color.clone() });
        }
      });
  }

  private skyEnv(key: string, elevDeg: number, azimuth: number, turbidity: number, rayleigh: number): THREE.Texture {
    const cached = this.envs.get(key);
    if (cached) return cached;
    const pmrem = new THREE.PMREMGenerator(this.o.renderer);
    const sc = new THREE.Scene();
    const s = new Sky();
    s.scale.setScalar(1000);
    const u = s.material.uniforms;
    u['turbidity'].value = turbidity; u['rayleigh'].value = rayleigh;
    u['mieCoefficient'].value = 0.008; u['mieDirectionalG'].value = 0.88;
    u['sunPosition'].value.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elevDeg), azimuth);
    sc.add(s);
    const env = pmrem.fromScene(sc, 0.03).texture;
    pmrem.dispose();
    this.envs.set(key, env);
    return env;
  }

  private nightEnv(): THREE.Texture {
    const cached = this.envs.get('night');
    if (cached) return cached;
    // dark blue sky with a faint sodium-orange glow near the horizon (light pollution)
    const sc = new THREE.Scene();
    const geo = new THREE.SphereGeometry(100, 32, 16);
    const col = new Float32Array(geo.attributes.position.count * 3);
    const top = new THREE.Color('#0b1a36'), hor = new THREE.Color('#5a3b22'), low = new THREE.Color('#0a0908');
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / 100;
      const c = y > 0 ? hor.clone().lerp(top, Math.pow(y, 0.45)) : hor.clone().lerp(low, Math.min(1, -y * 3));
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    sc.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const pmrem = new THREE.PMREMGenerator(this.o.renderer);
    const env = pmrem.fromScene(sc, 0.04).texture;
    pmrem.dispose();
    this.envs.set('night', env);
    return env;
  }

  setTime(t: TimeOfDay, force = false) {
    if (t === this.time && !force) return;
    this.time = t;
    const { scene, sky } = this.o;
    const azimuth = Math.atan2(this.dayLook.sunDir.x, this.dayLook.sunDir.z);
    this.stars.visible = t === 'night';
    if (t === 'day') {
      if (this.hdri) {
        sky.visible = false;
        scene.background = this.hdri.bg;
        scene.environment = this.hdri.env;
      } else {
        sky.visible = true;
        scene.background = null;
        this.skyUniforms['sunPosition'].value = this.dayLook.sunDir.clone();
        scene.environment = this.skyEnv('day', 26, azimuth, 6, 1.6);
      }
    } else if (t === 'sunset') {
      sky.visible = true;
      scene.background = null;
      const u = this.skyUniforms;
      u['turbidity'].value = 9; u['rayleigh'].value = 3; u['mieCoefficient'].value = 0.008; u['mieDirectionalG'].value = 0.88;
      (u['sunPosition'].value as THREE.Vector3).setFromSphericalCoords(1, THREE.MathUtils.degToRad(86), azimuth);
      scene.environment = this.skyEnv('sunset', 4, azimuth, 9, 3);
    } else {
      sky.visible = false;
      scene.background = new THREE.Color('#081022');
      scene.environment = this.nightEnv();
    }
  }

  private lookFor(t: TimeOfDay): Look {
    const d = this.dayLook;
    if (t === 'day') return d;
    const az = Math.atan2(d.sunDir.x, d.sunDir.z);
    if (t === 'sunset') {
      return {
        sunColor: new THREE.Color('#ffbf85'), sunI: 1.9, sunDir: new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(84), az),
        hemiSky: new THREE.Color('#f3d2b4'), hemiGround: new THREE.Color('#3f3a35'), hemiI: 0.4,
        exposure: 0.82, envI: 0.6, bgI: 1, fog: new THREE.Color('#c9a58c'), fogNear: 110, fogFar: 500, night: 0.35,
      };
    }
    return {
      sunColor: new THREE.Color('#a9bfe8'), sunI: 0.55, sunDir: new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(35), az + Math.PI * 0.8),
      hemiSky: new THREE.Color('#4a5f8f'), hemiGround: new THREE.Color('#2a2118'), hemiI: 0.6,
      exposure: 1.3, envI: 0.9, bgI: 1, fog: new THREE.Color('#111b2e'), fogNear: 35, fogFar: 260, night: 1,
    };
  }

  update(dt: number, camera: THREE.Camera, focus: THREE.Vector3) {
    const o = this.o;
    this.rainAmt += ((this.rain ? 1 : 0) - this.rainAmt) * Math.min(1, dt * 0.8);
    this.wet += ((this.rain ? 1 : 0) - this.wet) * Math.min(1, dt * (this.rain ? 0.22 : 0.05)); // wets in ~6 s, dries in ~30 s
    const L = this.lookFor(this.time);
    const r = this.rainAmt;
    const fog = o.scene.fog as THREE.Fog;

    o.sun.color.copy(L.sunColor);
    o.sun.intensity = L.sunI * (1 - 0.65 * r);
    o.sunDir.copy(L.sunDir);
    o.hemi.color.copy(L.hemiSky);
    o.hemi.groundColor.copy(L.hemiGround);
    o.hemi.intensity = L.hemiI * (1 + 0.6 * r);
    o.renderer.toneMappingExposure = L.exposure;
    o.scene.environmentIntensity = L.envI * (1 - 0.25 * r);
    o.scene.backgroundIntensity = L.bgI * (1 - 0.45 * r);
    const rainFog = this.time === 'night' ? new THREE.Color('#121822') : new THREE.Color('#8e969d');
    fog.color.copy(L.fog).lerp(rainFog, r * 0.75);
    fog.near = THREE.MathUtils.lerp(L.fogNear, 25, r);
    fog.far = THREE.MathUtils.lerp(L.fogFar, 260, r);
    this.town?.setNight(L.night);
    this.night = L.night;

    // wet streets: darker and glossier (they reflect the sky and the lamps)
    for (const w of this.wetMats) {
      w.m.roughness = w.r * (1 - 0.62 * this.wet);
      w.m.color.copy(w.c).multiplyScalar(1 - 0.3 * this.wet);
    }

    // real lights follow the nearest street lamps at night
    this.lightTimer -= dt;
    const lamps = this.town?.lampPositions ?? [];
    if (this.lightTimer <= 0 && lamps.length) {
      this.lightTimer = 0.5;
      const near = lamps.slice().sort((a, b) => a.distanceToSquared(focus) - b.distanceToSquared(focus));
      this.lights.forEach((l, i) => near[i] && l.position.copy(near[i]));
    }
    for (const l of this.lights) l.intensity = L.night * 90;

    // rain streaks
    this.drops.visible = r > 0.02;
    if (this.drops.visible) {
      (this.drops.material as THREE.LineBasicMaterial).opacity = r * (this.time === 'night' ? 0.5 : 0.38);
      const cp = camera.position;
      const N = this.dropSeed.length / 3;
      const fall = 13 * dt, wind = 1.2;
      for (let i = 0; i < N; i++) {
        let y = this.dropSeed[i * 3 + 1] - fall;
        if (y < 0) y += 18;
        this.dropSeed[i * 3 + 1] = y;
        this.dropSeed[i * 3] += wind * dt * 0.3;
        if (this.dropSeed[i * 3] > 18) this.dropSeed[i * 3] -= 36;
        const x = cp.x + this.dropSeed[i * 3], z = cp.z + this.dropSeed[i * 3 + 2], yy = Math.max(0, cp.y - 6) + y;
        this.dropPos.set([x, yy, z, x + wind * 0.04, yy - 0.55, z], i * 6);
      }
      (this.drops.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}
