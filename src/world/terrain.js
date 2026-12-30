import * as THREE from 'three';
import { createSnowNormalMap, createRoadNormalMap, createRockNormalMap } from './normal-maps.js';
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
function fbm(x,z,seed) {
  let sum=0, amplitude=0.5, frequency=1, total=0;
  for(let octave=0;octave<4;octave++) {
    sum+=noise(x*frequency,z*frequency,seed+octave*1013)*amplitude;
    total+=amplitude; amplitude*=0.5; frequency*=2;
  }
  return sum/total;
}

const BIOMES = [
  {name:'grassland', label:'Grassland', sky:0x9fc3df, fog:0x9fc3df, hemi:0xdfefff, ground:0x55603f, sun:0xfff1d6, fogNear:180, fogFar:720},
  {name:'desert', label:'Desert', sky:0xe5bd8a, fog:0xd8b78e, hemi:0xffe0b5, ground:0x806443, sun:0xffd39a, fogNear:150, fogFar:620},
  {name:'snow', label:'Snow & Ice', sky:0xb8cddd, fog:0xb8cddd, hemi:0xe8f3ff, ground:0x687b8a, sun:0xf3f6ff, fogNear:170, fogFar:680},
  {name:'forest', label:'Muddy Forest', sky:0x849b91, fog:0x849b91, hemi:0xc4d4c7, ground:0x394b3c, sun:0xd8e4ce, fogNear:120, fogFar:500},
  {name:'mountains', label:'Rocky Mountains', sky:0xaab7c2, fog:0xaab7c2, hemi:0xd9e1e8, ground:0x62666b, sun:0xf0e8d8, fogNear:190, fogFar:760}
];
const BIOME_COLORS = {
  grassland:{grass:0x71805b,sand:0xb99b62,ice:0xa8c6d0,mud:0x514536,rock:0x77736a,trail:0xc0ad7d},
  desert:{grass:0xa49a60,sand:0xc9a15e,ice:0xb9c8c8,mud:0x806044,rock:0x927858,trail:0x87643e},
  snow:{grass:0xaebfbd,sand:0xc7c4b7,ice:0xdce8ee,mud:0x7f8c91,rock:0x8d9ba4,trail:0x718795},
  forest:{grass:0x526b47,sand:0x8c805e,ice:0xa7b7b4,mud:0x46513c,rock:0x66675f,trail:0xb1a17b},
  mountains:{grass:0x777d70,sand:0x9c927f,ice:0xb9cbd5,mud:0x68675f,rock:0x777b7d,trail:0xc1bdb1}
};
const mod = (n,m) => ((n%m)+m)%m;

