/**
 * JADE-WM Live Neural Imagination + MuJoCo WASM Ground-Truth Web Worker
 *
 * Default mode ("Live imagination"):
 *   - ZERO physics engine: runs the real trained IEEE-FP32 `UnifiedAio6WMv2` (`wm_v2_best.pt`)
 *     + 2000 Hz analytical `DiffActuatorBusLayer` + 27-body 5-bar closed-chain FK at 100 Hz.
 *   - Optional real-time 4-horizon future trajectory fan (`+40, +80, +120, +160 ms`).
 *
 * Ground-truth comparison mode (`[MuJoCo]` toggle):
 *   - Lazily loads MuJoCo WASM (`robot_sim.xml`, closed-chain 5-bar + 340 N cubic gas springs)
 *     and spawns the solid robot DIRECTLY from JADE-WM's current `(s_t, q_t, p)` belief!
 */
import {
  JadeWmPolicy,
  JadeWmController,
  clamp,
  wrapAngle
} from './jadewm_policy.js?v=20261223c';
import { JadeWorldModelV2, vmcLegLP, bodyToWorldVec } from './jadewm_wm_v2.js?v=20261223c';

const JOINT_NAMES = [
  'l_hip_thigh_joint',
  'l_hip_drive_joint',
  'l_wheel_joint',
  'r_hip_thigh_joint',
  'r_hip_drive_joint',
  'r_wheel_joint'
];
const ACT_NAMES = [
  'motor_l_hip_thigh_joint',
  'motor_l_hip_drive_joint',
  'motor_l_wheel_joint',
  'motor_r_hip_thigh_joint',
  'motor_r_hip_drive_joint',
  'motor_r_wheel_joint'
];

const MANEUVERS = [
  { id: 'sprint_stop', cat_en: 'locomotion', cat_zh: '高速机动', name_en: 'Sprint & hard stop', name_zh: '2.0 m/s 冲刺与急刹' },
  { id: 'snap_g5e',    cat_en: 'locomotion', cat_zh: '高速机动', name_en: 'G5e tall-leg ±2 m/s snap', name_zh: 'G5e 高腿 ±2 m/s 急反向' },
  { id: 'leap',        cat_en: 'acrobatics', cat_zh: '爆发跳跃', name_en: 'Explosive tall-leg leap', name_zh: '原地蓄力高腿跃起' },
  { id: 'gyro_spin',   cat_en: 'gyro',       cat_zh: '全向陀螺', name_en: '90 rpm gyro cruise', name_zh: '90 rpm 小陀螺巡航' },
  { id: 'wave_gyro',   cat_en: 'gyro',       cat_zh: '全向陀螺', name_en: 'G4 wave-leg gyro', name_zh: 'G4 高低腿波浪陀螺' },
  { id: 'free_wasd',   cat_en: 'interactive', cat_zh: '自由操控', name_en: 'Stance / WASD drive', name_zh: '驻留平衡 / WASD 驾驶' }
];

function quatRotInv(q, vx, vy, vz, out) {
  const w = q[0], x = -q[1], y = -q[2], z = -q[3];
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  out[0] = vx + w * tx + (y * tz - z * ty);
  out[1] = vy + w * ty + (z * tx - x * tz);
  out[2] = vz + w * tz + (x * ty - y * tx);
}

function worldToBodyVec(wx, wy, wz, gx, gy, gz, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const vhx = wx * c + wy * s;
  const vhy = -wx * s + wy * c;
  const vhz = wz;
  const hypYz = Math.sqrt(Math.max(gy * gy + gz * gz, 1e-8));
  const gNorm = Math.sqrt(Math.max(gx * gx + gy * gy + gz * gz, 1e-8));
  const sp = gx / gNorm;
  const cp = hypYz / gNorm;
  const sr = -gy / hypYz;
  const cr = -gz / hypYz;
  const vxB = cp * vhx - sp * vhz;
  const vz1 = sp * vhx + cp * vhz;
  const vyB = cr * vhy + sr * vz1;
  const vzB = -sr * vhy + cr * vz1;
  return [vxB, vyB, vzB];
}

function eulerFromQuat(q) {
  const w = q[0], x = q[1], y = q[2], z = q[3];
  const roll = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
  const pitch = Math.asin(clamp(2 * (w * y - z * x), -1.0, 1.0));
  const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
  return { roll, pitch, yaw };
}

async function fetchWithProgress(url, label) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) {
    const buf = await res.arrayBuffer();
    postMessage({ type: 'progress', label, loaded: buf.byteLength, total: buf.byteLength });
    return buf;
  }
  const reader = res.body.getReader();
  const out = new Uint8Array(total);
  let loaded = 0;
  const chunks = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (loaded + value.byteLength <= total) {
      out.set(value, loaded);
    } else {
      chunks.push(value);
    }
    loaded += value.byteLength;
    postMessage({ type: 'progress', label, loaded, total: Math.max(total, loaded) });
  }
  if (chunks.length === 0 && loaded === total) return out.buffer;
  const merged = new Uint8Array(loaded);
  merged.set(out.subarray(0, Math.min(total, loaded)), 0);
  let off = Math.min(total, loaded);
  for (const ch of chunks) { merged.set(ch, off); off += ch.byteLength; }
  return merged.buffer;
}

