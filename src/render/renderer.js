/**
 * Three.js setup tuned for weak GPUs. Phones: no shadow maps (blob shadows instead),
 * no antialiasing and a lower internal resolution; desktop: one shadow-casting moon light.
 */
import * as THREE from 'three';
import { QUALITY } from '../core/device.js';

const LAMP_LIGHTS = 4;

export class Renderer {
  constructor(canvas) {
    this.q = QUALITY;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: QUALITY.antialias, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(1);
    this.gl.shadowMap.enabled = QUALITY.shadows;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.75;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#2e3850');
    this.scene.fog = new THREE.Fog('#2e3850', 30, QUALITY.fogFar);

    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, QUALITY.camFar);

    this.scene.add(new THREE.HemisphereLight('#aebfe0', '#5a4c38', QUALITY.shadows ? 2.4 : 2.8));
    this.moon = new THREE.DirectionalLight('#d4ddff', 2.2);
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

    // Street lamps light the road around you: a few real lights hop to the lamps nearest the player.
    // (A fixed number of lights, so materials never need recompiling.)
    this.lampLights = Array.from({ length: LAMP_LIGHTS }, () => new THREE.PointLight('#ffd49a', 0, 16, 1.3));
    for (const l of this.lampLights) this.scene.add(l);
    this.lamps = [];
    this.lampT = 0;

    this.applyQuality();
    addEventListener('resize', () => this.#resize());
  }

  /** Re-read QUALITY (the Graphics setting changed): resolution and how many lamp lights are on. */
  applyQuality() {
    this.lampLights.forEach((l, i) => { l.visible = i < this.q.lampLights; });
    this.#resize();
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

  /** Street lamp positions ({x, z}) from the level. */
  setLamps(list) { this.lamps = list || []; this.lampT = 0; }

  /** Move the lamp lights to the lamps nearest (x, z); cheap enough to call every frame. */
  followLamps(x, z, dt = 0) {
    this.lampT -= dt;
    if (this.lampT > 0 || !this.lamps.length) return;
    this.lampT = 0.5;
    const near = [...this.lamps].sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2));
    this.lampLights.forEach((l, i) => {
      const p = near[i];
      l.intensity = p ? 26 : 0;
      if (p) l.position.set(p.x, 5.4, p.z);
    });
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
