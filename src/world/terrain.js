import * as THREE from 'three';
import { createRoadNormalMap, createRockNormalMap } from './normal-maps.js';
import { CONFIG as C, FEATURES as F } from '../config.js';

const smooth = t => t*t*(3-2*t);
const clamp01 = v => Math.max(0,Math.min(1,v));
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
const BIOMES = [
  {name:'grassland', label:'Grassland', sky:0x9fc3df, fog:0x9fc3df, hemi:0xdfefff, ground:0x55603f, sun:0xfff1d6, fogNear:180, fogFar:720},
  {name:'desert', label:'Desert', sky:0xe5bd8a, fog:0xd8b78e, hemi:0xffe0b5, ground:0x806443, sun:0xffd39a, fogNear:150, fogFar:620},
  {name:'forest', label:'Muddy Forest', sky:0x849b91, fog:0x849b91, hemi:0xc4d4c7, ground:0x394b3c, sun:0xd8e4ce, fogNear:120, fogFar:500},
  {name:'mountains', label:'Rocky Mountains', sky:0xaab7c2, fog:0xaab7c2, hemi:0xd9e1e8, ground:0x62666b, sun:0xf0e8d8, fogNear:190, fogFar:760}
];
const BIOME_COLORS = {
  grassland:{grass:0x71805b,sand:0xb99b62,mud:0x514536,rock:0x77736a,trail:0xc0ad7d},
  desert:{grass:0xa49a60,sand:0xc9a15e,mud:0x806044,rock:0x927858,trail:0x87643e},
  forest:{grass:0x526b47,sand:0x8c805e,mud:0x46513c,rock:0x66675f,trail:0xb1a17b},
  mountains:{grass:0x777d70,sand:0x9c927f,mud:0x68675f,rock:0x777b7d,trail:0xc1bdb1}
};
const mod = (n,m) => ((n%m)+m)%m;

