import * as THREE from 'three';
import { CONFIG as C, FEATURES as F } from './config.js';
import { createWorld } from './physics/world.js';
import { createCar } from './vehicle/car.js';
import { createModel } from './vehicle/model.js';
import { updateCamera } from './vehicle/camera.js';
import { readInput } from './core/input.js';
import { createHud } from './ui/hud.js';
import { createTerrain } from './world/terrain.js';
import { createBiomeTransition } from './world/biome-transition.js';
import { createWeatherSystem } from './world/weather.js';
import { createAudioSystem } from './world/audio.js';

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

const hemi = new THREE.HemisphereLight(0xdfefff, 0x55603f, 1.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1d6, 1.8);
Object.assign(sun.shadow.camera, { left:-8, right:8, top:8, bottom:-8, far:60 });
sun.shadow.mapSize.set(1024, 1024);
scene.add(sun, sun.target);

const physics = await createWorld();
const terrain = createTerrain(scene, physics);
const biomeTransitions = createBiomeTransition({ interval:720, duration:90 });
const car = createCar(physics);
const model = createModel(scene);
const weather = createWeatherSystem({ scene, sun, hemi, carGroup:model.group });
const audio = createAudioSystem();
const hud = createHud();

const prevP = new THREE.Vector3(), nowP = new THREE.Vector3(), prevQ = new THREE.Quaternion(), nowQ = new THREE.Quaternion();
const snap = () => { nowP.copy(car.body.translation()); nowQ.copy(car.body.rotation()); };
snap(); prevP.copy(nowP); prevQ.copy(nowQ);

let last = performance.now(), acc = 0, simTime = 0, pending = {}, activeBiome = '';
const defaultEnvironment = { sky:0x9fc3df, fog:0x9fc3df, hemi:0xdfefff, ground:0x55603f, sun:0xfff1d6, near:180, far:720 };
const environmentScratch = new THREE.Color();
renderer.setAnimationLoop(now => {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  const input = readInput(F.gamepad);
  for (const k of ['up','down','reset']) pending[k] ||= input[k];
  if (input.camera) F.cockpitCamera = !F.cockpitCamera;
  if (input.biomeTransition) biomeTransitions.force();
  if (input.nextWeather) weather.nextWeather();
  if (input.advanceTime) weather.advanceTime();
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
  const current=car.body.translation(), biome=terrain.biomeAt(current.z+terrain.origin.z);
  const transition=biomeTransitions.update(dt,car.speed,F.biomeTransitions);
  terrain.setBiomeTransition(transition);
  if(F.biomeEnvironment) {
    const from=terrain.biomeAt(transition.from* C.terrain.biomeLength);
    const to=terrain.biomeAt(transition.to* C.terrain.biomeLength);
    const t=transition.blend;
    scene.background.setHex(from.sky); environmentScratch.setHex(to.sky); scene.background.lerp(environmentScratch,t);
    scene.fog.color.setHex(from.fog); environmentScratch.setHex(to.fog); scene.fog.color.lerp(environmentScratch,t);
    scene.fog.near=THREE.MathUtils.lerp(from.fogNear,to.fogNear,t);
    scene.fog.far=THREE.MathUtils.lerp(from.fogFar,to.fogFar,t);
    hemi.color.setHex(from.hemi); environmentScratch.setHex(to.hemi); hemi.color.lerp(environmentScratch,t);
    hemi.groundColor.setHex(from.ground); environmentScratch.setHex(to.ground); hemi.groundColor.lerp(environmentScratch,t);
    sun.color.setHex(from.sun); environmentScratch.setHex(to.sun); sun.color.lerp(environmentScratch,t);
    activeBiome=transition.active?transition.toName:transition.currentName;
  } else {
    scene.background.setHex(defaultEnvironment.sky); scene.fog.color.setHex(defaultEnvironment.fog); scene.fog.near=defaultEnvironment.near; scene.fog.far=defaultEnvironment.far;
    hemi.color.setHex(defaultEnvironment.hemi); hemi.groundColor.setHex(defaultEnvironment.ground); sun.color.setHex(defaultEnvironment.sun); activeBiome='default';
  }
  sun.castShadow = F.shadows;
  const weatherState=weather.update(dt,biome.name,{dayNight:F.dayNightCycle,headlights:F.headlights,weather:F.weatherEffects,weatherGrip:F.weatherGrip});
  terrain.setWeatherEffect(weatherState.gripMultiplier,weatherState.rollingMultiplier);
  audio.update(car,weatherState,F.audioSystem,F.weatherEffects);
  renderer.render(scene, camera);
  hud.update(car, F.biomeEnvironment ? activeBiome : 'Default', transition, weatherState);
});
window.game = { car, world: physics.world, terrain, FEATURES: F, renderer, get time() { return simTime; }, get biomeTransition() { return biomeTransitions.state; }, forceBiomeTransition() { return biomeTransitions.force(); }, nextWeather() { weather.nextWeather(); }, advanceTime() { weather.advanceTime(); }, audio };
