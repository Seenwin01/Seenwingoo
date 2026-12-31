import * as THREE from 'three';

/**
 * A small procedural cat built from primitives.
 * Gait: cats walk in a lateral sequence (left hind → left fore → right hind → right fore),
 * each leg a quarter cycle apart. Leg phase advances with distance travelled, so paws
 * don't slide and the cat never "hops" — at higher speed the stride lengthens slightly.
 */
export class Cat {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private head = new THREE.Group();
  private tail: THREE.Object3D[] = [];
  private legs: Array<{ hip: THREE.Group; lower: THREE.Group; offset: number; front: boolean }> = [];
  private phase = 0;
  private time = 0;
  private speedSmoothed = 0;

  constructor() {
    const fur = new THREE.MeshStandardMaterial({ color: '#b5651f', roughness: 0.9 });
    const furDark = new THREE.MeshStandardMaterial({ color: '#7a3f14', roughness: 0.9 });
    const cream = new THREE.MeshStandardMaterial({ color: '#f3e3c8', roughness: 0.95 });
    const dark = new THREE.MeshStandardMaterial({ color: '#1d1a18', roughness: 0.4 });
    const pink = new THREE.MeshStandardMaterial({ color: '#e59a9a', roughness: 0.8 });

    this.root.add(this.body);
    this.body.position.y = 0.34;

    // torso (stretched sphere) + belly
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), fur);
    torso.scale.set(1, 0.85, 2.0);
    torso.castShadow = true;
    this.body.add(torso);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), cream);
    belly.scale.set(0.9, 0.7, 1.7);
    belly.position.set(0, -0.05, 0.02);
    this.body.add(belly);
    // tabby stripes
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.018, 6, 14, Math.PI), furDark);
      s.rotation.set(0, Math.PI / 2, Math.PI / 2);
      s.scale.set(1, 1, 0.85);
      s.position.set(0, 0.02, -0.2 + i * 0.13);
      s.rotation.z = Math.PI;
      this.body.add(s);
    }

    // head
    this.head.position.set(0, 0.16, 0.38);
    this.body.add(this.head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.14, 18, 14), fur);
    skull.scale.set(1.05, 0.95, 0.95);
    skull.castShadow = true;
    this.head.add(skull);
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), cream);
    muzzle.scale.set(1.2, 0.8, 0.9);
    muzzle.position.set(0, -0.04, 0.1);
    this.head.add(muzzle);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), pink);
    nose.position.set(0, -0.015, 0.165);
    this.head.add(nose);
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.12, 4), fur);
      ear.position.set(sx * 0.075, 0.12, -0.01);
      ear.rotation.set(-0.15, 0, sx * -0.25);
      this.head.add(ear);
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.07, 4), pink);
      inner.position.set(sx * 0.075, 0.115, 0.012);
      inner.rotation.copy(ear.rotation);
      this.head.add(inner);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), dark);
      eye.position.set(sx * 0.055, 0.025, 0.12);
      eye.scale.set(1, 1.25, 0.6);
      this.head.add(eye);
    }

    // legs: [x, z, phase offset] — lateral sequence LH 0, LF .25, RH .5, RF .75
    const legDefs: Array<[number, number, number, boolean]> = [
      [-0.1, -0.24, 0.0, false],
      [-0.1, 0.24, 0.25, true],
      [0.1, -0.24, 0.5, false],
      [0.1, 0.24, 0.75, true],
    ];
    for (const [x, z, offset, front] of legDefs) {
      const hip = new THREE.Group();
      hip.position.set(x, -0.06, z);
      this.body.add(hip);
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.16, 8), fur);
      upper.position.y = -0.08;
      upper.castShadow = true;
      hip.add(upper);
      const lower = new THREE.Group();
      lower.position.y = -0.16;
      hip.add(lower);
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.032, 0.12, 8), fur);
      shin.position.y = -0.06;
      shin.castShadow = true;
      lower.add(shin);
      const paw = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), cream);
      paw.scale.set(1, 0.6, 1.3);
      paw.position.set(0, -0.125, 0.012);
      lower.add(paw);
      this.legs.push({ hip, lower, offset, front });
    }

    // tail: chain of segments that sway
    let parent: THREE.Object3D = this.body;
    const base = new THREE.Group();
    base.position.set(0, 0.06, -0.38);
    this.body.add(base);
    parent = base;
    for (let i = 0; i < 7; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, 0, i === 0 ? 0 : -0.07);
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.035 - i * 0.002, 8, 6), i % 2 ? furDark : fur);
      m.scale.set(1, 1, 1.6);
      m.castShadow = true;
      seg.add(m);
      parent.add(seg);
      this.tail.push(seg);
      parent = seg;
    }
  }

  /**
   * @param dt seconds
   * @param speed metres/second actually moved this frame
   */
  update(dt: number, speed: number) {
    this.time += dt;
    this.speedSmoothed += (speed - this.speedSmoothed) * Math.min(1, dt * 10);
    const v = this.speedSmoothed;
    const moving = v > 0.05;
    // stride length grows a little with speed (walk ≈ 0.45 m, trot ≈ 0.9 m per full cycle)
    const stride = 0.45 + Math.min(v, 7) * 0.08;
    this.phase = (this.phase + (v * dt) / stride) % 1;
    const amp = moving ? Math.min(0.75, 0.35 + v * 0.06) : 0;

    for (const leg of this.legs) {
      const p = ((this.phase + leg.offset) % 1) * Math.PI * 2;
      // forward swing while lifted, push back while on the ground
      const swing = Math.sin(p) * amp;
      leg.hip.rotation.x = leg.front ? -swing : -swing * 0.9;
      const lift = Math.max(0, Math.cos(p)) * amp; // knee bends only during the swing
      leg.lower.rotation.x = leg.front ? lift * 0.9 : -lift * 1.1;
    }

    // body: subtle bob at twice the step rate, a slight roll, crouch a bit when running
    const bob = moving ? Math.abs(Math.sin(this.phase * Math.PI * 4)) * 0.012 * (1 + v * 0.15) : 0;
    const breathe = Math.sin(this.time * 2.2) * 0.004;
    this.body.position.y = 0.34 + bob + breathe - Math.min(v, 7) * 0.006;
    this.body.rotation.z = moving ? Math.sin(this.phase * Math.PI * 2) * 0.025 : 0;
    // head stays level (cats stabilise their head), with an idle look-around
    this.head.rotation.x = -bob * 2;
    this.head.rotation.y = moving ? 0 : Math.sin(this.time * 0.6) * 0.35;

    // tail: raised when walking, lazy S-curve sway when idle
    const raise = moving ? 0.55 : 0.25;
    this.tail.forEach((seg, i) => {
      const t = this.time * (moving ? 3.2 : 1.6) - i * 0.55;
      seg.rotation.x = i === 0 ? -raise : -raise * 0.25 + Math.sin(t) * 0.04;
      seg.rotation.y = Math.sin(t) * (moving ? 0.12 : 0.22);
    });
  }
}
