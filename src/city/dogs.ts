/**
 * Soi dogs (หมาซอย) — the ones that sleep in front of every Thai shophouse.
 * They doze flat out (slow breathing, an ear twitch now and then), lift their heads and watch the
 * cat when it comes near, and bark if it gets too close or pounces nearby. Simple rigid parts,
 * no skinning: they mostly lie still, which is exactly what real soi dogs do.
 */
import * as THREE from 'three';
import type { CollisionGrid } from './cityGeometry';
import type { Town } from './plaza';

type State = 'sleep' | 'alert' | 'bark';

interface Dog {
  root: THREE.Group; body: THREE.Mesh; head: THREE.Group; earL: THREE.Mesh; earR: THREE.Mesh; tail: THREE.Group;
  x: number; z: number; yaw: number; state: State; timer: number; cool: number; look: number; lift: number; phase: number;
}

const COATS: Array<[string, string]> = [['#c9955a', '#e8d2b0'], ['#2b2724', '#4a423b'], ['#e9e2d6', '#c79a63'], ['#a8683a', '#d9b48a'], ['#7a6a5a', '#b5a58f']];

function makeDog(seed: number): Dog {
  const r = (k: number) => { const s = Math.sin(seed * 91.7 + k * 17.3) * 43758.5453; return s - Math.floor(s); };
  const [main, light] = COATS[Math.floor(r(1) * COATS.length)];
  const coat = new THREE.MeshStandardMaterial({ color: main, roughness: 0.95 });
  const belly = new THREE.MeshStandardMaterial({ color: light, roughness: 0.95 });
  const dark = new THREE.MeshStandardMaterial({ color: '#141210', roughness: 0.6 });
  const root = new THREE.Group();
  const S = 1.45; // big enough next to the (1.8x) cat
  root.scale.setScalar(S);
  // body lying on its side-ish (loaf): long ellipsoid
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), coat);
  body.scale.set(0.27, 0.19, 0.6);
  body.position.set(0, 0.16, 0);
  root.add(body);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), belly);
  chest.scale.set(0.22, 0.15, 0.24);
  chest.position.set(0, 0.12, 0.2);
  root.add(chest);
  // front legs stretched forward, hind legs tucked
  for (const s of [1, -1]) {
    const fl = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.22, 4, 6), belly);
    fl.rotation.x = Math.PI / 2;
    fl.position.set(s * 0.07, 0.04, 0.38);
    root.add(fl);
    const hind = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), coat);
    hind.scale.set(0.1, 0.12, 0.2);
    hind.position.set(s * 0.13, 0.1, -0.2);
    root.add(hind);
    const paw = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.12, 4, 6), belly);
    paw.rotation.x = Math.PI / 2;
    paw.position.set(s * 0.16, 0.03, -0.08);
    root.add(paw);
  }
  // head on a neck pivot
  const head = new THREE.Group();
  head.position.set(0, 0.22, 0.34);
  root.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 10), coat);
  skull.scale.set(0.17, 0.15, 0.18);
  skull.position.set(0, 0.02, 0.06);
  head.add(skull);
  const muzzle = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.08, 4, 8), belly);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, -0.01, 0.17);
  head.add(muzzle);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), dark);
  nose.position.set(0, 0.0, 0.235);
  head.add(nose);
  for (const s of [1, -1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 5), dark);
    eye.position.set(s * 0.045, 0.045, 0.135);
    eye.name = 'eye';
    head.add(eye);
  }
  const earGeo = new THREE.ConeGeometry(0.04, 0.1, 4);
  const earL = new THREE.Mesh(earGeo, coat), earR = new THREE.Mesh(earGeo, coat);
  earL.position.set(0.055, 0.1, 0.03); earR.position.set(-0.055, 0.1, 0.03);
  earL.rotation.z = -0.25; earR.rotation.z = 0.25;
  head.add(earL, earR);
  // curled tail
  const tail = new THREE.Group();
  tail.position.set(0, 0.16, -0.3);
  const t1 = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.025, 6, 10, Math.PI * 1.2), coat);
  t1.rotation.y = Math.PI / 2;
  tail.add(t1);
  root.add(tail);
  // collar on some
  if (r(4) < 0.5) {
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.012, 5, 14), new THREE.MeshStandardMaterial({ color: r(5) < 0.5 ? '#b3261e' : '#1f5fa8', roughness: 0.5 }));
    collar.position.set(0, 0.19, 0.3);
    collar.rotation.x = Math.PI / 2 - 0.5;
    root.add(collar);
  }
  // soft contact shadow
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.5, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.28, depthWrite: false }));
  shadow.scale.set(0.5, 1, 0.9);
  shadow.position.y = 0.01;
  root.add(shadow);
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m !== shadow) m.castShadow = true; });
  return { root, body, head, earL, earR, tail, x: 0, z: 0, yaw: 0, state: 'sleep', timer: 0, cool: 0, look: 0, lift: 0, phase: r(3) * 10 };
}

