import * as THREE from 'three';
import { EffectComposer } from '../../vendor/three-addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../../vendor/three-addons/postprocessing/RenderPass.js';
import { GTAOPass } from '../../vendor/three-addons/postprocessing/GTAOPass.js';
import { OutputPass } from '../../vendor/three-addons/postprocessing/OutputPass.js';

export function createAmbientOcclusion({ renderer, scene, camera, carGroup }) {
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const gtaoPass = new GTAOPass(scene, camera, innerWidth, innerHeight);
  gtaoPass.output = GTAOPass.OUTPUT.Default;
  gtaoPass.blendIntensity = 1.15;
  gtaoPass.updateGtaoMaterial({ radius: 1.5, distanceExponent: 1.4, thickness: 1.0, distanceFallOff: 1.0, scale: 1.0, samples: 16 });
  gtaoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 8 });
  const outputPass = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(gtaoPass);
  composer.addPass(outputPass);

  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = shadowCanvas.height = 128;
  const ctx = shadowCanvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 5, 64, 64, 62);
  gradient.addColorStop(0, 'rgba(0,0,0,0.42)');
  gradient.addColorStop(0.45, 'rgba(0,0,0,0.23)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const shadowTexture = new THREE.CanvasTexture(shadowCanvas);
  const shadowMaterial = new THREE.MeshBasicMaterial({
    map: shadowTexture, transparent: true, depthWrite: false,
    toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1
  });
  const makeShadow = (width, length, opacity) => {
    const material = shadowMaterial.clone();
    material.opacity = opacity;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, length), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = 1;
    mesh.userData.baseOpacity = opacity;
    carGroup.add(mesh);
    return mesh;
  };
  const bodyShadow = makeShadow(2.5, 4.9, 0.34);
  bodyShadow.position.set(0, -0.76, 0);
  const wheelShadows = Array.from({ length: 4 }, () => makeShadow(0.9, 1.15, 0.48));

  function resize() {
    const width = Math.max(1, Math.floor(innerWidth));
    const height = Math.max(1, Math.floor(innerHeight));
    composer.setSize(width, height);
    gtaoPass.setSize(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5)));
  }
  function update(model) {
    for (let i = 0; i < wheelShadows.length; i++) {
      const wheel = model.wheels[i];
      const shadow = wheelShadows[i];
      shadow.position.set(wheel.position.x, wheel.position.y - 0.34 + 0.012, wheel.position.z);
      const compression = THREE.MathUtils.clamp((0.55 - wheel.position.y) * 0.35 + 0.5, 0.35, 1);
      shadow.scale.setScalar(compression);
      shadow.material.opacity = shadow.userData.baseOpacity;
    }
  }
  function setEnabled(enabled) {
    gtaoPass.enabled = !!enabled;
    bodyShadow.visible = !!enabled;
    for (const shadow of wheelShadows) shadow.visible = !!enabled;
  }
  resize();
  addEventListener('resize', resize);
  return {
    composer,
    depthTexture: gtaoPass.depthTexture,
    insertPass(pass) { composer.insertPass(pass, composer.passes.length - 1); },
    update,
    render() { composer.render(); },
    setEnabled,
    dispose() {
      removeEventListener('resize', resize);
      composer.dispose();
      gtaoPass.dispose();
      outputPass.dispose();
      shadowTexture.dispose();
      shadowMaterial.dispose();
      bodyShadow.geometry.dispose();
      bodyShadow.material.dispose();
      for (const shadow of wheelShadows) { shadow.geometry.dispose(); shadow.material.dispose(); }
    }
  };
}
