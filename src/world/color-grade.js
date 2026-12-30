import * as THREE from 'three';
import { Pass, FullScreenQuad } from '../../vendor/three-addons/postprocessing/Pass.js';
import { CONFIG as C } from '../config.js';

// Runs immediately before OutputPass so the final display transform is applied once.
class ColorGradePass extends Pass {
  constructor() {
    super();
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uContrast: { value: C.colorGrade.contrast },
        uSaturation: { value: C.colorGrade.saturation },
        uShadowCool: { value: C.colorGrade.shadowCool },
        uHighlightWarm: { value: C.colorGrade.highlightWarm },
        uVignette: { value: C.colorGrade.vignette }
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
        uniform float uContrast;
        uniform float uSaturation;
        uniform float uShadowCool;
        uniform float uHighlightWarm;
        uniform float uVignette;
        varying vec2 vUv;
        void main() {
          vec3 color = texture2D(tDiffuse, vUv).rgb;
          color = (color - vec3(0.18)) * uContrast + vec3(0.18);
          float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
          color = mix(vec3(luma), color, uSaturation);
          float shadows = 1.0 - smoothstep(0.06, 0.72, luma);
          float highlights = smoothstep(0.32, 0.92, luma);
          color += vec3(-0.45, 0.08, 0.75) * (uShadowCool * shadows);
          color += vec3(0.85, 0.32, -0.28) * (uHighlightWarm * highlights);
          vec2 centered = (vUv - 0.5) * vec2(1.0, 0.88);
          float vignette = 1.0 - smoothstep(0.28, 0.92, length(centered));
          color *= 1.0 - uVignette * (1.0 - vignette);
          gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    });
    this.quad = new FullScreenQuad(this.material);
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

export function createColorGrade({ composer }) {
  const pass = new ColorGradePass();
  composer.insertPass(pass, composer.passes.length - 1);
  let enabled = true;
  function setEnabled(value) {
    enabled = !!value;
    pass.enabled = enabled;
  }
  return {
    setEnabled,
    dispose() {
      composer.removePass(pass);
      pass.dispose();
    }
  };
}
