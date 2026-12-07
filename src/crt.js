import * as THREE from 'three';
// Vendored from https://github.com/fracturelabsgames/three-crt-screen (MIT, commit 88adb9f); it isn't on npm.
import { createCRTMaterial, CRT_DEFAULTS, CRT_PRESETS, setCRT, updateCRT } from './vendor/three-crt-screen/crt-screen.js';

// A well-kept 90s TV: sharp, converged picture, soft scan lines, a fine aperture grille and a gentle curve.
// No colour fringing, smear, glitches, static or rolls (they read as a double image and can hide a jump).
// The shader works in linear light, where its default contrast (1.08) crushes dark levels like the storm to black.
const SKYBOUND = {
  contrast: 1, saturation: 1.05, gain: 1.1,
  curvature: 0.1, vignette: 0.25, cornerRadius: 0.02,
  scanlines: 0.22, maskType: 1, maskStrength: 0.12,
  interlace: 0, band: 0.03, bandSpeed: 0.04, bandDistort: 0, noise: 0.012, staticBurst: 0, flicker: 0,
  glitch: 0, vRoll: 0, deadBlocks: 0, rgbSplit: 0.0003, rgbJitter: 0, bleed: 0.06, glow: 0.18, hWobble: 0,
};

// The order C cycles through. The library's own looks are included so you can compare.
export const CRT_LOOKS = ['off', 'skybound', 'arcade', 'crtTV', 'vhs', 'clean', 'broken'];
// Scan lines for looks that don't pick their own resolution.
const LINES = 270;

// Renders the scene into a texture, then draws that texture full-screen through the CRT material.
export function createCRT(renderer) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const material = createCRTMaterial(THREE, { map: target.texture, fog: false, fit: 2 });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  screen.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(screen);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const size = new THREE.Vector2();
  let look = 'off';
  let aspect = 1;

  function fitResolution() {
    const preset = CRT_PRESETS[look] ?? {};
    const lines = preset.resY ?? LINES;
    setCRT(material, { resY: lines, resX: preset.resX ?? Math.round(lines * aspect) });
  }

  return {
    get look() { return look; },
    setLook(name) {
      look = CRT_LOOKS.includes(name) ? name : 'off';
      if (look === 'off') return look;
      setCRT(material, { ...CRT_DEFAULTS, ...(look === 'skybound' ? SKYBOUND : CRT_PRESETS[look]), fit: 2 });
      fitResolution();
      return look;
    },
    setSize() {
      renderer.getDrawingBufferSize(size);
      target.setSize(size.x, size.y);
      aspect = size.x / size.y;
      setCRT(material, { quadAspect: aspect });
      material.uniforms.uMapAspect.value = aspect;
      material.uniforms.uQuadAspect.value = aspect;
      fitResolution();
    },
    render(world, view, seconds) {
      if (look === 'off') {
        renderer.render(world, view);
        return;
      }
      renderer.setRenderTarget(target);
      renderer.render(world, view);
      renderer.setRenderTarget(null);
      updateCRT(material, seconds);
      renderer.render(scene, camera);
    },
  };
}
