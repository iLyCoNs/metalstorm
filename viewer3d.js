/* ==========================================================================
   Metalstorm — Visor Interactivo 3D (Three.js + GLTFLoader + OrbitControls)
   Carga los modelos .glb reales del juego con iluminación de estudio metálica,
   enfoque suave de cámara por componente (locator) y proyección de pin HUD.
   ========================================================================== */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const loader = new GLTFLoader();
const geometryCache = new Map(); // url -> Promise<THREE.Group>

// Ángulos de cámara y anclaje 3D normalizado según el componente (locator)
const LOCATOR_FOCUS = {
  intake:            { cam: [2.5, 0.75,  2.2], pin: [ 0.0,  0.15,  1.25] },
  compression:       { cam: [2.8, 0.65,  0.7], pin: [ 0.15, 0.25,  0.35] },
  controls:          { cam: [2.6, 0.85, -0.4], pin: [ 0.28, 0.28, -0.15] },
  cables:            { cam: [2.5, 0.70, -0.3], pin: [ 0.25, 0.18, -0.20] },
  motor:             { cam: [2.9, 0.55, -0.5], pin: [ 0.0,  0.10, -0.35] },
  outlet:            { cam: [2.4, 0.60, -2.3], pin: [ 0.0,  0.05, -1.20] },
  'drive-motor':     { cam: [2.5, 0.80, -0.9], pin: [ 0.18, 0.20, -0.55] },
  barrel:            { cam: [2.4, 0.55,  2.1], pin: [ 0.0,  0.12,  1.10] },
  ammo:              { cam: [2.5, 0.85, -0.8], pin: [ 0.20, 0.20, -0.55] },
  'ammunition-feed': { cam: [2.5, 0.80, -0.6], pin: [ 0.22, 0.18, -0.40] },
  breech:            { cam: [2.6, 0.70, -0.9], pin: [ 0.12, 0.20, -0.65] },
  seeker:            { cam: [2.3, 0.65,  2.2], pin: [ 0.0,  0.10,  1.25] },
  guidance:          { cam: [2.6, 0.75,  1.0], pin: [ 0.10, 0.15,  0.55] },
  warhead:           { cam: [2.7, 0.65,  0.2], pin: [ 0.08, 0.15,  0.05] },
  fins:              { cam: [2.4, 0.75, -2.1], pin: [ 0.12, 0.15, -1.15] },
  'radar-dish':      { cam: [2.2, 0.65,  2.3], pin: [ 0.0,  0.20,  0.65] },
  display:           { cam: [2.3, 0.90,  1.6], pin: [ 0.12, 0.22,  0.30] },
  countermeasures:   { cam: [2.4, 0.75, -1.8], pin: [ 0.18, 0.12, -0.80] },
  skin:              { cam: [2.9, 1.05,  1.6], pin: [ 0.25, 0.25,  0.25] },
  fueltank:          { cam: [2.8, 0.95,  0.4], pin: [ 0.0,  0.22,  0.10] },
  aerodynamics:      { cam: [2.9, 1.15, -1.4], pin: [ 0.45, 0.15, -0.35] },
  structure:         { cam: [2.8, 0.85,  0.8], pin: [ 0.12, 0.18,  0.20] },
  wings:             { cam: [3.1, 1.25,  0.5], pin: [ 0.65, 0.08,  0.05] },
  pod:               { cam: [2.6, 0.70,  1.3], pin: [ 0.15, 0.18,  0.35] },
  mount:             { cam: [2.7, 0.85,  0.0], pin: [ 0.0,  0.32,  0.00] },
  bucket:            { cam: [2.6, 0.80, -0.5], pin: [ 0.20, 0.22, -0.25] },
  default:           { cam: [2.7, 0.85,  1.8], pin: [ 0.10, 0.18,  0.15] },
};

// Orientación base por modelo para que se vea diagonal-lateral como en Metalstorm
const MODEL_ROT = {
  'assets/models/fuselage.glb':          [0.10,  0.55, 0.0],
  'assets/models/engines.glb':           [0.05,  0.35, 0.0],
  'assets/models/avionics.glb':          [0.08, -0.35, 0.0],
  'assets/models/cannons-precision.glb': [0.06,  0.35, 0.0],
  'assets/models/cannons-assault.glb':   [0.06,  0.35, 0.0],
  'assets/models/missile-radar.glb':     [0.08,  0.45, 0.0],
  'assets/models/missile-ir.glb':        [0.08,  0.45, 0.0],
  'assets/models/rockets.glb':           [0.08,  0.45, 0.0],
};

