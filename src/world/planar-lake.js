import * as THREE from 'three';
import { CONFIG as C } from '../config.js';

const {start:LAKE_START,end:LAKE_END,halfWidth:LAKE_HALF_WIDTH,roadHalfWidth:ROAD_HALF_WIDTH,level:LAKE_LEVEL,reflectionSize:REFLECTION_SIZE}=C.lake;
const roadCenter=z=>Math.sin(z*0.0032)*22+Math.sin(z*0.0011)*11;

export function createPlanarLake({scene,renderer,camera,quality='medium'}) {
  const resolution=quality==='high'?Math.round(REFLECTION_SIZE*1.5):REFLECTION_SIZE;
  const target=new THREE.WebGLRenderTarget(resolution,resolution,{
    depthBuffer:true,stencilBuffer:false
  });
  target.texture.colorSpace=THREE.SRGBColorSpace;
  const mirrorCamera=camera.clone();
  mirrorCamera.matrixAutoUpdate=true;
  const group=new THREE.Group();
  const geometry=new THREE.BufferGeometry();
  const positions=[],uvs=[],indices=[];
  const segments=80;
  for(let side of [-1,1]) {
    const start=positions.length/3;
    for(let i=0;i<=segments;i++) {
      const z=THREE.MathUtils.lerp(LAKE_START,LAKE_END,i/segments);
      const center=roadCenter(z);
      const inner=center+side*ROAD_HALF_WIDTH;
      const outer=center+side*LAKE_HALF_WIDTH;
      positions.push(inner,LAKE_LEVEL,z,outer,LAKE_LEVEL,z);
      uvs.push(0,i/segments,1,i/segments);
      if(i<segments) {
        const a=start+i*2,b=a+1,c=a+2,d=a+3;
        if(side<0) indices.push(a,b,c,b,d,c);
        else indices.push(a,c,b,b,c,d);
      }
    }
  }
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material=new THREE.ShaderMaterial({
    uniforms:{reflectionMap:{value:target.texture},reflectionStrength:{value:0.88},waterTint:{value:new THREE.Color(0x344e5d)},time:{value:0},textureMatrix:{value:new THREE.Matrix4()}},
    vertexShader:`uniform mat4 textureMatrix;
varying vec4 vReflect;
varying vec2 vUv;
void main(){
  vUv=uv;
  vec4 worldPosition=modelMatrix*vec4(position,1.0);
  vReflect=textureMatrix*worldPosition;
  gl_Position=projectionMatrix*viewMatrix*worldPosition;
}`,
    fragmentShader:`uniform sampler2D reflectionMap;
uniform float reflectionStrength;
uniform vec3 waterTint;
uniform float time;
varying vec4 vReflect;
varying vec2 vUv;
void main(){
  vec2 uv=vReflect.xy/max(vReflect.w,0.0001)*0.5+0.5;
  uv=clamp(uv,vec2(0.002),vec2(0.998));
  vec3 reflected=texture2D(reflectionMap,uv).rgb;
  float fresnel=0.18+0.62*pow(1.0-clamp(abs(vReflect.w)/max(length(vReflect.xyz),0.001),0.0,1.0),3.0);
  float ripple=sin(vUv.y*190.0+sin(vUv.x*31.0)*2.0+time)*0.012;
  vec2 distorted=clamp(uv+vec2(ripple,ripple*0.45),vec2(0.002),vec2(0.998));
  reflected=texture2D(reflectionMap,distorted).rgb;
  vec3 color=mix(waterTint,reflected,clamp(reflectionStrength*(0.52+fresnel),0.0,0.96));
  gl_FragColor=vec4(color,0.94);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    transparent:true,depthWrite:false,side:THREE.DoubleSide
  });
  const water=new THREE.Mesh(geometry,material);
  water.frustumCulled=false;
  water.renderOrder=2;
  group.add(water);
  scene.add(group);
  const planeY=LAKE_LEVEL;
  const textureMatrix=new THREE.Matrix4();
  const biasMatrix=new THREE.Matrix4().set(
    0.5,0,0,0.5, 0,0.5,0,0.5, 0,0,0.5,0.5, 0,0,0,1
  );
  let enabled=true,disposed=false,lastRender=0;
  const worldDirection=new THREE.Vector3(),worldUp=new THREE.Vector3(),lookTarget=new THREE.Vector3();
  const lakeCenter=new THREE.Vector3(),lakeSphere=new THREE.Sphere(),viewFrustum=new THREE.Frustum(),viewProjection=new THREE.Matrix4();
  function update(origin={x:0,z:0},elapsed=0) {
    group.position.set(-origin.x,0,-origin.z);
    material.uniforms.time.value=elapsed;
    if(!enabled||disposed) { water.visible=enabled; return; }
    const distance=Math.abs(camera.position.z+origin.z-(LAKE_START+LAKE_END)*0.5);
    lakeCenter.set(roadCenter((LAKE_START+LAKE_END)*0.5)-origin.x,LAKE_LEVEL,(LAKE_START+LAKE_END)*0.5-origin.z);
    lakeSphere.set(lakeCenter,Math.hypot((LAKE_END-LAKE_START)*0.5,LAKE_HALF_WIDTH));
    viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    viewFrustum.setFromProjectionMatrix(viewProjection);
    const nearLake=distance<440&&viewFrustum.intersectsSphere(lakeSphere);
    water.visible=nearLake;
    if(!nearLake) return;
    mirrorCamera.position.set(camera.position.x,2*planeY-camera.position.y,camera.position.z);
    camera.getWorldDirection(worldDirection);
    worldDirection.y*=-1;
    worldUp.copy(camera.up);worldUp.y*=-1;
    mirrorCamera.up.copy(worldUp);
    lookTarget.copy(mirrorCamera.position).add(worldDirection);
    mirrorCamera.lookAt(lookTarget);
    mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
    mirrorCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    mirrorCamera.updateMatrixWorld(true);
    textureMatrix.copy(biasMatrix).multiply(mirrorCamera.projectionMatrix).multiply(mirrorCamera.matrixWorldInverse);
    material.uniforms.textureMatrix.value.copy(textureMatrix);
    const previousTarget=renderer.getRenderTarget();
    const previousXr=renderer.xr.enabled;
    water.visible=false;
    renderer.xr.enabled=false;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene,mirrorCamera);
    renderer.setRenderTarget(previousTarget);
    renderer.xr.enabled=previousXr;
    water.visible=true;
    lastRender++;
  }
  function setEnabled(value){enabled=!!value;water.visible=enabled;}
  return {
    update,setEnabled,
    get renderCount(){return lastRender;},
    dispose(){disposed=true;scene.remove(group);geometry.dispose();material.dispose();target.dispose();}
  };
}
