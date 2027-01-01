/**
 * Developer panel (only with ?debug=1&gui): lil-gui sliders for light, weather, camera and the business clock,
 * plus stats.js FPS / frame-time / memory. Loaded on demand, so players never download it.
 */
import GUI from 'lil-gui';
import Stats from 'stats.js';
import type * as THREE from 'three';
import type { CameraRig } from './camrig';
import type { Business } from './business';
import type { Park } from './activity';

export interface DebugHooks {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  fog: THREE.Fog;
  rig: CameraRig;
  setTime(t: 'day' | 'sunset' | 'night'): void;
  setRain(on: boolean): void;
  business: Business | null;
  park: Park | null;
  info(): { calls: number; triangles: number };
}

export function setupDebug(h: DebugHooks) {
  const stats = new Stats();
  stats.showPanel(0);
  stats.dom.style.cssText = 'position:fixed;left:10px;bottom:70px;z-index:50;';
  document.body.appendChild(stats.dom);

  const gui = new GUI({ title: 'ตั้งค่านักพัฒนา (debug)' });
  gui.domElement.style.zIndex = '50';
  const look = gui.addFolder('แสงและบรรยากาศ');
  const st = { time: 'day', rain: false, exposure: h.renderer.toneMappingExposure, fogFar: h.fog.far };
  look.add(st, 'time', ['day', 'sunset', 'night']).name('เวลา').onChange((v: 'day' | 'sunset' | 'night') => h.setTime(v));
  look.add(st, 'rain').name('ฝน').onChange((v: boolean) => h.setRain(v));
  look.add(st, 'exposure', 0.3, 1.5, 0.01).name('exposure').onChange((v: number) => (h.renderer.toneMappingExposure = v));
  look.add(st, 'fogFar', 120, 600, 10).name('หมอกไกลสุด').onChange((v: number) => (h.fog.far = v));

  const cam = gui.addFolder('กล้อง');
  cam.add(h.rig.cc, 'smoothTime', 0.01, 0.5, 0.01).name('ความหน่วง');
  cam.add({ colliders: h.rig.colliders }, 'colliders').name('ตึกที่ชนได้ (BVH)').disable();

  if (h.business) {
    const b = h.business;
    const biz = gui.addFolder('เกมธุรกิจ');
    biz.add({ ff: () => { b.st.hour -= 6; b.update({ rain: 0, market: false }); } }, 'ff').name('เร่งเวลา 6 ชม.เกม');
    biz.add({ n: b.st.shops.length }, 'n').name('จำนวนร้าน').disable();
  }
  if (h.park) {
    const pk = h.park;
    const pf = gui.addFolder('ลานกิจกรรม');
    pf.add({ phys: () => void pk.usePhysics() }, 'phys').name('โหลดฟิสิกส์ Rapier');
    const info = { physics: 'ยังไม่โหลด' };
    const c = pf.add(info, 'physics').name('สถานะฟิสิกส์').disable();
    setInterval(() => { info.physics = pk.physics() ? 'Rapier' : 'แบบง่าย'; c.updateDisplay(); }, 1000);
  }
  const perf = gui.addFolder('ประสิทธิภาพ');
  const pinfo = { calls: 0, tris: 0 };
  const cc = perf.add(pinfo, 'calls').name('draw calls').disable();
  const tc = perf.add(pinfo, 'tris').name('สามเหลี่ยม').disable();
  setInterval(() => { const i = h.info(); pinfo.calls = i.calls; pinfo.tris = i.triangles; cc.updateDisplay(); tc.updateDisplay(); }, 500);

  return { begin: () => stats.begin(), end: () => stats.end() };
}