export class Dogs {
  readonly group = new THREE.Group();
  private dogs: Dog[] = [];
  /** called when a dog barks (distance to the cat, dog position) */
  onBark: ((dist: number, x: number, z: number) => void) | null = null;
  barks = 0;

  constructor(grid: CollisionGrid, town: Town | null, centre: THREE.Vector2, count: number, avoid: (x: number, z: number) => boolean, ground: (x: number, z: number) => number) {
    const spots: Array<[number, number, number]> = [];
    const fronts = (town?.shopFronts ?? []).slice().sort((a, b) => Math.hypot(a.x - centre.x, a.z - centre.y) - Math.hypot(b.x - centre.x, b.z - centre.y));
    for (const f of fronts) {
      if (spots.length >= count) break;
      const x = f.x + f.nx * 0.9, z = f.z + f.nz * 0.9;
      if (Math.hypot(x - centre.x, z - centre.y) > 150 || Math.hypot(x - centre.x, z - centre.y) < 14) continue;
      if (grid.blocked(x, z, 0.6) || grid.onRoad(x, z) || avoid(x, z)) continue;
      if (spots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 30)) continue;
      // lie along the shop front, sometimes the other way round
      const yaw = Math.atan2(-f.nz, f.nx) + (spots.length % 2 ? Math.PI : 0);
      spots.push([x, z, yaw]);
    }
    spots.forEach(([x, z, yaw], i) => {
      const d = makeDog(i * 7 + 3);
      d.x = x; d.z = z; d.yaw = yaw;
      d.root.position.set(x, ground(x, z), z);
      d.root.rotation.y = yaw;
      this.group.add(d.root);
      this.dogs.push(d);
    });
  }

  hit(x: number, z: number, r: number) {
    for (const d of this.dogs) if (Math.hypot(d.x - x, d.z - z) < 0.55 + r) return true;
    return false;
  }

  stats() { return { dogs: this.dogs.length, states: this.dogs.map((d) => d.state), pos: this.dogs.map((d) => [Math.round(d.x * 10) / 10, Math.round(d.z * 10) / 10]), barks: this.barks }; }

  update(dt: number, cat: THREE.Vector3, catFast: boolean) {
    for (const d of this.dogs) {
      d.phase += dt;
      d.cool -= dt;
      const dx = cat.x - d.x, dz = cat.z - d.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 60) continue;
      // state machine
      if (d.state === 'sleep') {
        if (dist < 4.5 || (catFast && dist < 7)) { d.state = 'alert'; d.timer = 0; }
      } else if (d.state === 'alert') {
        d.timer += dt;
        if ((dist < 2.0 || (catFast && dist < 3.2)) && d.cool <= 0) { d.state = 'bark'; d.timer = 0; d.cool = 6; this.barks++; this.onBark?.(dist, d.x, d.z); }
        else if (dist > 8 && d.timer > 3) d.state = 'sleep';
      } else {
        d.timer += dt;
        if (d.timer > 1.2) { d.state = 'alert'; d.timer = 0; }
      }
      // pose
      const wantLift = d.state === 'sleep' ? 0 : 1;
      d.lift += (wantLift - d.lift) * Math.min(1, dt * 4);
      // look at the cat (in the dog's own frame), limited neck turn
      const local = Math.atan2(dx, dz) - d.yaw;
      const wantLook = d.state === 'sleep' ? 0 : THREE.MathUtils.clamp(Math.atan2(Math.sin(local), Math.cos(local)), -1.3, 1.3);
      d.look += (wantLook - d.look) * Math.min(1, dt * 5);
      const bob = d.state === 'bark' ? Math.abs(Math.sin(d.timer * 18)) * 0.25 : 0;
      d.head.position.y = 0.13 + d.lift * 0.11;
      d.head.rotation.set(0.35 * (1 - d.lift) - bob, d.look, 0);
      // breathing: slow when asleep, a bit faster when watching
      const br = Math.sin(d.phase * (d.state === 'sleep' ? 1.6 : 3)) * 0.012;
      d.body.scale.y = 0.19 + br;
      // ears: flat when asleep, up when alert, a twitch now and then
      const twitch = d.state === 'sleep' && Math.sin(d.phase * 0.7) > 0.985 ? 0.5 : 0;
      d.earL.rotation.x = d.earR.rotation.x = (1 - d.lift) * -0.9 + twitch;
      // tail: still when asleep, slow wag when watching
      d.tail.rotation.y = d.state === 'sleep' ? 0 : Math.sin(d.phase * 5) * 0.35;
    }
  }
}