class Hangar3DViewer {
  constructor() {
    this.container = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.controls = null;
    this.rimLight = null;
    this.fillLight = null;
    this.gridHelper = null;
    this.rootGroup = null;
    this.currentModelUrl = null;
    this.currentColor = '#38bdf8';
    this.wireframe = false;
    this.rafId = null;
    this.resizeObs = null;
    this.targetCamPos = null;
    this.pinWorld = new THREE.Vector3(0.1, 0.18, 0.15);
    this.pinLabel = '';
    this.userDragging = false;
    this.disposed = false;
  }

  mount(container) {
    if (!container) return;
    if (this.container === container && this.renderer) {
      this.resize();
      return;
    }
    this.unmount();
    this.container = container;
    this.disposed = false;

    const w = Math.max(container.clientWidth || 640, 280);
    const h = Math.max(container.clientHeight || 380, 240);

    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (e) {
      container.innerHTML = '<div class="ms3d-fallback">WebGL no disponible en este dispositivo</div>';
      return;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Entorno metálico de estudio sin archivos externos
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 60);
    this.camera.position.set(2.7, 0.85, 1.8);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 6.2;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.55;
    this.controls.addEventListener('start', () => {
      this.userDragging = true;
      this.targetCamPos = null;
      this.controls.autoRotate = false;
    });
    this.controls.addEventListener('end', () => {
      this.userDragging = false;
    });

    // Iluminación de estudio aeroespacial
    const key = new THREE.DirectionalLight(0xeef6ff, 2.2);
    key.position.set(4, 6, 5);
    this.scene.add(key);

    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 2.6);
    this.rimLight.position.set(-4.5, 2.2, -3.5);
    this.scene.add(this.rimLight);

    this.fillLight = new THREE.PointLight(0x9559ca, 1.5, 14);
    this.fillLight.position.set(0, -2.4, 2.2);
    this.scene.add(this.fillLight);

    // Piso sutil tipo plataforma de hangar CAD
    this.gridHelper = new THREE.GridHelper(6.4, 16, 0x334155, 0x172231);
    this.gridHelper.position.y = -1.35;
    this.gridHelper.material.transparent = true;
    this.gridHelper.material.opacity = 0.32;
    this.scene.add(this.gridHelper);