export function createTerrain(scene, physics) {
  const { RAPIER, world }=physics, cfg=C.terrain, size=cfg.chunkSize, cells=cfg.cells, side=cells+1;
  const chunks=new Map(), root=new THREE.Group(), origin={x:0,z:0};
  const roadNormalMap=createRoadNormalMap();
  const rockNormalMap=createRockNormalMap();
  roadNormalMap.wrapS=THREE.ClampToEdgeWrapping;roadNormalMap.wrapT=THREE.RepeatWrapping;
  rockNormalMap.wrapS=rockNormalMap.wrapT=THREE.RepeatWrapping;
  roadNormalMap.anisotropy=rockNormalMap.anisotropy=16;
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:cfg.roadRoughness,normalMap:roadNormalMap,normalScale:new THREE.Vector2(0.28,0.28)});
  const roadMaterial=new THREE.MeshStandardMaterial({color:0x817967,roughness:0.92,normalMap:roadNormalMap,normalScale:new THREE.Vector2(0.34,0.34)});
  material.onBeforeCompile=shader=>{
    shader.uniforms.roughnessDetailEnabled={value:F.materialRoughness?1:0};
    roughnessUniform=shader.uniforms.roughnessDetailEnabled;
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vRoadUv;');
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvRoadUv=uv;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 vRoadUv;\nuniform float roughnessDetailEnabled;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nif(roughnessDetailEnabled>0.5){float treadDistance=min(abs(vRoadUv.x-0.375),abs(vRoadUv.x-0.625));float treadMask=(1.0-smoothstep(0.012,0.03,treadDistance));roughnessFactor=mix(roughnessFactor,0.5,treadMask*0.8);}');
  };
  material.customProgramCacheKey=()=> 'terrain-roughness-tire-tracks-v2';
  const surfaceData=Object.fromEntries(Object.entries(cfg.surfaces).map(([name,values])=>[name,{name,...values}]));
  const trailColors=Object.fromEntries(Object.entries(BIOME_COLORS).map(([name,p])=>[name,new THREE.Color(p.trail)]));
  const colorScratch=new THREE.Color();
  const paletteColors=Object.fromEntries(Object.entries(BIOME_COLORS).map(([name,palette])=>[name,Object.fromEntries(Object.entries(palette).map(([key,hex])=>[key,new THREE.Color(hex)]))]));
  let roughnessUniform=null;
  const blendedSurface={name:'grass',grip:1,rolling:1,sink:1,travel:0};
  let weatherGrip=1,weatherRolling=1;
  const propGeometries={
    grassland:new THREE.ConeGeometry(1.0,3.8,5),
    desert:new THREE.CylinderGeometry(0.32,0.42,3.2,6),
    forest:new THREE.ConeGeometry(1.45,5.5,6)
  };
  const propMaterials={
    grassland:new THREE.MeshLambertMaterial({color:0x45633b}),
    desert:new THREE.MeshLambertMaterial({color:0x557b43}),
    forest:new THREE.MeshLambertMaterial({color:0x294b32})
  };
  const rockGeometry=new THREE.DodecahedronGeometry(1,0);
  const rockMaterials={
    grassland:new THREE.MeshStandardMaterial({color:0x77766b,roughness:cfg.rockRoughness}),
    desert:new THREE.MeshStandardMaterial({color:0x927858,roughness:cfg.rockRoughness}),
    forest:new THREE.MeshStandardMaterial({color:0x5e655b,roughness:cfg.rockRoughness}),
    mountains:new THREE.MeshStandardMaterial({color:0x777b7d,roughness:cfg.rockRoughness})
  };
  for(const rockMaterial of Object.values(rockMaterials)) { rockMaterial.normalMap=rockNormalMap;rockMaterial.normalScale.set(0.24,0.24);rockMaterial.roughness=cfg.rockRoughness; }
  const plantCounts={grassland:11,desert:9,forest:20,mountains:0};
  const rockCounts={grassland:5,desert:12,forest:7,mountains:19};

  // Offset the sequence so the starting area is grassland, then repeat every 1,800m.
  function biomeWeights(z) {
    const length=cfg.biomeLength, blend=cfg.biomeBlend, shifted=z+length*0.5;
    const segment=Math.floor(shifted/length), local=shifted-segment*length, index=mod(segment,BIOMES.length);
    if(local<blend) {
      const t=smooth(local/blend);
      return [[mod(index-1,BIOMES.length),1-t],[index,t]];
    }
    if(local>length-blend) {
      const t=smooth((local-(length-blend))/blend);
      return [[index,1-t],[mod(index+1,BIOMES.length),t]];
    }
    return [[index,1]];
  }
  function biomeAt(z) {
    const length=cfg.biomeLength, shifted=z+length*0.5;
    return BIOMES[mod(Math.floor(shifted/length),BIOMES.length)];
  }
  // Deterministic, smooth mountain route centreline and elevation. The zero point stays at the existing spawn.
  const roadHalfWidth=cfg.roadWidth*0.5;
  const roadCenterBase=42*noise(0,0,cfg.seed+5101)+18*noise(0,0,cfg.seed+5102)+6*noise(0,0,cfg.seed+5103);
  function roadCenter(z) {
    return 42*noise(0,z*0.0015,cfg.seed+5101)+18*noise(0,z*0.0045,cfg.seed+5102)+6*noise(0,z*0.012,cfg.seed+5103)-roadCenterBase;
  }
  const roadElevationBase=34*noise(0,0,cfg.seed+5201)+20*noise(0,0,cfg.seed+5202)+5*noise(0,0,cfg.seed+5203)+0.13*noise(0,0,cfg.seed+5204)+0.045*noise(0,0,cfg.seed+5205);
  function roadElevation(z) {
    const broad=34*noise(0,z*0.00075,cfg.seed+5201);
    const climb=20*noise(0,z*0.0022,cfg.seed+5202);
    const rough=5*noise(0,z*0.008,cfg.seed+5203);
    const bumps=0.13*noise(0,z*0.045,cfg.seed+5204)+0.045*noise(0,z*0.12,cfg.seed+5205);
    return broad+climb+rough+bumps-roadElevationBase;
  }
  // Shared world-space ground function: terrain, props and tracks sample the same surface.
  function ground(x,z,s) {
    const shape=0.62*noise(x*0.0045,z*0.0045,s)
      +0.28*noise(x*0.013,z*0.013,s+91)+0.10*noise(x*0.032,z*0.032,s+173);
    const zero=0.62*noise(0,0,s)+0.28*noise(0,0,s+91)+0.10*noise(0,0,s+173);
    return cfg.hillAmplitude*(shape-zero);
  }
  function heightAt(x,z) {
    const seed=cfg.seed,weights=F.biomeTerrain?biomeWeights(z):[];
    let dunes=0,forestRoll=0,mountain=0;
    for(const [index,w] of weights) {
      const name=BIOMES[index].name;
      if(name==='desert') dunes+=w*(1.4*Math.sin(x*0.014+z*0.006)+0.7*Math.sin(x*0.027-z*0.009));
      if(name==='forest') forestRoll+=w*1.5*noise(x*0.021,z*0.021,seed+2401);
      if(name==='mountains') {
        const clearance=smooth(clamp01((Math.abs(x-roadCenter(z))-(roadHalfWidth+cfg.mountainClearance))/cfg.mountainFade));
        mountain+=w*(6.5*Math.max(0,noise(x*0.009,z*0.009,seed+2701))+1.4*noise(x*0.035,z*0.035,seed+2801))*clearance;
      }
    }
    const base=ground(x,z,seed);
    const broad=noise(x*0.006,z*0.006,seed+401);
    const rockRoughness=Math.max(0,broad-0.38)*noise(x*0.075,z*0.075,seed+1901)*0.7;
    const natural=base+dunes+forestRoll+mountain+rockRoughness;
    const distance=Math.abs(x-roadCenter(z));
    const shoulder=clamp01(1-(distance-roadHalfWidth)/cfg.roadShoulderBlend);
    const roadBlend=smooth(shoulder);
    return natural+(roadElevation(z)-natural)*roadBlend;
  }
  function trailAt(x,z) {
    return clamp01((cfg.trailWidth-Math.abs(x-roadCenter(z)))/Math.max(0.001,cfg.trailWidth));
  }
  function surfaceNameFor(biome,broad,detail) {
    if(!F.biomeTerrain) return broad<-.34?'sand':broad>.38?'rock':detail>.28?'mud':'grass';
    if(biome==='desert') return broad>0.72?'rock':'sand';
    if(biome==='forest') return detail>-0.12?'mud':(broad>0.58?'rock':'grass');
    if(biome==='mountains') return 'rock';
    return broad<-.5?'sand':detail>.5?'mud':broad>.62?'rock':'grass';
  }
  function surfaceAt(x,z) {
    // Surface identity follows the biome under the vehicle, never the global time-cycle target.
    const localBiome=F.biomeTerrain?biomeAt(z).name:'grassland';
    const broad=noise(x*0.006,z*0.006,cfg.seed+401),detail=noise(x*0.018,z*0.018,cfg.seed+907);
    const value=surfaceData[surfaceNameFor(localBiome,broad,detail)];
    blendedSurface.name=value.name;
    blendedSurface.grip=value.grip*weatherGrip;
    blendedSurface.rolling=value.rolling*weatherRolling;
    blendedSurface.sink=value.name==='sand'?0.72:value.name==='mud'?0.62:1;
    blendedSurface.travel=value.name==='sand'?0.08:value.name==='mud'?0.12:0;
    return blendedSurface;
  }
  function colorFor(biome,surface,x,z) {
    const localName=F.biomeTerrain?biome.name:'grassland';
    colorScratch.copy(paletteColors[localName][surface.name]||paletteColors[localName].grass);
    if(F.visibleTrail) {
      const strength=trailAt(x,z)*cfg.trailStrength;
      if(strength>0) colorScratch.lerp(trailColors[localName],strength);
    }
    return colorScratch;
  }
  scene.add(root);

  function addProps(mesh,cx,cz,biome) {
    const name=biome.name, plantCount=plantCounts[name]||0, rockCount=rockCounts[name]||0;
    const matrix=new THREE.Matrix4(), position=new THREE.Vector3(), quaternion=new THREE.Quaternion(), scale=new THREE.Vector3();
    const dummy=new THREE.Object3D();
    if(plantCount && propGeometries[name]) {
      const plants=new THREE.InstancedMesh(propGeometries[name],propMaterials[name],plantCount);
      let count=0;
      for(let i=0;i<plantCount*3 && count<plantCount;i++) {
        const rx=(hash(cx*31+i,cz*17+i,cfg.seed+301)+1)*0.5;
        const rz=(hash(cx*19+i,cz*37+i,cfg.seed+503)+1)*0.5;
        const x=cx*size+rx*size,z=cz*size+rz*size;
        if(Math.abs(x-roadCenter(z))<roadHalfWidth+5 || trailAt(x,z)>0.12) continue;
        const y=heightAt(x,z);
        dummy.position.set(rx*size,y+(name==='desert'?1.6:name==='forest'?2.7:1.9),rz*size);
        dummy.rotation.set(0,rx*6.28,0);
        const s=0.65+Math.abs(hash(i,cx+cz,cfg.seed+701))*0.75;
        dummy.scale.set(s,s,s); dummy.updateMatrix(); plants.setMatrixAt(count++,dummy.matrix);
      }
      plants.count=count; plants.instanceMatrix.needsUpdate=true; plants.castShadow=true; plants.receiveShadow=true;
      if(count) { plants.visible=F.biomeProps; mesh.add(plants); }
    }
    if(rockCount) {
      const rocks=new THREE.InstancedMesh(rockGeometry,rockMaterials[name],rockCount);
      let count=0;
      for(let i=0;i<rockCount*3 && count<rockCount;i++) {
        const rx=(hash(cx*43+i,cz*23+i,cfg.seed+809)+1)*0.5;
        const rz=(hash(cx*29+i,cz*41+i,cfg.seed+907)+1)*0.5;
        const x=cx*size+rx*size,z=cz*size+rz*size;
        if(Math.abs(x-roadCenter(z))<roadHalfWidth+cfg.mountainClearance || trailAt(x,z)>0.14) continue;
        const y=heightAt(x,z), s=0.45+Math.abs(hash(i,cz+cx,cfg.seed+1103))*1.1;
        dummy.position.set(rx*size,y+s*0.45,rz*size);
        dummy.rotation.set(rx*2,rz*6.28,0); dummy.scale.set(s,s*0.65,s*0.9);
        dummy.updateMatrix(); rocks.setMatrixAt(count++,dummy.matrix);
      }
      rocks.count=count; rocks.instanceMatrix.needsUpdate=true; rocks.castShadow=true; rocks.receiveShadow=true;
      if(count) { rocks.visible=F.biomeProps; mesh.add(rocks); }
    }
  }

  let playerChunkX=0,playerChunkZ=0;
  function addChunk(cx,cz) {
    const key=cx+','+cz;
    if(chunks.has(key)) return;
    const wx=cx*size,wz=cz*size,vertices=new Float32Array(side*side*3),colors=new Float32Array(side*side*3);
    const indices=new Uint32Array(cells*cells*6),uvs=new Float32Array(side*side*2);
    let v=0,u=0;
    for(let iz=0;iz<side;iz++) for(let ix=0;ix<side;ix++) {
      const x=wx+ix*size/cells,z=wz+iz*size/cells,y=heightAt(x,z);
      vertices[v++]=ix*size/cells;vertices[v++]=y;vertices[v++]=iz*size/cells;
      uvs[u++]=(x-roadCenter(z)+cfg.roadNormalTileX*0.5)/cfg.roadNormalTileX;uvs[u++]=z/cfg.roadNormalTileZ;
    }
    let p=0;
    for(let iz=0;iz<cells;iz++) for(let ix=0;ix<cells;ix++) {
      const a=iz*side+ix,b=a+1,c=a+side,d=c+1;
      indices[p++]=a;indices[p++]=c;indices[p++]=b;indices[p++]=b;indices[p++]=c;indices[p++]=d;
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.BufferAttribute(vertices,3));
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
    geometry.setAttribute('uv',new THREE.BufferAttribute(uvs,2));
    geometry.setIndex(new THREE.BufferAttribute(indices,1)); geometry.computeVertexNormals();
    const mesh=new THREE.Mesh(geometry,material);
    mesh.position.set(wx-origin.x,0,wz-origin.z);mesh.receiveShadow=true;mesh.frustumCulled=true;root.add(mesh);
    const biome=biomeAt(wz+size*0.5);
    addProps(mesh,cx,cz,biome);
    const collider=world.createCollider(RAPIER.ColliderDesc.trimesh(vertices,indices).setTranslation(wx-origin.x,0,wz-origin.z));
    let roadGeometry=null,roadCollider=null;
    // One detailed road ribbon per longitudinal terrain chunk; its collision stays aligned with the visible surface.
    if(cx===Math.floor(roadCenter(wz+size*0.5)/size)) {
      const rows=Math.max(2,Math.ceil(size/cfg.roadSampleSpacing));
      const roadVertices=new Float32Array((rows+1)*2*3),roadUvs=new Float32Array((rows+1)*2*2);
      const roadIndices=new Uint32Array(rows*6);
      let rv=0,ru=0,ri=0;
      for(let row=0;row<=rows;row++) {
        const z=wz+size*row/rows,center=roadCenter(z);
        const dx=(roadCenter(z+1)-roadCenter(z-1))*0.5,inv=1/Math.sqrt(1+dx*dx);
        const nx=inv,nz=-dx*inv;
        for(let sideIndex=0;sideIndex<2;sideIndex++) {
          const side=sideIndex===0?-1:1,px=center+nx*side*roadHalfWidth,pz=z+nz*side*roadHalfWidth;
          roadVertices[rv++]=px-wx;roadVertices[rv++]=roadElevation(pz)+0.035;roadVertices[rv++]=pz-wz;
          roadUvs[ru++]=sideIndex;roadUvs[ru++]=z/6.4;
        }
        if(row<rows) {
          const a=row*2,b=a+1,c=a+2,d=a+3;
          roadIndices[ri++]=a;roadIndices[ri++]=c;roadIndices[ri++]=b;
          roadIndices[ri++]=b;roadIndices[ri++]=c;roadIndices[ri++]=d;
        }
      }
      roadGeometry=new THREE.BufferGeometry();
      roadGeometry.setAttribute('position',new THREE.BufferAttribute(roadVertices,3));
      roadGeometry.setAttribute('uv',new THREE.BufferAttribute(roadUvs,2));
      roadGeometry.setIndex(new THREE.BufferAttribute(roadIndices,1));
      roadGeometry.computeVertexNormals();
      const roadMesh=new THREE.Mesh(roadGeometry,roadMaterial);
      roadMesh.receiveShadow=true;roadMesh.castShadow=false;roadMesh.visible=F.mountainRoad;mesh.add(roadMesh);
      roadCollider=world.createCollider(RAPIER.ColliderDesc.trimesh(roadVertices,roadIndices).setTranslation(wx-origin.x,0,wz-origin.z));
      roadCollider.setEnabled(F.mountainRoad);
    }
    const chunk={mesh,geometry,collider,roadGeometry,roadCollider,roadMesh:roadGeometry?mesh.children[mesh.children.length-1]:null,cx,cz};
    chunks.set(key,chunk);
    recolorChunk(chunk);
  }
  function recolorChunk(chunk) {
    const pos=chunk.geometry.attributes.position, colors=chunk.geometry.attributes.color;
    let k=0;
    for(let i=0;i<pos.count;i++) {
      const x=chunk.cx*size+pos.getX(i),z=chunk.cz*size+pos.getZ(i);
      const col=colorFor(biomeAt(z),surfaceAt(x,z),x,z);
      colors.array[k++]=col.r;colors.array[k++]=col.g;colors.array[k++]=col.b;
    }
    colors.needsUpdate=true;
  }
  function removeChunk(key,chunk) {
    root.remove(chunk.mesh);chunk.geometry.dispose();if(chunk.roadGeometry)chunk.roadGeometry.dispose();world.removeCollider(chunk.collider,true);if(chunk.roadCollider)world.removeCollider(chunk.roadCollider,true);chunks.delete(key);
  }
  let trailEnabled=F.visibleTrail, propsEnabled=F.biomeProps, biomeTerrainEnabled=F.biomeTerrain, roadEnabled=F.mountainRoad;
  function update(body) {
    const pos=body.translation(),worldX=pos.x+origin.x,worldZ=pos.z+origin.z;
    const centerX=Math.floor(worldX/size),centerZ=Math.floor(worldZ/size),radius=cfg.loadRadius;
    playerChunkX=centerX;playerChunkZ=centerZ;
    if(F.terrainStreaming) {
      for(let z=centerZ-radius;z<=centerZ+radius;z++) for(let x=centerX-radius;x<=centerX+radius;x++) addChunk(x,z);
      for(const [key,chunk] of chunks) if(Math.abs(chunk.cx-centerX)>radius||Math.abs(chunk.cz-centerZ)>radius) removeChunk(key,chunk);
    }
    if(biomeTerrainEnabled!==F.biomeTerrain) {
      biomeTerrainEnabled=F.biomeTerrain;
      for(const [key,chunk] of [...chunks]) { const {cx,cz}=chunk; removeChunk(key,chunk); addChunk(cx,cz); }
    }
    if(trailEnabled!==F.visibleTrail) {
      trailEnabled=F.visibleTrail;
      for(const chunk of chunks.values()) recolorChunk(chunk);
    }
    if(propsEnabled!==F.biomeProps) { propsEnabled=F.biomeProps; for(const chunk of chunks.values()) for(const child of chunk.mesh.children) if(child!==chunk.roadMesh) child.visible=propsEnabled; }
    if(roadEnabled!==F.mountainRoad) { roadEnabled=F.mountainRoad; for(const chunk of chunks.values()) { if(chunk.roadMesh)chunk.roadMesh.visible=roadEnabled; if(chunk.roadCollider)chunk.roadCollider.setEnabled(roadEnabled); } }
    let sx=0,sz=0;
    if(F.floatingOrigin&&(Math.abs(pos.x)>cfg.rebaseDistance||Math.abs(pos.z)>cfg.rebaseDistance)) {
      sx=Math.trunc(pos.x/size)*size;sz=Math.trunc(pos.z/size)*size;
      if(sx||sz) {
        origin.x+=sx;origin.z+=sz;
        body.setTranslation({x:pos.x-sx,y:pos.y,z:pos.z-sz},true);
        for(let i=0;i<particleCount;i++){particlePositions[i*3]-=sx;particlePositions[i*3+2]-=sz;}
        for(let i=0;i<trackCount;i++){trackPositions[i*3]-=sx;trackPositions[i*3+2]-=sz;}
        if(lastTrack.valid){lastTrack.x-=sx;lastTrack.z-=sz;}
        particleGeometry.attributes.position.needsUpdate=true;trackGeometry.attributes.position.needsUpdate=true;
        for(const chunk of chunks.values()) {
          chunk.mesh.position.x-=sx;chunk.mesh.position.z-=sz;
          const cp=chunk.collider.translation();chunk.collider.setTranslation({x:cp.x-sx,y:cp.y,z:cp.z-sz});
          if(chunk.roadCollider){const rp=chunk.roadCollider.translation();chunk.roadCollider.setTranslation({x:rp.x-sx,y:rp.y,z:rp.z-sz});}
        }
      }
    }
    return {x:sx,z:sz};
  }
  const particleCount=240,particlePositions=new Float32Array(particleCount*3),particleLife=new Float32Array(particleCount);
  for(let i=0;i<particleCount;i++) particlePositions[i*3+1]=-1000;
  const particleVelocity=Array.from({length:particleCount},()=>({x:0,y:0,z:0}));
  const particleGeometry=new THREE.BufferGeometry();
  particleGeometry.setAttribute('position',new THREE.BufferAttribute(particlePositions,3).setUsage(THREE.DynamicDrawUsage));
  const particleMaterial=new THREE.PointsMaterial({color:0xc5ad82,size:0.16,transparent:true,opacity:0.58,depthWrite:false,sizeAttenuation:true});
  const particles=new THREE.Points(particleGeometry,particleMaterial);particles.frustumCulled=false;scene.add(particles);
  const trackCount=1800,trackPositions=new Float32Array(trackCount*3),trackGeometry=new THREE.BufferGeometry();
  for(let i=0;i<trackCount;i++) trackPositions[i*3+1]=-1000;
  trackGeometry.setAttribute('position',new THREE.BufferAttribute(trackPositions,3).setUsage(THREE.DynamicDrawUsage));
  const trackMaterial=new THREE.PointsMaterial({color:0x40372c,size:0.19,transparent:true,opacity:0.42,depthWrite:false,sizeAttenuation:true});
  const tracks=new THREE.Points(trackGeometry,trackMaterial);tracks.frustumCulled=false;scene.add(tracks);
  let trackCursor=0,trackCarry=0,lastTrack={x:0,z:0,valid:false},particleCursor=0,spawnCarry=0;
  function updateEffects(body,speed,dt) {
    for(let i=0;i<particleCount;i++) if(particleLife[i]>0) {
      const v=particleVelocity[i];particlePositions[i*3]+=v.x*dt;particlePositions[i*3+1]+=v.y*dt;particlePositions[i*3+2]+=v.z*dt;
      v.y-=2.8*dt;v.x*=1-0.8*dt;v.z*=1-0.8*dt;particleLife[i]-=dt;
      if(particleLife[i]<=0) particlePositions[i*3+1]=-1000;
    }
    const p=body.translation(),q=body.rotation(),worldX=p.x+origin.x,worldZ=p.z+origin.z;
    const f={x:2*(q.x*q.z+q.w*q.y),z:1-2*(q.x*q.x+q.y*q.y)},side={x:f.z,z:-f.x},surface=surfaceAt(worldX,worldZ);
    const intensity=surface.name==='sand'?1:surface.name==='mud'?0.72:surface.name==='grass'?0.24:0;
    if(F.surfaceEffects&&(surface.name==='sand'||surface.name==='mud')) {
      if(lastTrack.valid) trackCarry+=Math.hypot(p.x-lastTrack.x,p.z-lastTrack.z);
      lastTrack.x=p.x;lastTrack.z=p.z;lastTrack.valid=true;
      while(trackCarry>=0.45) {
        trackCarry-=0.45;
        for(const sign of [-1,1]) {
          const i=trackCursor++%trackCount,x=p.x-f.x*1.35+side.x*sign*0.72,z=p.z-f.z*1.35+side.z*sign*0.72;
          trackPositions[i*3]=x;trackPositions[i*3+1]=heightAt(x+origin.x,z+origin.z)+0.035;trackPositions[i*3+2]=z;
        }
      }
      trackGeometry.attributes.position.needsUpdate=true;
    } else lastTrack.valid=false;
    if(F.surfaceEffects&&intensity>0&&Math.abs(speed)>4) {
      spawnCarry+=dt*(Math.abs(speed)*0.9*intensity);
      while(spawnCarry>=0.08) {
        spawnCarry-=0.08;
        for(const sign of [-1,1]) {
          const i=particleCursor++%particleCount,x=p.x-f.x*1.8+side.x*sign*0.72,z=p.z-f.z*1.8+side.z*sign*0.72;
          particlePositions[i*3]=x;particlePositions[i*3+1]=p.y-0.28;particlePositions[i*3+2]=z;
          const v=particleVelocity[i];v.x=-f.x*(1+Math.random()*1.8)+(Math.random()-0.5)*1.2;v.y=0.5+Math.random()*1.5;v.z=-f.z*(1+Math.random()*1.8)+(Math.random()-0.5)*1.2;
          particleLife[i]=0.45+Math.random()*0.45;
        }
      }
    }
    particleGeometry.attributes.position.needsUpdate=true;
  }
  const initial={x:0,y:0,z:0};update({translation:()=>initial,setTranslation(){}});
  return {
    update,updateEffects,surfaceAt,biomeAt,
    setWeatherEffect(grip=1,rolling=1){weatherGrip=grip;weatherRolling=rolling;},
    setNormalMapsEnabled(enabled){
      const value=!!enabled;
      material.normalMap=value?roadNormalMap:null;
      for(const rockMaterial of Object.values(rockMaterials)) rockMaterial.normalMap=value?rockNormalMap:null;
      material.needsUpdate=true;for(const rockMaterial of Object.values(rockMaterials)) rockMaterial.needsUpdate=true;
    },
    setRoughnessEnabled(enabled){if(roughnessUniform) roughnessUniform.value=enabled?1:0;},
    setMountainRoadEnabled(enabled){roadEnabled=!!enabled;for(const chunk of chunks.values()){if(chunk.roadMesh)chunk.roadMesh.visible=roadEnabled;if(chunk.roadCollider)chunk.roadCollider.setEnabled(roadEnabled);}},
    heightAt(x,z){return heightAt(x+origin.x,z+origin.z);},
    get origin(){return {...origin};},get chunkCount(){return chunks.size;},
    dispose(){
      for(const [key,chunk] of chunks) removeChunk(key,chunk);
      scene.remove(root,particles,tracks);material.dispose();roadMaterial.dispose();roadNormalMap.dispose();rockNormalMap.dispose();particleGeometry.dispose();particleMaterial.dispose();trackGeometry.dispose();trackMaterial.dispose();
      for(const g of Object.values(propGeometries)) g.dispose();
      rockGeometry.dispose();for(const m of [...Object.values(propMaterials),...Object.values(rockMaterials)]) m.dispose();
    }
  };
}
