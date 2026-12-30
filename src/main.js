import * as THREE from 'three';
import GUI from 'lil-gui';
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
import { createAmbientOcclusion } from './world/ambient-occlusion.js';
import { createHdriEnvironment } from './world/hdri-environment.js';
import { createPlanarLake } from './world/planar-lake.js';

const SAVE_KEY = 'endless-drive-save-v1';
let stored = {};
try { stored = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {}; } catch {}
const settings = {
  quality: ['low','medium','high'].includes(stored.settings?.quality) ? stored.settings.quality : 'medium',
  units: stored.settings?.units === 'mph' ? 'mph' : 'kmh',
  controls: stored.settings?.controls === 'arrows' ? 'arrows' : 'wasd',
  gamepad: stored.settings?.gamepad !== false,
  autosave: stored.settings?.autosave !== false
};
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = C.environment.toneMappingExposure;
const qualityScale = { low:0.75, medium:1, high:1.5 };
function applyQuality() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, qualityScale[settings.quality]));
  renderer.shadowMap.enabled = settings.quality !== 'low' && F.shadows;
  renderer.setSize(innerWidth, innerHeight);
}
applyQuality();
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
// Small procedural blue-white equirectangular environment, prefiltered once for stable reflections.
const envCanvas=document.createElement('canvas');envCanvas.width=256;envCanvas.height=128;
const envContext=envCanvas.getContext('2d');
const envGradient=envContext.createLinearGradient(0,0,0,128);
envGradient.addColorStop(0,'#7f9dbb');envGradient.addColorStop(0.42,'#d8e6f2');envGradient.addColorStop(0.68,'#f5f8fb');envGradient.addColorStop(1,'#91a8bf');
envContext.fillStyle=envGradient;envContext.fillRect(0,0,256,128);
envContext.fillStyle='rgba(255,255,255,0.9)';envContext.fillRect(0,52,256,13);
const envSource=new THREE.CanvasTexture(envCanvas);envSource.mapping=THREE.EquirectangularReflectionMapping;envSource.colorSpace=THREE.SRGBColorSpace;
const pmrem=new THREE.PMREMGenerator(renderer);const environmentTarget=pmrem.fromEquirectangular(envSource);
scene.environment=environmentTarget.texture;envSource.dispose();pmrem.dispose();
scene.background = new THREE.Color(0x9fc3df);
scene.fog = new THREE.Fog(0x9fc3df, 180, 720);
const camera = new THREE.PerspectiveCamera(65, innerWidth/innerHeight, 0.1, 1000);
addEventListener('resize', () => { camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const hemi = new THREE.HemisphereLight(0xdfefff, 0x55603f, C.environment.hemiIntensity);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffb36b, C.environment.sunIntensity);
Object.assign(sun.shadow.camera, { left:-C.shadows.extent, right:C.shadows.extent, top:C.shadows.extent, bottom:-C.shadows.extent, near:C.shadows.near, far:C.shadows.far });
sun.shadow.camera.updateProjectionMatrix();
sun.shadow.mapSize.set(C.shadows.mapSize, C.shadows.mapSize);
sun.shadow.radius=C.shadows.radius;sun.shadow.bias=C.shadows.bias;sun.shadow.normalBias=C.shadows.normalBias;
sun.castShadow=F.shadows;
scene.add(sun, sun.target);

const physics = await createWorld();
const terrain = createTerrain(scene, physics);
const biomeTransitions = createBiomeTransition({ interval:720, duration:90 });
const car = createCar(physics);
const model = createModel(scene);
const ambientOcclusion = createAmbientOcclusion({ renderer, scene, camera, carGroup:model.group });
const hdri = createHdriEnvironment({ renderer, scene, camera, fallbackEnvironment:environmentTarget });
const lake = createPlanarLake({ scene, renderer, camera, quality:settings.quality });
const weather = createWeatherSystem({ scene, sun, hemi, carGroup:model.group });
const audio = createAudioSystem();
const hud = createHud();
const debugGui = new GUI({ title:'Debug' });
debugGui.add(F,'proceduralNormalMaps').name('Procedural normal maps').onChange(value=>terrain.setNormalMapsEnabled(value));
debugGui.add(F,'materialRoughness').name('Material roughness detail').onChange(value=>terrain.setRoughnessEnabled(value));
debugGui.add(F,'ambientOcclusion').name('Ambient occlusion').onChange(value=>ambientOcclusion.setEnabled(value));
debugGui.add(F,'hdriEnvironment').name('HDRI sunset').onChange(value=>hdri.setEnabled(value));
debugGui.add(F,'shadows').name('Soft shadows').onChange(value=>{renderer.shadowMap.enabled=!!value&&settings.quality!=='low';sun.castShadow=renderer.shadowMap.enabled;});
debugGui.add(F,'planarLake').name('Planar lake reflection').onChange(value=>lake.setEnabled(value));
debugGui.close();

if (Number.isFinite(stored.x) && Number.isFinite(stored.z) && Number.isFinite(stored.yaw)) {
  car.body.setTranslation({ x:stored.x, y:terrain.heightAt(stored.x,stored.z)+0.9, z:stored.z }, true);
  car.body.setRotation({ x:0, y:Math.sin(stored.yaw/2), z:0, w:Math.cos(stored.yaw/2) }, true);
}
const prevP = new THREE.Vector3(), nowP = new THREE.Vector3(), prevQ = new THREE.Quaternion(), nowQ = new THREE.Quaternion();
const snap = () => { nowP.copy(car.body.translation()); nowQ.copy(car.body.rotation()); };
snap(); prevP.copy(nowP); prevQ.copy(nowQ);

let last = performance.now(), acc = 0, simTime = 0, pendingReset = false, pendingUp = false, pendingDown = false, activeBiome = '', running = false, lastSave = 0;
let weatherState = { type:'clear', time:'09:00', headlights:false, gripMultiplier:1, rollingMultiplier:1 };
const defaultEnvironment = { sky:0x9fc3df, fog:0x9fc3df, hemi:0xdfefff, ground:0x55603f, sun:0xffb36b, near:180, far:720 };
const environmentScratch = new THREE.Color();
const $ = id => document.getElementById(id);
const mapCanvas=$('mini-map'),mapContext=mapCanvas.getContext('2d');
let lakeWaypoint=false;
const mapLakeZ=(C.lake.start+C.lake.end)*0.5;
const mapLakeX=z=>Math.sin(z*0.0032)*22+Math.sin(z*0.0011)*11;
const mapRange=1800;
function drawMiniMap(playerX,playerZ,yaw) {
  const ctx=mapContext,w=mapCanvas.width,h=mapCanvas.height,cx=w*0.5,cy=h*0.53,scale=(w*0.43)/mapRange;
  ctx.clearRect(0,0,w,h);
  ctx.fillStyle='rgba(12,27,40,0.92)';ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='rgba(255,255,255,0.13)';ctx.lineWidth=1;
  for(let r=1;r<=3;r++){ctx.beginPath();ctx.arc(cx,cy,r*w*0.13,0,Math.PI*2);ctx.stroke();}
  for(let i=-1;i<=1;i++){ctx.beginPath();ctx.moveTo(cx+i*w*0.16,cy-150);ctx.lineTo(cx+i*w*0.16,cy+150);ctx.stroke();ctx.beginPath();ctx.moveTo(cx-150,cy+i*w*0.16);ctx.lineTo(cx+150,cy+i*w*0.16);ctx.stroke();}
  const lakeX=mapLakeX(mapLakeZ),dx=lakeX-playerX,dz=mapLakeZ-playerZ;
  const lx=cx+dx*scale,ly=cy-dz*scale;
  const left=cx+(mapLakeX(C.lake.start)-playerX)*scale;
  const right=cx+(mapLakeX(C.lake.end)-playerX)*scale;
  const top=cy-(C.lake.end-playerZ)*scale,bottom=cy-(C.lake.start-playerZ)*scale;
  ctx.fillStyle='rgba(83,164,194,0.72)';
  ctx.beginPath();ctx.moveTo(left-70*scale,top);ctx.lineTo(left+70*scale,top);ctx.lineTo(right+70*scale,bottom);ctx.lineTo(right-70*scale,bottom);ctx.closePath();ctx.fill();
  ctx.strokeStyle='#e8c18a';ctx.lineWidth=3;ctx.beginPath();
  for(let z=C.lake.start;z<=C.lake.end;z+=5){const x=cx+(mapLakeX(z)-playerX)*scale,y=cy-(z-playerZ)*scale;if(z===C.lake.start)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.stroke();
  ctx.fillStyle='#fff';ctx.font='bold 13px system-ui';ctx.textAlign='center';ctx.fillText('N',cx,23);
  if(lakeWaypoint){
    const a=Math.atan2(ly-cy,lx-cx);
    ctx.strokeStyle='#ffb347';ctx.lineWidth=4;ctx.setLineDash([8,6]);ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(lx,ly);ctx.stroke();ctx.setLineDash([]);
    ctx.save();ctx.translate(lx,ly);ctx.rotate(a);ctx.fillStyle='#ffb347';ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(8,8);ctx.lineTo(-8,8);ctx.closePath();ctx.fill();ctx.restore();
  }
  ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(cx,cy,8,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#e67e22';ctx.beginPath();ctx.arc(cx,cy,4,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(cx,cy);ctx.lineTo(cx+Math.sin(yaw)*18,cy-Math.cos(yaw)*18);ctx.stroke();
  const distance=Math.hypot(dx,dz);
  $('map-distance').textContent=distance<1000?Math.round(distance)+' m':(distance/1000).toFixed(1)+' km';
  $('map-hint').textContent=lakeWaypoint?'NAVIGATING TO LAKE':'CLICK TO NAVIGATE';
}
$('mini-map-wrap').addEventListener('click',()=>{lakeWaypoint=!lakeWaypoint;});
function persistSettings() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ ...stored, settings })); } catch {}
}
function saveProgress() {
  if (!settings.autosave) return;
  const p=car.body.translation(), q=car.body.rotation(), f={x:2*(q.x*q.z+q.w*q.y),z:1-2*(q.x*q.x+q.y*q.y)};
  const origin=terrain.origin;
  const yaw=Math.atan2(f.x,f.z);
  stored={x:p.x+origin.x,z:p.z+origin.z,yaw,settings};
  try { localStorage.setItem(SAVE_KEY,JSON.stringify(stored)); } catch {}
}
function setRunning(value) {
  running=!!value;
  $('start-screen').classList.toggle('hidden',running);
  $('start-button').textContent=running?'Resume Driving':'Start Driving';
  $('pause-button').textContent=running?'Pause':'Resume';
  if (!running) saveProgress();
}
$('start-button').addEventListener('click',()=>setRunning(true));
$('pause-button').addEventListener('click',()=>setRunning(!running));
$('settings-button').addEventListener('click',()=>$('settings-panel').classList.toggle('hidden'));
$('close-settings').addEventListener('click',()=>$('settings-panel').classList.add('hidden'));
$('quality').value=settings.quality;
$('units').value=settings.units;
$('controls').value=settings.controls;
$('gamepad').checked=settings.gamepad;
$('autosave').checked=settings.autosave;
$('quality').addEventListener('change',e=>{settings.quality=e.target.value;applyQuality();persistSettings();});
$('units').addEventListener('change',e=>{settings.units=e.target.value;persistSettings();});
$('controls').addEventListener('change',e=>{settings.controls=e.target.value;persistSettings();});
$('gamepad').addEventListener('change',e=>{settings.gamepad=e.target.checked;persistSettings();});
$('autosave').addEventListener('change',e=>{settings.autosave=e.target.checked;persistSettings();if(settings.autosave)saveProgress();});
addEventListener('keydown',e=>{if(e.code==='Escape'&&!e.repeat){e.preventDefault();setRunning(!running);}});
addEventListener('pagehide',saveProgress);

