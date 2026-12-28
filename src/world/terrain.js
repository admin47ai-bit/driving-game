import * as THREE from 'three';
import { CONFIG as C, FEATURES as F } from '../config.js';

const smooth = t => t*t*(3-2*t);
const hash = (x, z, seed) => {
  let n = Math.imul(x, 374761393) + Math.imul(z, 668265263) + seed;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 2147483647.5 - 1;
};
function noise(x, z, seed) {
  const ix=Math.floor(x), iz=Math.floor(z), fx=smooth(x-ix), fz=smooth(z-iz);
  const a=hash(ix,iz,seed), b=hash(ix+1,iz,seed), c=hash(ix,iz+1,seed), d=hash(ix+1,iz+1,seed);
  return (a+(b-a)*fx)*(1-fz)+(c+(d-c)*fx)*fz;
}
function heightAt(x,z) {
  const seed=C.terrain.seed;
  const shape = (x,z) => 0.62*noise(x*0.0045,z*0.0045,seed)
    + 0.28*noise(x*0.013,z*0.013,seed+91)
    + 0.10*noise(x*0.032,z*0.032,seed+173);
  const broad=noise(x*0.006,z*0.006,seed+401);
  const rockRoughness=Math.max(0,broad-0.38)*noise(x*0.075,z*0.075,seed+1901)*0.7;
  return C.terrain.hillAmplitude * (shape(x,z)-shape(0,0)) + rockRoughness;
}
function trailAt(x,z) {
  const center=Math.sin(z*0.0032)*22 + Math.sin(z*0.0011)*11;
  return Math.max(0,1-Math.abs(x-center)/C.terrain.trailWidth);
}

