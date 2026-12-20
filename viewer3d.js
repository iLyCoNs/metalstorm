/* ==========================================================================
   Metalstorm — Motor Interactivo 3D (Three.js + GLTFLoader + OrbitControls)
   1) Hangar3DViewer (window.Metalstorm3D): Modelos .glb reales del juego en
      "Mejoras 3D" con iluminación de estudio, pulso energético al cambiar
      nodos, anillo holográfico y proyección de pin HUD.
   2) HangarRadar3D (window.MetalstormRadar3D): Radar holográfico 3D interactivo
      de 6 ejes con morphing suave en tiempo real para el pop-up "Informe
      Táctico" y la pestaña "Comparar 1v1".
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

/* ==========================================================================
   1) VISOR 3D DE PIEZAS DE MEJORAS (Hangar3DViewer)
   ========================================================================== */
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
    this.floorRing = null;
    this.pulseRing = null;
    this.pulseProgress = 1;
    this.emissiveBoost = 0;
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
    this.clockStart = performance.now();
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
    this.gridHelper.material.opacity = 0.30;
    this.scene.add(this.gridHelper);

    // Anillo holográfico giratorio bajo el componente
    const ringGeo = new THREE.RingGeometry(1.58, 1.63, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
    });
    this.floorRing = new THREE.Mesh(ringGeo, ringMat);
    this.floorRing.rotation.x = -Math.PI / 2;
    this.floorRing.position.set(-0.22, -1.34, 0);
    this.scene.add(this.floorRing);

    // Onda de pulso expansiva al activar una mejora NVL 5-8
    const pGeo = new THREE.RingGeometry(0.45, 0.54, 48);
    const pMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.pulseRing = new THREE.Mesh(pGeo, pMat);
    this.pulseRing.rotation.x = -Math.PI / 2;
    this.pulseRing.position.set(-0.22, -1.32, 0);
    this.scene.add(this.pulseRing);

    this.rootGroup = new THREE.Group();
    this.rootGroup.position.set(-0.22, -0.04, 0);
    this.scene.add(this.rootGroup);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);

    this.clockStart = performance.now();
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
    this.floorRing = null;
    this.pulseRing = null;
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

  pulseUpgrade(colorHex) {
    if (!this.scene) return;
    const col = new THREE.Color(colorHex || this.currentColor || '#34d399');
    if (this.pulseRing && this.pulseRing.material) {
      this.pulseRing.material.color.copy(col);
      this.pulseRing.scale.setScalar(0.6);
      this.pulseRing.material.opacity = 0.78;
    }
    this.pulseProgress = 0;
    this.emissiveBoost = 0.38;
  }

  async setTrack(modelUrl, accentHex, locatorKey, locatorLabel) {
    if (!this.scene || !this.rootGroup) return;
    this.currentColor = accentHex || '#38bdf8';
    const col = new THREE.Color(this.currentColor);
    if (this.rimLight) this.rimLight.color.copy(col);
    if (this.fillLight) this.fillLight.color.copy(col);
    if (this.floorRing && this.floorRing.material) this.floorRing.material.color.copy(col);

    if (this.currentModelUrl !== modelUrl) {
      this.currentModelUrl = modelUrl;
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
        this.pulseUpgrade(this.currentColor);
      } catch (e) {
        // Fallback silencioso
      }
    } else {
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

    const t = (performance.now() - this.clockStart) * 0.001;

    // Micro-levitación sutil del componente 3D
    if (this.rootGroup) {
      this.rootGroup.position.y = -0.04 + Math.sin(t * 1.45) * 0.022;
    }

    // Pulso energético expansivo + destello emisivo al cambiar mejora
    if (this.pulseProgress < 1) {
      this.pulseProgress = Math.min(1, this.pulseProgress + 0.028);
      const ease = 1 - Math.pow(1 - this.pulseProgress, 3);
      if (this.pulseRing && this.pulseRing.material) {
        this.pulseRing.scale.setScalar(0.6 + ease * 3.6);
        this.pulseRing.material.opacity = (1 - ease) * 0.72;
      }
    }
    if (this.emissiveBoost > 0.001 && this.rootGroup) {
      this.emissiveBoost *= 0.90;
      const col = new THREE.Color(this.currentColor);
      const intensity = 0.06 + this.emissiveBoost;
      this.rootGroup.traverse(obj => {
        if (obj.isMesh && obj.material && obj.material.emissive) {
          obj.material.emissive.copy(col).multiplyScalar(intensity);
        }
      });
    }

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

/* ==========================================================================
   2) RADAR HOLOGRÁFICO 3D DE ESTADÍSTICAS (HangarRadar3D)
   Visualiza 6 ejes de combate en un prisma 3D interactivo con morphing suave
   en tiempo real entre perfiles, niveles (Nv.20/Nv.1) y rivales Ranked.
   ========================================================================== */
const RADAR_AXES_COUNT = 6;
const RADAR_RADIUS = 1.85;
const RADAR_MAX_H = 1.05;

function axisAngle(i) {
  return (i / RADAR_AXES_COUNT) * Math.PI * 2 - Math.PI / 2;
}

class HangarRadar3D {
  constructor() {
    this.container = null;
    this.labelOverlay = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.controls = null;
    this.rafId = null;
    this.resizeObs = null;
    this.disposed = true;
    this.webglOk = true;

    this.axesMeta = [
      { key: 'spd', label: 'VELOCIDAD' },
      { key: 'agi', label: 'AGILIDAD' },
      { key: 'dmg', label: 'LETALIDAD' },
      { key: 'hp',  label: 'VIDA' },
      { key: 'ene', label: 'ENERGÍA' },
      { key: 'rng', label: 'ALCANCE' },
    ];

    this.curA = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    this.tgtA = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    this.curB = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    this.tgtB = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    this.hasB = false;

    this.colorA = new THREE.Color('#34d399');
    this.colorB = new THREE.Color('#f59e0b');
    this.rawA = [50, 50, 50, 50, 50, 50];
    this.rawB = null;
    this.highlightAxis = -1;

    this.worldGroup = null;
    this.sweepMesh = null;
    this.pulseRing = null;
    this.pulseProg = 1;
    this.polyA = null;
    this.polyB = null;
    this.labelEls = [];
    this.clockStart = performance.now();
  }

  mount(container, labelOverlay) {
    if (!container) return false;
    if (this.container === container && this.renderer && !this.disposed) {
      this.labelOverlay = labelOverlay || this.labelOverlay;
      this.resize();
      return true;
    }
    this.unmount();
    this.container = container;
    this.labelOverlay = labelOverlay || null;
    this.disposed = false;

    const w = Math.max(container.clientWidth || 360, 220);
    const h = Math.max(container.clientHeight || 260, 200);

    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (e) {
      this.webglOk = false;
      this.disposed = true;
      return false;
    }
    this.webglOk = true;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 50);
    this.camera.position.set(0, 3.65, 4.95);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.enableZoom = false;
    this.controls.minPolarAngle = 0.38;
    this.controls.maxPolarAngle = 1.24;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.65;
    this.controls.target.set(0, -0.08, 0);
    this.controls.addEventListener('start', () => {
      this.controls.autoRotate = false;
    });

    // Luces suaves holográficas
    const amb = new THREE.AmbientLight(0xdbeafe, 0.9);
    this.scene.add(amb);
    const topL = new THREE.DirectionalLight(0xffffff, 1.4);
    topL.position.set(2.5, 5, 3);
    this.scene.add(topL);

    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);

    this.buildBaseDeck();
    this.polyA = this.buildStatPrism(this.colorA, 0.34, 0.96, true);
    this.polyB = this.buildStatPrism(this.colorB, 0.18, 0.85, false);
    this.polyB.group.visible = false;

    this.buildLabelOverlay();

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);

    this.clockStart = performance.now();
    this.animate();
    return true;
  }

  buildBaseDeck() {
    // Anillos hexagonales concéntricos 25%, 50%, 75%, 100%
    const levels = [0.25, 0.50, 0.75, 1.0];
    levels.forEach((lv, idx) => {
      const pts = [];
      for (let i = 0; i <= RADAR_AXES_COUNT; i++) {
        const a = axisAngle(i % RADAR_AXES_COUNT);
        pts.push(new THREE.Vector3(Math.cos(a) * RADAR_RADIUS * lv, 0, Math.sin(a) * RADAR_RADIUS * lv));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({
        color: idx === 3 ? 0x38bdf8 : 0x334155,
        transparent: true,
        opacity: idx === 3 ? 0.55 : 0.38,
      });
      this.worldGroup.add(new THREE.Line(geo, mat));
    });

    // 6 radios desde el centro hasta cada vértice exterior
    for (let i = 0; i < RADAR_AXES_COUNT; i++) {
      const a = axisAngle(i);
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(Math.cos(a) * RADAR_RADIUS, 0, Math.sin(a) * RADAR_RADIUS),
      ]);
      const mat = new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.45 });
      this.worldGroup.add(new THREE.Line(geo, mat));
    }

    // Disco base ultra sutil + anillo exterior
    const baseGeo = new THREE.CircleGeometry(RADAR_RADIUS, 6);
    const baseMat = new THREE.MeshBasicMaterial({
      color: 0x0c192b,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.rotation.x = -Math.PI / 2;
    baseMesh.rotation.z = Math.PI / 6;
    baseMesh.position.y = -0.01;
    this.worldGroup.add(baseMesh);

    // Barrido de radar giratorio (cono translúcido)
    const sweepGeo = new THREE.CircleGeometry(RADAR_RADIUS * 0.99, 18, 0, Math.PI * 0.34);
    const sweepMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.11,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.sweepMesh = new THREE.Mesh(sweepGeo, sweepMat);
    this.sweepMesh.rotation.x = -Math.PI / 2;
    this.sweepMesh.position.y = 0.005;
    this.worldGroup.add(this.sweepMesh);

    // Anillo expansivo cuando cambia el perfil/rival
    const prGeo = new THREE.RingGeometry(0.28, 0.36, 36);
    const prMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.pulseRing = new THREE.Mesh(prGeo, prMat);
    this.pulseRing.rotation.x = -Math.PI / 2;
    this.pulseRing.position.y = 0.012;
    this.worldGroup.add(this.pulseRing);
  }

  buildStatPrism(colorObj, fillOpacity, edgeOpacity, withPillars) {
    const group = new THREE.Group();
    this.worldGroup.add(group);

    // Geometría dinámica de 6 triángulos (tapa superior) + 6 paredes laterales = 18 triángulos = 54 vértices
    const posArr = new Float32Array(18 * 3 * 3);
    const meshGeo = new THREE.BufferGeometry();
    meshGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    const meshMat = new THREE.MeshBasicMaterial({
      color: colorObj.clone(),
      transparent: true,
      opacity: fillOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const fillMesh = new THREE.Mesh(meshGeo, meshMat);
    group.add(fillMesh);

    // Contorno brillante superior (anillo de 7 puntos cerrado)
    const ringArr = new Float32Array((RADAR_AXES_COUNT + 1) * 3);
    const ringGeo = new THREE.BufferGeometry();
    ringGeo.setAttribute('position', new THREE.BufferAttribute(ringArr, 3));
    const ringMat = new THREE.LineBasicMaterial({
      color: colorObj.clone(),
      transparent: true,
      opacity: edgeOpacity,
    });
    const edgeLine = new THREE.Line(ringGeo, ringMat);
    group.add(edgeLine);

    // 6 orbes en los vértices + 6 columnas verticales opcionales
    const orbs = [];
    const pillars = [];
    const orbGeo = new THREE.SphereGeometry(withPillars ? 0.058 : 0.044, 12, 12);
    const orbMat = new THREE.MeshBasicMaterial({ color: colorObj.clone() });

    for (let i = 0; i < RADAR_AXES_COUNT; i++) {
      const orb = new THREE.Mesh(orbGeo, orbMat);
      group.add(orb);
      orbs.push(orb);

      if (withPillars) {
        const pArr = new Float32Array(6);
        const pGeo = new THREE.BufferGeometry();
        pGeo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
        const pMat = new THREE.LineBasicMaterial({
          color: colorObj.clone(),
          transparent: true,
          opacity: 0.45,
        });
        const pLine = new THREE.Line(pGeo, pMat);
        group.add(pLine);
        pillars.push(pLine);
      }
    }

    return { group, fillMesh, meshMat, edgeLine, ringMat, orbs, orbMat, pillars };
  }

  updatePrismGeometry(prism, values, yOffset = 0) {
    const topPts = [];
    const botPts = [];
    let avgH = 0;

    for (let i = 0; i < RADAR_AXES_COUNT; i++) {
      const v = Math.max(0.10, Math.min(1.0, values[i] || 0.1));
      const a = axisAngle(i);
      const r = v * RADAR_RADIUS;
      const h = 0.08 + v * RADAR_MAX_H + yOffset;
      avgH += h;
      topPts.push([Math.cos(a) * r, h, Math.sin(a) * r]);
      botPts.push([Math.cos(a) * r, 0.015 + yOffset * 0.2, Math.sin(a) * r]);
    }
    const centerH = (avgH / RADAR_AXES_COUNT) * 0.72 + 0.08 + yOffset;

    const pos = prism.fillMesh.geometry.attributes.position.array;
    let ptr = 0;
    const pushV = (x, y, z) => { pos[ptr++] = x; pos[ptr++] = y; pos[ptr++] = z; };

    for (let i = 0; i < RADAR_AXES_COUNT; i++) {
      const n = (i + 1) % RADAR_AXES_COUNT;
      const t0 = topPts[i], t1 = topPts[n];
      const b0 = botPts[i], b1 = botPts[n];
      // Tapa superior
      pushV(0, centerH, 0);
      pushV(t0[0], t0[1], t0[2]);
      pushV(t1[0], t1[1], t1[2]);
      // Pared lateral (2 triángulos)
      pushV(t0[0], t0[1], t0[2]);
      pushV(b0[0], b0[1], b0[2]);
      pushV(t1[0], t1[1], t1[2]);
      pushV(b0[0], b0[1], b0[2]);
      pushV(b1[0], b1[1], b1[2]);
      pushV(t1[0], t1[1], t1[2]);
    }
    prism.fillMesh.geometry.attributes.position.needsUpdate = true;

    const rArr = prism.edgeLine.geometry.attributes.position.array;
    for (let i = 0; i <= RADAR_AXES_COUNT; i++) {
      const pt = topPts[i % RADAR_AXES_COUNT];
      rArr[i * 3] = pt[0];
      rArr[i * 3 + 1] = pt[1];
      rArr[i * 3 + 2] = pt[2];
    }
    prism.edgeLine.geometry.attributes.position.needsUpdate = true;

    for (let i = 0; i < RADAR_AXES_COUNT; i++) {
      const pt = topPts[i];
      prism.orbs[i].position.set(pt[0], pt[1], pt[2]);
      const sc = this.highlightAxis === i ? 1.55 : 1.0;
      prism.orbs[i].scale.setScalar(sc);
      if (prism.pillars[i]) {
        const pa = prism.pillars[i].geometry.attributes.position.array;
        pa[0] = pt[0]; pa[1] = 0.01; pa[2] = pt[2];
        pa[3] = pt[0]; pa[4] = pt[1]; pa[5] = pt[2];
        prism.pillars[i].geometry.attributes.position.needsUpdate = true;
      }
    }
  }

  buildLabelOverlay() {
    if (!this.labelOverlay) return;
    this.labelOverlay.innerHTML = '';
    this.labelEls = this.axesMeta.map((ax, i) => {
      const el = document.createElement('div');
      el.className = 'r3d-lbl';
      el.dataset.axis = String(i);
      el.innerHTML = `<span class="r3d-lbl-name">${ax.label}</span><span class="r3d-lbl-val">50</span>`;
      this.labelOverlay.appendChild(el);
      return el;
    });
  }

  setData(primaryScores, secondaryScores = null, opts = {}) {
    if (Array.isArray(primaryScores) && primaryScores.length === RADAR_AXES_COUNT) {
      this.rawA = primaryScores.map(v => Math.round(Math.max(0, Math.min(100, v))));
      this.tgtA = this.rawA.map(v => Math.max(0.12, v / 100));
    }
    if (Array.isArray(secondaryScores) && secondaryScores.length === RADAR_AXES_COUNT) {
      this.rawB = secondaryScores.map(v => Math.round(Math.max(0, Math.min(100, v))));
      this.tgtB = this.rawB.map(v => Math.max(0.12, v / 100));
      this.hasB = true;
    } else {
      this.rawB = null;
      this.hasB = false;
    }

    if (opts.colorA) {
      this.colorA.set(opts.colorA);
      if (this.polyA) {
        this.polyA.meshMat.color.copy(this.colorA);
        this.polyA.ringMat.color.copy(this.colorA);
        this.polyA.orbMat.color.copy(this.colorA);
        this.polyA.pillars.forEach(p => p.material.color.copy(this.colorA));
      }
    }
    if (opts.colorB) {
      this.colorB.set(opts.colorB);
      if (this.polyB) {
        this.polyB.meshMat.color.copy(this.colorB);
        this.polyB.ringMat.color.copy(this.colorB);
        this.polyB.orbMat.color.copy(this.colorB);
      }
    }
    if (this.polyB) {
      this.polyB.group.visible = this.hasB;
    }
    if (typeof opts.highlightAxis === 'number') {
      this.highlightAxis = opts.highlightAxis;
    }

    // Actualizar texto de las 6 etiquetas
    this.labelEls.forEach((el, i) => {
      const valEl = el.querySelector('.r3d-lbl-val');
      if (!valEl) return;
      const a = this.rawA[i];
      if (this.hasB && this.rawB) {
        const b = this.rawB[i];
        const cls = a > b + 2 ? 'win' : (b > a + 2 ? 'lose' : 'tie');
        valEl.className = 'r3d-lbl-val ' + cls;
        valEl.innerHTML = `<b>${a}</b><em>/${b}</em>`;
      } else {
        valEl.className = 'r3d-lbl-val';
        valEl.textContent = String(a);
      }
      el.classList.toggle('hl', this.highlightAxis === i);
    });

    // Disparar onda de pulso al actualizar datos
    if (opts.pulse !== false && this.pulseRing && this.pulseRing.material) {
      this.pulseRing.material.color.copy(this.colorA);
      this.pulseRing.scale.setScalar(0.5);
      this.pulseRing.material.opacity = 0.72;
      this.pulseProg = 0;
    }
  }

  updateLabelsPosition() {
    if (!this.labelOverlay || !this.camera || !this.container || !this.labelEls.length) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;

    const proj = new THREE.Vector3();
    for (let i = 0; i < RADAR_AXES_COUNT; i++) {
      const el = this.labelEls[i];
      if (!el) continue;
      const a = axisAngle(i);
      const r = RADAR_RADIUS * 1.18;
      const elev = 0.25 + this.curA[i] * 0.45;
      proj.set(Math.cos(a) * r, elev, Math.sin(a) * r);
      proj.applyMatrix4(this.worldGroup.matrixWorld);
      proj.project(this.camera);

      const x = Math.max(54, Math.min(w - 54, (proj.x * 0.5 + 0.5) * w));
      const y = Math.max(20, Math.min(h - 46, (-proj.y * 0.5 + 0.5) * h));
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  resize() {
    if (!this.container || !this.renderer || !this.camera) return;
    const w = Math.max(this.container.clientWidth, 220);
    const h = Math.max(this.container.clientHeight, 200);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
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
    this.worldGroup = null;
    this.polyA = null;
    this.polyB = null;
    this.sweepMesh = null;
    this.pulseRing = null;
    this.container = null;
    if (this.labelOverlay) this.labelOverlay.innerHTML = '';
    this.labelOverlay = null;
    this.labelEls = [];
  }

  animate() {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(() => this.animate());

    const t = (performance.now() - this.clockStart) * 0.001;

    // Morphing suave (interpolación exponencial a 60fps)
    for (let i = 0; i < RADAR_AXES_COUNT; i++) {
      this.curA[i] += (this.tgtA[i] - this.curA[i]) * 0.12;
      this.curB[i] += (this.tgtB[i] - this.curB[i]) * 0.12;
    }

    if (this.polyA) this.updatePrismGeometry(this.polyA, this.curA, 0.0);
    if (this.polyB && this.hasB) this.updatePrismGeometry(this.polyB, this.curB, 0.035);

    if (this.sweepMesh) {
      this.sweepMesh.rotation.z = -t * 0.65;
    }

    if (this.pulseProg < 1) {
      this.pulseProg = Math.min(1, this.pulseProg + 0.032);
      const ease = 1 - Math.pow(1 - this.pulseProg, 3);
      if (this.pulseRing && this.pulseRing.material) {
        this.pulseRing.scale.setScalar(0.5 + ease * 5.2);
        this.pulseRing.material.opacity = (1 - ease) * 0.65;
      }
    }

    if (this.controls) this.controls.update();
    if (this.renderer && this.scene && this.camera) {
      this.worldGroup.updateMatrixWorld(true);
      this.renderer.render(this.scene, this.camera);
      this.updateLabelsPosition();
    }
  }
}

window.Metalstorm3D = new Hangar3DViewer();
window.MetalstormRadar3D = new HangarRadar3D();
window.dispatchEvent(new CustomEvent('ms3d-ready'));