renderer.setAnimationLoop(now => {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  const input = readInput(F.gamepad && settings.gamepad, settings.controls);
  if (running) {
    pendingReset ||= input.reset; pendingUp ||= input.up; pendingDown ||= input.down;
    input.reset = pendingReset; input.up = pendingUp; input.down = pendingDown;
    if (input.camera) F.cockpitCamera = !F.cockpitCamera;
    if (input.biomeTransition) biomeTransitions.force();
    if (input.nextWeather) weather.nextWeather();
    if (input.advanceTime) weather.advanceTime();
    acc = Math.min(acc + dt, C.step * C.maxStepsPerFrame);
    while (acc >= C.step) {
      if (pendingReset) { const p=car.body.translation(); car.reset(terrain.heightAt(p.x,p.z)); snap(); }
      prevP.copy(nowP); prevQ.copy(nowQ);
      car.update(input, C.step, terrain);
      physics.world.step();
      snap();
      if (pendingReset) { prevP.copy(nowP); prevQ.copy(nowQ); }
      pendingReset = pendingUp = pendingDown = false;
      input.reset = input.up = input.down = false;
      acc -= C.step; simTime += C.step;
    }
    const shift=terrain.update(car.body);
    if(shift.x || shift.z) {
      prevP.x-=shift.x; prevP.z-=shift.z;
      nowP.x-=shift.x; nowP.z-=shift.z;
    }
    const current=car.body.translation(), biome=terrain.biomeAt(current.z+terrain.origin.z);
    const transition=biomeTransitions.update(dt,car.speed,F.biomeTransitions);
    if(F.biomeEnvironment) {
      const from=terrain.biomeAt(transition.from*C.terrain.biomeLength);
      const to=terrain.biomeAt(transition.to*C.terrain.biomeLength);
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
    sun.castShadow = F.shadows && settings.quality !== 'low';
    weatherState=weather.update(dt,biome.name,{dayNight:F.dayNightCycle,headlights:F.headlights,weather:F.weatherEffects,weatherGrip:F.weatherGrip});
    hdri.update(scene.background,weatherState.dayFactor);
    terrain.setWeatherEffect(weatherState.gripMultiplier,weatherState.rollingMultiplier);
    if (F.surfaceEffects) terrain.updateEffects(car.body,car.speed,dt);
    if (settings.autosave && now-lastSave>5000) { saveProgress(); lastSave=now; }
    const transitionState=transition;
    model.group.position.lerpVectors(prevP,nowP,acc/C.step);
    model.group.quaternion.slerpQuaternions(prevQ,nowQ,acc/C.step);
    model.update(car);
    const mapPosition=car.body.translation();
    const mapOrigin=terrain.origin;
    const mapRotation=car.body.rotation();
    const mapYaw=Math.atan2(2*(mapRotation.x*mapRotation.z+mapRotation.w*mapRotation.y),1-2*(mapRotation.x*mapRotation.x+mapRotation.y*mapRotation.y));
    drawMiniMap(mapPosition.x+mapOrigin.x,mapPosition.z+mapOrigin.z,mapYaw);
    ambientOcclusion.update(model);
    model.group.visible=F.carModel||F.cockpitCamera;
    model.outside.visible=!F.cockpitCamera; model.inside.visible=F.cockpitCamera;
    updateCamera(camera,model.group,F.cockpitCamera,dt);
    audio.update(car,weatherState,F.audioSystem,F.weatherEffects);
    hud.update(car,F.biomeEnvironment?activeBiome:'Default',transitionState,weatherState,settings.units);
  } else {
    audio.update(car,weatherState,false,false);
    hud.update(car,activeBiome||'Grassland',null,weatherState,settings.units);
  }
  lake.update(terrain.origin,simTime);
  ambientOcclusion.render();
});
window.game = { car, world:physics.world, terrain, FEATURES:F, renderer, settings, get running(){return running;}, get time(){return simTime;}, get biomeTransition(){return biomeTransitions.state;}, forceBiomeTransition(){return biomeTransitions.force();}, nextWeather(){weather.nextWeather();}, advanceTime(){weather.advanceTime();}, audio, ambientOcclusion, hdri, lake };
