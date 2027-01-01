/**
 * Particle effects with three.quarks (one batched renderer: every system shares a few draw calls).
 *  - steam rising from the noodle and coffee shops near the cat
 *  - rain splashes hopping on the ground around the cat
 *  - confetti when the takraw ball goes in, dust when the drum is beaten, coin sparkle on a sale
 */
import * as THREE from 'three';
import {
  BatchedRenderer, ParticleSystem, RenderMode, ConstantValue, IntervalValue, ConstantColor, RandomColor, ColorOverLife, SizeOverLife,
  PiecewiseBezier, Bezier, Gradient, ConeEmitter, SphereEmitter, ApplyForce, Vector3 as QV3, Vector4 as QV4,
} from 'three.quarks';

function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function squareTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 16;
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(2, 4, 12, 8);
  return new THREE.CanvasTexture(c);
}

export class Fx {
  readonly batch = new BatchedRenderer();
  private steams: ParticleSystem[] = [];
  private rain: ParticleSystem;
  private confetti: ParticleSystem;
  private dust: ParticleSystem;
  private sparkle: ParticleSystem;
  private steamT = 0;
  /** open food shops: where steam may rise (set by the business game) */
  steamSpots: (() => Array<{ x: number; y: number; z: number }>) | null = null;

  constructor(private scene: THREE.Scene, high: boolean) {
    scene.add(this.batch);
    const soft = dotTexture();
    const additive = (map: THREE.Texture, blending: THREE.Blending = THREE.NormalBlending) =>
      new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending, toneMapped: false });
    const smokeMat = additive(soft);

    // steam: slow, widening white puffs
    for (let i = 0; i < (high ? 6 : 3); i++) {
      const ps = new ParticleSystem({
        duration: 5, looping: true, worldSpace: true,
        startLife: new IntervalValue(1.6, 2.6), startSpeed: new IntervalValue(0.35, 0.6), startSize: new IntervalValue(0.18, 0.3),
        startColor: new ConstantColor(new QV4(1, 1, 1, 0.35)), emissionOverTime: new ConstantValue(6),
        shape: new ConeEmitter({ radius: 0.12, angle: 0.25 }), material: smokeMat, renderMode: RenderMode.BillBoard, maxParticle: 40,
      } as ConstructorParameters<typeof ParticleSystem>[0]);
      ps.addBehavior(new SizeOverLife(new PiecewiseBezier([[new Bezier(1, 1.8, 2.6, 3.2), 0]])));
      ps.addBehavior(new ColorOverLife(new Gradient([[new QV3(1, 1, 1), 0], [new QV3(0.95, 0.95, 0.95), 1]], [[0.0, 0], [0.4, 0.2], [0, 1]])));
      ps.emitter.rotation.x = -Math.PI / 2; // cone points up
      ps.emitter.visible = false;
      ps.pause();
      scene.add(ps.emitter); this.batch.addSystem(ps);
      this.steams.push(ps);
    }

    // rain splashes: tiny droplets hopping up from the ground in a ring around the cat
    this.rain = new ParticleSystem({
      duration: 1, looping: true, worldSpace: true,
      startLife: new IntervalValue(0.18, 0.32), startSpeed: new IntervalValue(0.6, 1.2), startSize: new IntervalValue(0.03, 0.06),
      startColor: new ConstantColor(new QV4(0.8, 0.88, 1, 0.55)), emissionOverTime: new ConstantValue(0),
      shape: new ConeEmitter({ radius: 9, angle: 0.5, thickness: 1 }), material: smokeMat, renderMode: RenderMode.BillBoard, maxParticle: high ? 600 : 250,
    } as ConstructorParameters<typeof ParticleSystem>[0]);
    this.rain.addBehavior(new ApplyForce(new QV3(0, -1, 0), new ConstantValue(9)));
    this.rain.emitter.rotation.x = -Math.PI / 2;
    scene.add(this.rain.emitter); this.batch.addSystem(this.rain);

    // confetti: a colourful burst that tumbles down
    this.confetti = new ParticleSystem({
      duration: 0.2, looping: false, worldSpace: true,
      startLife: new IntervalValue(1.4, 2.4), startSpeed: new IntervalValue(3, 6), startSize: new IntervalValue(0.08, 0.14),
      startRotation: new IntervalValue(0, Math.PI * 2),
      startColor: new RandomColor(new QV4(1, 0.25, 0.2, 1), new QV4(0.25, 0.6, 1, 1)),
      emissionOverTime: new ConstantValue(0), emissionBursts: [{ time: 0, count: new ConstantValue(high ? 120 : 60), cycle: 1, interval: 0.01, probability: 1 }],
      shape: new ConeEmitter({ radius: 0.3, angle: 0.6 }), material: additive(squareTexture()), renderMode: RenderMode.BillBoard, maxParticle: 150,
    } as ConstructorParameters<typeof ParticleSystem>[0]);
    this.confetti.addBehavior(new ApplyForce(new QV3(0, -1, 0), new ConstantValue(4)));
    this.confetti.emitter.rotation.x = -Math.PI / 2;
    this.confetti.stop();
    scene.add(this.confetti.emitter); this.batch.addSystem(this.confetti);

    // dust: a low brown puff (the drum being beaten)
    this.dust = new ParticleSystem({
      duration: 0.2, looping: false, worldSpace: true,
      startLife: new IntervalValue(0.6, 1.1), startSpeed: new IntervalValue(0.4, 1.1), startSize: new IntervalValue(0.25, 0.45),
      startColor: new ConstantColor(new QV4(0.85, 0.75, 0.6, 0.35)),
      emissionOverTime: new ConstantValue(0), emissionBursts: [{ time: 0, count: new ConstantValue(18), cycle: 1, interval: 0.01, probability: 1 }],
      shape: new SphereEmitter({ radius: 0.5 }), material: smokeMat, renderMode: RenderMode.BillBoard, maxParticle: 30,
    } as ConstructorParameters<typeof ParticleSystem>[0]);
    this.dust.addBehavior(new SizeOverLife(new PiecewiseBezier([[new Bezier(1, 1.5, 2, 2.4), 0]])));
    this.dust.addBehavior(new ColorOverLife(new Gradient([[new QV3(1, 1, 1), 0], [new QV3(1, 1, 1), 1]], [[1, 0], [0, 1]])));
    this.dust.stop();
    scene.add(this.dust.emitter); this.batch.addSystem(this.dust);

    // gold sparkle: a customer paid at your shop
    this.sparkle = new ParticleSystem({
      duration: 0.2, looping: false, worldSpace: true,
      startLife: new IntervalValue(0.5, 0.9), startSpeed: new IntervalValue(0.6, 1.4), startSize: new IntervalValue(0.06, 0.12),
      startColor: new ConstantColor(new QV4(1, 0.85, 0.3, 1)),
      emissionOverTime: new ConstantValue(0), emissionBursts: [{ time: 0, count: new ConstantValue(14), cycle: 1, interval: 0.01, probability: 1 }],
      shape: new SphereEmitter({ radius: 0.2 }), material: additive(soft, THREE.AdditiveBlending), renderMode: RenderMode.BillBoard, maxParticle: 30,
    } as ConstructorParameters<typeof ParticleSystem>[0]);
    this.sparkle.addBehavior(new ApplyForce(new QV3(0, 1, 0), new ConstantValue(0.6)));
    this.sparkle.stop();
    scene.add(this.sparkle.emitter); this.batch.addSystem(this.sparkle);
  }

  private burst(ps: ParticleSystem, x: number, y: number, z: number) {
    ps.emitter.position.set(x, y, z);
    ps.emitter.updateMatrixWorld(true);
    ps.restart();
    ps.play();
  }
  goal(x: number, y: number, z: number) { this.burst(this.confetti, x, y, z); }
  drum(x: number, y: number, z: number) { this.burst(this.dust, x, y, z); }
  sale(x: number, y: number, z: number) { this.burst(this.sparkle, x, y, z); }

  update(dt: number, cat: THREE.Vector3, rain: number) {
    // rain splashes follow the cat
    this.rain.emitter.position.set(cat.x, 0.1, cat.z);
    this.rain.emissionOverTime = new ConstantValue(rain > 0.05 ? rain * 260 : 0);
    // steam: hand the emitters to the nearest open food shops every couple of seconds
    this.steamT -= dt;
    if (this.steamT <= 0 && this.steamSpots) {
      this.steamT = 2;
      const spots = this.steamSpots().map((s) => ({ s, d: Math.hypot(s.x - cat.x, s.z - cat.z) })).filter((e) => e.d < 40).sort((a, b) => a.d - b.d);
      this.steams.forEach((ps, i) => {
        const e = spots[i];
        if (e) { ps.emitter.position.set(e.s.x, e.s.y, e.s.z); ps.emitter.visible = true; if (ps.paused) ps.play(); }
        else if (!ps.paused) { ps.pause(); ps.emitter.visible = false; }
      });
    }
    this.batch.update(Math.min(dt, 0.05));
  }
}
