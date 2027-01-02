/**
 * Post-processing with pmndrs `postprocessing` (+ N8AO for ambient occlusion).
 *
 * All screen effects run merged in ONE EffectPass (bloom, ACES tone mapping, film colour grade, vignette, SMAA),
 * instead of a chain of full-screen passes — cheaper, so even economy mode on a computer gets bloom and grading.
 * The HUD-like 3D labels (uiScene) are drawn afterwards, straight onto the screen, so they stay crisp.
 */
import * as THREE from 'three';
import {
  BlendFunction, BloomEffect, EffectComposer, EffectPass, Effect, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

/** the film look from before (warm lift, golden gain, a little saturation and contrast), as a mergeable Effect */
class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', /* glsl */ `
      uniform vec3 uLift; uniform vec3 uGain; uniform float uSaturation; uniform float uContrast;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        // the grade was tuned on display (sRGB) values: grade there, then return to linear for the final output
        vec3 c = pow(clamp(inputColor.rgb, 0.0, 1.0), vec3(1.0 / 2.2));
        vec3 col = c * uGain + uLift * (1.0 - c);
        float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(l), col, uSaturation);
        col = (col - 0.5) * uContrast + 0.5;
        outputColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(2.2)), inputColor.a);
      }`, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, THREE.Uniform>([
        ['uLift', new THREE.Uniform(new THREE.Vector3(0.01, 0.005, 0.0))],
        ['uGain', new THREE.Uniform(new THREE.Vector3(1.0, 0.97, 0.92))],
        ['uSaturation', new THREE.Uniform(1.06)],
        ['uContrast', new THREE.Uniform(1.08)],
      ]),
    });
  }
}

export interface Post {
  render(dt: number): void;
  setSize(w: number, h: number): void;
  /** 0 = day … 1 = night: lamps and signs glow more after dark */
  setNight(k: number): void;
  dispose(): void;
  readonly ao: boolean;
}

export function makePost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, uiScene: THREE.Scene, camera: THREE.PerspectiveCamera, opts: { ao: boolean; smaa: boolean }): Post {
  const exposure = renderer.toneMappingExposure;
  // tone mapping moves into the effect pass (it must come after bloom)
  renderer.toneMapping = THREE.NoToneMapping;
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  composer.addPass(new RenderPass(scene, camera));
  // N8AO works in drawing-buffer pixels: on a screen scaled by 125 % (devicePixelRatio 1.25) the CSS size is 0.8×
  // the buffer, and an AO computed at the CSS size lands shifted towards a corner — dark "shadows" of people and
  // objects a metre or two away from them. Always size it from the renderer's drawing buffer.
  const buf = (): [number, number] => { const v = renderer.getDrawingBufferSize(new THREE.Vector2()); return [v.x, v.y]; };
  const [w, h] = buf();
  let n8: N8AOPostPass | null = null;
  if (opts.ao) {
    // soft darkening in corners, under eaves and where walls meet the ground (half resolution: fast)
    n8 = new N8AOPostPass(scene, camera, w, h);
    n8.configuration.aoRadius = 1.6;
    n8.configuration.distanceFalloff = 0.8;
    n8.configuration.intensity = 1.6;
    n8.configuration.halfRes = true;
    n8.configuration.gammaCorrection = false;
    n8.setQualityMode('Medium');
    composer.addPass(n8);
  }
  const bloom = new BloomEffect({ luminanceThreshold: 0.85, luminanceSmoothing: 0.2, intensity: 0.35, mipmapBlur: true, radius: 0.6 });
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const effects: Effect[] = [bloom, tone, new GradeEffect(), new VignetteEffect({ offset: 0.35, darkness: 0.42 })];
  if (opts.smaa) effects.push(new SMAAEffect({ preset: SMAAPreset.MEDIUM }));
  const pass = new EffectPass(camera, ...effects);
  composer.addPass(pass);
  // the ACES curve reads three's toneMappingExposure uniform, so renderer.toneMappingExposure still sets exposure

  return {
    ao: !!n8,
    render(dt) {
      composer.render(dt);
      // labels on top, untouched by the effects
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(uiScene, camera);
      renderer.autoClear = true;
    },
    setSize(w2, h2) { composer.setSize(w2, h2); const [bw, bh] = buf(); n8?.setSize(bw, bh); },
    setNight(k) {
      bloom.intensity = 0.3 + k * 0.9;
      bloom.luminanceMaterial.threshold = 0.9 - k * 0.3;
    },
    dispose() {
      composer.dispose();
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = exposure;
    },
  };
}
