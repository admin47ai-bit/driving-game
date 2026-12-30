import * as THREE from 'three';
import { CONFIG as C } from '../config.js';
export function createModel(scene) {
  const group = new THREE.Group(), outside = new THREE.Group(), inside = new THREE.Group();
  const mat = color => new THREE.MeshStandardMaterial({ color, roughness:0.82 });
  const paint = new THREE.MeshPhysicalMaterial({ color:0xc4342b, roughness:0.25, metalness:0.18, clearcoat:1, clearcoatRoughness:0.18 });
  const glass = new THREE.MeshPhysicalMaterial({ color:0x25313c, roughness:0.05, metalness:0.05, transparent:true, opacity:0.78, clearcoat:1 });
  const chrome = new THREE.MeshStandardMaterial({ color:0xb9c4ce, roughness:0.2, metalness:1 });
  const rubber = new THREE.MeshStandardMaterial({ color:0x18191b, roughness:0.9, metalness:0 });
  const box = (parent, color, w, h, d, x, y, z, material=null) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material || mat(color));
    m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  };
  box(group, 0xc4342b, 1.64, 0.45, 4.2, 0, -0.05, 0, paint);              // lower body, stays visible in cockpit
  box(outside, 0x25313c, 1.6, 0.55, 2.0, 0, 0.45, -0.35, glass);         // cabin glass
  box(outside, 0xc4342b, 1.65, 0.1, 1.7, 0, 0.77, -0.4, paint);          // roof
  box(outside, 0xfff2b0, 1.5, 0.14, 0.05, 0, 0.02, 2.11);
  box(outside, 0x7a0d0d, 1.5, 0.14, 0.05, 0, 0.02, -2.11);
  box(group, 0xb9c4ce, 1.72, 0.16, 0.12, 0, -0.08, 2.12, chrome);
  box(group, 0xb9c4ce, 1.72, 0.16, 0.12, 0, -0.08, -2.12, chrome);
  box(inside, 0x1b1d20, 1.7, 0.2, 0.35, 0, 0.27, 0.55);           // dashboard
  for (const x of [-0.82, 0.82]) box(inside, 0x1b1d20, 0.05, 0.8, 0.05, x, 0.72, 0.8);   // pillars
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.025, 8, 24), mat(0x0d0d0f));
  rim.position.set(C.camera.cockpit[0], 0.47, 0.32); rim.add(new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.02), mat(0x0d0d0f)));
  inside.add(rim);
  const tyre = new THREE.CylinderGeometry(C.car.wheelRadius, C.car.wheelRadius, 0.26, 18).rotateZ(Math.PI/2);
  const wheels = [0,1,2,3].map(() => {
    const w = new THREE.Group(); w.rotation.order = 'YXZ';
    const t = new THREE.Mesh(tyre, rubber); t.castShadow = true; t.receiveShadow = true; w.add(t);
    box(w, 0xb9bec4, 0.28, 0.07, 0.42, 0, 0, 0, chrome);                   // spoke, shows rotation
    group.add(w); return w;
  });
  group.add(outside, inside); scene.add(group);
  return { group, outside, inside, rim, wheels, update(car) {
    wheels.forEach((w, i) => {
      const p = car.ctl.wheelChassisConnectionPointCs(i), len = car.ctl.wheelSuspensionLength(i) ?? C.suspension.rest;
      w.position.set(p.x, p.y - len, p.z);
      w.rotation.set(car.ctl.wheelRotation(i) ?? 0, car.ctl.wheelSteering(i) ?? 0, 0);
    });
    rim.rotation.z = -car.steer * 4;
  } };
}