    this.rootGroup = new THREE.Group();
    this.rootGroup.position.set(-0.22, -0.04, 0);
    this.scene.add(this.rootGroup);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);

    this.animate();
  }

  unmount() {
    this.disposed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    if (this.resizeObs) this.resizeObs.disconnect();
    this.resizeObs = null;
    if (this.controls) this.controls.dispose();
    this.controls = null;
    if (this.renderer) {
      this.renderer.dispose();
      if (this.renderer.domElement && this.renderer.domElement.parentNode) {
        this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
      }
    }
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.rootGroup = null;
    this.container = null;
    this.currentModelUrl = null;
  }

  resize() {
    if (!this.container || !this.renderer || !this.camera) return;
    const w = Math.max(this.container.clientWidth, 240);
    const h = Math.max(this.container.clientHeight, 220);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  loadGeometry(url) {
    if (!geometryCache.has(url)) {
      geometryCache.set(url, new Promise((resolve, reject) => {
        loader.load(url, gltf => resolve(gltf.scene), undefined, reject);
      }));
    }
    return geometryCache.get(url);
  }

  async setTrack(modelUrl, accentHex, locatorKey, locatorLabel) {
    if (!this.scene || !this.rootGroup) return;
    this.currentColor = accentHex || '#38bdf8';
    const col = new THREE.Color(this.currentColor);
    if (this.rimLight) this.rimLight.color.copy(col);
    if (this.fillLight) this.fillLight.color.copy(col);

    if (this.currentModelUrl !== modelUrl) {
      this.currentModelUrl = modelUrl;
      // Limpiar grupo anterior
      while (this.rootGroup.children.length) {
        const ch = this.rootGroup.children.pop();
        ch.traverse(o => {
          if (o.material) {
            if (Array.isArray(o.material)) o.material.forEach(m => m.dispose());
            else o.material.dispose();
          }
        });
      }
      try {
        const proto = await this.loadGeometry(modelUrl);
        if (this.disposed || this.currentModelUrl !== modelUrl || !this.rootGroup) return;
        const clone = proto.clone(true);
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color('#6b7b8e'),
          metalness: 0.84,
          roughness: 0.30,
          emissive: col.clone().multiplyScalar(0.06),
          wireframe: this.wireframe,
        });
        clone.traverse(obj => {
          if (obj.isMesh) {
            obj.material = mat;
          }
        });
        const rot = MODEL_ROT[modelUrl] || [0.06, 0.4, 0];
        clone.rotation.set(rot[0], rot[1], rot[2]);
        this.rootGroup.add(clone);
      } catch (e) {
        // Fallback silencioso si falla la red
      }
    } else {
      // Actualizar tinte emisivo en el modelo ya cargado
      this.rootGroup.traverse(obj => {
        if (obj.isMesh && obj.material) {
          obj.material.emissive.copy(col).multiplyScalar(0.06);
          obj.material.wireframe = this.wireframe;
        }
      });
    }

    this.focusLocator(locatorKey, locatorLabel);
  }

  focusLocator(locatorKey, locatorLabel) {
    const f = LOCATOR_FOCUS[locatorKey] || LOCATOR_FOCUS.default;
    this.pinWorld.set(f.pin[0], f.pin[1], f.pin[2]);
    this.pinLabel = locatorLabel || '';
    if (!this.userDragging) {
      this.targetCamPos = new THREE.Vector3(f.cam[0], f.cam[1], f.cam[2]);
    }
  }

  setWireframe(enabled) {
    this.wireframe = !!enabled;
    if (!this.rootGroup) return;
    this.rootGroup.traverse(obj => {
      if (obj.isMesh && obj.material) obj.material.wireframe = this.wireframe;
    });
  }

  updatePinOverlay() {
    const stage = this.container && this.container.parentElement;
    if (!stage || !this.camera || !this.renderer) return;
    const pinEl = stage.querySelector('#ms3dPin');
    const lineEl = stage.querySelector('#ms3dLeaderLine');
    const dotEl = stage.querySelector('#ms3dPinDot');
    if (!pinEl) return;

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;

    const v = this.pinWorld.clone().add(this.rootGroup.position).project(this.camera);
    const rightGuard = w > 720 ? 355 : 150;
    const sx = Math.max(90, Math.min(w - 90, (v.x * 0.5 + 0.5) * w));
    const sy = Math.max(74, Math.min(h - 84, (-v.y * 0.5 + 0.5) * h));

    // Etiqueta siempre libre del panel HUD superior derecho
    const lx = Math.max(24, Math.min(w - rightGuard - 140, sx - 76));
    const ly = Math.max(76, sy - 54);

    pinEl.style.transform = `translate(${lx.toFixed(1)}px, ${ly.toFixed(1)}px)`;
    const lbl = pinEl.querySelector('span');
    if (lbl && this.pinLabel) lbl.textContent = this.pinLabel;
    pinEl.hidden = !this.pinLabel;

    if (dotEl) {
      dotEl.setAttribute('cx', sx.toFixed(1));
      dotEl.setAttribute('cy', sy.toFixed(1));
    }
    if (lineEl) {
      lineEl.setAttribute('x1', (lx + 58).toFixed(1));
      lineEl.setAttribute('y1', (ly + 24).toFixed(1));
      lineEl.setAttribute('x2', sx.toFixed(1));
      lineEl.setAttribute('y2', sy.toFixed(1));
    }
  }

  animate() {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(() => this.animate());

    if (this.targetCamPos && this.camera && !this.userDragging) {
      this.camera.position.lerp(this.targetCamPos, 0.075);
      if (this.camera.position.distanceTo(this.targetCamPos) < 0.03) {
        this.targetCamPos = null;
      }
    }
    if (this.controls) this.controls.update();
    if (this.renderer && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
      this.updatePinOverlay();
    }
  }
}

window.Metalstorm3D = new Hangar3DViewer();
window.dispatchEvent(new CustomEvent('ms3d-ready'));
