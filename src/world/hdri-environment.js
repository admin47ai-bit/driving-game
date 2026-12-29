import * as THREE from 'three';
import { HDRLoader } from '../../vendor/three-addons/loaders/HDRLoader.js';
import { CONFIG as C } from '../config.js';

const HDR_URL = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/belfast_sunset_puresky_2k.hdr';

export function createHdriEnvironment({ renderer, scene, camera, fallbackEnvironment }) {
  const skyGeometry = new THREE.SphereGeometry(C.environment.skyRadius, 48, 24);
  const skyMaterial = new THREE.MeshBasicMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false
  });
  const sky = new THREE.Mesh(skyGeometry, skyMaterial);
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  sky.visible = false;
  sky.rotation.y = Math.PI + THREE.MathUtils.degToRad(C.environment.sunAzimuth);
  scene.add(sky);

  let hdrTexture = null, environmentTarget = null, loaded = false, enabled = true, disposed = false;
  const tint = new THREE.Color();
  const white = new THREE.Color(0xffffff);
  const loader = new HDRLoader();
  loader.setDataType(THREE.HalfFloatType);
  loader.load(HDR_URL, texture => {
    if (disposed) { texture.dispose(); return; }
    hdrTexture = texture;
    hdrTexture.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    environmentTarget = pmrem.fromEquirectangular(hdrTexture);
    pmrem.dispose();
    skyMaterial.map = hdrTexture;
    skyMaterial.needsUpdate = true;
    loaded = true;
    if (enabled) {
      scene.environment = environmentTarget.texture;
      scene.environmentRotation.set(0, sky.rotation.y, 0);
      scene.environmentIntensity = C.environment.environmentIntensity;
      sky.visible = true;
    }
  }, undefined, error => {
    if (!disposed) console.warn('HDRI sunset unavailable; keeping the procedural environment.', error);
  });

  function update(cameraColor, dayFactor = 1) {
    if (!loaded || !enabled) return;
    sky.position.copy(camera.position);
    tint.copy(white).lerp(cameraColor, C.environment.skyTint);
    skyMaterial.color.copy(tint).multiplyScalar(C.environment.nightSkyBrightness + (1 - C.environment.nightSkyBrightness) * THREE.MathUtils.clamp(dayFactor, 0, 1));
  }
  function setEnabled(value) {
    enabled = !!value;
    sky.visible = enabled && loaded;
    scene.environment = enabled && loaded ? environmentTarget.texture : fallbackEnvironment.texture;
    scene.environmentRotation.set(0, enabled && loaded ? sky.rotation.y : 0, 0);
    scene.environmentIntensity = enabled && loaded ? C.environment.environmentIntensity : 1;
  }
  return {
    update,
    setEnabled,
    get loaded() { return loaded; },
    dispose() {
      disposed = true;
      scene.remove(sky);
      skyGeometry.dispose();
      skyMaterial.dispose();
      hdrTexture?.dispose();
      environmentTarget?.dispose();
      fallbackEnvironment?.dispose();
    }
  };
}