async function loadMujocoModule() {
  const candidates = [
    'https://cdn.jsdelivr.net/npm/mujoco-js@0.0.7/dist/mujoco_wasm.js',
    'https://cdn.jsdelivr.net/npm/@mujoco/mujoco/+esm',
    'https://unpkg.com/mujoco-js@0.0.7/dist/mujoco_wasm.js'
  ];
  let lastErr = null;
  for (const url of candidates) {
    try {
      const mod = await import(url);
      const loader = mod.default || mod.load_mujoco || mod;
      return await loader();
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Failed to load MuJoCo WASM');
}

function findId(mj, model, objType, name) {
  if (typeof mj.mj_name2id === 'function') {
    const id = mj.mj_name2id(model, objType, name);
    if (id >= 0) return id;
  }
  return -1;
}

// ==================== World-Model & Optional MuJoCo State ====================
let wm = null;
let wmManifest = null;
let fk = null;
const policies = {};
let activeModelKey = 'lorm_v14base';
let wmCtrl = null;
let simCtrl = null;
let fanCtrl = null;

let wmS = null;
let wmQ = null;
let wmP = null;
let wmX = 0.0, wmY = 0.0, wmYaw = 0.0;
let wmWheel0 = 0.0, wmWheel1 = 0.0, wmGimbalYaw = 0.0;
let wmVeff = 23.6, wmEcap = 1531.6, wmEnsStd = 0.0;
const wmQpos = new Float64Array(23);
const wmQvel = new Float64Array(22);

let paused = false;
let policyOn = true;
let fanOn = false;
let simOn = false;
let friction = 0.85;
let actionNoise = 0.0;
let maneuverIdx = 0;
let stepCount = 0;
let maneuverTime = 0.0;
let manualCmd = { vx: 0, vy: 0, yaw: 0 };
let drag = { active: false, body: -1, target: [0, 0, 0.3] };

// Optional MuJoCo WASM ground-truth state (shares identical 278-D `simQ` + 107-D `simP` contract with JADE-WM!)
let mj = null, mjModel = null, mjData = null, mjXmlText = null, mjLoading = false;
let jQadr = [7, 10, 9, 14, 17, 16];
let jDadr = [6, 9, 8, 13, 16, 15];
let aIds = [1, 0, 2, 4, 3, 5];
let gsTids = [2, 3], gsAids = [6, 7], ltTids = [0, 1];
let gyQadr = 21, gyDadr = 20, gyAid = 8, baseBid = 1;
let simQ = null;
let simP = null;
const simSProxy = new Float32Array(34);
const simO26 = new Float32Array(26);
const wmO26 = new Float32Array(26);
const fanO26 = new Float32Array(26);
const simQ6Sub = new Float32Array(6), simDq6Sub = new Float32Array(6);
const simGravB = new Float32Array(3), simAngB = new Float32Array(3);
const simDelta6 = new Float32Array(6), simTorque6 = new Float32Array(6);
const tickNoise6 = new Float32Array(6);

const CEN_LEG_MAX_L = 0.35644548278666427;
const CEN_LEG_MAX_R = 0.35499005661830724;
const JUMP_LEG_MAX = 0.365;
const TOTAL_ROBOT_MASS_KG = 19.550145; // exact su_wheelleg/robot.xml composite mass
const COMPOSITE_INERTIA_B = [0.58378, 0.46478, 0.63191]; // exact mj_fullM diagonal [Ixx, Iyy, Izz] (kg*m^2)
const L_WHEEL_BID = 4;
const R_WHEEL_BID = 11;
const L_SHANK_BID = 3;
const R_SHANK_BID = 10;

const FAN_HORIZONS = [6, 12, 18]; // +60, +120, +180 ms (clean 12 cm separation at 2 m/s)
let cachedFanPoses = null;
let fanTickMod = 0;
const contactTmpQp = new Float64Array(23);
const contactTmpPoses = new Float32Array(27 * 7);

function configureBaseParameters(pArr, mu, skill = 'drive') {
  const isJump = skill === 'jump';
  const noFlatBias = isJump || skill === 'gyro' || skill === 'stair' || skill === 'sr';
  pArr.set(wmManifest.p_nominal);
  const kpHip = isJump ? 25.0 : 20.0;
  pArr[0] = kpHip; pArr[1] = kpHip; pArr[3] = kpHip; pArr[4] = kpHip;
  pArr[30] = 0.0;
  pArr[31] = 2.0; // 1.0 ms STM32 t_infer latch
  pArr[32] = 16.0; pArr[33] = 16.0; pArr[34] = 16.0; pArr[35] = 16.0; // 8.0 ms hip ring delay
  pArr[36] = noFlatBias ? 0.0 : 0.4; // exact board FlatLegBiasState contract
  pArr[37] = 0.0;
  pArr[50] = isJump ? 0.0 : 420.0;
  pArr[97] = mu; // tire_mu
  pArr[98] = mu; // chassis_mu
  const lmaxL = isJump ? JUMP_LEG_MAX : CEN_LEG_MAX_L;
  const lmaxR = isJump ? JUMP_LEG_MAX : CEN_LEG_MAX_R;
  pArr[105] = (lmaxL - 0.355) * 10.0;
  pArr[106] = (lmaxR - 0.355) * 10.0;
}

/**
 * Unilateral 3D ground-contact projection on flat studio floor (`z = 0`):
 * Uses exact 27-body 5-bar closed-chain FK to ensure neither tire (`r = 0.060 m`),
 * knee/shank (`r = 0.024 m`), nor chassis bottom (`0.088 m`) ever penetrates `z < 0`.
 */
function enforceFloorContactOnWMState(s, x, y, yaw, dampVerticalVel = false) {
  fk.stateToQposQvel(s, x, y, yaw, 0.0, 0.0, 0.0, contactTmpQp, null);
  fk.forwardQpos(contactTmpQp, contactTmpPoses);
  const lwBottom = contactTmpPoses[L_WHEEL_BID * 7 + 2] - 0.060;
  const rwBottom = contactTmpPoses[R_WHEEL_BID * 7 + 2] - 0.060;
  const lkBottom = contactTmpPoses[L_SHANK_BID * 7 + 2] - 0.024;
  const rkBottom = contactTmpPoses[R_SHANK_BID * 7 + 2] - 0.024;
  const baseBottom = contactTmpPoses[1 * 7 + 2] - 0.088;
  const minZ = Math.min(lwBottom, rwBottom, lkBottom, rkBottom, baseBottom);
  if (minZ < 0.0) {
    const lift = -minZ;
    s[19] += lift;
    s[30] = Math.max(0.0, s[30] + lift);
    s[31] = Math.max(0.0, s[31] + lift);
    s[32] = Math.max(0.0, s[32] + lift);
    s[33] = Math.max(0.0, s[33] + lift);
    if (dampVerticalVel) {
      const vw = bodyToWorldVec(s[16], s[17], s[18], s[3], s[4], s[5], yaw);
      if (vw[2] < 0.0) {
        const vb = worldToBodyVec(vw[0] * 0.92, vw[1] * 0.92, -0.08 * vw[2], s[3], s[4], s[5], yaw);
        s[16] = vb[0];
        s[17] = vb[1];
        s[18] = vb[2];
      }
      s[0] *= 0.86;
      s[1] *= 0.86;
    }
  }
}

function resetWorldModel() {
  wmS = wm._assembleNextState(
    Float32Array.from(wmManifest.s_nominal),
    new Float32Array(28),
    { tauLast: new Float32Array(6) },
    0.0, 0.0, 0.0, null
  );
  wmQ = Float32Array.from(wmManifest.q_nominal_flat);
  wmP = Float32Array.from(wmManifest.p_nominal);
  configureBaseParameters(wmP, friction, 'drive');
  wmX = 0.0; wmY = 0.0; wmYaw = 0.0;
  wmWheel0 = 0.0; wmWheel1 = 0.0; wmGimbalYaw = 0.0;
  enforceFloorContactOnWMState(wmS, wmX, wmY, wmYaw, false);
  wmVeff = 23.6; wmEcap = wmQ[204]; wmEnsStd = 0.0;
  stepCount = 0;
  maneuverTime = 0.0;
  wmCtrl.reset();
  cachedFanPoses = null;
  if (simOn && mjData) {
    spawnSimFromWorldModelBelief();
  }
}

function evalManeuverCommand(t, xPos, yPos, yawRad, noiseVec = null) {
  const m = MANEUVERS[maneuverIdx]?.id || 'sprint_stop';
  if (Math.abs(manualCmd.vx) > 0.05 || Math.abs(manualCmd.vy) > 0.05 || Math.abs(manualCmd.yaw) > 0.05) {
    return { skill: 'drive', vx: manualCmd.vx, vy: manualCmd.vy, yaw: manualCmd.yaw, height: 0.275, noise: actionNoise, noiseVec };
  }
  if (m === 'sprint_stop') {
    const cyc = t % 6.4;
    let vx = 0.0, h = 0.295;
    if (cyc < 0.45) { vx = 0.0; h = 0.285; }
    else if (cyc < 2.35) { vx = 1.95; h = 0.305; }
    else if (cyc < 3.45) { vx = 0.0; h = 0.280; }
    else if (cyc < 5.15) { vx = -1.65; h = 0.295; }
    else { vx = 0.0; h = 0.275; }
    const yawCorr = clamp(-1.8 * yawRad - 0.55 * yPos, -1.0, 1.0);
    return { skill: 'drive', vx, vy: 0.0, yaw: yawCorr, height: h, noise: actionNoise, noiseVec };
  }
  if (m === 'snap_g5e') {
    const cyc = t % 5.2;
    let vx = 0.0;
    if (cyc < 0.50) vx = 0.0;
    else if (cyc < 1.85) vx = -2.0;
    else if (cyc < 3.25) vx = 2.0;
    else if (cyc < 4.35) vx = -2.0;
    else vx = 0.0;
    const yawCorr = clamp(-2.0 * yawRad - 0.65 * yPos, -1.0, 1.0);
    return { skill: 'drive', vx, vy: 0.0, yaw: yawCorr, height: 0.325, noise: actionNoise, noiseVec };
  }
  if (m === 'leap') {
    const cyc = t % 3.4;
    const yawCorr = clamp(-1.8 * yawRad - 0.5 * yPos, -0.9, 0.9);
    if (cyc < 0.75) {
      return { skill: 'drive', vx: 0.85, vy: 0.0, yaw: yawCorr, height: 0.215, noise: actionNoise, noiseVec };
    }
    if (cyc < 1.63) {
      return { skill: 'jump', vx: 0.95, vy: 0.0, yaw: 0.0, height: 0.235, noise: actionNoise, noiseVec };
    }
    return { skill: 'drive', vx: 0.0, vy: 0.0, yaw: yawCorr, height: 0.275, noise: actionNoise, noiseVec };
  }
  if (m === 'gyro_spin') {
    return {
      skill: 'gyro',
      vx: 0.48 * Math.cos(t * 0.85),
      vy: 0.36 * Math.sin(t * 0.85),
      yaw: 9.42,
      height: 0.275,
      noise: actionNoise,
      noiseVec
    };
  }
  if (m === 'wave_gyro') {
    return {
      skill: 'gyro',
      vx: 0.45 * Math.cos(t * 0.80),
      vy: 0.32 * Math.sin(t * 0.80),
      yaw: 9.42,
      height: 0.295 + 0.062 * Math.sin(t * 3.0),
      noise: actionNoise,
      noiseVec
    };
  }
  return { skill: 'drive', vx: 0.0, vy: 0.0, yaw: 0.0, height: 0.265, noise: actionNoise, noiseVec };
}

function controllerActionFromWMState(ctrl, s, qFlat, pTotal, yawRad, cmdObj, outO26) {
  wm.stateQueueToO26(s, qFlat, pTotal, outO26);
  const q6 = [s[6], s[7], 0.0, s[8], s[9], 0.0];
  const angB = [s[0] / 0.25, s[1] / 0.25, s[2] / 0.25];
  const gravB = [s[3], s[4], s[5]];
  ctrl.prevAct.set(qFlat.subarray(205, 211));
  return ctrl.step({ o26: outO26, q6, angB, gravB, yawRad }, cmdObj).aDelta;
}

function applyDragImpulseToWM() {
  if (!drag.active) return;
  // Match MuJoCo's exact 240/260 N/m spring + 24/26 N*s/m damper external wrench over dt = 0.01 s
  // (`M_tot = 19.5501 kg`, `tau_w = [-0.20*fy, +0.20*fx, 0]` divided by composite `[Ixx, Iyy, Izz]`)!
  const vw = bodyToWorldVec(wmS[16], wmS[17], wmS[18], wmS[3], wmS[4], wmS[5], wmYaw);
  const fx = clamp(240.0 * (drag.target[0] - wmX) - 24.0 * vw[0], -220.0, 220.0);
  const fy = clamp(240.0 * (drag.target[1] - wmY) - 24.0 * vw[1], -220.0, 220.0);
  const fz = clamp(260.0 * (drag.target[2] - wmS[19]) - 26.0 * vw[2], -260.0, 260.0);
  const dtImp = 0.01 / TOTAL_ROBOT_MASS_KG;
  const dvB = worldToBodyVec(fx * dtImp, fy * dtImp, fz * dtImp, wmS[3], wmS[4], wmS[5], wmYaw);
  wmS[16] = clamp(wmS[16] + dvB[0], -4.2, 4.2);
  wmS[17] = clamp(wmS[17] + dvB[1], -3.0, 3.0);
  wmS[18] = clamp(wmS[18] + dvB[2], -4.2, 4.2);

  const tauXw = clamp(-0.20 * fy, -26.0, 26.0);
  const tauYw = clamp(0.20 * fx, -26.0, 26.0);
  const tauB = worldToBodyVec(tauXw, tauYw, 0.0, wmS[3], wmS[4], wmS[5], wmYaw);
  wmS[0] = clamp(wmS[0] + 0.25 * (0.01 * tauB[0] / COMPOSITE_INERTIA_B[0]), -2.2, 2.2);
  wmS[1] = clamp(wmS[1] + 0.25 * (0.01 * tauB[1] / COMPOSITE_INERTIA_B[1]), -2.2, 2.2);
  wmS[2] = clamp(wmS[2] + 0.25 * (0.01 * tauB[2] / COMPOSITE_INERTIA_B[2]), -2.2, 2.2);
}

function stepWorldModelOnce(noiseVec = null) {
  applyDragImpulseToWM();
  const cmdObj = evalManeuverCommand(maneuverTime, wmX, wmY, wmYaw, noiseVec);
  configureBaseParameters(wmP, friction, cmdObj.skill);

  let aDelta;
  const pStep = new Float32Array(wmP);
  if (policyOn) {
    aDelta = controllerActionFromWMState(wmCtrl, wmS, wmQ, pStep, wmYaw, cmdObj, wmO26);
  } else {
    aDelta = new Float32Array(6);
    pStep.fill(0.0, 24, 30); // zero motor limits -> passive mechanics!
    pStep.fill(0.0, 46, 50); // zero hip_fb_cap
  }

  const out = wm.step(wmS, wmQ, aDelta, pStep, wmX, wmY, wmYaw, {
    targetHeightM: cmdObj.height,
    smoothActuator: false, // exact non-smoothed hardware/eval() contract matching MuJoCo WASM 1-to-1
    numMembers: 5          // full 5-member ensemble (eliminates 3-member velocity/bias drift!)
  });

  wmS = out.sNext;
  wmQ = out.qNext;
  wmX = out.xNext;
  wmY = out.yNext;
  wmYaw = out.yawNext;
  wmWheel0 += out.dWheel0;
  wmWheel1 += out.dWheel1;
  wmGimbalYaw = cmdObj.skill === 'gyro' ? wrapAngle(-wmYaw) : 0.0;
  wmVeff = out.vEffMin;
  wmEcap = out.eCapNext;
  wmEnsStd = out.ensStd;

  enforceFloorContactOnWMState(wmS, wmX, wmY, wmYaw, !policyOn);
}

function computeFutureFanPoses() {
  if (!fanOn) return null;
  let s = new Float32Array(wmS);
  let q = new Float32Array(wmQ);
  let x = wmX, y = wmY, yaw = wmYaw;
  let w0 = wmWheel0, w1 = wmWheel1;
  let tSim = maneuverTime;

  // Clone controller state so open-loop future fan rollout never mutates live wmCtrl!
  fanCtrl.setPolicy(policies[activeModelKey]);
  fanCtrl.prevAct.set(wmCtrl.prevAct);
  fanCtrl.hist.set(wmCtrl.hist);
  fanCtrl.histInit = wmCtrl.histInit;
  fanCtrl.jumpState = { ...wmCtrl.jumpState };

  const pStep = new Float32Array(wmP);
  const fanOut = new Float32Array(FAN_HORIZONS.length * fk.nbody * 7);
  const tmpQp = new Float64Array(23);
  let slot = 0;

  for (let k = 1; k <= FAN_HORIZONS[FAN_HORIZONS.length - 1]; k++) {
    const cmdObj = evalManeuverCommand(tSim, x, y, yaw, null);
    cmdObj.noise = 0.0;
    configureBaseParameters(pStep, friction, cmdObj.skill);

    let aDelta;
    if (policyOn) {
      aDelta = controllerActionFromWMState(fanCtrl, s, q, pStep, yaw, cmdObj, fanO26);
    } else {
      aDelta = new Float32Array(6);
      pStep.fill(0.0, 24, 30);
      pStep.fill(0.0, 46, 50);
    }

    const out = wm.step(s, q, aDelta, pStep, x, y, yaw, {
      targetHeightM: cmdObj.height,
      smoothActuator: false,
      numMembers: 5 // full 5-member ensemble (eliminates single-member blow-up!)
    });
    s = out.sNext;
    q = out.qNext;
    x = out.xNext;
    y = out.yNext;
    yaw = out.yawNext;
    w0 += out.dWheel0;
    w1 += out.dWheel1;
    tSim += 0.01;
    enforceFloorContactOnWMState(s, x, y, yaw, !policyOn);

    if (k === FAN_HORIZONS[slot]) {
      const gy = cmdObj.skill === 'gyro' ? wrapAngle(-yaw) : 0.0;
      fk.stateToQposQvel(s, x, y, yaw, w0, w1, gy, tmpQp, null);
      fk.forwardQpos(tmpQp, fanOut.subarray(slot * fk.nbody * 7, (slot + 1) * fk.nbody * 7));
      slot++;
    }
  }
  return fanOut;
}

// ==================== Lazy MuJoCo WASM Ground Truth ====================
function applyMujocoFriction(mu) {
  if (!mjModel || !mjModel.geom_friction) return;
  for (let g = 0; g < mjModel.ngeom; g++) {
    mjModel.geom_friction[g * 3] = mu;
  }
}

function applyMujocoSkillTendons(skill) {
  if (!mjModel || !mjModel.tendon_range) return;
  const isJump = skill === 'jump';
  mjModel.tendon_range[ltTids[0] * 2 + 1] = isJump ? JUMP_LEG_MAX : CEN_LEG_MAX_L;
  mjModel.tendon_range[ltTids[1] * 2 + 1] = isJump ? JUMP_LEG_MAX : CEN_LEG_MAX_R;
}

function spawnSimFromWorldModelBelief() {
  if (!mj || !mjModel || !mjData) return;
  if (typeof mj.mj_resetData === 'function') mj.mj_resetData(mjModel, mjData);
  fk.stateToQposQvel(wmS, wmX, wmY, wmYaw, wmWheel0, wmWheel1, wmGimbalYaw, wmQpos, wmQvel);
  mjData.qpos.set(wmQpos);
  mjData.qvel.set(wmQvel);
  mjData.ctrl.fill(0);
  mjData.xfrc_applied.fill(0);
  applyMujocoFriction(friction);
  const cmdNow = evalManeuverCommand(maneuverTime, wmX, wmY, wmYaw, null);
  applyMujocoSkillTendons(cmdNow.skill);
  if (typeof mj.mj_forward === 'function') mj.mj_forward(mjModel, mjData);

  // Copy ALL 278 actuator/delay/bias/supercap queue states + 107 physical params losslessly from WM!
  simQ = Float32Array.from(wmQ);
  simP = Float32Array.from(wmP);
  simCtrl.setPolicy(policies[activeModelKey]);
  simCtrl.prevAct.set(wmCtrl.prevAct);
  simCtrl.hist.set(wmCtrl.hist);
  simCtrl.histInit = wmCtrl.histInit;
  simCtrl.jumpState = { ...wmCtrl.jumpState };
  simCtrl.srStableSteps = wmCtrl.srStableSteps;
}

async function ensureMujocoLoaded() {
  if (mjModel && mjData) return true;
  if (mjLoading) return false;
  mjLoading = true;
  try {
    const [mjMod, xmlTxt] = await Promise.all([
      mj ? Promise.resolve(mj) : loadMujocoModule(),
      mjXmlText ? Promise.resolve(mjXmlText) : fetch('./robot_sim.xml?v=20261223c').then((r) => r.text())
    ]);
    mj = mjMod;
    mjXmlText = xmlTxt;
    try { mj.FS.mkdir('/working'); } catch {}
    try { mj.FS.mount(mj.MEMFS, { root: '.' }, '/working'); } catch {}
    mj.FS.writeFile('/working/robot_sim.xml', mjXmlText);

    if (mj.MjModel && typeof mj.MjModel.mj_loadXML === 'function') {
      mjModel = mj.MjModel.mj_loadXML('/working/robot_sim.xml', null);
    } else if (typeof mj.loadModelFromXML === 'function') {
      mjModel = mj.loadModelFromXML('/working/robot_sim.xml');
    } else if (mj.MjModel && typeof mj.MjModel.loadFromXML === 'function') {
      mjModel = mj.MjModel.loadFromXML('/working/robot_sim.xml');
    } else {
      mjModel = new mj.Model('/working/robot_sim.xml');
    }
    mjData = mj.MjData ? new mj.MjData(mjModel) : new mj.State(mjModel);

    // Move static arena boxes below ground so infinite studio floor matches JADE-WM flat cyclorama!
    if (mjModel.geom_pos && mjModel.geom_bodyid && mjModel.geom_type) {
      for (let g = 0; g < mjModel.ngeom; g++) {
        if (mjModel.geom_bodyid[g] === 0 && mjModel.geom_type[g] === 6) {
          mjModel.geom_pos[g * 3 + 2] = -10.0;
        }
      }
    }

    if (mj.mjtObj && typeof mj.mj_name2id === 'function') {
      const qCheck = JOINT_NAMES.map((n) => findId(mj, mjModel, mj.mjtObj.mjOBJ_JOINT.value ?? mj.mjtObj.mjOBJ_JOINT, n));
      if (qCheck.every((id) => id >= 0)) {
        jQadr = qCheck.map((id) => mjModel.jnt_qposadr[id]);
        jDadr = qCheck.map((id) => mjModel.jnt_dofadr[id]);
      }
      const aCheck = ACT_NAMES.map((n) => findId(mj, mjModel, mj.mjtObj.mjOBJ_ACTUATOR.value ?? mj.mjtObj.mjOBJ_ACTUATOR, n));
      if (aCheck.every((id) => id >= 0)) aIds = aCheck;
      const tCheck = ['L_gas_spring', 'R_gas_spring'].map((n) => findId(mj, mjModel, mj.mjtObj.mjOBJ_TENDON.value ?? mj.mjtObj.mjOBJ_TENDON, n));
      if (tCheck.every((id) => id >= 0)) gsTids = tCheck;
      const ltCheck = ['l_leg_max_length', 'r_leg_max_length'].map((n) => findId(mj, mjModel, mj.mjtObj.mjOBJ_TENDON.value ?? mj.mjtObj.mjOBJ_TENDON, n));
      if (ltCheck.every((id) => id >= 0)) ltTids = ltCheck;
      const gaCheck = ['L_gas_spring_force', 'R_gas_spring_force'].map((n) => findId(mj, mjModel, mj.mjtObj.mjOBJ_ACTUATOR.value ?? mj.mjtObj.mjOBJ_ACTUATOR, n));
      if (gaCheck.every((id) => id >= 0)) gsAids = gaCheck;
      const gyJid = findId(mj, mjModel, mj.mjtObj.mjOBJ_JOINT.value ?? mj.mjtObj.mjOBJ_JOINT, 'gimbal_yaw_joint');
      if (gyJid >= 0) { gyQadr = mjModel.jnt_qposadr[gyJid]; gyDadr = mjModel.jnt_dofadr[gyJid]; }
      const gyAct = findId(mj, mjModel, mj.mjtObj.mjOBJ_ACTUATOR.value ?? mj.mjtObj.mjOBJ_ACTUATOR, 'motor_gimbal_yaw');
      if (gyAct >= 0) gyAid = gyAct;
      const bCheck = findId(mj, mjModel, mj.mjtObj.mjOBJ_BODY.value ?? mj.mjtObj.mjOBJ_BODY, 'base_link');
      if (bCheck >= 0) baseBid = bCheck;
    }
    return true;
  } finally {
    mjLoading = false;
  }
}

function stepSimOnce(noiseVec = null) {
  if (!mj || !mjModel || !mjData || !simQ || !simP) return;

  // 1. Read start-of-step kinematics & build seam-free `o26` via the EXACT same `stateQueueToO26` as JADE-WM!
  simAngB[0] = mjData.qvel[3];
  simAngB[1] = mjData.qvel[4];
  simAngB[2] = mjData.qvel[5];
  const baseQuat = mjData.qpos.subarray(3, 7);
  quatRotInv(baseQuat, 0, 0, -1, simGravB);
  const eu = eulerFromQuat(baseQuat);

  const qRaw0 = mjData.qpos[jQadr[0]];
  const qRaw1 = mjData.qpos[jQadr[1]];
  const w0Start = mjData.qpos[jQadr[2]];
  const qRaw3 = mjData.qpos[jQadr[3]];
  const qRaw4 = mjData.qpos[jQadr[4]];
  const w1Start = mjData.qpos[jQadr[5]];

  const hipWrap0 = wrapAngle(qRaw0);
  const hipWrap1 = wrapAngle(qRaw1);
  const hipWrap3 = wrapAngle(qRaw3);
  const hipWrap4 = wrapAngle(qRaw4);
  const hipShift0 = qRaw0 - hipWrap0;
  const hipShift1 = qRaw1 - hipWrap1;
  const hipShift3 = qRaw3 - hipWrap3;
  const hipShift4 = qRaw4 - hipWrap4;

  const cmdObj = evalManeuverCommand(maneuverTime, mjData.qpos[0], mjData.qpos[1], eu.yaw, noiseVec);
  configureBaseParameters(simP, friction, cmdObj.skill);
  applyMujocoSkillTendons(cmdObj.skill);

  simSProxy[0] = simAngB[0] * 0.25;
  simSProxy[1] = simAngB[1] * 0.25;
  simSProxy[2] = simAngB[2] * 0.25;
  simSProxy[3] = simGravB[0];
  simSProxy[4] = simGravB[1];
  simSProxy[5] = simGravB[2];
  simSProxy[6] = hipWrap0;
  simSProxy[7] = hipWrap1;
  simSProxy[8] = hipWrap3;
  simSProxy[9] = hipWrap4;

  const pStep = new Float32Array(simP);
  let aDelta;
  if (policyOn) {
    aDelta = controllerActionFromWMState(simCtrl, simSProxy, simQ, pStep, eu.yaw, cmdObj, simO26);
  } else {
    aDelta = new Float32Array(6);
    pStep.fill(0.0, 24, 30); // zero motor limits -> passive mechanics!
    pStep.fill(0.0, 46, 50); // zero hip_fb_cap
  }
  wm.prepareActuatorDelta(aDelta, false, simDelta6);

  // 2. Step 20 x 0.5 ms (2000 Hz) substeps through the EXACT SAME `wm.stepActuatorSubstep`
  //    (1.0 ms t_infer latch + 200 Hz dual PD + FlatLegBiasState + 8.0 ms hip torque ring + 2-pass DM8009 bus)!
  for (let m = 0; m < 20; m++) {
    mjData.xfrc_applied.fill(0);
    if (drag.active) {
      const bx = mjData.xpos[baseBid * 3];
      const by = mjData.xpos[baseBid * 3 + 1];
      const bz = mjData.xpos[baseBid * 3 + 2];
      const fx = clamp(240.0 * (drag.target[0] - bx) - 24.0 * mjData.qvel[0], -220, 220);
      const fy = clamp(240.0 * (drag.target[1] - by) - 24.0 * mjData.qvel[1], -220, 220);
      const fz = clamp(260.0 * (drag.target[2] - bz) - 26.0 * mjData.qvel[2], -260, 260);
      mjData.xfrc_applied[baseBid * 6 + 0] = fx;
      mjData.xfrc_applied[baseBid * 6 + 1] = fy;
      mjData.xfrc_applied[baseBid * 6 + 2] = fz;
      mjData.xfrc_applied[baseBid * 6 + 3] = clamp(-0.20 * fy, -26, 26);
      mjData.xfrc_applied[baseBid * 6 + 4] = clamp(0.20 * fx, -26, 26);
    }

    simQ6Sub[0] = mjData.qpos[jQadr[0]] - hipShift0;
    simQ6Sub[1] = mjData.qpos[jQadr[1]] - hipShift1;
    simQ6Sub[2] = mjData.qpos[jQadr[2]] - w0Start;
    simQ6Sub[3] = mjData.qpos[jQadr[3]] - hipShift3;
    simQ6Sub[4] = mjData.qpos[jQadr[4]] - hipShift4;
    simQ6Sub[5] = mjData.qpos[jQadr[5]] - w1Start;
    for (let i = 0; i < 6; i++) simDq6Sub[i] = mjData.qvel[jDadr[i]];

    wm.stepActuatorSubstep(simQ, simQ6Sub, simDq6Sub, simDelta6, pStep, cmdObj.height, m, false, simTorque6);
    for (let ax = 0; ax < 6; ax++) mjData.ctrl[aIds[ax]] = simTorque6[ax];

    for (let s = 0; s < 2; s++) {
      const len = mjData.ten_length[gsTids[s]];
      const d = len - 0.2199987897436914;
      mjData.ctrl[gsAids[s]] = 340.0 - (-13210.44859774003 * d * d + 74801.61048759645 * d * d * d);
    }
    if (gyAid >= 0 && gyAid < mjData.ctrl.length) {
      const qGy = mjData.qpos[gyQadr], dqGy = mjData.qvel[gyDadr];
      const targetGy = cmdObj.skill === 'gyro' ? wrapAngle(-eu.yaw) : 0.0;
      mjData.ctrl[gyAid] = clamp(18.0 * wrapAngle(targetGy - qGy) - 1.1 * dqGy, -4.0, 4.0);
    }
    mj.mj_step(mjModel, mjData);
  }

  // 3. Finalize `prev_delta` / `prev2_delta` & shift `simQ` into next step's start-relative wheel gauge
  simQ.copyWithin(211, 205, 211);
  simQ.set(simDelta6, 205);
  const dWh0Sim = mjData.qpos[jQadr[2]] - w0Start;
  const dWh1Sim = mjData.qpos[jQadr[5]] - w1Start;
  wm.shiftActuatorQueueGauge(simQ, dWh0Sim, dWh1Sim);
}

function packSimPoses() {
  if (!mjModel || !mjData) return null;
  const n = fk.nbody;
  const out = new Float32Array(n * 7);
  for (let b = 0; b < n; b++) {
    const o = b * 7;
    out[o] = mjData.xpos[b * 3];
    out[o + 1] = mjData.xpos[b * 3 + 1];
    out[o + 2] = mjData.xpos[b * 3 + 2];
    out[o + 3] = mjData.xquat[b * 4];
    out[o + 4] = mjData.xquat[b * 4 + 1];
    out[o + 5] = mjData.xquat[b * 4 + 2];
    out[o + 6] = mjData.xquat[b * 4 + 3];
  }
  return out;
}

function tick() {
  if (!wm || !wmS) return;
  if (!paused) {
    // 2 x 10 ms = 20 ms per 50 Hz frame -> exact 1.0x real-time 100 Hz neural world model!
    for (let s = 0; s < 2; s++) {
      let noiseVec = null;
      if (actionNoise > 0.0) {
        for (let i = 0; i < 6; i++) tickNoise6[i] = (Math.random() * 2 - 1) * actionNoise;
        noiseVec = tickNoise6;
      }
      stepWorldModelOnce(noiseVec);
      if (simOn && mjData) stepSimOnce(noiseVec);
      stepCount++;
      maneuverTime += 0.01;
    }
    fanTickMod = (fanTickMod + 1) % 3;
    if (fanOn && (!cachedFanPoses || fanTickMod === 0)) {
      cachedFanPoses = computeFutureFanPoses();
    }
  } else if (fanOn && !cachedFanPoses) {
    cachedFanPoses = computeFutureFanPoses();
  }

  fk.stateToQposQvel(wmS, wmX, wmY, wmYaw, wmWheel0, wmWheel1, wmGimbalYaw, wmQpos, null);
  const wmPoses = fk.forwardQpos(wmQpos, new Float32Array(fk.nbody * 7));
  const fanPoses = (fanOn && cachedFanPoses) ? new Float32Array(cachedFanPoses) : null;
  const simPoses = (simOn && mjData) ? packSimPoses() : null;

  const [legL] = vmcLegLP(wmS[7], wmS[6]);
  const [legR] = vmcLegLP(wmS[9], wmS[8]);
  const pitchDeg = Math.asin(clamp(wmS[3], -1, 1)) * (180 / Math.PI);

  const xfers = [wmPoses.buffer];
  if (fanPoses) xfers.push(fanPoses.buffer);
  if (simPoses) xfers.push(simPoses.buffer);

  postMessage({
    type: 'frame',
    step: stepCount,
    maneuverIdx,
    wmPoses,
    fanPoses,
    simPoses,
    tele: {
      vEff: wmVeff,
      eCap: wmEcap,
      vx: wmS[16],
      z: wmS[19],
      legCm: 50.0 * (legL + legR),
      pitchDeg,
      ensStd: wmEnsStd,
      friction,
      policyOn,
      modelKey: activeModelKey
    }
  }, xfers);
}

async function init() {
  try {
    const [
      wmManRes,
      wmWeightsBuf,
      v14ManRes, v14Buf,
      h8ManRes, h8Buf,
      s1ManRes, s1Buf
    ] = await Promise.all([
      fetch('./jadewm_wm_v2_manifest.json?v=20261223c').then((r) => r.json()),
      fetchWithProgress('./jadewm_wm_v2_weights.bin', 'JADE-WM v2'),
      fetch('./jadewm_lorm_v14base_manifest.json').then((r) => r.json()),
      fetch('./jadewm_lorm_v14base_weights.bin').then((r) => r.arrayBuffer()),
      fetch('./jadewm_lorm_h8cal_manifest.json').then((r) => r.json()),
      fetch('./jadewm_lorm_h8cal_weights.bin').then((r) => r.arrayBuffer()),
      fetch('./s1_240_manifest.json').then((r) => r.json()),
      fetch('./s1_240_weights.bin').then((r) => r.arrayBuffer())
    ]);

    wmManifest = wmManRes;
    wm = new JadeWorldModelV2(wmWeightsBuf, wmManifest);
    fk = wm.fk;

    policies.lorm_v14base = new JadeWmPolicy(v14Buf, v14ManRes);
    policies.lorm_h8cal = new JadeWmPolicy(h8Buf, h8ManRes);
    policies.s1_240 = new JadeWmPolicy(s1Buf, s1ManRes);

    wmCtrl = new JadeWmController(policies[activeModelKey]);
    simCtrl = new JadeWmController(policies[activeModelKey]);
    fanCtrl = new JadeWmController(policies[activeModelKey]);

    resetWorldModel();

    postMessage({
      type: 'hello',
      bodyNames: wmManifest.fk_tree.map((b) => b.name),
      maneuvers: MANEUVERS,
      maneuverIdx,
      friction,
      modelKey: activeModelKey,
      fanOn,
      policyOn
    });

    setInterval(tick, 20);
  } catch (err) {
    postMessage({ type: 'error', message: String(err && err.stack ? err.stack : err) });
  }
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.t === 'pause') {
    paused = true;
  } else if (m.t === 'resume') {
    paused = false;
  } else if (m.t === 'reset') {
    resetWorldModel();
  } else if (m.t === 'policy') {
    const wasOff = !policyOn;
    policyOn = Boolean(m.n);
    // If robot had collapsed while policy was OFF and user re-enables policy, stand cleanly if inverted
    if (wasOff && policyOn && wmS && (wmS[19] < 0.13 || wmS[5] > -0.35)) {
      resetWorldModel();
    }
    cachedFanPoses = null;
  } else if (m.t === 'fan') {
    fanOn = Boolean(m.n);
    cachedFanPoses = null;
  } else if (m.t === 'sim') {
    if (m.n) {
      try {
        const ok = await ensureMujocoLoaded();
        if (ok) {
          simOn = true;
          spawnSimFromWorldModelBelief();
          postMessage({ type: 'sim_status', n: true });
        }
      } catch (err) {
        simOn = false;
        postMessage({ type: 'sim_status', n: false, error: String(err) });
      }
    } else {
      simOn = false;
      postMessage({ type: 'sim_status', n: false });
    }
  } else if (m.t === 'friction') {
    friction = clamp(Number(m.value), 0.18, 1.05);
    applyMujocoFriction(friction);
    cachedFanPoses = null;
  } else if (m.t === 'action_noise') {
    actionNoise = clamp(Number(m.value), 0.0, 0.30);
  } else if (m.t === 'switchManeuver') {
    const idx = Number(m.idx);
    if (idx >= 0 && idx < MANEUVERS.length) {
      maneuverIdx = idx;
      maneuverTime = 0.0;
      wmCtrl.resetJump();
      simCtrl.resetJump();
      cachedFanPoses = null;
      if (simOn && mjData) {
        spawnSimFromWorldModelBelief();
      }
    }
  } else if (m.t === 'setModel') {
    if (policies[m.model]) {
      activeModelKey = m.model;
      wmCtrl.setPolicy(policies[activeModelKey]);
      simCtrl.setPolicy(policies[activeModelKey]);
      cachedFanPoses = null;
      if (simOn && mjData) {
        spawnSimFromWorldModelBelief();
      }
    }
  } else if (m.t === 'wasd') {
    manualCmd.vx = Number(m.vx) || 0;
    manualCmd.vy = Number(m.vy) || 0;
    manualCmd.yaw = Number(m.yaw) || 0;
  } else if (m.t === 'drag') {
    drag.active = true;
    drag.body = Number(m.body);
    drag.target = m.target;
  } else if (m.t === 'drag_end') {
    drag.active = false;
  }
};

init();
