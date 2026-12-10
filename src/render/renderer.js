/**
 * Three.js setup tuned for weak GPUs. Phones: no shadow maps (blob shadows instead),
 * no antialiasing and a lower internal resolution; desktop: one shadow-casting moon light.
 */
import * as THREE from 'three';
import { QUALITY } from '../core/device.js';

export class Renderer {
  constructor(canvas) {
    this.q = QUALITY;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: QUALITY.antialias, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(1);
    this.gl.shadowMap.enabled = QUALITY.shadows;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.35;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1c2230');
    this.scene.fog = new THREE.Fog('#1c2230', 18, QUALITY.fogFar);

    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, QUALITY.camFar);

    this.scene.add(new THREE.HemisphereLight('#8a9bc0', '#3a3020', QUALITY.shadows ? 1.4 : 1.7));
    this.moon = new THREE.DirectionalLight('#c8d4ff', 1.4);
    this.moon.castShadow = QUALITY.shadows;
    this.moon.shadow.mapSize.set(1024, 1024);
    const s = this.moon.shadow.camera;
    s.left = s.bottom = -35; s.right = s.top = 35; s.near = 1; s.far = 160;
    this.moon.shadow.bias = -0.0005;
    this.scene.add(this.moon, this.moon.target);

    // Player flashlight (only the local player's, to keep it cheap).
    this.flashlight = new THREE.SpotLight('#fff2d6', 18, 32, 0.45, 0.5, 1.6);
    this.scene.add(this.flashlight, this.flashlight.target);

    // Warm room light that follows you indoors (one light, switched on only inside buildings).
    this.roomLight = new THREE.PointLight('#ffd9a0', 0, 11, 1.2);
    this.scene.add(this.roomLight);

    this.#resize();
    addEventListener('resize', () => this.#resize());
  }

  #resize() {
    const w = innerWidth, h = innerHeight, k = this.q.renderScale;
    this.gl.setSize(Math.round(w * k), Math.round(h * k), false);   // canvas is stretched by CSS
    this.camera.aspect = w / h;
    this.baseFov = w / h < 1.4 ? 75 : 70;
    this.#applyFov();
  }

  /** Zoom in (aiming / scopes) without losing the screen-shape field of view. */
  setZoom(z) {
    if (z === this.zoom) return;
    this.zoom = z;
    this.#applyFov();
  }

  #applyFov() {
    const half = (this.baseFov * Math.PI) / 360;
    this.camera.fov = (Math.atan(Math.tan(half) / (this.zoom || 1)) * 360) / Math.PI;
    this.camera.updateProjectionMatrix();
  }

  /** Keep the shadow box around the area the camera is looking at. */
  followShadows(x, z) {
    this.moon.position.set(x + 30, 60, z + 20);
    this.moon.target.position.set(x, 0, z);
  }

  setRoomLight(pos) {
    this.roomLight.intensity = pos ? 14 : 0;
    if (pos) this.roomLight.position.set(pos.x, pos.y, pos.z);
  }

  /** World point -> CSS pixels; z > 1 means behind the camera. */
  project(v) {
    const p = v.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight, behind: p.z > 1 };
  }

  render() { this.gl.render(this.scene, this.camera); }
}
