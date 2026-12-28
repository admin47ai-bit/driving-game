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
  return C.terrain.hillAmplitude * (shape(x,z)-shape(0,0));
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
  scene.add(root);

  function addChunk(cx,cz) {
    const key=cx+','+cz;
    if(chunks.has(key)) return;
    const wx=cx*size, wz=cz*size, vertices=new Float32Array(side*side*3), colors=new Float32Array(side*side*3);
    const indices=new Uint32Array(cells*cells*6);
    let v=0, col=0;
    for(let iz=0;iz<side;iz++) for(let ix=0;ix<side;ix++) {
      const x=wx+ix*size/cells, z=wz+iz*size/cells, y=heightAt(x,z), trail=trailAt(x,z)*cfg.trailStrength;
      vertices[v++]=ix*size/cells; vertices[v++]=y; vertices[v++]=iz*size/cells;
      colors[col++]=baseColor.r+(trailColor.r-baseColor.r)*trail;
      colors[col++]=baseColor.g+(trailColor.g-baseColor.g)*trail;
      colors[col++]=baseColor.b+(trailColor.b-baseColor.b)*trail;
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
        for(const chunk of chunks.values()) {
          chunk.mesh.position.x-=sx; chunk.mesh.position.z-=sz;
          const cp=chunk.collider.translation();
          chunk.collider.setTranslation({x:cp.x-sx,y:cp.y,z:cp.z-sz});
        }
      }
    }
    return {x:sx,z:sz};
  }
  // Start with the surrounding 5x5 area before the first rendered frame.
  const initial={x:0,y:0,z:0}; update({translation:()=>initial,setTranslation(){}});
  return {update, heightAt(x,z){return heightAt(x+origin.x,z+origin.z);}, get origin(){return {...origin};}, get chunkCount(){return chunks.size;}, dispose(){
    for(const [key,chunk] of chunks) removeChunk(key,chunk);
    scene.remove(root); material.dispose();
  }};
}
