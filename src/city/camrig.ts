/**
 * The follow camera:
 *  - camera-controls does the smoothing (rotate, dolly and follow all ease with the same time constant) and
 *    keeps the camera out of buildings with near-plane raycasts against the real building meshes;
 *  - three-mesh-bvh makes those raycasts cheap (a BVH per building tile, first hit only);
 *  - tween.js eases the switch between the follow camera and the cat's-eye view.
 * The game's own drag / wheel / touch input still sets yaw, pitch and distance; camera-controls gets no DOM.
 */
import * as THREE from 'three';
import CameraControls from 'camera-controls';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';
import { Easing, Group as TweenGroup, Tween } from '@tweenjs/tween.js';

THREE.Mesh.prototype.raycast = acceleratedRaycast;
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
CameraControls.install({
  THREE: {
    Vector2: THREE.Vector2, Vector3: THREE.Vector3, Vector4: THREE.Vector4, Quaternion: THREE.Quaternion, Matrix4: THREE.Matrix4,
    Spherical: THREE.Spherical, Box3: THREE.Box3, Sphere: THREE.Sphere, Raycaster: THREE.Raycaster,
  },
});

export const tweens = new TweenGroup();

export class CameraRig {
  readonly cc: CameraControls;
  private fp = { k: 0 };
  private fpTween: Tween<{ k: number }> | null = null;
  private tpPos = new THREE.Vector3();
  private tpTarget = new THREE.Vector3();
  private qa = new THREE.Quaternion();
  private qb = new THREE.Quaternion();
  private m = new THREE.Matrix4();
  colliders = 0;

  constructor(private camera: THREE.PerspectiveCamera) {
    this.cc = new CameraControls(camera); // no DOM element: the game feeds it yaw / pitch / distance
    this.cc.smoothTime = 0.09;
    this.cc.draggingSmoothTime = 0.05;
    this.cc.minDistance = 0.6;
    this.cc.maxDistance = 60;
    this.cc.minPolarAngle = 0.2;
    this.cc.maxPolarAngle = Math.PI / 2 - 0.02;
  }

  /** buildings, the city wall and temples block the camera: build a BVH for each (after tiling) */
  setColliders(roots: THREE.Object3D[]) {
    const list: THREE.Mesh[] = [];
    for (const r of roots) r.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.userData.camCollide && mesh.geometry && !(mesh as unknown as THREE.InstancedMesh).isInstancedMesh) {
        if (!mesh.geometry.boundsTree) mesh.geometry.computeBoundsTree();
        list.push(mesh);
      }
    });
    this.cc.colliderMeshes = list;
    this.colliders = list.length;
  }

  /** first-person blend: eased by tween.js over ~0.45 s */
  setFirstPerson(on: boolean) {
    this.fpTween?.stop();
    this.fpTween = new Tween(this.fp, tweens).to({ k: on ? 1 : 0 }, 450).easing(Easing.Cubic.InOut).start();
  }
  get firstPersonAmount() { return this.fp.k; }

  /** place the camera: orbit `target` at yaw / pitch / distance; `eye`+`look` is the cat's-eye pose */
  update(dt: number, target: THREE.Vector3, yaw: number, pitch: number, dist: number, eye: THREE.Vector3, look: THREE.Vector3, snap = false) {
    tweens.update();
    const cc = this.cc;
    cc.setTarget(target.x, target.y, target.z, !snap);
    cc.rotateTo(yaw, Math.PI / 2 - pitch, !snap);
    cc.dollyTo(dist, !snap);
    cc.update(dt);
    cc.getPosition(this.tpPos);
    cc.getTarget(this.tpTarget);
    const k = this.fp.k;
    if (k <= 0.001) {
      this.camera.position.copy(this.tpPos);
      this.camera.lookAt(this.tpTarget);
      return;
    }
    // blend from the follow camera to the cat's eyes
    this.m.lookAt(this.tpPos, this.tpTarget, THREE.Object3D.DEFAULT_UP); this.qa.setFromRotationMatrix(this.m);
    this.m.lookAt(eye, look, THREE.Object3D.DEFAULT_UP); this.qb.setFromRotationMatrix(this.m);
    this.camera.position.lerpVectors(this.tpPos, eye, k);
    this.camera.quaternion.slerpQuaternions(this.qa, this.qb, k);
  }

  /** distance after collision (for tests / UI) */
  get distance() { return this.cc.distance; }
}
