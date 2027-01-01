/**
 * Loading .glb models made with scripts/optimize-glb.mjs (glTF Transform + meshopt compression).
 * Not used by the city yet: it is ready for the first licensed building / people / vehicle models.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

let loader: GLTFLoader | null = null;
export async function loadModel(url: string): Promise<THREE.Group> {
  if (!loader) { loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder); }
  const gltf = await loader.loadAsync(url);
  gltf.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return gltf.scene;
}
