/**
 * Realistic cat eyes.
 *  - eyeball: a slightly flattened sphere, iris painted with planar UVs (no stretching): radial fibres, a golden
 *    collarette round the pupil, darker outer iris, a dark limbal ring and flecks, like a real cat's iris
 *  - pupil drawn in the shader: a vertical ellipse that narrows in daylight and opens wide at night, with a faint
 *    green-gold eyeshine (tapetum) after dark
 *  - cornea: a clear dome that only adds reflections of the real sky (additive, no white "cartoon" dot)
 *  - eyelids: fur-coloured upper and lower lids with a thin dark rim; they close for a blink
 *  - the inner corner (caruncle) and a faint tear line, typical of Persians
 */
import * as THREE from 'three';

export type EyeColour = 'copper' | 'green' | 'blue';

const PAL: Record<EyeColour, { inner: string; mid: string; outer: string; limbal: string; fleck: string; shine: THREE.Color }> = {
  green: { inner: '#c9b24e', mid: '#8ea33f', outer: '#5c7a31', limbal: '#1a2410', fleck: '#d8c46a', shine: new THREE.Color(0.35, 0.55, 0.25) },
  copper: { inner: '#e6ad4c', mid: '#cc7a26', outer: '#95501a', limbal: '#2a1408', fleck: '#f0c070', shine: new THREE.Color(0.55, 0.45, 0.2) },
  blue: { inner: '#b8d2e6', mid: '#6f9dcc', outer: '#3e6ca3', limbal: '#0e1c30', fleck: '#d4e6f4', shine: new THREE.Color(0.45, 0.2, 0.15) },
};

const rnd = (i: number) => { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };

