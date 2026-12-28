import * as THREE from 'three';
import { CONFIG as C, FEATURES as F } from './config.js';
import { createWorld } from './physics/world.js';
import { createCar } from './vehicle/car.js';
import { createModel } from './vehicle/model.js';
import { updateCamera } from './vehicle/camera.js';
import { readInput } from './core/input.js';
import { createHud } from './ui/hud.js';
import { createTerrain } from './world/terrain.js';

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, C.maxPixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc3df);
scene.fog = new THREE.Fog(0x9fc3df, 180, 720);
const camera = new THREE.PerspectiveCamera(65, innerWidth/innerHeight, 0.1, 1000);
addEventListener('resize', () => { camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const hemi = new THREE.HemisphereLight(0xdfefff, 0x55603f, 1.6);\nscene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1d6, 1.8);
Object.assign(sun.shadow.camera, { left:-8, right:8, top:8, bottom:-8, far:60 });
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun, sun.target);

const physics = await createWorld();
const terrain = createTerrain(scene, physics);
const car = createCar(physics);
const model = createModel(scene);
const hud = createHud();

const prevP = new THREE.Vector3(), nowP = new THREE.Vector3(), prevQ = new THREE.Quaternion(), nowQ = new THREE.Quaternion();
const snap = () => { nowP.copy(car.body.translation()); nowQ.copy(car.body.rotation()); };
snap(); prevP.copy(nowP); prevQ.copy(nowQ);

let last = performance.now(), acc = 0, simTime = 0, pending = {}, activeBiome = '';\nconst defaultEnvironment = { sky:0x9fc3df, fog:0x9fc3df, hemi:0xdfefff, ground:0x55603f, sun:0xfff1d6, near:180, far:720 };
renderer.setAnimationLoop(now => {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  const input = readInput(F.gamepad);
  for (const k of ['up','down','reset']) pending[k] ||= input[k];
  if (input.camera) F.cockpitCamera = !F.cockpitCamera;
  acc = Math.min(acc + dt, C.step * C.maxStepsPerFrame);
  while (acc >= C.step) {
    if (pending.reset) { const p=car.body.translation(); car.reset(terrain.heightAt(p.x,p.z)); snap(); }
    prevP.copy(nowP); prevQ.copy(nowQ);
    car.update({ ...input, ...pending }, C.step, terrain);
    physics.world.step();
    snap();
    if (pending.reset) { prevP.copy(nowP); prevQ.copy(nowQ); }
    pending = {}; acc -= C.step; simTime += C.step;
  }
  const shift=terrain.update(car.body);
  if(shift.x || shift.z) {
    prevP.x-=shift.x; prevP.z-=shift.z;
    nowP.x-=shift.x; nowP.z-=shift.z;
  }
  model.group.position.lerpVectors(prevP, nowP, acc / C.step);
  model.group.quaternion.slerpQuaternions(prevQ, nowQ, acc / C.step);
  model.update(car);
  if (F.surfaceEffects) terrain.updateEffects(car.body, car.speed, dt);
  model.group.visible = F.carModel || F.cockpitCamera;
  model.outside.visible = !F.cockpitCamera; model.inside.visible = F.cockpitCamera;
  updateCamera(camera, model.group, F.cockpitCamera, dt);
  const current=car.body.translation(), biome=terrain.biomeAt(current.z+terrain.origin.z);\n  if(F.biomeEnvironment && activeBiome!==biome.name) {\n    scene.background.setHex(biome.sky); scene.fog.color.setHex(biome.fog); scene.fog.near=biome.fogNear; scene.fog.far=biome.fogFar;\n    hemi.color.setHex(biome.hemi); hemi.groundColor.setHex(biome.ground); sun.color.setHex(biome.sun); activeBiome=biome.name;\n  } else if(!F.biomeEnvironment && activeBiome!=='default') {\n    scene.background.setHex(defaultEnvironment.sky); scene.fog.color.setHex(defaultEnvironment.fog); scene.fog.near=defaultEnvironment.near; scene.fog.far=defaultEnvironment.far;\n    hemi.color.setHex(defaultEnvironment.hemi); hemi.groundColor.setHex(defaultEnvironment.ground); sun.color.setHex(defaultEnvironment.sun); activeBiome='default';\n  }\n  sun.castShadow = F.shadows;
  sun.target.position.copy(model.group.position);
  sun.position.copy(model.group.position).add({ x: 12, y: 25, z: 8 });
  renderer.render(scene, camera);
  hud.update(car, F.biomeEnvironment ? biome.label : 'Default');
});
window.game = { car, world: physics.world, terrain, FEATURES: F, renderer, get time() { return simTime; } };
