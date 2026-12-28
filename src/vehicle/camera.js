import * as THREE from 'three';
import { CONFIG as C } from '../config.js';
const want = new THREE.Vector3(), look = new THREE.Vector3(), fwd = new THREE.Vector3();
const flip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0), Math.PI);
export function updateCamera(camera, target, cockpit, dt) {
  if (cockpit) {
    camera.position.set(...C.camera.cockpit).applyQuaternion(target.quaternion).add(target.position);
    camera.quaternion.copy(target.quaternion).multiply(flip);
    return;
  }
  fwd.set(0,0,1).applyQuaternion(target.quaternion); fwd.y = 0; fwd.normalize();
  want.copy(target.position).addScaledVector(fwd, -C.camera.distance); want.y += C.camera.height;
  // smooth the offset from the car, not the world position, so the camera never lags at speed
  camera.userData.offset ??= want.clone().sub(target.position);
  camera.userData.offset.lerp(want.sub(target.position), 1 - Math.exp(-C.camera.stiffness * dt));
  camera.position.copy(target.position).add(camera.userData.offset);
  camera.lookAt(look.copy(target.position).addScaledVector(fwd, 2).setY(target.position.y + 0.6));
}