export function createTerrain(scene, physics) {
  const { RAPIER, world }=physics, cfg=C.terrain, size=cfg.chunkSize, cells=cfg.cells, side=cells+1;
  const chunks=new Map(), root=new THREE.Group();
  const origin={x:0,z:0};
  const material=new THREE.MeshLambertMaterial({vertexColors:true});
  const baseColor=new THREE.Color(0x71805b), trailColor=new THREE.Color(0x6b654d);
  const surfaceColors = {
    grass:new THREE.Color(0x71805b), sand:new THREE.Color(0xb99b62),
    ice:new THREE.Color(0xa8c6d0), mud:new THREE.Color(0x514536), rock:new THREE.Color(0x77736a)
  };
  const surfaceData = Object.fromEntries(Object.entries(cfg.surfaces).map(([name,values])=>[name,{name,...values}]));
  function surfaceAt(x,z) {
    const broad=noise(x*0.006,z*0.006,cfg.seed+401);
    const detail=noise(x*0.018,z*0.018,cfg.seed+907);
    const frost=noise(x*0.011,z*0.011,cfg.seed+1301);
    const name = frost > 0.72 ? 'ice' : broad < -0.34 ? 'sand' : broad > 0.38 ? 'rock' : detail > 0.28 ? 'mud' : 'grass';
    return surfaceData[name];
  }
  scene.add(root);

  function addChunk(cx,cz) {
    const key=cx+','+cz;
    if(chunks.has(key)) return;
    const wx=cx*size, wz=cz*size, vertices=new Float32Array(side*side*3), colors=new Float32Array(side*side*3);
    const indices=new Uint32Array(cells*cells*6);
    let v=0, col=0;
    for(let iz=0;iz<side;iz++) for(let ix=0;ix<side;ix++) {
      const x=wx+ix*size/cells, z=wz+iz*size/cells, y=heightAt(x,z), trail=trailAt(x,z)*cfg.trailStrength;
      const surface=surfaceAt(x,z), color=surfaceColors[surface.name] || baseColor;
      vertices[v++]=ix*size/cells; vertices[v++]=y; vertices[v++]=iz*size/cells;
      colors[col++]=color.r+(trailColor.r-color.r)*trail;
      colors[col++]=color.g+(trailColor.g-color.g)*trail;
      colors[col++]=color.b+(trailColor.b-color.b)*trail;
    }
    let p=0;
    for(let iz=0;iz<cells;iz++) for(let ix=0;ix<cells;ix++) {
      const a=iz*side+ix,b=a+1,c=a+side,d=c+1;
      indices[p++]=a;indices[p++]=c;indices[p++]=b;
      indices[p++]=b;indices[p++]=c;indices[p++]=d;
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(vertices,3));
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
    geometry.setIndex(new THREE.BufferAttribute(indices,1));
    geometry.computeVertexNormals();
    const mesh=new THREE.Mesh(geometry,material);
    mesh.position.set(wx-origin.x,0,wz-origin.z); mesh.receiveShadow=true; mesh.frustumCulled=true; root.add(mesh);
    const collider=world.createCollider(RAPIER.ColliderDesc.trimesh(vertices,indices).setTranslation(wx-origin.x,0,wz-origin.z));
    chunks.set(key,{mesh,geometry,collider,cx,cz});
  }
  function removeChunk(key,chunk) {
    root.remove(chunk.mesh); chunk.geometry.dispose(); world.removeCollider(chunk.collider,true); chunks.delete(key);
  }
  function update(body) {
    const pos=body.translation(), worldX=pos.x+origin.x, worldZ=pos.z+origin.z;
    const centerX=Math.floor(worldX/size), centerZ=Math.floor(worldZ/size), radius=cfg.loadRadius;
    if(F.terrainStreaming) {
      for(let z=centerZ-radius;z<=centerZ+radius;z++)
        for(let x=centerX-radius;x<=centerX+radius;x++) addChunk(x,z);
      for(const [key,chunk] of chunks)
        if(Math.abs(chunk.cx-centerX)>radius || Math.abs(chunk.cz-centerZ)>radius) removeChunk(key,chunk);
    }

    let sx=0,sz=0;
    if(F.floatingOrigin && (Math.abs(pos.x)>cfg.rebaseDistance || Math.abs(pos.z)>cfg.rebaseDistance)) {
      sx=Math.trunc(pos.x/size)*size; sz=Math.trunc(pos.z/size)*size;
      if(sx || sz) {
        origin.x+=sx; origin.z+=sz;
        body.setTranslation({x:pos.x-sx,y:pos.y,z:pos.z-sz},true);
        for(let i=0;i<particleCount;i++){particlePositions[i*3]-=sx;particlePositions[i*3+2]-=sz;}
        for(let i=0;i<trackCount;i++){trackPositions[i*3]-=sx;trackPositions[i*3+2]-=sz;}
        if(lastTrack.valid){lastTrack.x-=sx;lastTrack.z-=sz;}
        particleGeometry.attributes.position.needsUpdate=true; trackGeometry.attributes.position.needsUpdate=true;
        for(const chunk of chunks.values()) {
          chunk.mesh.position.x-=sx; chunk.mesh.position.z-=sz;
          const cp=chunk.collider.translation();
          chunk.collider.setTranslation({x:cp.x-sx,y:cp.y,z:cp.z-sz});
        }
      }
    }
    return {x:sx,z:sz};
  }
  // Bounded, reusable particle pool for loose-surface tire spray.
  const particleCount=240, particlePositions=new Float32Array(particleCount*3), particleLife=new Float32Array(particleCount);
  for(let i=0;i<particleCount;i++) particlePositions[i*3+1]=-1000;
  const particleVelocity=Array.from({length:particleCount},()=>({x:0,y:0,z:0}));
  const particleGeometry=new THREE.BufferGeometry();
  particleGeometry.setAttribute('position',new THREE.BufferAttribute(particlePositions,3).setUsage(THREE.DynamicDrawUsage));
  const particleMaterial=new THREE.PointsMaterial({color:0xc5ad82,size:0.16,transparent:true,opacity:0.58,depthWrite:false,sizeAttenuation:true});
  const particles=new THREE.Points(particleGeometry,particleMaterial); particles.frustumCulled=false; scene.add(particles);
  const trackCount=1800, trackPositions=new Float32Array(trackCount*3), trackGeometry=new THREE.BufferGeometry();
  for(let i=0;i<trackCount;i++) trackPositions[i*3+1]=-1000;
  trackGeometry.setAttribute('position',new THREE.BufferAttribute(trackPositions,3).setUsage(THREE.DynamicDrawUsage));
  const trackMaterial=new THREE.PointsMaterial({color:0x40372c,size:0.19,transparent:true,opacity:0.42,depthWrite:false,sizeAttenuation:true});
  const tracks=new THREE.Points(trackGeometry,trackMaterial); tracks.frustumCulled=false; scene.add(tracks);
  let trackCursor=0, trackCarry=0, lastTrack={x:0,z:0,valid:false};
  let particleCursor=0, spawnCarry=0;
  function updateEffects(body,speed,dt) {
    for(let i=0;i<particleCount;i++) if(particleLife[i]>0) {
      const v=particleVelocity[i]; particlePositions[i*3]+=v.x*dt; particlePositions[i*3+1]+=v.y*dt; particlePositions[i*3+2]+=v.z*dt;
      v.y-=2.8*dt; v.x*=1-0.8*dt; v.z*=1-0.8*dt; particleLife[i]-=dt;
      if(particleLife[i]<=0) particlePositions[i*3+1]=-1000;
    }
    const p=body.translation(), q=body.rotation(), worldX=p.x+origin.x, worldZ=p.z+origin.z;
    const f={x:2*(q.x*q.z+q.w*q.y),z:1-2*(q.x*q.x+q.y*q.y)};
    const side={x:f.z,z:-f.x}, surface=surfaceAt(worldX,worldZ);
    const intensity=surface.name==='sand'?1:surface.name==='mud'?0.72:surface.name==='grass'?0.24:0;
    if(F.surfaceEffects && (surface.name==='sand' || surface.name==='mud')) {
      if(lastTrack.valid) trackCarry+=Math.hypot(p.x-lastTrack.x,p.z-lastTrack.z);
      lastTrack.x=p.x; lastTrack.z=p.z; lastTrack.valid=true;
      while(trackCarry>=0.45) {
        trackCarry-=0.45;
        for(const sign of [-1,1]) {
          const i=trackCursor++%trackCount, x=p.x-f.x*1.35+side.x*sign*0.72, z=p.z-f.z*1.35+side.z*sign*0.72;
          trackPositions[i*3]=x; trackPositions[i*3+1]=heightAt(x+origin.x,z+origin.z)+0.035; trackPositions[i*3+2]=z;
        }
      }
      trackGeometry.attributes.position.needsUpdate=true;
    } else lastTrack.valid=false;
    if(F.surfaceEffects && intensity>0 && Math.abs(speed)>4) {
      spawnCarry+=dt*(Math.abs(speed)*0.9*intensity);
      while(spawnCarry>=0.08) {
        spawnCarry-=0.08;
        for(const sign of [-1,1]) {
          const i=particleCursor++%particleCount, x=p.x-f.x*1.8+side.x*sign*0.72, z=p.z-f.z*1.8+side.z*sign*0.72;
          particlePositions[i*3]=x; particlePositions[i*3+1]=p.y-0.28; particlePositions[i*3+2]=z;
          const v=particleVelocity[i]; v.x=-f.x*(1+Math.random()*1.8)+(Math.random()-0.5)*1.2; v.y=0.5+Math.random()*1.5; v.z=-f.z*(1+Math.random()*1.8)+(Math.random()-0.5)*1.2;
          particleLife[i]=0.45+Math.random()*0.45;
        }
      }
    }
    particleGeometry.attributes.position.needsUpdate=true;
  }
  // Start with the surrounding 5x5 area before the first rendered frame.
  const initial={x:0,y:0,z:0}; update({translation:()=>initial,setTranslation(){}});
  return {update, updateEffects, surfaceAt, heightAt(x,z){return heightAt(x+origin.x,z+origin.z);}, get origin(){return {...origin};}, get chunkCount(){return chunks.size;}, dispose(){
    for(const [key,chunk] of chunks) removeChunk(key,chunk);
    scene.remove(root,particles,tracks); material.dispose(); particleGeometry.dispose(); particleMaterial.dispose(); trackGeometry.dispose(); trackMaterial.dispose();
  }};
}
