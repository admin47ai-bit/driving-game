import * as THREE from 'three';
import { CONFIG as C } from '../config.js';

const TYPES = ['clear','rain','snow','sandstorm'];
const WEATHER = {
  clear:{grip:1,rolling:1,visibility:1,rate:0},
  rain:{grip:0.86,rolling:1.12,visibility:0.68,rate:150},
  snow:{grip:0.78,rolling:1.18,visibility:0.58,rate:65},
  sandstorm:{grip:0.84,rolling:1.24,visibility:0.34,rate:110}
};
const clamp01=v=>Math.max(0,Math.min(1,v));
const smooth=t=>{t=clamp01(t);return t*t*(3-2*t);};

export function createWeatherSystem({scene,sun,hemi,carGroup}) {
  const count=900, positions=new Float32Array(count*3), life=new Float32Array(count);
  const velocity=new Float32Array(count*3), geometry=new THREE.BufferGeometry();
  for(let i=0;i<count;i++) positions[i*3+1]=-1000;
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
  const material=new THREE.PointsMaterial({color:0xffffff,size:0.1,transparent:true,opacity:0.62,depthWrite:false,sizeAttenuation:true});
  const group=new THREE.Group(), points=new THREE.Points(geometry,material);
  points.frustumCulled=false;group.add(points);scene.add(group);
  const lights=[];
  for(const x of [-0.55,0.55]) {
    const light=new THREE.SpotLight(0xffe8c2,0,115,0.42,0.55,1.4);
    light.position.set(x,0.06,2.05);
    const target=new THREE.Object3D();target.position.set(x,-1,72);
    carGroup.add(light,target);light.target=target;lights.push(light);
  }
  let phase=0.375,weatherElapsed=0,weatherCycle=0,current=0,target=0,blend=1,cursor=0,spawnCarry=0;
  const nightSky=new THREE.Color(0x101b32),nightFog=new THREE.Color(0x18243a);
  function chooseWeather(biome) {
    weatherCycle++;
    if(weatherCycle%2===0) return 0;
    if(biome==='desert') return 3;
    if(biome==='snow'||biome==='mountains') return 2;
    return 1;
  }
  function advanceTime() { phase=(phase+0.25)%1; }
  function nextWeather() {
    if(blend<1) {current=target;blend=1;}
    target=(target+1)%TYPES.length;blend=0;weatherElapsed=0;
  }
  function update(dt,biomeName,flags) {
    if(flags.dayNight) phase=(phase+dt/600)%1;
    const angle=phase*Math.PI*2-Math.PI/2,elevation=Math.sin(angle);
    const day=flags.dayNight?smooth((elevation+0.13)/0.48):1;
    const night=1-day;
    if(blend<1) {
      blend=Math.min(1,blend+dt/12);
      if(blend>=1) current=target;
    }
    weatherElapsed+=dt;
    if(weatherElapsed>=115&&blend>=1) {
      weatherElapsed=0;target=chooseWeather(biomeName);blend=0;
    }
    const t=smooth(blend),a=WEATHER[TYPES[current]],b=WEATHER[TYPES[target]];
    const grip=a.grip+(b.grip-a.grip)*t,rolling=a.rolling+(b.rolling-a.rolling)*t;
    const visibility=a.visibility+(b.visibility-a.visibility)*t;
    const activeType=blend<0.5?TYPES[current]:TYPES[target];
    const activeWeather=WEATHER[activeType];
    const weatherAmount=Math.max((1-t)*(a.rate>0?1:0),t*(b.rate>0?1:0));
    sun.intensity=flags.dayNight?C.environment.sunIntensity*(0.12+0.88*day):C.environment.sunIntensity;
    hemi.intensity=flags.dayNight?C.environment.hemiIntensity*(0.22+0.78*day):C.environment.hemiIntensity;
    const azimuth=THREE.MathUtils.degToRad(C.environment.sunAzimuth), sunElevation=THREE.MathUtils.degToRad(C.environment.sunElevation);
    const sunRight=Math.sin(azimuth)*C.environment.sunDistance, sunForward=Math.cos(azimuth)*C.environment.sunDistance, sunHeight=Math.sin(sunElevation)*C.environment.sunDistance;
    sun.position.set(carGroup.position.x+sunRight,carGroup.position.y+sunHeight,carGroup.position.z+sunForward);
    sun.target.position.copy(carGroup.position);
    if(flags.dayNight) {
      scene.background.lerp(nightSky,night*0.76);
      scene.fog.color.lerp(nightFog,night*0.58);
    }
    const weatherVisibility=flags.weather?visibility:1;
    scene.fog.near*=weatherVisibility;
    scene.fog.far*=weatherVisibility;
    if(activeType==='rain') material.color.setHex(0xb9d9ed);
    else if(activeType==='snow') material.color.setHex(0xeaf5ff);
    else if(activeType==='sandstorm') material.color.setHex(0xd8b17b);
    material.opacity=0.62*weatherAmount;
    material.size=activeType==='snow'?0.13:activeType==='sandstorm'?0.09:0.07;
    points.visible=!!flags.weather&&weatherAmount>0.001;
    group.position.copy(carGroup.position);
    if(points.visible) {
      const rate=activeWeather.rate*weatherAmount;
      spawnCarry+=dt*rate;
      while(spawnCarry>=1) {
        spawnCarry-=1;
        const i=cursor++%count;
        positions[i*3]=(Math.random()-0.5)*74;
        positions[i*3+1]=5+Math.random()*24;
        positions[i*3+2]=-52+Math.random()*74;
        const wind=activeType==='sandstorm'?10:activeType==='rain'?2:0.8;
        velocity[i*3]=wind+(Math.random()-0.5)*2;
        velocity[i*3+1]=activeType==='rain'?-19:activeType==='snow'?-2.4:-5.5;
        velocity[i*3+2]=activeType==='sandstorm'?7:0;
        life[i]=activeType==='rain'?1.6:activeType==='snow'?8:activeType==='sandstorm'?5:0;
      }
      for(let i=0;i<count;i++) if(life[i]>0) {
        const k=i*3;
        positions[k]+=velocity[k]*dt;positions[k+1]+=velocity[k+1]*dt;positions[k+2]+=velocity[k+2]*dt;
        life[i]-=dt;
        if(life[i]<=0||positions[k+1]<-3||Math.abs(positions[k])>42||Math.abs(positions[k+2])>65) positions[k+1]=-1000;
      }
      geometry.attributes.position.needsUpdate=true;
    }
    const headlights=flags.headlights&&day<0.38;
    for(const light of lights) light.intensity=headlights?2.6:0;
    const hour=Math.floor(phase*24),minute=Math.floor((phase*24-hour)*60);
    return {type:activeType,time:hour.toString().padStart(2,'0')+':'+minute.toString().padStart(2,'0'),
      dayFactor:day,headlights,gripMultiplier:flags.weatherGrip?grip:1,
      rollingMultiplier:flags.weatherGrip?rolling:1,visibility,transition:blend<1};
  }
  return {update,nextWeather,advanceTime,dispose(){scene.remove(group);geometry.dispose();material.dispose();for(const light of lights){carGroup.remove(light,light.target);}}};
}
