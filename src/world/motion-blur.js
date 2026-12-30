import * as THREE from 'three';
import { Pass, FullScreenQuad } from '../../vendor/three-addons/postprocessing/Pass.js';
import { CONFIG as C } from '../config.js';

class MotionBlurPass extends Pass {
  constructor() {
    super();
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uAmount: { value: 0 }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uResolution;
        uniform float uAmount;
        varying vec2 vUv;
        void main() {
          vec3 color = texture2D(tDiffuse, vUv).rgb;
          if (uAmount < 0.05) {
            gl_FragColor = vec4(color, 1.0);
            return;
          }
          vec2 radial = (vUv - vec2(0.5)) * (uAmount / uResolution);
          vec3 blur = color * 0.36;
          blur += texture2D(tDiffuse, vUv - radial * 0.5).rgb * 0.24;
          blur += texture2D(tDiffuse, vUv + radial * 0.5).rgb * 0.24;
          blur += texture2D(tDiffuse, vUv - radial).rgb * 0.08;
          blur += texture2D(tDiffuse, vUv + radial).rgb * 0.08;
          gl_FragColor = vec4(blur, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false
    });
    this.quad = new FullScreenQuad(this.material);
  }
  setSize(width, height) {
    this.material.uniforms.uResolution.value.set(width, height);
  }
  render(renderer, writeBuffer, readBuffer) {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    renderer.clear();
    this.quad.render(renderer);
  }
  dispose() {
    this.material.dispose();
    this.quad.dispose();
  }
}

export function createMotionBlur({ composer }) {
  const pass = new MotionBlurPass();
  composer.insertPass(pass, composer.passes.length - 1);
  let enabled = true;
  function update(speed) {
    const intensity = THREE.MathUtils.clamp(Math.abs(speed) / C.motionBlur.fullSpeed, 0, 1);
    pass.material.uniforms.uAmount.value = enabled ? intensity * C.motionBlur.maxPixels : 0;
  }
  function setEnabled(value) {
    enabled = !!value;
    pass.enabled = enabled;
    if (!enabled) pass.material.uniforms.uAmount.value = 0;
  }
  return {
    update,
    setEnabled,
    dispose() {
      composer.removePass(pass);
      pass.dispose();
    }
  };
}