export function createTerrain(scene, physics) {
  const { RAPIER, world }=physics, cfg=C.terrain, size=cfg.chunkSize, cells=cfg.cells, side=cells+1;
  const chunks=new Map(), root=new THREE.Group(), origin={x:0,z:0};
  const roadNormalMap=createRoadNormalMap();
  const snowNormalMap=createSnowNormalMap();
  const rockNormalMap=createRockNormalMap();
  roadNormalMap.wrapS=THREE.ClampToEdgeWrapping;roadNormalMap.wrapT=THREE.RepeatWrapping;
  snowNormalMap.wrapS=snowNormalMap.wrapT=THREE.RepeatWrapping;
  rockNormalMap.wrapS=rockNormalMap.wrapT=THREE.RepeatWrapping;
  roadNormalMap.anisotropy=snowNormalMap.anisotropy=rockNormalMap.anisotropy=16;
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:cfg.roadRoughness,normalMap:roadNormalMap,normalScale:new THREE.Vector2(0.28,0.28)});
  const snowMaterial=new THREE.MeshStandardMaterial({color:0xffffff,roughness:cfg.snowRoughness,normalMap:snowNormalMap,normalScale:new THREE.Vector2(0.32,0.32)});
  let roughnessUniform=null;
  material.onBeforeCompile=shader=>{
    shader.uniforms.roughnessDetailEnabled={value:F.materialRoughness?1:0};
    roughnessUniform=shader.uniforms.roughnessDetailEnabled;
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute float iceWeight;\nvarying float vIceWeight;\nvarying vec2 vRoadUv;');
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvIceWeight=iceWeight;\nvRoadUv=uv;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying float vIceWeight;\nvarying vec2 vRoadUv;\nuniform float roughnessDetailEnabled;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nif(roughnessDetailEnabled>0.5){\n float roadDistance=abs(vRoadUv.x-0.5)*6.4;\n float roadMask=1.0-smoothstep(3.0,3.2,roadDistance);\n float treadDistance=min(abs(vRoadUv.x-0.375),abs(vRoadUv.x-0.625));\n float treadMask=(1.0-smoothstep(0.012,0.03,treadDistance))*roadMask;\n float patchNoise=sin(vRoadUv.y*0.73+sin(vRoadUv.y*0.17)*2.1+vRoadUv.x*4.7)*sin(vRoadUv.y*0.29+vRoadUv.x*1.8);\n float icePatch=smoothstep(0.82,0.97,patchNoise)*roadMask*vIceWeight;\n roughnessFactor=mix(roughnessFactor,0.5,treadMask*0.8);\n roughnessFactor=mix(roughnessFactor,0.08,icePatch);\n}');
  };
  material.customProgramCacheKey=()=> 'terrain-roughness-ice-tracks-v1';
  snowMaterial.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nattribute float snowTone;\nvarying float vSnowTone;');
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvSnowTone=snowTone;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying float vSnowTone;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\nfloat snowShade=smoothstep(-0.35,0.35,vSnowTone);\ndiffuseColor.rgb*=mix(vec3(0.82,0.88,0.93),vec3(0.98,0.99,1.0),snowShade);');
  };
  snowMaterial.customProgramCacheKey=()=> 'procedural-snow-tone-v1';
  const surfaceData=Object.fromEntries(Object.entries(cfg.surfaces).map(([name,values])=>[name,{name,...values}]));
  const trailColors=Object.fromEntries(Object.entries(BIOME_COLORS).map(([name,p])=>[name,new THREE.Color(p.trail)]));
  const colorScratch=new THREE.Color(),trailScratch=new THREE.Color();
  const paletteColors=Object.fromEntries(Object.entries(BIOME_COLORS).map(([name,palette])=>[name,Object.fromEntries(Object.entries(palette).map(([key,hex])=>[key,new THREE.Color(hex)]))]));
  const biomeTransition={from:0,to:0,blend:0};
  const blendedSurface={name:'grass',grip:1,rolling:1,sink:1,travel:0};
  let weatherGrip=1,weatherRolling=1;
  const propGeometries={
    grassland:new THREE.ConeGeometry(1.0,3.8,5),
    desert:new THREE.CylinderGeometry(0.32,0.42,3.2,6),
    snow:new THREE.ConeGeometry(1.15,5.0,5),
    forest:new THREE.ConeGeometry(1.45,5.5,6)
  };
  const propMaterials={
    grassland:new THREE.MeshLambertMaterial({color:0x45633b}),
    desert:new THREE.MeshLambertMaterial({color:0x557b43}),
    snow:new THREE.MeshLambertMaterial({color:0x315b56}),
    forest:new THREE.MeshLambertMaterial({color:0x294b32})
  };
  const rockGeometry=new THREE.DodecahedronGeometry(1,0);
  const rockMaterials={
    grassland:new THREE.MeshStandardMaterial({color:0x77766b,roughness:cfg.rockRoughness}),
    desert:new THREE.MeshStandardMaterial({color:0x927858,roughness:cfg.rockRoughness}),
    snow:new THREE.MeshStandardMaterial({color:0x9ba9b2,roughness:cfg.rockRoughness}),
    forest:new THREE.MeshStandardMaterial({color:0x5e655b,roughness:cfg.rockRoughness}),
    mountains:new THREE.MeshStandardMaterial({color:0x777b7d,roughness:cfg.rockRoughness})
  };
  for(const rockMaterial of Object.values(rockMaterials)) { rockMaterial.normalMap=rockNormalMap;rockMaterial.normalScale.set(0.24,0.24);rockMaterial.roughness=cfg.rockRoughness; }
  const plantCounts={grassland:11,desert:9,snow:13,forest:20,mountains:0};
  const rockCounts={grassland:5,desert:12,snow:6,forest:7,mountains:19};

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
  function roadCenter(z) { return Math.sin(z*0.0032)*22+Math.sin(z*0.0011)*11; }
  // Shared world-space ground function: terrain, props, tracks and snow pieces sample the same surface.
  function ground(d,s) {
    const {x,z,roadDistance=Infinity,snowWeight=0}=d;
    const shape=0.62*noise(x*0.0045,z*0.0045,s)
      +0.28*noise(x*0.013,z*0.013,s+91)+0.10*noise(x*0.032,z*0.032,s+173);
    const zero=0.62*noise(0,0,s)+0.28*noise(0,0,s+91)+0.10*noise(0,0,s+173);
    const base=cfg.hillAmplitude*(shape-zero);
    if(!F.snowProceduralNoise||snowWeight<=0) return base;
    const blend=clamp01(cfg.snowNoiseBlend);
    const fieldFade=smooth(clamp01((roadDistance-cfg.trailWidth-1.0)/5.0));
    const roadFade=1-smooth(clamp01(roadDistance/Math.max(0.01,cfg.trailWidth)));
    const drift=1.5*fbm(x*0.05,z*0.05,s+3101)+0.18*fbm(x*0.2,z*0.2,s+3203);
    const bank=Math.exp(-Math.pow((roadDistance-(cfg.trailWidth+1.1))/0.8,2))*(0.4+0.6*Math.abs(fbm(x*0.11,z*0.11,s+3301)));
    const roadMicro=0.02*fbm(x*0.14,z*0.14,s+3407)*roadFade;
    return base+snowWeight*blend*(drift*fieldFade+bank+roadMicro);
  }
  function heightAt(x,z) {
    const seed=cfg.seed,weights=F.biomeTerrain?biomeWeights(z):[];
    let dunes=0,forestRoll=0,mountain=0,snowWeight=0;
    for(const [index,w] of weights) {
      const name=BIOMES[index].name;
      if(name==='snow') snowWeight+=w;
      if(name==='desert') dunes+=w*(1.4*Math.sin(x*0.014+z*0.006)+0.7*Math.sin(x*0.027-z*0.009));
      if(name==='forest') forestRoll+=w*1.5*noise(x*0.021,z*0.021,seed+2401);
      if(name==='mountains') mountain+=w*(6.5*Math.max(0,noise(x*0.009,z*0.009,seed+2701))+1.4*noise(x*0.035,z*0.035,seed+2801));
    }
    const roadDistance=Math.abs(x-roadCenter(z));
    const base=ground({x,z,roadDistance,snowWeight},seed);
    const broad=noise(x*0.006,z*0.006,seed+401);
    const rockRoughness=Math.max(0,broad-0.38)*noise(x*0.075,z*0.075,seed+1901)*0.7;
    return base+dunes+forestRoll+mountain+rockRoughness;
  }
  function trailAt(x,z) {
    return clamp01((cfg.trailWidth-Math.abs(x-roadCenter(z)))/Math.max(0.001,cfg.trailWidth));
  }
  function surfaceNameFor(biome,broad,detail,frost) {
    if(!F.biomeTerrain) return broad<-.34?'sand':broad>.38?'rock':detail>.28?'mud':'grass';
    if(biome==='desert') return broad>0.72?'rock':'sand';
    if(biome==='snow') return frost>0.94?'rock':'ice';
    if(biome==='forest') return detail>-0.12?'mud':(broad>0.58?'rock':'grass');
    if(biome==='mountains') return 'rock';
    return broad<-.5?'sand':detail>.5?'mud':broad>.62?'rock':'grass';
  }
  function surfaceAt(x,z) {
    const from=BIOMES[biomeTransition.from].name,to=BIOMES[biomeTransition.to].name;
    const broad=noise(x*0.006,z*0.006,cfg.seed+401),detail=noise(x*0.018,z*0.018,cfg.seed+907),frost=noise(x*0.011,z*0.011,cfg.seed+1301);
    const a=surfaceData[surfaceNameFor(from,broad,detail,frost)],b=surfaceData[surfaceNameFor(to,broad,detail,frost)],t=biomeTransition.blend;
    blendedSurface.name=t<0.5?a.name:b.name;
    blendedSurface.grip=(a.grip+(b.grip-a.grip)*t)*weatherGrip;
    blendedSurface.rolling=(a.rolling+(b.rolling-a.rolling)*t)*weatherRolling;
    const sinkA=a.name==='sand'?0.72:a.name==='mud'?0.62:1;
    const sinkB=b.name==='sand'?0.72:b.name==='mud'?0.62:1;
    blendedSurface.sink=sinkA+(sinkB-sinkA)*t;
    const travelA=a.name==='sand'?0.08:a.name==='mud'?0.12:0;
    const travelB=b.name==='sand'?0.08:b.name==='mud'?0.12:0;
    blendedSurface.travel=travelA+(travelB-travelA)*t;
    return blendedSurface;
  }
  function colorFor(biome,surface,x,z) {
    const from=BIOMES[biomeTransition.from].name,to=BIOMES[biomeTransition.to].name;
    colorScratch.copy(paletteColors[from][surface.name]||paletteColors[from].grass);
    colorScratch.lerp(paletteColors[to][surface.name]||paletteColors[to].grass,biomeTransition.blend);
    if(F.visibleTrail) {
      const strength=trailAt(x,z)*cfg.trailStrength;
      if(strength>0) { trailScratch.copy(trailColors[from]).lerp(trailColors[to],biomeTransition.blend); colorScratch.lerp(trailScratch,strength); }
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
        if(trailAt(x,z)>0.12) continue;
        const y=heightAt(x,z);
        dummy.position.set(rx*size,y+(name==='desert'?1.6:name==='snow'?2.5:name==='forest'?2.7:1.9),rz*size);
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
        if(trailAt(x,z)>0.14) continue;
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
  function addSnowPieces(cx,cz) {
    const pieces=[],piece=cfg.snowPieceSize||40,near=Math.max(Math.abs(cx-playerChunkX),Math.abs(cz-playerChunkZ))<=1;
    const rowStep=near?cfg.snowNearRowStep:cfg.snowFarRowStep;
    const pointStep=near?cfg.snowNearPointStep:cfg.snowFarPointStep;
    const baseX=cx*size,baseZ=cz*size,across=Math.ceil(size/piece);
    for(let pz=0;pz<across;pz++) for(let px=0;px<across;px++) {
      const tx=baseX+px*piece,tz=baseZ+pz*piece,mid=tz+piece*0.5;
      // Snow overlays must fit completely inside one snow-biome segment; midpoint-only checks leak across boundaries.
      if(biomeAt(tz+0.01).name!=='snow'||biomeAt(tz+piece-0.01).name!=='snow') continue;
      const center=roadCenter(mid),xs=[];
      for(let x=tx;x<tx+piece-0.001;) {
        xs.push(x);
        x+=Math.abs(x-center)<=6?cfg.snowNearPointStep:pointStep;
      }
      xs.push(tx+piece);
      const rows=Math.ceil(piece/rowStep),positions=new Float32Array((rows+1)*xs.length*3),tones=new Float32Array((rows+1)*xs.length),uvs=new Float32Array((rows+1)*xs.length*2),indices=new Uint32Array(rows*(xs.length-1)*6);
      let v=0,k=0,u=0;
      for(let rz=0;rz<=rows;rz++) {
        const z=tz+Math.min(piece,rz*rowStep);
        for(let ix=0;ix<xs.length;ix++) {
          const x=xs[ix],y=heightAt(x,z)+0.025;
          positions[v++]=x-tx;positions[v++]=y;positions[v++]=z-tz;
          tones[k++]=fbm(x*0.05,z*0.05,cfg.seed+3101);
          uvs[u++]=x/cfg.snowNormalTile;uvs[u++]=z/cfg.snowNormalTile;
        }
      }
      let q=0;
      for(let rz=0;rz<rows;rz++) for(let ix=0;ix<xs.length-1;ix++) {
        const a=rz*xs.length+ix,b=a+1,c=a+xs.length,d=c+1;
        indices[q++]=a;indices[q++]=c;indices[q++]=b;indices[q++]=b;indices[q++]=c;indices[q++]=d;
      }
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
      geometry.setAttribute('snowTone',new THREE.BufferAttribute(tones,1));
      geometry.setAttribute('uv',new THREE.BufferAttribute(uvs,2));
      geometry.setIndex(new THREE.BufferAttribute(indices,1));geometry.computeVertexNormals();
      const mesh=new THREE.Mesh(geometry,snowMaterial);
      mesh.position.set(tx-origin.x,0,tz-origin.z);mesh.frustumCulled=true;mesh.renderOrder=1;mesh.receiveShadow=true;root.add(mesh);pieces.push(mesh);
    }
    return pieces;
  }
  function addChunk(cx,cz) {
    const key=cx+','+cz;
    if(chunks.has(key)) return;
    const wx=cx*size,wz=cz*size,vertices=new Float32Array(side*side*3),colors=new Float32Array(side*side*3),iceWeights=new Float32Array(side*side);
    const indices=new Uint32Array(cells*cells*6),uvs=new Float32Array(side*side*2);
    let v=0,u=0;
    for(let iz=0;iz<side;iz++) for(let ix=0;ix<side;ix++) {
      const x=wx+ix*size/cells,z=wz+iz*size/cells,y=heightAt(x,z);
      vertices[v++]=ix*size/cells;vertices[v++]=y;vertices[v++]=iz*size/cells;
      let snowWeight=0;if(F.biomeTerrain) for(const [index,w] of biomeWeights(z)) if(BIOMES[index].name==='snow') snowWeight+=w;
      iceWeights[iz*side+ix]=snowWeight;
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
    geometry.setAttribute('iceWeight',new THREE.BufferAttribute(iceWeights,1));
    geometry.setAttribute('uv',new THREE.BufferAttribute(uvs,2));
    geometry.setIndex(new THREE.BufferAttribute(indices,1)); geometry.computeVertexNormals();
    const mesh=new THREE.Mesh(geometry,material);
    mesh.position.set(wx-origin.x,0,wz-origin.z);mesh.receiveShadow=true;mesh.frustumCulled=true;root.add(mesh);
    const biome=biomeAt(wz+size*0.5);
    addProps(mesh,cx,cz,biome);
    const snowMeshes=addSnowPieces(cx,cz);
    const collider=world.createCollider(RAPIER.ColliderDesc.trimesh(vertices,indices).setTranslation(wx-origin.x,0,wz-origin.z));
    const chunk={mesh,geometry,collider,cx,cz,snowMeshes};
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
    root.remove(chunk.mesh);chunk.geometry.dispose();for(const snow of chunk.snowMeshes){root.remove(snow);snow.geometry.dispose();}world.removeCollider(chunk.collider,true);chunks.delete(key);
  }
  let trailEnabled=F.visibleTrail, propsEnabled=F.biomeProps, biomeTerrainEnabled=F.biomeTerrain;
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
    if(propsEnabled!==F.biomeProps) { propsEnabled=F.biomeProps; for(const chunk of chunks.values()) for(const child of chunk.mesh.children) child.visible=propsEnabled; }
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
          for(const snow of chunk.snowMeshes){snow.position.x-=sx;snow.position.z-=sz;}
          const cp=chunk.collider.translation();chunk.collider.setTranslation({x:cp.x-sx,y:cp.y,z:cp.z-sz});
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
      material.normalMap=value?roadNormalMap:null;snowMaterial.normalMap=value?snowNormalMap:null;
      for(const rockMaterial of Object.values(rockMaterials)) rockMaterial.normalMap=value?rockNormalMap:null;
      material.needsUpdate=true;snowMaterial.needsUpdate=true;for(const rockMaterial of Object.values(rockMaterials)) rockMaterial.needsUpdate=true;
    },
    setRoughnessEnabled(enabled){if(roughnessUniform) roughnessUniform.value=enabled?1:0;},
    setBiomeTransition(state){
      const from=state.from??0,to=state.to??from,blend=state.blend??0;
      if(from===biomeTransition.from&&to===biomeTransition.to&&Math.abs(blend-biomeTransition.blend)<0.00001) return;
      biomeTransition.from=from;biomeTransition.to=to;biomeTransition.blend=blend;
      for(const chunk of chunks.values()) recolorChunk(chunk);
    },
    refreshSnow(){
      for(const [key,chunk] of [...chunks]) { const {cx,cz}=chunk;removeChunk(key,chunk);addChunk(cx,cz); }
    },
    heightAt(x,z){return heightAt(x+origin.x,z+origin.z);},
    get origin(){return {...origin};},get chunkCount(){return chunks.size;},
    dispose(){
      for(const [key,chunk] of chunks) removeChunk(key,chunk);
      scene.remove(root,particles,tracks);material.dispose();snowMaterial.dispose();roadNormalMap.dispose();snowNormalMap.dispose();rockNormalMap.dispose();particleGeometry.dispose();particleMaterial.dispose();trackGeometry.dispose();trackMaterial.dispose();
      for(const g of Object.values(propGeometries)) g.dispose();
      rockGeometry.dispose();for(const m of [...Object.values(propMaterials),...Object.values(rockMaterials)]) m.dispose();
    }
  };
}
