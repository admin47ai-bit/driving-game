import * as THREE from 'three';
import { Pass, FullScreenQuad } from '../../vendor/three-addons/postprocessing/Pass.js';
import { CONFIG as C } from '../config.js';

class VolumetricShaftPass extends Pass {
  constructor(depthTexture) {
    super();
    this.depthTexture = depthTexture;
    this.lowTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false
    });
    this.shaftMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: depthTexture },
        uSunUv: { value: new THREE.Vector2(0.5, 0.5) },
        uStrength: { value: 0 },
        uTime: { value: 0 },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uSteps: { value: C.volumetric.steps }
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
        uniform sampler2D tDepth;
        uniform vec2 uSunUv;
        uniform float uStrength;
        uniform float uTime;
        uniform vec2 uResolution;
        uniform float uSteps;
        varying vec2 vUv;
        float hash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        void main() {
          if (uStrength <= 0.001) {
            gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
            return;
          }
          vec2 ray = (uSunUv - vUv) / max(uSteps, 1.0);
          float jitter = hash(gl_FragCoord.xy + uTime) - 0.5;
          vec3 light = vec3(0.0);
          float weight = 0.0;
          for (int i = 0; i < 30; i++) {
            float fi = float(i);
            if (fi >= uSteps) break;
            vec2 sampleUv = vUv + ray * (fi + jitter);
            if (sampleUv.x < 0.0 || sampleUv.x > 1.0 || sampleUv.y < 0.0 || sampleUv.y > 1.0) continue;
            float depth = texture2D(tDepth, sampleUv).x;
            float skyVisibility = smoothstep(0.985, 1.0, depth);
            vec3 sampleColor = texture2D(tDiffuse, sampleUv).rgb;
            float brightness = max(max(sampleColor.r, sampleColor.g), sampleColor.b);
            float brightPart = smoothstep(0.62, 1.05, brightness);
            float fade = 1.0 - fi / max(uSteps, 1.0);
            float noise = 0.82 + 0.18 * hash(sampleUv * uResolution + uTime);
            float w = skyVisibility * brightPart * fade * noise;
            light += sampleColor * w;
            weight += w;
          }
          vec3 shafts = light / max(weight, 0.001);
          float radialFade = (1.0 - smoothstep(0.08, 0.72, distance(vUv, uSunUv)));
          gl_FragColor = vec4(shafts * vec3(1.0, 0.78, 0.52) * uStrength * radialFade, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false
    });
    this.compositeMaterial = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, tShafts: { value: this.lowTarget.texture } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform sampler2D tShafts;
        varying vec2 vUv;
        void main() {
          vec3 base = texture2D(tDiffuse, vUv).rgb;
          vec3 shafts = texture2D(tShafts, vUv).rgb;
          gl_FragColor = vec4(base + shafts, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false
    });
    this.shaftQuad = new FullScreenQuad(this.shaftMaterial);
    this.compositeQuad = new FullScreenQuad(this.compositeMaterial);
  }
  setSize(width, height) {
    const w = Math.max(1, Math.floor(width * 0.5));
    const h = Math.max(1, Math.floor(height * 0.5));
    this.lowTarget.setSize(w, h);
    this.shaftMaterial.uniforms.uResolution.value.set(w, h);
  }
  render(renderer, writeBuffer, readBuffer) {
    this.shaftMaterial.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.lowTarget);
    renderer.clear();
    this.shaftQuad.render(renderer);
    this.compositeMaterial.uniforms.tDiffuse.value = readBuffer.texture;
    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
      this.compositeQuad.render(renderer);
    } else {
      renderer.setRenderTarget(writeBuffer);
      renderer.clear();
      this.compositeQuad.render(renderer);
    }
  }
  dispose() {
    this.lowTarget.dispose();
    this.shaftMaterial.dispose();
    this.compositeMaterial.dispose();
    this.shaftQuad.dispose();
    this.compositeQuad.dispose();
  }
}

export function createVolumetricLighting({ camera, sun, carGroup, composer, depthTexture }) {
  const pass = new VolumetricShaftPass(depthTexture);
  composer.insertPass(pass);

  const beamGeometry = new THREE.ConeGeometry(11, C.volumetric.maxDistance, 24, 1, true);
  const beamMaterial = new THREE.ShaderMaterial({
    uniforms: { uIntensity: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        float axial = 1.0 - vUv.y;
        float radial = abs(vUv.x - 0.5) * 2.0;
        float edge = 1.0 - smoothstep(0.12, 1.0, radial);
        float fade = smoothstep(0.0, 0.16, axial) * (1.0 - smoothstep(0.78, 1.0, axial));
        float bands = 0.92 + 0.08 * sin(axial * 95.0);
        float alpha = uIntensity * edge * fade * bands;
        gl_FragColor = vec4(vec3(1.0, 0.84, 0.62) * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  const beams = [-0.55, 0.55].map(x => {
    const mesh = new THREE.Mesh(beamGeometry, beamMaterial);
    mesh.position.set(x, -0.02, C.volumetric.maxDistance * 0.5 + 2);
    mesh.rotation.x = -Math.PI / 2;
    mesh.frustumCulled = false;
    carGroup.add(mesh);
    return mesh;
  });

  const sunWorld = new THREE.Vector3();
  const sunClip = new THREE.Vector3();
  let enabled = true;
  function update(weatherState, biomeName, time) {
    camera.updateMatrixWorld();
    sunWorld.copy(sun.position);
    sunClip.copy(sunWorld).project(camera);
    pass.shaftMaterial.uniforms.uSunUv.value.set(sunClip.x * 0.5 + 0.5, sunClip.y * 0.5 + 0.5);
    const onScreen = sunClip.z > -1 && sunClip.z < 1 && sunClip.x > -1.2 && sunClip.x < 1.2 && sunClip.y > -1.2 && sunClip.y < 1.2;
    const forestBoost = biomeName === 'Muddy Forest' ? 1.35 : 1;
    const visibility = THREE.MathUtils.clamp(weatherState.visibility ?? 1, 0.25, 1);
    pass.shaftMaterial.uniforms.uStrength.value = enabled && onScreen ? C.volumetric.shaftStrength * (weatherState.dayFactor ?? 1) * forestBoost * visibility : 0;
    pass.shaftMaterial.uniforms.uTime.value = time;
    const headlight = enabled && weatherState.headlights ? C.volumetric.headlightIntensity : 0;
    beamMaterial.uniforms.uIntensity.value = headlight;
    for (const beam of beams) beam.visible = headlight > 0.001;
  }
  function setEnabled(value) {
    enabled = !!value;
    pass.enabled = enabled;
    if (!enabled) beamMaterial.uniforms.uIntensity.value = 0;
  }
  return {
    update,
    setEnabled,
    dispose() {
      composer.removePass(pass);
      pass.dispose();
      carGroup.remove(...beams);
      beamGeometry.dispose();
      beamMaterial.dispose();
    }
  };
}
