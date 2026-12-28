import * as THREE from 'three';
import { CONFIG as C, FEATURES as F } from './config.js';
import { createWorld } from './physics/world.js';
import { createCar } from './vehicle/car.js';
import { createModel } from './vehicle/model.js';
import { updateCamera } from './vehicle/camera.js';
import { readInput } from './core/input.js';
import { createHud } from './ui/hud.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, C.maxPixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc3df);
scene.fog = new THREE.Fog(0x9fc3df, 120, 600);
const camera = new THREE.PerspectiveCamera(65, innerWidth/innerHeight, 0.1, 800);
addEventListener('resize', () => { camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

scene.add(new THREE.HemisphereLight(0xdfefff, 0x55603f, 1.6));
const sun = new THREE.DirectionalLight(0xfff1d6, 1.8);
Object.assign(sun.shadow.camera, { left:-8, right:8, top:8, bottom:-8, far:60 });
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun, sun.target);

// checker ground, 10 m squares, so speed and sliding are readable
const cv = document.createElement('canvas'); cv.width = cv.height = 128;
const g = cv.getContext('2d');
g.fillStyle = '#6f7d5a'; g.fillRect(0,0,128,128);
g.fillStyle = '#65734f'; g.fillRect(0,0,64,64); g.fillRect(64,64,64,64);
g.strokeStyle = '#aab58f'; g.strokeRect(0,0,128,128);
const tex = new THREE.CanvasTexture(cv);
tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(C.terrain.groundSize/20, C.terrain.groundSize/20);
tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
const ground = new THREE.Mesh(new THREE.PlaneGeometry(C.terrain.groundSize, C.terrain.groundSize).rotateX(-Math.PI/2),
  new THREE.MeshLambertMaterial({ map: tex }));
ground.receiveShadow = true; scene.add(ground);

const physics = await createWorld();
const car = createCar(physics);
const model = createModel(scene);
const hud = createHud();

const prevP = new THREE.Vector3(), nowP = new THREE.Vector3(), prevQ = new THREE.Quaternion(), nowQ = new THREE.Quaternion();
const snap = () => { nowP.copy(car.body.translation()); nowQ.copy(car.body.rotation()); };
snap(); prevP.copy(nowP); prevQ.copy(nowQ);

let last = performance.now(), acc = 0, simTime = 0, pending = {};
renderer.setAnimationLoop(now => {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  const input = readInput(F.gamepad);
  // one-off presses must survive frames that run no physics step
  for (const k of ['up','down','reset']) pending[k] ||= input[k];
  if (input.camera) F.cockpitCamera = !F.cockpitCamera;
  acc = Math.min(acc + dt, C.step * C.maxStepsPerFrame);
  while (acc >= C.step) {
    if (pending.reset) { car.reset(); snap(); }
    prevP.copy(nowP); prevQ.copy(nowQ);
    car.update({ ...input, ...pending }, C.step);
    physics.world.step();
    snap();
    if (pending.reset) { prevP.copy(nowP); prevQ.copy(nowQ); }
    pending = {}; acc -= C.step; simTime += C.step;
  }
  model.group.position.lerpVectors(prevP, nowP, acc / C.step);
  model.group.quaternion.slerpQuaternions(prevQ, nowQ, acc / C.step);
  model.update(car);
  model.group.visible = F.carModel || F.cockpitCamera;
  model.outside.visible = !F.cockpitCamera; model.inside.visible = F.cockpitCamera;
  updateCamera(camera, model.group, F.cockpitCamera, dt);
  sun.castShadow = F.shadows;
  sun.target.position.copy(model.group.position);
  sun.position.copy(model.group.position).add({ x: 12, y: 25, z: 8 });
  renderer.render(scene, camera);
  hud.update(car);
});
window.game = { car, world: physics.world, FEATURES: F, renderer, get time() { return simTime; } };
