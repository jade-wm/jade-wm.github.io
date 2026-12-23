/**
 * JADE-WM Live Neural Imagination Studio (`main.js`)
 *
 * Mirrors SuperMimic's `Live imagination` experience while showcasing JADE-WM's
 * electro-mechanical closed-chain 5-bar wheel-leg world model:
 *   - Dreams the robot live at 100 Hz in the browser with ZERO physics engine by default.
 *   - Renders a studio pearl-silver + charcoal-joint CAD robot on a seamless fading-grid cyclorama.
 *   - Renders 4 depth-prepassed sky-blue future trajectory ghosts (`+40, +80, +120, +160 ms`)
 *     and a depth-prepassed `0x5da1e5` (`opacity: 0.55`) world-model overlay when `[MuJoCo]`
 *     ground-truth physics is spawned live from the network's current belief!
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

const params = new URLSearchParams(window.location.search);
let isDark = document.documentElement.getAttribute('data-theme') === 'dark';
let isEn = document.documentElement.lang === 'en' || params.get('lang') === 'en';

const PAUSE_SVG = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><rect x="3" y="2" width="3.6" height="12" rx="1.2"/><rect x="9.4" y="2" width="3.6" height="12" rx="1.2"/></svg>';
const PLAY_SVG = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M4.2 2.3 13 8l-8.8 5.7Z"/></svg>';
const SPLASH_MS = 4600;
const HINT_MS = 4800;

const COPY = {
  zh: {
    liveTitle: '实时神经想象',
    wmKey: '世界模型',
    fanLabel: '未来轨迹',
    fanHint: '实时开环推演 +60..+180 ms 天蓝未来轨迹扇',
    simHint: '从世界模型当前信念生成真实 2000 Hz 物理对拍',
    dragHint: '拖拽机身 — 看它在神经想象中自主稳住',
    policy: '策略',
    noise: '动作噪声',
    friction: '地面摩擦',
    modelSeg: '实时策略权重切换 (100 Hz)',
    filterPh: '筛选机动动作…',
    wasdNote: '支持 WASD / 方向键实时驾驶（Shift 加速）',
    splashBootH: '浏览器正在梦出这台机器人。',
    splashBootP: '此处没有物理引擎：JADE-WM 神经网络与 2000 Hz 解析母线层实时预测每一帧状态',
    splashSimH: 'MuJoCo 真实物理基准。',
    splashSimP: '实体机身是从世界模型当前信念直接生成的 2000 Hz 五连杆闭链真实物理对拍',
    stepFmt: (n, ve, ec, vx) => `STEP ${n.toLocaleString('en-US')} · Ve ${ve.toFixed(1)}V · ${Math.round(ec)}J · v ${vx >= 0 ? '+' : ''}${vx.toFixed(2)}m/s`
  },
  en: {
    liveTitle: 'Live imagination',
    wmKey: 'World model',
    fanLabel: 'Future fan',
    fanHint: 'open-loop +60..+180 ms sky-blue trajectory dreamed ahead',
    simHint: 'check it against real 2000 Hz closed-chain physics',
    dragHint: 'drag the robot — it has to catch itself',
    policy: 'Policy',
    noise: 'Action noise',
    friction: 'Friction',
    modelSeg: 'Live Policy Checkpoint (100 Hz)',
    filterPh: 'Filter maneuvers…',
    wasdNote: 'Drive live with WASD / Arrow keys (Shift to sprint)',
    splashBootH: 'Your browser is dreaming this robot.',
    splashBootP: 'there is no physics engine here: JADE-WM’s neural network + 2000 Hz analytical bus layer predict each next state',
    splashSimH: 'MuJoCo ground truth.',
    splashSimP: 'the solid robot is the same LoRM actor in real 2000 Hz closed-chain physics, spawned from the network’s belief',
    stepFmt: (n, ve, ec, vx) => `STEP ${n.toLocaleString('en-US')} · Ve ${ve.toFixed(1)}V · ${Math.round(ec)}J · v ${vx >= 0 ? '+' : ''}${vx.toFixed(2)}m/s`
  }
};

const ui = Object.fromEntries([
  'liveTitle', 'wmKeyText', 'fanToggle', 'fanLabel', 'simToggle', 'simLabel',
  'depth', 'splash', 'dragHint', 'reset', 'play', 'lblPolicy', 'policyToggle',
  'lblNoise', 'noise', 'noiseVal', 'lblFriction', 'friction', 'frictionVal',
  'ctxBtn', 'motionsBtn', 'motionCat', 'motionName', 'lblModelSeg', 'modelSeg',
  'filter', 'motionList', 'wasdNote'
].map((id) => [id, document.getElementById(id)]));

function applyLanguage() {
  const c = isEn ? COPY.en : COPY.zh;
  document.documentElement.lang = isEn ? 'en' : 'zh-CN';
  ui.liveTitle.textContent = c.liveTitle;
  ui.wmKeyText.textContent = c.wmKey;
  ui.fanLabel.textContent = c.fanLabel;
  ui.fanToggle.setAttribute('data-hint', c.fanHint);
  ui.simToggle.setAttribute('data-hint', c.simHint);
  ui.dragHint.textContent = c.dragHint;
  ui.lblPolicy.textContent = c.policy;
  ui.lblNoise.textContent = c.noise;
  ui.lblFriction.textContent = c.friction;
  ui.lblModelSeg.textContent = c.modelSeg;
  ui.filter.placeholder = c.filterPh;
  ui.wasdNote.textContent = c.wasdNote;
}
applyLanguage();

// Listen for theme/lang sync when embedded inside main page
window.addEventListener('message', (e) => {
  const d = e.data;
  if (!d || typeof d !== 'object') return;
  if (d.type === 'jadewm-sync') {
    if (d.theme === 'dark' || d.theme === 'light') {
      isDark = d.theme === 'dark';
      document.documentElement.setAttribute('data-theme', d.theme);
      shadowFloorMat.opacity = isDark ? 0.28 : 0.14;
      gridShaderMat.uniforms.uColor.value.set(
        isDark ? 0.62 : 0.43,
        isDark ? 0.63 : 0.43,
        isDark ? 0.68 : 0.45
      );
    }
    if (d.lang === 'en' || d.lang === 'zh') {
      isEn = d.lang === 'en';
      applyLanguage();
      rebuildManeuverList();
    }
  }
});

// ==================== Seamless Studio Cyclorama & Three.js Scene ====================
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 0);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;

const coarseLowCore = window.matchMedia('(pointer: coarse)').matches && ((navigator.hardwareConcurrency ?? 8) <= 4);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = coarseLowCore ? THREE.PCFSoftShadowMap : THREE.VSMShadowMap;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment()).texture;
scene.environmentIntensity = 0.82;
pmrem.dispose();

// 3-point neutral studio lighting (Z-up)
const keyLight = new THREE.DirectionalLight(0xffffff, 1.75);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
Object.assign(keyLight.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 0.5, far: 18 });
keyLight.shadow.camera.updateProjectionMatrix();
keyLight.shadow.bias = -0.0005;
if (!coarseLowCore) {
  keyLight.shadow.radius = 9;
  keyLight.shadow.blurSamples = 16;
}
const fillLight = new THREE.DirectionalLight(0xffffff, 0.48);
const rimLight = new THREE.DirectionalLight(0xffffff, 0.95);
scene.add(keyLight, keyLight.target, fillLight, fillLight.target, rimLight, rimLight.target);

const lightOffsets = [
  [keyLight, new THREE.Vector3(1.6, -2.4, 6.2)],
  [fillLight, new THREE.Vector3(-3.8, -1.5, 2.2)],
  [rimLight, new THREE.Vector3(-1.2, 4.6, 3.8)]
];

// Transparent shadow receiver + anti-aliased fading floor grid shader (seamless cyclorama!)
const shadowFloorMat = new THREE.ShadowMaterial({ opacity: isDark ? 0.28 : 0.14 });
const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), shadowFloorMat);
shadowFloor.receiveShadow = true;
scene.add(shadowFloor);

const gridShaderMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  toneMapped: false,
  uniforms: {
    center: { value: new THREE.Vector2(0, 0) },
    viewport: { value: new THREE.Vector2(1, 1) },
    uColor: { value: new THREE.Vector3(isDark ? 0.62 : 0.43, isDark ? 0.63 : 0.43, isDark ? 0.68 : 0.45) }
  },
  vertexShader: `
    varying vec2 vXY;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vXY = w.xy;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `,
  fragmentShader: `
    uniform vec2 center;
    uniform vec2 viewport;
    uniform vec3 uColor;
    varying vec2 vXY;
    void main() {
      vec2 g = abs(fract(vXY * 1.25 - 0.5) - 0.5) / fwidth(vXY * 1.25);
      float line = 1.0 - clamp(min(g.x, g.y) - 0.3, 0.0, 1.0);
      float fade = 1.0 - smoothstep(0.9, 4.2, distance(vXY, center));
      vec2 inset = min(gl_FragCoord.xy, viewport - gl_FragCoord.xy);
      float edge = smoothstep(0.0, 0.14 * viewport.y, min(inset.x, inset.y));
      gl_FragColor = vec4(uColor, line * fade * fade * edge * 0.22);
    }
  `
});
renderer.getDrawingBufferSize(gridShaderMat.uniforms.viewport.value);
const gridFloor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), gridShaderMat);
gridFloor.position.z = 0.0005;
scene.add(gridFloor);

// Soft radial contact shadow under robot chassis
const contactShadowTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const contactBlob = new THREE.Mesh(
  new THREE.PlaneGeometry(0.92, 0.76),
  new THREE.MeshBasicMaterial({ map: contactShadowTex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
);
contactBlob.position.z = 0.0012;
scene.add(contactBlob);

const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.05, 80);
camera.up.set(0, 0, 1);
camera.position.set(1.38, -1.86, 0.88);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(0, 0, 0.28);
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 0.75;
controls.maxDistance = 7.5;

// ==================== Studio Silver-White + Depth-Prepassed Sky-Blue CAD Rigs ====================
function makeStyleFactory({ tintHex = null, opacity = 1.0, castShadow = false, renderOrder = 0 }) {
  const translucent = opacity < 1.0;
  const matCache = new Map();
  const depthMat = translucent
    ? new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true })
    : null;

  return {
    castShadow,
    renderOrder,
    depthMat,
    materialForPart(partStyle) {
      const key = tintHex !== null
        ? `tint_${tintHex}`
        : `${partStyle.color}_${partStyle.metalness}_${partStyle.roughness}`;
      if (matCache.has(key)) return matCache.get(key);

      let col, rough, metal;
      if (tintHex !== null) {
        col = new THREE.Color(tintHex);
        rough = 0.62;
        metal = 0.0;
      } else {
        // Authentic Wheel-Leg 27 SolidWorks CAD materials (carbon-gunmetal chassis, CNC aluminum 5-bar, gold dampers, matte tires)
        col = new THREE.Color(partStyle.color);
        rough = partStyle.roughness ?? 0.45;
        metal = partStyle.metalness ?? 0.22;
      }

      const m = new THREE.MeshStandardMaterial({
        color: col,
        roughness: rough,
        metalness: metal,
        envMapIntensity: translucent ? 0.16 : 1.0,
        side: translucent ? THREE.FrontSide : THREE.DoubleSide,
        transparent: translucent,
        opacity,
        depthWrite: !translucent
      });
      matCache.set(key, m);
      return m;
    }
  };
}

let meshManifest = null;
let sharedGeos = [];
const cylSpringGeo = new THREE.CylinderGeometry(0.0046, 0.0046, 1.0, 10);
const upY = new THREE.Vector3(0, 1, 0);
const vStart = new THREE.Vector3(), vEnd = new THREE.Vector3(), vDir = new THREE.Vector3();

async function loadSharedCadGeometries() {
  const [manRes, binRes] = await Promise.all([
    fetch('./robot_meshes.json'),
    fetch('./robot_meshes.bin')
  ]);
  const [manifest, buf] = await Promise.all([manRes.json(), binRes.arrayBuffer()]);
  meshManifest = manifest;

  sharedGeos = manifest.parts.map((part) => {
    let pos, norm;
    if (part.encoding === 'i16_i8') {
      const qpos = new Int16Array(buf, part.pos_offset, part.vertex_count * 3);
      pos = new Float32Array(part.vertex_count * 3);
      const [mx, my, mz] = part.bbox_min;
      const [sx, sy, sz] = part.bbox_span;
      for (let i = 0; i < part.vertex_count; i++) {
        const k = i * 3;
        pos[k] = mx + ((qpos[k] + 32767) / 65534) * sx;
        pos[k + 1] = my + ((qpos[k + 1] + 32767) / 65534) * sy;
        pos[k + 2] = mz + ((qpos[k + 2] + 32767) / 65534) * sz;
      }
      const qnorm = new Int8Array(buf, part.norm_offset, part.vertex_count * 3);
      norm = new Float32Array(part.vertex_count * 3);
      for (let i = 0; i < qnorm.length; i++) norm[i] = qnorm[i] / 127;
    } else {
      pos = new Float32Array(buf, part.pos_offset, part.vertex_count * 3);
      norm = new Float32Array(buf, part.norm_offset, part.vertex_count * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    if (part.index_count > 0) {
      const idx = part.idx_type === 'u16'
        ? new Uint16Array(buf, part.idx_offset, part.index_count)
        : new Uint32Array(buf, part.idx_offset, part.index_count);
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    return geo;
  });
}

function buildRobotRig(parentGroup, bodyNames, style) {
  const pickMeshes = [];
  const nameToIdx = new Map();
  const bodyGroups = bodyNames.map((name, bIdx) => {
    const g = new THREE.Group();
    g.name = name;
    parentGroup.add(g);
    nameToIdx.set(name, bIdx);
    return g;
  });

  const colorMeshes = [];
  const depthMeshes = [];

  meshManifest.parts.forEach((part, pIdx) => {
    const bIdx = nameToIdx.get(part.body);
    if (bIdx === undefined) return;
    const grp = bodyGroups[bIdx];
    const geo = sharedGeos[pIdx];
    const mat = style.materialForPart(part.style);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = style.castShadow;
    mesh.renderOrder = style.renderOrder;
    mesh.position.set(part.pos[0], part.pos[1], part.pos[2]);
    mesh.quaternion.set(part.quat[1], part.quat[2], part.quat[3], part.quat[0]);
    mesh.userData.bodyIndex = bIdx;
    grp.add(mesh);
    pickMeshes.push(mesh);
    colorMeshes.push(mesh);

    // Depth pre-pass mesh eliminates internal sub-mesh self-transparency!
    if (style.depthMat) {
      const dMesh = new THREE.Mesh(geo, style.depthMat);
      dMesh.renderOrder = style.renderOrder - 0.5;
      dMesh.position.copy(mesh.position);
      dMesh.quaternion.copy(mesh.quaternion);
      grp.add(dMesh);
      depthMeshes.push(dMesh);
    }
  });

  // Dynamic gas-spring cylinders (authentic champagne-gold anodized damper rods)
  const springs = [];
  const spSites = meshManifest.spring_sites || {};
  const spMat = style.materialForPart({ color: '#c2a876', metalness: 0.62, roughness: 0.28 });
  for (const [kA, kB] of [['L_spring_thigh', 'L_spring_shank'], ['R_spring_thigh', 'R_spring_shank']]) {
    if (spSites[kA] && spSites[kB]) {
      const iA = nameToIdx.get(spSites[kA].body);
      const iB = nameToIdx.get(spSites[kB].body);
      if (iA !== undefined && iB !== undefined) {
        const sMesh = new THREE.Mesh(cylSpringGeo, spMat);
        sMesh.castShadow = style.castShadow;
        sMesh.renderOrder = style.renderOrder;
        parentGroup.add(sMesh);
        colorMeshes.push(sMesh);
        let dSpring = null;
        if (style.depthMat) {
          dSpring = new THREE.Mesh(cylSpringGeo, style.depthMat);
          dSpring.renderOrder = style.renderOrder - 0.5;
          parentGroup.add(dSpring);
          depthMeshes.push(dSpring);
        }
        springs.push({
          gA: bodyGroups[iA],
          gB: bodyGroups[iB],
          locA: new THREE.Vector3(...spSites[kA].pos),
          locB: new THREE.Vector3(...spSites[kB].pos),
          sMesh,
          dSpring
        });
      }
    }
  }

  return {
    pickMeshes,
    setBaseRenderOrder(ro) {
      for (let i = 0; i < depthMeshes.length; i++) depthMeshes[i].renderOrder = ro - 0.5;
      for (let i = 0; i < colorMeshes.length; i++) colorMeshes[i].renderOrder = ro;
    },
    setOpacityScale(scale) {
      const vis = scale > 0.02;
      parentGroup.visible = vis;
      if (!vis) return;
      parentGroup.traverse((obj) => {
        if (obj.isMesh && obj.material && obj.material.colorWrite !== false && obj.material.transparent) {
          if (obj.material.userData.baseOp === undefined) {
            obj.material.userData.baseOp = obj.material.opacity;
          }
          obj.material.opacity = obj.material.userData.baseOp * scale;
        }
      });
    },
    applyPoses(posesF32) {
      for (let b = 0; b < bodyGroups.length; b++) {
        const o = b * 7;
        const g = bodyGroups[b];
        g.position.set(posesF32[o], posesF32[o + 1], posesF32[o + 2]);
        g.quaternion.set(posesF32[o + 4], posesF32[o + 5], posesF32[o + 6], posesF32[o + 3]);
      }
      for (const sp of springs) {
        sp.gA.updateWorldMatrix(true, false);
        sp.gB.updateWorldMatrix(true, false);
        vStart.copy(sp.locA).applyMatrix4(sp.gA.matrixWorld);
        vEnd.copy(sp.locB).applyMatrix4(sp.gB.matrixWorld);
        vDir.subVectors(vEnd, vStart);
        const len = vDir.length();
        if (len < 1e-4) continue;
        sp.sMesh.position.addVectors(vStart, vEnd).multiplyScalar(0.5);
        sp.sMesh.scale.set(1, len, 1);
        sp.sMesh.quaternion.setFromUnitVectors(upY, vDir.divideScalar(len));
        if (sp.dSpring) {
          sp.dSpring.position.copy(sp.sMesh.position);
          sp.dSpring.scale.copy(sp.sMesh.scale);
          sp.dSpring.quaternion.copy(sp.sMesh.quaternion);
        }
      }
    }
  };
}

// Scene groups for solo WM, blue translucent WM (beside MuJoCo), 4-step Future Fan, and solid MuJoCo
const wmSoloGroup = new THREE.Group();
const wmBlueGroup = new THREE.Group();
wmBlueGroup.visible = false;
const simGroup = new THREE.Group();
simGroup.visible = false;
const fanGroup = new THREE.Group();
fanGroup.visible = false;
scene.add(fanGroup, simGroup, wmSoloGroup, wmBlueGroup);

let rigs = null;

// ==================== UI Helpers: Sliders, Splash, Hints, Sheets ====================
function updateSliderFill(el) {
  const span = (+el.max - +el.min) || 1;
  el.style.setProperty('--p', `${(100 * (+el.value - +el.min)) / span}%`);
}
updateSliderFill(ui.noise);
updateSliderFill(ui.friction);

let splashTimer = null;
function showSplash(title, sub, { soft = false, ms = SPLASH_MS } = {}) {
  ui.splash.querySelector('h2').textContent = title;
  ui.splash.querySelector('div').textContent = sub;
  ui.splash.classList.add('show');
  document.body.classList.remove('headline', 'headline-soft');
  document.body.classList.add(soft ? 'headline-soft' : 'headline');
  clearTimeout(splashTimer);
  splashTimer = setTimeout(() => {
    ui.splash.classList.remove('show');
    document.body.classList.remove('headline', 'headline-soft');
  }, ms);
}

const hintOrder = [ui.dragHint, ui.fanToggle, ui.simToggle];
const seenHints = new Set();
let hintsArmed = false;
let hintTimer = null;

function advanceHints() {
  clearTimeout(hintTimer);
  hintOrder.forEach((el) => el.classList.remove('hint'));
  const next = hintsArmed ? hintOrder.find((el) => !seenHints.has(el)) : null;
  if (next) {
    next.classList.add('hint');
    hintTimer = setTimeout(() => {
      seenHints.add(next);
      advanceHints();
    }, HINT_MS);
  }
}
function dismissHint(el) {
  if (!seenHints.has(el)) {
    seenHints.add(el);
    advanceHints();
  }
}

function setSheet(which) {
  document.body.classList.remove('sheet-motions', 'sheet-ctx');
  if (which) document.body.classList.add(`sheet-${which}`);
  ui.motionsBtn.classList.toggle('on', which === 'motions');
  ui.ctxBtn.classList.toggle('on', which === 'ctx');
}
function toggleSheet(which) {
  setSheet(document.body.classList.contains(`sheet-${which}`) ? null : which);
}
ui.motionsBtn.onclick = () => toggleSheet('motions');
ui.ctxBtn.onclick = () => toggleSheet('ctx');

// ==================== Worker Wiring & Controls ====================
const worker = new Worker('./worker.mjs?v=20261223c', { type: 'module' });
const send = (msg) => worker.postMessage(msg);

let cadReadyPromise = loadSharedCadGeometries();
let maneuvers = [];
let curManeuverIdx = -1;
let playing = true;
let policyOn = true;
let fanOn = false;
let simPending = false;
let bootedSplashShown = false;
let prevFrame = null, currFrame = null, lastFrameAt = 0;

function rebuildManeuverList() {
  if (!maneuvers.length) return;
  const catOrder = [];
  maneuvers.forEach((m) => {
    const cat = isEn ? m.cat_en : m.cat_zh;
    if (!catOrder.includes(cat)) catOrder.push(cat);
  });

  ui.motionList.replaceChildren(...catOrder.map((cat) => {
    const idxs = maneuvers.map((m, idx) => [m, idx]).filter(([m]) => (isEn ? m.cat_en : m.cat_zh) === cat);
    const folder = document.createElement('div');
    folder.className = 'folder';
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'folderHead';
    const chev = document.createElement('span');
    chev.className = 'chev';
    const cnt = document.createElement('span');
    cnt.className = 'count';
    cnt.textContent = cnt.dataset.p = String(idxs.length);
    head.append(chev, cat, cnt);

    const items = document.createElement('div');
    items.className = 'folderItems';
    head.onclick = () => { items.hidden = !items.hidden; };

    idxs.forEach(([m, idx]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'item' + (idx === curManeuverIdx ? ' active' : '');
      btn.dataset.idx = String(idx);
      btn.textContent = isEn ? m.name_en : m.name_zh;
      btn.onclick = () => {
        send({ t: 'switchManeuver', idx });
        setSheet(null);
      };
      items.appendChild(btn);
    });
    folder.append(head, items);
    return folder;
  }));

  if (curManeuverIdx >= 0 && maneuvers[curManeuverIdx]) {
    const m = maneuvers[curManeuverIdx];
    ui.motionCat.textContent = isEn ? m.cat_en : m.cat_zh;
    ui.motionName.textContent = isEn ? m.name_en : m.name_zh;
  }
}

function setSimVisualMode(active) {
  simGroup.visible = active;
  wmBlueGroup.visible = active;
  wmSoloGroup.visible = !active;
  document.body.classList.toggle('sim-on', active);
  // When comparing 1-on-1 against MuJoCo ground truth, automatically mute the 4-ghost fan so the two robots read cleanly (user can still re-enable fanToggle anytime)
  if (active && fanOn) {
    fanOn = false;
    fanGroup.visible = false;
    ui.fanToggle.classList.add('off');
    send({ t: 'fan', n: false });
  }
}

function setPlaying(next) {
  playing = next;
  ui.play.innerHTML = playing ? PAUSE_SVG : PLAY_SVG;
  send({ t: playing ? 'resume' : 'pause' });
}
setPlaying(true);

ui.play.onclick = () => setPlaying(!playing);
ui.reset.onclick = () => send({ t: 'reset' });

function setPolicy(next) {
  policyOn = next;
  ui.policyToggle.classList.toggle('on', policyOn);
  ui.policyToggle.textContent = policyOn ? 'on' : 'off';
  send({ t: 'policy', n: policyOn });
}
ui.policyToggle.onclick = () => setPolicy(!policyOn);

function setFan(next) {
  dismissHint(ui.fanToggle);
  fanOn = next;
  fanGroup.visible = fanOn;
  ui.fanToggle.classList.toggle('off', !fanOn);
  send({ t: 'fan', n: fanOn });
}
ui.fanToggle.onclick = () => setFan(!fanOn);

ui.simToggle.onclick = () => {
  if (simPending) return;
  dismissHint(ui.simToggle);
  const want = !simGroup.visible;
  if (want) {
    simPending = true;
    ui.simToggle.classList.add('pending');
    ui.simLabel.textContent = 'MuJoCo ⋯';
  }
  send({ t: 'sim', n: want });
};

ui.friction.oninput = () => {
  const v = Number(ui.friction.value);
  ui.frictionVal.textContent = v.toFixed(2);
  updateSliderFill(ui.friction);
  send({ t: 'friction', value: v });
};

ui.noise.oninput = () => {
  const v = Number(ui.noise.value);
  ui.noiseVal.textContent = v.toFixed(2);
  updateSliderFill(ui.noise);
  send({ t: 'action_noise', value: v });
};

ui.modelSeg.querySelectorAll('.mbtn').forEach((btn) => {
  btn.onclick = () => {
    ui.modelSeg.querySelectorAll('.mbtn').forEach((b) => b.classList.toggle('active', b === btn));
    send({ t: 'setModel', model: btn.dataset.model });
  };
});

ui.filter.oninput = () => {
  const q = ui.filter.value.toLowerCase();
  for (const folder of ui.motionList.children) {
    let shown = 0;
    for (const item of folder.querySelectorAll('.item')) {
      const ok = item.textContent.toLowerCase().includes(q);
      item.hidden = !ok;
      if (ok) shown++;
    }
    folder.hidden = shown === 0;
    const cnt = folder.querySelector('.count');
    if (cnt) cnt.textContent = q ? String(shown) : cnt.dataset.p;
  }
};

worker.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === 'progress') {
    const bm = document.getElementById('bootMsg');
    const bf = document.getElementById('bootFill');
    if (bm && msg.total) {
      const mb = (v) => (v / 1e6).toFixed(1);
      bm.textContent = `${msg.label} ${mb(msg.loaded)} / ${mb(msg.total)} MB`;
      if (bf) bf.style.width = `${Math.min(100, (100 * msg.loaded) / msg.total)}%`;
    }
  } else if (msg.type === 'hello') {
    await cadReadyPromise;
    if (!rigs) {
      const fanSpecs = [
        { hex: 0x5da1e5, op: 0.48, ro: 8 },
        { hex: 0x7cb5ec, op: 0.32, ro: 6 },
        { hex: 0xa5cff6, op: 0.19, ro: 4 }
      ];
      const fanSubGroups = fanSpecs.map(() => {
        const g = new THREE.Group();
        fanGroup.add(g);
        return g;
      });
      rigs = {
        wmSolo: buildRobotRig(wmSoloGroup, msg.bodyNames, makeStyleFactory({ castShadow: true })),
        wmBlue: buildRobotRig(wmBlueGroup, msg.bodyNames, makeStyleFactory({ tintHex: 0x5da1e5, opacity: 0.54, renderOrder: 10 })),
        sim: buildRobotRig(simGroup, msg.bodyNames, makeStyleFactory({ castShadow: true })),
        fan: fanSpecs.map((sp, i) =>
          buildRobotRig(fanSubGroups[i], msg.bodyNames, makeStyleFactory({ tintHex: sp.hex, opacity: sp.op, renderOrder: sp.ro }))
        )
      };
    }
    maneuvers = msg.maneuvers;
    curManeuverIdx = msg.maneuverIdx;
    rebuildManeuverList();
  } else if (msg.type === 'sim_status') {
    simPending = false;
    setSimVisualMode(msg.n);
    ui.simToggle.classList.remove('pending');
    ui.simToggle.classList.toggle('off', !msg.n);
    ui.simLabel.textContent = 'MuJoCo';
    if (msg.n) {
      const c = isEn ? COPY.en : COPY.zh;
      showSplash(c.splashSimH, c.splashSimP, { soft: true });
    }
  } else if (msg.type === 'error') {
    const bm = document.getElementById('bootMsg');
    if (bm) bm.textContent = msg.message;
    console.error(msg.message);
  } else if (msg.type === 'frame') {
    prevFrame = currFrame;
    currFrame = msg;
    lastFrameAt = performance.now();

    document.getElementById('boot')?.remove();
    if (!bootedSplashShown) {
      bootedSplashShown = true;
      const c = isEn ? COPY.en : COPY.zh;
      setTimeout(() => showSplash(c.splashBootH, c.splashBootP), 350);
      setTimeout(() => { hintsArmed = true; advanceHints(); }, 350 + SPLASH_MS + 650);
    }

    if (msg.maneuverIdx !== curManeuverIdx && maneuvers[msg.maneuverIdx]) {
      curManeuverIdx = msg.maneuverIdx;
      ui.motionList.querySelectorAll('.item').forEach((b) =>
        b.classList.toggle('active', Number(b.dataset.idx) === curManeuverIdx)
      );
      const m = maneuvers[curManeuverIdx];
      ui.motionCat.textContent = isEn ? m.cat_en : m.cat_zh;
      ui.motionName.textContent = isEn ? m.name_en : m.name_zh;
    }

    if (msg.tele) {
      const c = isEn ? COPY.en : COPY.zh;
      ui.depth.textContent = c.stepFmt(msg.step, msg.tele.vEff, msg.tele.eCap, msg.tele.vx);
    }
  }
};

document.addEventListener('visibilitychange', () => {
  if (document.hidden) send({ t: 'pause' });
  else if (playing) send({ t: 'resume' });
});

// ==================== Keyboard Shortcuts & Live WASD Driving ====================
const heldKeys = new Set();
function pushWasd() {
  const sp = heldKeys.has('ShiftLeft') || heldKeys.has('ShiftRight');
  const vMax = sp ? 2.0 : 1.35;
  let vx = 0, vy = 0, yaw = 0;
  if (heldKeys.has('KeyW') || heldKeys.has('ArrowUp')) vx += vMax;
  if (heldKeys.has('KeyS') || heldKeys.has('ArrowDown')) vx -= 1.25;
  if (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft')) yaw += 2.4;
  if (heldKeys.has('KeyD') || heldKeys.has('ArrowRight')) yaw -= 2.4;
  send({ t: 'wasd', vx, vy, yaw });
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { setSheet(null); return; }
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); setPlaying(!playing); return; }
  if (e.key === 'r' || e.key === 'R') { ui.reset.onclick(); return; }
  if (e.key === 'f' || e.key === 'F') { setFan(!fanOn); return; }
  if (e.key === 's' || e.key === 'S') {
    if (!heldKeys.has('KeyW') && !heldKeys.has('KeyA') && !heldKeys.has('KeyD')) {
      // Allow 's' to drive backward if held, or click MuJoCo button directly
    }
  }
  if (e.key === 'p' || e.key === 'P') { setPolicy(!policyOn); return; }
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
    if (!heldKeys.has(e.code)) { heldKeys.add(e.code); pushWasd(); }
  }
});
window.addEventListener('keyup', (e) => {
  if (heldKeys.delete(e.code)) pushWasd();
});

// ==================== Direct 3D Mouse-Drag Perturbation Tether ====================
const raycaster = new THREE.Raycaster();
const dragPlane = new THREE.Plane();
const dragTarget = new THREE.Vector3();
const camFwd = new THREE.Vector3();
let dragBody = -1, dragPointerId = -1;

const tetherLine = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
  new THREE.LineBasicMaterial({ color: 0x1d1d1f, depthTest: false, toneMapped: false })
);
tetherLine.renderOrder = 999;
tetherLine.frustumCulled = false;
tetherLine.visible = false;
scene.add(tetherLine);

function setRayFromEvent(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  raycaster.setFromCamera(
    new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1),
    camera
  );
}

renderer.domElement.addEventListener('pointerdown', () => setSheet(null), true);
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (!rigs || !currFrame || e.button !== 0) return;
  setRayFromEvent(e);
  const activeRig = simGroup.visible ? rigs.wmBlue : rigs.wmSolo;
  const hit = raycaster.intersectObjects(activeRig.pickMeshes, false)[0];
  if (hit && hit.object.userData.bodyIndex > 0) {
    dismissHint(ui.dragHint);
    dragBody = hit.object.userData.bodyIndex;
    dragPointerId = e.pointerId;
    camera.getWorldDirection(camFwd);
    dragPlane.setFromNormalAndCoplanarPoint(camFwd, hit.point);
    dragTarget.copy(hit.point);
    controls.enabled = false;
    tetherLine.visible = true;
    try { renderer.domElement.setPointerCapture(e.pointerId); } catch {}
    send({ t: 'drag', body: dragBody, target: [dragTarget.x, dragTarget.y, Math.max(0.09, dragTarget.z)] });
  }
}, true);

renderer.domElement.addEventListener('pointermove', (e) => {
  if (dragBody < 0 || e.pointerId !== dragPointerId) return;
  setRayFromEvent(e);
  if (raycaster.ray.intersectPlane(dragPlane, dragTarget)) {
    dragTarget.z = Math.max(0.09, Math.min(1.35, dragTarget.z));
    send({ t: 'drag', body: dragBody, target: [dragTarget.x, dragTarget.y, dragTarget.z] });
  }
});

function endDrag(e) {
  if (dragBody < 0 || (e && e.pointerId !== dragPointerId)) return;
  dragBody = -1;
  dragPointerId = -1;
  controls.enabled = true;
  tetherLine.visible = false;
  send({ t: 'drag_end' });
}
renderer.domElement.addEventListener('pointerup', endDrag);
renderer.domElement.addEventListener('pointercancel', endDrag);

// ==================== Resize & Smooth 60/120 Hz Interpolation Loop ====================
function onResize() {
  if (!window.innerWidth || !window.innerHeight) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.getDrawingBufferSize(gridShaderMat.uniforms.viewport.value);
}
window.addEventListener('resize', onResize);
new ResizeObserver(onResize).observe(document.documentElement);

function interpPoses(a, b, alpha, out) {
  for (let i = 0; i < a.length; i += 7) {
    out[i] = a[i] + (b[i] - a[i]) * alpha;
    out[i + 1] = a[i + 1] + (b[i + 1] - a[i + 1]) * alpha;
    out[i + 2] = a[i + 2] + (b[i + 2] - a[i + 2]) * alpha;
    let dot = a[i + 3] * b[i + 3] + a[i + 4] * b[i + 4] + a[i + 5] * b[i + 5] + a[i + 6] * b[i + 6];
    const sgn = dot < 0 ? -1 : 1;
    let norm = 0;
    for (let q = 3; q < 7; q++) {
      const v = a[i + q] + (sgn * b[i + q] - a[i + q]) * alpha;
      out[i + q] = v;
      norm += v * v;
    }
    norm = Math.sqrt(norm) || 1;
    for (let q = 3; q < 7; q++) out[i + q] /= norm;
  }
  return out;
}

const interpBufs = { wm: null, sim: null, fan: null };
const baseWorldPos = new THREE.Vector3();
const camStepDelta = new THREE.Vector3();
const projTmp = new THREE.Vector3();
const hintTrack = { x: 0, y: 0, init: false };
const camTau = window.matchMedia('(max-width: 600px)').matches ? 0.08 : 0.16;
let prevNow = performance.now();

renderer.setAnimationLoop((now) => {
  const dt = Math.min((now - prevNow) / 1000, 0.1);
  prevNow = now;

  if (rigs && currFrame) {
    let wmP = currFrame.wmPoses;
    let simP = currFrame.simPoses;
    let fanP = currFrame.fanPoses;

    if (prevFrame) {
      const alpha = Math.min((now - lastFrameAt) / 20.0, 1.0);
      interpBufs.wm ??= new Float32Array(wmP.length);
      wmP = interpPoses(prevFrame.wmPoses, wmP, alpha, interpBufs.wm);
      if (simP && prevFrame.simPoses) {
        interpBufs.sim ??= new Float32Array(simP.length);
        simP = interpPoses(prevFrame.simPoses, simP, alpha, interpBufs.sim);
      }
      if (fanP && prevFrame.fanPoses) {
        interpBufs.fan ??= new Float32Array(fanP.length);
        fanP = interpPoses(prevFrame.fanPoses, fanP, alpha, interpBufs.fan);
      }
    }

    const activeWmRig = simGroup.visible ? rigs.wmBlue : rigs.wmSolo;
    activeWmRig.applyPoses(wmP);
    if (simP && simGroup.visible) rigs.sim.applyPoses(simP);

    // Dynamically sort ALL visible translucent rigs FARTHEST -> NEAREST relative to camera.position
    // so a nearer faint ghost NEVER writes depth first and punches white Z-buffer holes into farther meshes!
    const transItems = [];
    if (simGroup.visible) {
      const dx = wmP[7] - camera.position.x;
      const dy = wmP[8] - camera.position.y;
      const dz = wmP[9] - camera.position.z;
      transItems.push({ rig: rigs.wmBlue, d2: dx * dx + dy * dy + dz * dz });
    }

    if (fanP && fanGroup.visible) {
      const stride = wmP.length;
      for (let i = 0; i < rigs.fan.length; i++) {
        const sub = fanP.subarray(i * stride, (i + 1) * stride);
        const dist = Math.hypot(sub[7] - wmP[7], sub[8] - wmP[8], (sub[9] - wmP[9]) * 1.6);
        const qDot = Math.min(1.0, Math.abs(
          sub[10] * wmP[10] + sub[11] * wmP[11] + sub[12] * wmP[12] + sub[13] * wmP[13]
        ));
        const angSep = 2.0 * Math.acos(qDot);
        const sepScale = THREE.MathUtils.smoothstep(dist + 0.28 * angSep, 0.055, 0.165);
        rigs.fan[i].setOpacityScale(sepScale);
        if (sepScale > 0.02) {
          rigs.fan[i].applyPoses(sub);
          const dx = sub[7] - camera.position.x;
          const dy = sub[8] - camera.position.y;
          const dz = sub[9] - camera.position.z;
          transItems.push({ rig: rigs.fan[i], d2: dx * dx + dy * dy + dz * dz });
        }
      }
    }

    if (transItems.length > 1) {
      transItems.sort((a, b) => b.d2 - a.d2); // farthest first -> renders first -> nearest blends cleanly on top!
    }
    for (let i = 0; i < transItems.length; i++) {
      transItems[i].rig.setBaseRenderOrder(4 + i * 2);
    }

    if (dragBody >= 0) {
      const o = dragBody * 7;
      const posAttr = tetherLine.geometry.attributes.position;
      posAttr.setXYZ(0, wmP[o], wmP[o + 1], wmP[o + 2]);
      posAttr.setXYZ(1, dragTarget.x, dragTarget.y, dragTarget.z);
      posAttr.needsUpdate = true;
    }

    // Body 1 is `base_link` (o = 7)
    baseWorldPos.set(wmP[7], wmP[8], Math.max(0.20, wmP[9]));
    camStepDelta.subVectors(baseWorldPos, controls.target).multiplyScalar(1 - Math.exp(-dt / camTau));
    controls.target.add(camStepDelta);
    camera.position.add(camStepDelta);

    for (const [lt, off] of lightOffsets) {
      lt.target.position.copy(controls.target);
      lt.position.copy(controls.target).add(off);
    }
    gridShaderMat.uniforms.center.value.set(controls.target.x, controls.target.y);

    const hNorm = THREE.MathUtils.clamp((wmP[9] - 0.14) / 0.75, 0, 1);
    contactBlob.position.x = wmP[7];
    contactBlob.position.y = wmP[8];
    contactBlob.scale.setScalar(0.92 + 0.55 * hNorm);
    contactBlob.material.opacity = (isDark ? 0.34 : 0.22) * (1 - 0.65 * hNorm);

    if (ui.dragHint.classList.contains('hint')) {
      projTmp.copy(baseWorldPos).project(camera);
      const sx = (projTmp.x + 1) * 0.5 * window.innerWidth;
      let maxBottomY = (1 - projTmp.y) * 0.5 * window.innerHeight;
      for (let k = 7; k < wmP.length; k += 7) {
        projTmp.set(wmP[k], wmP[k + 1], wmP[k + 2]).project(camera);
        maxBottomY = Math.max(maxBottomY, (1 - projTmp.y) * 0.5 * window.innerHeight);
      }
      const kLerp = hintTrack.init ? (1 - Math.exp(-dt / camTau)) : 1;
      hintTrack.x += (sx - hintTrack.x) * kLerp;
      hintTrack.y += (maxBottomY - hintTrack.y) * kLerp;
      hintTrack.init = true;
      const halfW = ui.dragHint.offsetWidth / 2;
      const clampedX = THREE.MathUtils.clamp(hintTrack.x, halfW + 12, window.innerWidth - halfW - 12);
      const tipX = THREE.MathUtils.clamp(hintTrack.x - clampedX, 16 - halfW, halfW - 16);
      ui.dragHint.style.setProperty('--hintX', `${clampedX}px`);
      ui.dragHint.style.setProperty('--tipX', `${tipX}px`);
      ui.dragHint.style.setProperty('--robotY', `${hintTrack.y}px`);
    } else {
      hintTrack.init = false;
    }
  }

  controls.update();
  renderer.render(scene, camera);
});