/** 512 px iris: the centre of the texture is the pupil, the edge (r = 256) the limbus */
export function irisTexture(colour: EyeColour) {
  const P = PAL[colour];
  const n = 512, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const cx = n / 2;
  const gr = g.createRadialGradient(cx, cx, 0, cx, cx, cx);
  gr.addColorStop(0, P.inner); gr.addColorStop(0.28, P.inner); gr.addColorStop(0.45, P.mid); gr.addColorStop(0.78, P.outer);
  gr.addColorStop(0.9, P.outer); gr.addColorStop(0.97, P.limbal); gr.addColorStop(1, P.limbal);
  g.fillStyle = gr; g.fillRect(0, 0, n, n);
  // radial fibres (stroma): light and dark strands of varying length
  for (let i = 0; i < 900; i++) {
    const a = rnd(i) * Math.PI * 2, r0 = cx * (0.08 + rnd(i + 1) * 0.2), r1 = cx * (0.55 + rnd(i + 2) * 0.4);
    const light = rnd(i + 3) > 0.5;
    g.strokeStyle = light ? `rgba(255,240,190,${0.05 + rnd(i + 4) * 0.08})` : `rgba(20,25,10,${0.06 + rnd(i + 4) * 0.1})`;
    g.lineWidth = 0.6 + rnd(i + 5) * 1.6;
    g.beginPath();
    const wob = (rnd(i + 6) - 0.5) * 0.15;
    g.moveTo(cx + Math.cos(a) * r0, cx + Math.sin(a) * r0);
    g.quadraticCurveTo(cx + Math.cos(a + wob) * (r0 + r1) / 2, cx + Math.sin(a + wob) * (r0 + r1) / 2, cx + Math.cos(a) * r1, cx + Math.sin(a) * r1);
    g.stroke();
  }
  // collarette: a crinkled golden ring round the pupil
  g.strokeStyle = P.fleck; g.globalAlpha = 0.35; g.lineWidth = 5;
  g.beginPath();
  for (let i = 0; i <= 120; i++) { const a = (i / 120) * Math.PI * 2, r = cx * (0.3 + Math.sin(a * 11) * 0.02 + (rnd(i) - 0.5) * 0.03); g.lineTo(cx + Math.cos(a) * r, cx + Math.sin(a) * r); }
  g.stroke();
  // flecks and crypts
  for (let i = 0; i < 160; i++) {
    const a = rnd(i + 50) * Math.PI * 2, r = cx * (0.2 + rnd(i + 51) * 0.7);
    g.globalAlpha = 0.15 + rnd(i + 52) * 0.25;
    g.fillStyle = rnd(i + 53) > 0.6 ? P.fleck : P.limbal;
    g.beginPath(); g.ellipse(cx + Math.cos(a) * r, cx + Math.sin(a) * r, 1 + rnd(i + 54) * 3, 1 + rnd(i + 55) * 2, a, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
  // soft darkening at the very edge (the limbal ring blends into the lid shadow)
  const edge = g.createRadialGradient(cx, cx, cx * 0.86, cx, cx, cx);
  edge.addColorStop(0, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = edge; g.fillRect(0, 0, n, n);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export interface EyeRig {
  group: THREE.Group;
  /** 0 = open … 1 = closed */
  setBlink(k: number): void;
}

export interface Eyes {
  rigs: EyeRig[];
  /** 0 = bright day (slit) … 1 = dark night (round, with eyeshine) */
  setLight(dark: number): void;
  setColour(colour: EyeColour): void;
  /** fur colour of the lids */
  setLidColour(c: THREE.Color): void;
}

/**
 * Build both eyes on `head` (head-local metres, +z = face). `r` = eyeball radius.
 */
export function buildEyes(head: THREE.Object3D, colour: EyeColour, opts: { r: number; x: number; y: number; z: number; yaw: number }): Eyes {
  const { r } = opts;
  const u = { uPupil: { value: 0.18 }, uShine: { value: 0 }, uShineCol: { value: PAL[colour].shine.clone() } };
  const irisMat = new THREE.MeshStandardMaterial({ map: irisTexture(colour), roughness: 0.5, metalness: 0 });
  irisMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uPupil; uniform float uShine; uniform vec3 uShineCol;')
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec2 p = vMapUv - 0.5;
  // vertical pupil: narrow ellipse by day, nearly round at night; soft edge
  float d = length(vec2(p.x / max(0.02, uPupil * 0.42), p.y / 0.37));
  float pupil = 1.0 - smoothstep(0.88, 1.04, d);
  vec3 dark = mix(vec3(0.008, 0.007, 0.006), uShineCol, uShine * (1.0 - smoothstep(0.0, 0.9, d)));
  diffuseColor.rgb = mix(diffuseColor.rgb, dark, pupil);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec2 p2 = vMapUv - 0.5;
  float d2 = length(vec2(p2.x / max(0.02, uPupil * 0.42), p2.y / 0.37));
  totalEmissiveRadiance += uShineCol * uShine * 0.35 * (1.0 - smoothstep(0.5, 1.0, d2));
}`);
  };
  irisMat.customProgramCacheKey = () => 'cat-iris';

  // the clear cornea: reflections only (additive, black diffuse)
  const corneaMat = new THREE.MeshPhysicalMaterial({
    color: 0x000000, roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.2,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  // lids: fur-coloured, with a thin dark rim at the edge (vertex attribute aEdge)
  const lidU = { uRim: { value: new THREE.Color('#1c120d') } };
  const lidMat = new THREE.MeshStandardMaterial({ color: '#e8dcc8', roughness: 0.9 });
  lidMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, lidU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aEdge; varying float vEdge;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = aEdge;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRim; varying float vEdge;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uRim, smoothstep(0.55, 0.95, vEdge));');
  };
  lidMat.customProgramCacheKey = () => 'cat-lid';

  // eyeball with planar UVs on the front
  const ballGeo = new THREE.SphereGeometry(r, 40, 28);
  {
    const pa = ballGeo.getAttribute('position') as THREE.BufferAttribute, ua = ballGeo.getAttribute('uv') as THREE.BufferAttribute;
    // rotate so the pole is not in front, then planar-map x/y
    for (let i = 0; i < pa.count; i++) ua.setXY(i, pa.getX(i) / (2 * r * 0.92) + 0.5, pa.getY(i) / (2 * r * 0.92) + 0.5);
  }
  const corneaGeo = new THREE.SphereGeometry(r * 1.035, 32, 12, 0, Math.PI * 2, 0, Math.PI * 0.32).rotateX(Math.PI / 2);
  /** a lid cap round the eyeball: from the pole at +y (upper) or -y (lower) down to `theta` */
  const lidGeo = (theta: number, lower: boolean) => {
    const g = new THREE.SphereGeometry(r * 1.035, 32, 10, 0, Math.PI * 2, 0, theta);
    if (lower) g.rotateZ(Math.PI);
    const pa = g.getAttribute('position') as THREE.BufferAttribute;
    const edge = new Float32Array(pa.count);
    for (let i = 0; i < pa.count; i++) {
      const a = Math.acos(THREE.MathUtils.clamp((lower ? -pa.getY(i) : pa.getY(i)) / (r * 1.035), -1, 1));
      edge[i] = THREE.MathUtils.clamp(1 - (theta - a) / 0.22, 0, 1);
    }
    g.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1));
    return g;
  };
  const upperGeo = lidGeo(Math.PI * 0.42, false), lowerGeo = lidGeo(Math.PI * 0.38, true);
  const linerMat = new THREE.MeshStandardMaterial({ color: '#1f1510', roughness: 0.6 });
  const caruncle = new THREE.MeshStandardMaterial({ color: '#5a302c', roughness: 0.45 });

  const rigs: EyeRig[] = [];
  for (const sx of [1, -1]) {
    const group = new THREE.Group();
    group.position.set(sx * opts.x, opts.y, opts.z);
    group.rotation.set(0, sx * opts.yaw, 0);
    head.add(group);
    const ball = new THREE.Mesh(ballGeo, irisMat);
    ball.scale.set(1, 1, 0.82);
    group.add(ball);
    const cornea = new THREE.Mesh(corneaGeo, corneaMat);
    cornea.scale.set(1, 1, 0.82);
    cornea.renderOrder = 3;
    group.add(cornea);
    // the dark rim round the eye opening (the "eyeliner" every cat has)
    const liner = new THREE.Mesh(new THREE.TorusGeometry(r * 0.87, r * 0.075, 6, 40), linerMat);
    liner.position.z = r * 0.82 * 0.47;
    liner.scale.set(1.02, 0.98, 1);
    group.add(liner);
    // lids rotate about the eye's x axis: tilted a little forward so the top of the iris sits under the lid
    const upper = new THREE.Mesh(upperGeo, lidMat);
    const lower = new THREE.Mesh(lowerGeo, lidMat);
    upper.scale.set(1.02, 1, 0.86); lower.scale.set(1.02, 1, 0.86);
    group.add(upper, lower);
    // inner corner, towards the nose, and a short dark tear line below it
    const inner = new THREE.Mesh(new THREE.SphereGeometry(r * 0.13, 10, 8), caruncle);
    inner.position.set(-sx * r * 0.93, -r * 0.2, r * 0.3);
    inner.scale.set(1, 0.6, 0.6);
    group.add(inner);
    // open: upper rim ~33° above the centre, lower ~30° below (round Persian eyes); the sides stay narrower,
    // which gives the natural almond corners. Closed: both rims meet a little below the middle.
    const OPEN_U = -0.52, OPEN_L = 0.32;
    const setBlink = (k: number) => {
      upper.rotation.x = OPEN_U + k * 0.95;
      lower.rotation.x = OPEN_L - k * 0.52;
    };
    setBlink(0);
    rigs.push({ group, setBlink });
  }
  return {
    rigs,
    setLight(dark) {
      u.uPupil.value = THREE.MathUtils.lerp(0.27, 0.8, THREE.MathUtils.clamp(dark, 0, 1));
      u.uShine.value = Math.max(0, dark - 0.5) * 0.45;
    },
    setColour(c) {
      irisMat.map?.dispose();
      irisMat.map = irisTexture(c);
      irisMat.needsUpdate = true;
      u.uShineCol.value.copy(PAL[c].shine);
    },
    setLidColour(c) { lidMat.color.copy(c); },
  };
}
