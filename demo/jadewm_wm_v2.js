/**
 * Pure-JS IEEE-FP32 Port of JADE-WM v2 (`UnifiedAio6WMv2` + `DiffActuatorBusLayer` + 5-Bar Closed-Chain FK).
 *
 * Executes in the browser Web Worker with ZERO physics engine:
 *   1. `DiffActuatorBusLayer`: 20 x 0.5 ms (2000 Hz) CAN encoder ring, STM32 `t_infer` latch,
 *      200 Hz dual PD, 42-slot 4-channel `HipExecutionDelay` ring, and 2-pass DM-J8009P copper loss
 *      + quadratic ESR terminal voltage sag `V_eff` + finite-energy supercapacitor ODE `E_cap`.
 *   2. `qdd_head` (120 -> 160 -> LN -> SiLU -> 24) + `5 x EnsembleMemberFP32` (120 -> 640 -> 3x ResBlock -> 29).
 *   3. Exact 3D wheel/knee terrain clearances, pitch-crosstalk-free `exact_euler_yaw_rate`, and
 *      27-body 5-bar closed-chain forward kinematics (`< 1e-6 m` parity against MuJoCo `mj_forward`).
 */

const PI = Math.PI;
const TWO_PI = 2.0 * PI;
const PHYSICS_DT = 0.0005;
const ACTION_DT = 0.005;
const POLICY_DT = 0.01;
const DECIMATION = 20;
const HIP_RING_CAP = 42;
const ENC_RING_CAP = 5;
const DELTA_LIMIT_RAD = 2.95;
const L1_M = 0.210;
const L2_M = 0.250;
const HIP_HALF_Y_M = 0.158;
const WHEEL_HALF_TRACK_M = 0.2307;
const WHEEL_RADIUS_M = 0.060;
const KNEE_RADIUS_M = 0.024;
const V_BUS_SCALE = 24.0;
const HIP_IDX = [0, 1, 3, 4];
const NOM_LIMITS = [40.0, 40.0, 4.925647258758545, 40.0, 40.0, 4.925647258758545];
const MLP_SCALAR_IDX = [
  0, 1, 2, 3, 4, 5,
  10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
  26, 27, 28, 29, 30, 31, 32, 33
];
const GEO_OFFSETS = [-0.30, -0.18, -0.08, 0.0, 0.08, 0.18, 0.30];

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

export function wrapAngle(x) {
  return Math.atan2(Math.sin(x), Math.cos(x));
}

function softplus(x, beta = 1.0) {
  const bx = beta * x;
  if (bx > 20.0) return x;
  if (bx < -20.0) return Math.exp(bx) / beta;
  return Math.log1p(Math.exp(bx)) / beta;
}

function softClamp(x, lo, hi, beta = 4.0) {
  const y = lo + softplus(x - lo, beta);
  return hi - softplus(hi - y, beta);
}

function clampSymSmooth(x, lim, beta = 40.0) {
  const hi = lim - softplus(lim - x, beta);
  return -lim + softplus(hi + lim, beta);
}

function clampRangeSmooth(x, lo, hi, beta = 40.0) {
  const upper = hi - softplus(hi - x, beta);
  return lo + softplus(upper - lo, beta);
}

function sigmoid(x) {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1.0 / (1.0 + z);
  }
  const z = Math.exp(x);
  return z / (1.0 + z);
}

/** Decode IEEE-754 float16 Uint16Array into Float32Array once at load time. */
function decodeFloat16Buffer(buf, byteOffset, count) {
  const u16 = new Uint16Array(buf, byteOffset, count);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const h = u16[i];
    const s = (h & 0x8000) ? -1.0 : 1.0;
    const e = (h >> 10) & 0x1f;
    const f = h & 0x03ff;
    if (e === 0) {
      out[i] = f === 0 ? (s < 0 ? -0.0 : 0.0) : s * Math.pow(2, -14) * (f / 1024.0);
    } else if (e === 31) {
      out[i] = f === 0 ? s * Infinity : NaN;
    } else {
      out[i] = s * Math.pow(2, e - 15) * (1.0 + f / 1024.0);
    }
  }
  return out;
}

function matVecLinear(x, w, b, inDim, outDim, out) {
  const n4 = inDim & ~3;
  for (let o = 0; o < outDim; o++) {
    let acc0 = b[o], acc1 = 0.0, acc2 = 0.0, acc3 = 0.0;
    const row = o * inDim;
    let i = 0;
    for (; i < n4; i += 4) {
      acc0 += w[row + i] * x[i];
      acc1 += w[row + i + 1] * x[i + 1];
      acc2 += w[row + i + 2] * x[i + 2];
      acc3 += w[row + i + 3] * x[i + 3];
    }
    let acc = (acc0 + acc1) + (acc2 + acc3);
    for (; i < inDim; i++) {
      acc += w[row + i] * x[i];
    }
    out[o] = acc;
  }
}

function layerNormSilu(x, w, b, dim, out) {
  let sum = 0.0;
  for (let i = 0; i < dim; i++) sum += x[i];
  const mean = sum / dim;
  let vsum = 0.0;
  for (let i = 0; i < dim; i++) {
    const d = x[i] - mean;
    vsum += d * d;
  }
  const invStd = 1.0 / Math.sqrt(vsum / dim + 1e-5);
  for (let i = 0; i < dim; i++) {
    const n = (x[i] - mean) * invStd * w[i] + b[i];
    out[i] = n / (1.0 + Math.exp(-n)); // SiLU
  }
}

export function vmcLegLP(qBack, qFront) {
  const t1 = wrapAngle(qBack);
  let t2 = wrapAngle(qFront);
  if (t1 > t2) t2 += TWO_PI;
  if (t2 - t1 > TWO_PI) t2 -= TWO_PI;
  const phi = wrapAngle(0.5 * (t1 + t2));
  const phi0 = 0.5 * (t2 - t1);
  const sp = Math.sin(phi0);
  const cp = Math.cos(phi0);
  const rad = Math.max(L2_M * L2_M - (L1_M * sp) * (L1_M * sp), 1e-8);
  return [Math.sqrt(rad) + L1_M * cp, phi, phi0];
}

export function vmcLegLPWithVel(qBack, qFront, dqBack, dqFront) {
  const t1 = wrapAngle(qBack);
  let t2 = wrapAngle(qFront);
  if (t1 > t2) t2 += TWO_PI;
  if (t2 - t1 > TWO_PI) t2 -= TWO_PI;
  const phi = wrapAngle(0.5 * (t1 + t2));
  const phi0 = 0.5 * (t2 - t1);
  const phiDot = 0.5 * (dqBack + dqFront);
  const phi0Dot = 0.5 * (dqFront - dqBack);
  const sp = Math.sin(phi0);
  const cp = Math.cos(phi0);
  const rad = Math.sqrt(Math.max(L2_M * L2_M - (L1_M * sp) * (L1_M * sp), 1e-8));
  const legL = rad + L1_M * cp;
  const dlDphi0 = -L1_M * sp * (1.0 + (L1_M * cp) / rad);
  return [legL, phi, dlDphi0 * phi0Dot, phiDot];
}

function rodriguesRotateVec3(vx, vy, vz, rx, ry, rz, out3) {
  const thetaSq = rx * rx + ry * ry + rz * rz;
  const theta = Math.sqrt(Math.max(thetaSq, 1e-12));
  let a, b;
  if (thetaSq < 1e-4) {
    a = 1.0 - thetaSq * (1.0 / 6.0 - thetaSq / 120.0);
    b = 0.5 - thetaSq * (1.0 / 24.0 - thetaSq / 720.0);
  } else {
    a = Math.sin(theta) / theta;
    b = (1.0 - Math.cos(theta)) / Math.max(thetaSq, 1e-12);
  }
  const cx = ry * vz - rz * vy;
  const cy = rz * vx - rx * vz;
  const cz = rx * vy - ry * vx;
  const ccx = ry * cz - rz * cy;
  const ccy = rz * cx - rx * cz;
  const ccz = rx * cy - ry * cx;
  out3[0] = vx + a * cx + b * ccx;
  out3[1] = vy + a * cy + b * ccy;
  out3[2] = vz + a * cz + b * ccz;
  return out3;
}

export function bodyToWorldVec(vx, vy, vz, gx, gy, gz, yaw) {
  const hypYz = Math.sqrt(Math.max(gy * gy + gz * gz, 1e-8));
  const gNorm = Math.sqrt(Math.max(gx * gx + gy * gy + gz * gz, 1e-8));
  const sp = gx / gNorm;
  const cp = hypYz / gNorm;
  const sr = -gy / hypYz;
  const cr = -gz / hypYz;
  const vy1 = cr * vy - sr * vz;
  const vz1 = sr * vy + cr * vz;
  const vhx = cp * vx + sp * vz1;
  const vhy = vy1;
  const vhz = -sp * vx + cp * vz1;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [vhx * c - vhy * s, vhx * s + vhy * c, vhz];
}

export function quatWxyzFromGravAndYaw(gx, gy, gz, yaw) {
  const gn = Math.sqrt(Math.max(gx * gx + gy * gy + gz * gz, 1e-16));
  const ux = gx / gn, uy = gy / gn, uz = gz / gn;
  const cp = Math.sqrt(Math.max(uy * uy + uz * uz, 1e-10));
  const pitch = Math.atan2(ux, cp);
  const roll = Math.atan2(-uy, -uz);

  const cy = Math.cos(0.5 * yaw), sy = Math.sin(0.5 * yaw);
  const ct = Math.cos(0.5 * pitch), st = Math.sin(0.5 * pitch);
  const cr = Math.cos(0.5 * roll), sr = Math.sin(0.5 * roll);

  let w = cr * ct * cy + sr * st * sy;
  let x = sr * ct * cy - cr * st * sy;
  let y = cr * st * cy + sr * ct * sy;
  let z = cr * ct * sy - sr * st * cy;
  const qn = Math.sqrt(Math.max(w * w + x * x + y * y + z * z, 1e-16));
  return [w / qn, x / qn, y / qn, z / qn];
}

function quatMul(a, b, out) {
  const aw = a[0], ax = a[1], ay = a[2], az = a[3];
  const bw = b[0], bx = b[1], by = b[2], bz = b[3];
  out[0] = aw * bw - ax * bx - ay * by - az * bz;
  out[1] = aw * bx + ax * bw + ay * bz - az * by;
  out[2] = aw * by - ax * bz + ay * bw + az * bx;
  out[3] = aw * bz + ax * by - ay * bx + az * bw;
}

function quatRotVec(q, v, out) {
  const w = q[0], x = q[1], y = q[2], z = q[3];
  const vx = v[0], vy = v[1], vz = v[2];
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  out[0] = vx + w * tx + (y * tz - z * ty);
  out[1] = vy + w * ty + (z * tx - x * tz);
  out[2] = vz + w * tz + (x * ty - y * tx);
}

function axisAngleQuat(axis, angle, out) {
  const ha = 0.5 * angle;
  const s = Math.sin(ha);
  out[0] = Math.cos(ha);
  out[1] = axis[0] * s;
  out[2] = axis[1] * s;
  out[3] = axis[2] * s;
}

/**
 * Pure-JS 27-Body Closed-Chain 5-Bar Forward Kinematics (`< 1e-6 m` parity against MuJoCo `mj_forward`).
 */
export class FiveBarKinematicsJS {
  constructor(manifest) {
    this.tree = manifest.fk_tree;
    this.lut = manifest.fivebar_lut;
    this.initQpos = new Float64Array(manifest.init_qpos);
    this.nbody = this.tree.length;
    this.xpos = Array.from({ length: this.nbody }, () => new Float64Array(3));
    this.xquat = Array.from({ length: this.nbody }, () => new Float64Array([1, 0, 0, 0]));
    this.tmpV = new Float64Array(3);
    this.tmpQ = new Float64Array(4);
    this.tmpQ2 = new Float64Array(4);
  }

  /** Build exact 23-D closed-chain `qpos` and 22-D `qvel` from `(s[34], x, y, yaw, wheelQ2, gimbalYaw)`. */
  stateToQposQvel(s, x, y, yaw, wheelQ0 = 0.0, wheelQ1 = 0.0, gimbalYaw = 0.0, outQpos = null, outQvel = null) {
    const qpos = outQpos || new Float64Array(23);
    qpos.set(this.initQpos);
    qpos[0] = x;
    qpos[1] = y;
    qpos[2] = s[19];
    const rq = quatWxyzFromGravAndYaw(s[3], s[4], s[5], yaw);
    qpos[3] = rq[0]; qpos[4] = rq[1]; qpos[5] = rq[2]; qpos[6] = rq[3];

    const qfL = s[6], qbL = s[7], qfR = s[8], qbR = s[9];
    // act_qadr = [7 (l_thigh=front), 10 (l_drive=back), 9 (l_wheel), 14 (r_thigh=front), 17 (r_drive=back), 16 (r_wheel)]
    qpos[7] = qfL;
    qpos[10] = qbL;
    qpos[9] = wheelQ0;
    qpos[14] = qfR;
    qpos[17] = qbR;
    qpos[16] = wheelQ1;
    qpos[21] = gimbalYaw;
    qpos[22] = 0.0;

    // Interpolate 513-point closed-chain 5-bar LUT for left and right passive joints (+ finite-diff slope for qvel)!
    const [, , phi0L] = vmcLegLP(qbL, qfL);
    const [, , phi0R] = vmcLegLP(qbR, qfR);
    const slopeL = this._interpPassive(phi0L, this.lut.l_table, this.lut.l_qadr, qpos);
    const slopeR = this._interpPassive(phi0R, this.lut.r_table, this.lut.r_qadr, qpos);

    let qvel = outQvel;
    if (qvel) {
      qvel.fill(0);
      const vw = bodyToWorldVec(s[16], s[17], s[18], s[3], s[4], s[5], yaw);
      qvel[0] = vw[0]; qvel[1] = vw[1]; qvel[2] = vw[2];
      qvel[3] = s[0] / 0.25; qvel[4] = s[1] / 0.25; qvel[5] = s[2] / 0.25;
      // act_vadr = [6 (l_thigh=front), 9 (l_drive=back), 8 (l_wheel), 13 (r_thigh=front), 16 (r_drive=back), 15 (r_wheel)]
      const dqLf = s[10] / 0.05, dqLb = s[11] / 0.05, dqLw = s[12] / 0.05;
      const dqRf = s[13] / 0.05, dqRb = s[14] / 0.05, dqRw = s[15] / 0.05;
      qvel[6] = dqLf;
      qvel[9] = dqLb;
      qvel[8] = dqLw;
      qvel[13] = dqRf;
      qvel[16] = dqRb;
      qvel[15] = dqRw;
      // Closed-chain passive joint velocities: dq_passive = (dp / dphi0) * 0.5 * (dq_front - dq_back)
      const dPhi0L = 0.5 * (dqLf - dqLb);
      const dPhi0R = 0.5 * (dqRf - dqRb);
      const lv = this.lut.l_vadr, rv = this.lut.r_vadr;
      if (lv && rv) {
        for (let k = 0; k < 4; k++) {
          qvel[lv[k]] = slopeL[k] * dPhi0L;
          qvel[rv[k]] = slopeR[k] * dPhi0R;
        }
      }
    }
    return qpos;
  }

  _interpPassive(phi0, table, qadr4, qpos) {
    const { phi0_min: lo, phi0_max: hi, n } = this.lut;
    const invStep = (n - 1) / (hi - lo);
    const u = clamp((phi0 - lo) / (hi - lo), 0.0, 1.0) * (n - 1);
    const i0 = Math.min(n - 2, Math.max(0, Math.floor(u)));
    const f = u - i0;
    const r0 = table[i0], r1 = table[i0 + 1];
    const slope = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      qpos[qadr4[k]] = r0[k] + (r1[k] - r0[k]) * f;
      slope[k] = (r1[k] - r0[k]) * invStep;
    }
    return slope;
  }

  /** Compute 27-body world poses into `outPoses (Float32Array(27 * 7))` as `[x, y, z, qw, qx, qy, qz]`. */
  forwardQpos(qpos, outPoses = null) {
    const out = outPoses || new Float32Array(this.nbody * 7);
    for (let b = 0; b < this.nbody; b++) {
      const node = this.tree[b];
      const xp = this.xpos[b];
      const xq = this.xquat[b];
      if (b === 0) {
        xp[0] = 0; xp[1] = 0; xp[2] = 0;
        xq[0] = 1; xq[1] = 0; xq[2] = 0; xq[3] = 0;
      } else if (node.joints.length === 1 && node.joints[0].type === 0) {
        // Free joint (mjJNT_FREE == 0)
        const a = node.joints[0].qposadr;
        xp[0] = qpos[a]; xp[1] = qpos[a + 1]; xp[2] = qpos[a + 2];
        const qn = Math.hypot(qpos[a + 3], qpos[a + 4], qpos[a + 5], qpos[a + 6]) || 1.0;
        xq[0] = qpos[a + 3] / qn; xq[1] = qpos[a + 4] / qn; xq[2] = qpos[a + 5] / qn; xq[3] = qpos[a + 6] / qn;
      } else {
        const pPos = this.xpos[node.parent];
        const pQuat = this.xquat[node.parent];
        quatRotVec(pQuat, node.pos, this.tmpV);
        xp[0] = pPos[0] + this.tmpV[0];
        xp[1] = pPos[1] + this.tmpV[1];
        xp[2] = pPos[2] + this.tmpV[2];
        quatMul(pQuat, node.quat, xq);

        for (let j = 0; j < node.joints.length; j++) {
          const jnt = node.joints[j];
          if (jnt.type === 3) {
            // Hinge joint (mjJNT_HINGE == 3): rotate by (qpos - qpos0) around jnt.axis anchored at local jnt.pos
            const ang = qpos[jnt.qposadr] - this.initQpos[jnt.qposadr];
            if (Math.abs(ang) > 1e-12) {
              quatRotVec(xq, jnt.pos, this.tmpV);
              const ax = xp[0] + this.tmpV[0], ay = xp[1] + this.tmpV[1], az = xp[2] + this.tmpV[2];
              axisAngleQuat(jnt.axis, ang, this.tmpQ);
              quatMul(xq, this.tmpQ, this.tmpQ2);
              xq[0] = this.tmpQ2[0]; xq[1] = this.tmpQ2[1]; xq[2] = this.tmpQ2[2]; xq[3] = this.tmpQ2[3];
              quatRotVec(xq, jnt.pos, this.tmpV);
              xp[0] = ax - this.tmpV[0];
              xp[1] = ay - this.tmpV[1];
              xp[2] = az - this.tmpV[2];
            }
          }
        }
      }
      const o = b * 7;
      out[o] = xp[0]; out[o + 1] = xp[1]; out[o + 2] = xp[2];
      out[o + 3] = xq[0]; out[o + 4] = xq[1]; out[o + 5] = xq[2]; out[o + 6] = xq[3];
    }
    return out;
  }
}

/**
 * Pure-JS IEEE-FP32 `UnifiedAio6WMv2` Engine (`wm_v2_best.pt`).
 */
export class JadeWorldModelV2 {
  constructor(weightsBuf, manifest) {
    this.manifest = manifest;
    this.t = {};
    for (const item of manifest.tensors) {
      if (item.dtype === 'f16') {
        this.t[item.name] = decodeFloat16Buffer(weightsBuf, item.byte_offset, item.length);
      } else {
        this.t[item.name] = new Float32Array(weightsBuf, item.byte_offset, item.length);
      }
    }

    this.isV21 = Boolean(
      (manifest.kind && String(manifest.kind).includes('v2_1')) ||
      (manifest.cfg && String(manifest.cfg.kind || '').includes('v2_1'))
    );
    this.E = manifest.cfg.ensemble || 5;
    this.fk = new FiveBarKinematicsJS(manifest);

    if (this.isV21) {
      this.scIntMean = this.t['sc_int_norm.mean'];
      this.scIntStd = Float32Array.from(this.t['sc_int_norm.var'], (v) => Math.sqrt(v + 1e-4));
      this.pIntMean = this.t['p_int_norm.mean'];
      this.pIntStd = Float32Array.from(this.t['p_int_norm.var'], (v) => Math.sqrt(v + 1e-4));
      this.extLocMean = this.t['ext_local_norm.mean'];
      this.extLocStd = Float32Array.from(this.t['ext_local_norm.var'], (v) => Math.sqrt(v + 1e-4));
      this.dIntMean = this.t['d_int_norm.mean'];
      this.dIntStd = Float32Array.from(this.t['d_int_norm.var'], (v) => Math.sqrt(v + 1e-4));
      this.dExtMean = this.t['d_ext_norm.mean'];
      this.dExtStd = Float32Array.from(this.t['d_ext_norm.var'], (v) => Math.sqrt(v + 1e-4));

      this.intW = manifest.cfg.int_width || 256;
      this.intB = manifest.cfg.int_blocks || 2;
      this.extW = manifest.cfg.ext_width || 576;
      this.extB = manifest.cfg.ext_blocks || 3;
      this.c0Signorini = manifest.cfg.signorini_c0_m ?? 0.045;
      this.tauSignorini = manifest.cfg.signorini_tau_m ?? 0.010;
      this.baseMassFrac = manifest.cfg.base_mass_frac_xml ?? (12.9369 / 19.550145);
      this.comBiasB = manifest.cfg.com_bias_b || [0.006004, 0.000580, 0.000498];
      this.comW12x3 = manifest.cfg.com_w_12x3;
      this.chassisHullPtsB = manifest.cfg.chassis_hull_pts_b;
      this.pMechIntIdx = manifest.cfg.p_mech_int_idx;

      this.xInt = new Float32Array(98);
      this.xExt = new Float32Array(127);
      this.qddH0 = new Float32Array(160);
      this.qddH1 = new Float32Array(160);
      this.qddInt24 = new Float32Array(24);
      this.qddExt24 = new Float32Array(24);
      this.qdd24 = new Float32Array(24);
      const maxW = Math.max(this.intW, this.extW);
      this.memH = new Float32Array(maxW);
      this.memTmp = new Float32Array(maxW);
      this.memLin = new Float32Array(maxW);
      this.intOut13 = new Float32Array(13);
      this.extOut25 = new Float32Array(25);
      this.intAcc = new Float32Array(13);
      this.intSqAcc = new Float32Array(13);
      this.extAcc = new Float32Array(24);
      this.extSqAcc = new Float32Array(24);
      this.dInt = new Float32Array(13);
      this.dExt = new Float32Array(24);
      this.geoFeat = new Float32Array(14);
      this.tmpCb0 = new Float32Array(3);
      this.tmpDcb0 = new Float32Array(3);
      this.tmpCb1 = new Float32Array(3);
      this.tmpDcb1 = new Float32Array(3);
      this.tmpGb = new Float32Array(3);
      this.tmpGbMid = new Float32Array(3);
    } else {
      this.scMean = this.t['sc_norm.mean'];
      this.scStd = Float32Array.from(this.t['sc_norm.var'], (v) => Math.sqrt(v + 1e-4));
      this.condMean = this.t['cond_norm.mean'];
      this.condStd = Float32Array.from(this.t['cond_norm.var'], (v) => Math.sqrt(v + 1e-4));
      this.dMean = this.t['d_norm.mean'];
      this.dStd = Float32Array.from(this.t['d_norm.var'], (v) => Math.sqrt(v + 1e-4));

      this.W = manifest.cfg.width || 640;
      this.B = manifest.cfg.blocks || 3;

      this.mlpIn = new Float32Array(120);
      this.qddH0 = new Float32Array(160);
      this.qddH1 = new Float32Array(160);
      this.qdd24 = new Float32Array(24);
      this.memH = new Float32Array(this.W);
      this.memTmp = new Float32Array(this.W);
      this.memLin = new Float32Array(this.W);
      this.memOut = new Float32Array(29);
      this.dnAcc = new Float32Array(28);
      this.dnSqAcc = new Float32Array(28);
      this.dPhys = new Float32Array(28);
      this.geoFeat = new Float32Array(14);
    }
  }

  cloneQueue(q) {
    return new Float32Array(q);
  }

  /** Build seam-free `o26` observation directly from `(s[34], qFlat[278], pTotal[107])`. */
  stateQueueToO26(s, qFlat, pTotal, outO26 = null) {
    const o26 = outO26 || new Float32Array(26);
    o26[0] = s[0]; o26[1] = s[1]; o26[2] = s[2];
    o26[3] = s[3]; o26[4] = s[4]; o26[5] = s[5];
    for (let i = 0; i < 4; i++) {
      const off = pTotal[18 + HIP_IDX[i]];
      const qObs = s[6 + i] - off;
      o26[6 + i] = Math.sin(qObs);
      o26[10 + i] = Math.cos(qObs);
    }
    for (let i = 0; i < 6; i++) {
      o26[14 + i] = qFlat[30 + i] * 0.05;   // encoder_vel * 0.05
      o26[20 + i] = qFlat[205 + i];         // prev_delta
    }
    return o26;
  }

  /** Clamp 6-axis policy action delta (`±2.95 rad` hips, `±100` wheels). */
  prepareActuatorDelta(aDelta, smooth = false, outDelta6 = null) {
    const delta6 = outDelta6 || new Float32Array(6);
    for (let i = 0; i < 6; i++) {
      const lim = (i === 2 || i === 5) ? 100.0 : DELTA_LIMIT_RAD;
      delta6[i] = smooth ? clampSymSmooth(aDelta[i], lim, 40.0) : clamp(aDelta[i], -lim, lim);
    }
    return delta6;
  }

  /**
   * Execute ONE 0.5 ms (2000 Hz) substep `m ∈ {0..19}` of `DiffActuatorBusLayer` in-place on `qOut[278]`.
   * Shared identically by `JadeWorldModelV2` and the live MuJoCo WASM ground-truth simulator:
   *   - 5-slot CAN encoder feedback ring (`enc_delay_steps`)
   *   - STM32 `RLControl.cpp` post-inference latch (`infer_substeps`, 200 Hz dual PD at `kPd1, kPd2`)
   *   - Rate-limited `FlatLegBiasState` (`flat_leg_bias_gain`)
   *   - 42-slot 4-channel `HipExecutionDelay` torque ring (`hip_delay_steps`)
   *   - 2-pass DM-J8009P BEMF envelope + copper loss + quadratic ESR bus sag `V_eff` + `p_cap_w` + supercap ODE `E_cap`
   */
  stepActuatorSubstep(qOut, qTrueM, dqTrueM, delta6, pTotal, targetHeightM, m, smooth = false, outTau6 = null) {
    const held = qOut.subarray(0, 6);
    const reqTau = qOut.subarray(6, 12);
    const fifo = qOut.subarray(12, 24);        // [2, 6]
    const prevQ = qOut.subarray(24, 30);
    const encVel = qOut.subarray(30, 36);
    const ring = qOut.subarray(36, 204);       // [42, 4]
    const eqRing = qOut.subarray(218, 248);    // [5, 6]
    const edqRing = qOut.subarray(248, 278);   // [5, 6]

    const rawDelayIdx = clamp(Math.round(pTotal[30]), 0, 1);
    const inferK = clamp(Math.round(pTotal[31]), 0, 6);
    const effDelayIdx = inferK > 0 ? 0 : rawDelayIdx;
    const biasGain = pTotal[36];
    const encDSteps = clamp(Math.round(pTotal[37]), 0, ENC_RING_CAP - 1);
    const kPd1 = inferK;
    const kPd2 = clamp(kPd1 + 10, 10, 16);

    const v0 = clamp(pTotal[38], 16.5, 28.0);
    const rBus = clamp(pTotal[39], 0.002, 0.20);
    const rPh = clamp(pTotal[40], 0.02, 0.35);
    const cBus = clamp(pTotal[41], 0.05, 12.0);
    const pCharge = clamp(pTotal[42], 0.0, 1000.0);
    const wKnee24 = clamp(pTotal[43], 2.0, 15.0);
    const wNoload24 = clamp(pTotal[44], 8.0, 26.0);
    const capEn = clamp(pTotal[45], 0.0, 1.0);
    const pCapW = pTotal[50];
    const eMin = 0.5 * cBus * 16.5 * 16.5;
    const eMax = 0.5 * cBus * 26.2 * 26.2;

    // 1. Shift CAN encoder rings (5 slots x 6 axes)
    eqRing.copyWithin(6, 0, 24);
    eqRing.set(qTrueM, 0);
    edqRing.copyWithin(6, 0, 24);
    edqRing.set(dqTrueM, 0);

    // 2. STM32 post-inference re-sample latch (`m === kPd1`)
    const eOff = encDSteps * 6;
    if (m === kPd1) {
      held[0] = (eqRing[eOff + 0] - pTotal[18 + 0]) + delta6[0];
      held[1] = (eqRing[eOff + 1] - pTotal[18 + 1]) + delta6[1];
      held[2] = delta6[2];
      held[3] = (eqRing[eOff + 3] - pTotal[18 + 3]) + delta6[3];
      held[4] = (eqRing[eOff + 4] - pTotal[18 + 4]) + delta6[4];
      held[5] = delta6[5];
    }

    // 3. 200 Hz dual PD + FlatLegBiasState (`m === kPd1 || m === kPd2`)
    let biasAng = qOut[217];
    if (m === kPd1 || m === kPd2) {
      const refLen = clamp(targetHeightM - 0.06, 0.15, 0.345);
      const frac = clamp((refLen - 0.24) / (0.345 - 0.24), 0.0, 1.0);
      const lqrOff = -0.12 + frac * 0.02;
      const desired = -biasGain * lqrOff;
      const maxStep = 0.25 * ACTION_DT;
      if (biasGain > 0.0) {
        biasAng = biasAng + clamp(desired - biasAng, -maxStep, maxStep);
        qOut[217] = biasAng;
      }
      const bVal = biasGain > 0.0 ? biasAng : 0.0;

      fifo.copyWithin(6, 0, 6);
      fifo[0] = held[0] + bVal;
      fifo[1] = held[1] + bVal;
      fifo[2] = held[2];
      fifo[3] = held[3] + bVal;
      fifo[4] = held[4] + bVal;
      fifo[5] = held[5];

      const fOff = effDelayIdx * 6;
      for (let a = 0; a < 6; a++) {
        prevQ[a] = eqRing[eOff + a];
        encVel[a] = edqRing[eOff + a];
        const kp = pTotal[a];
        const kd = pTotal[6 + a];
        const mScale = pTotal[12 + a];
        const offA = pTotal[18 + a];
        const limA = pTotal[24 + a];
        let rawTau;
        if (a === 2 || a === 5) {
          rawTau = kd * (10.0 * fifo[fOff + a] - encVel[a]);
        } else {
          const err = wrapAngle((fifo[fOff + a] + offA) - prevQ[a]);
          rawTau = kp * err - kd * encVel[a];
        }
        const cl = limA <= 1e-6 ? 0.0 : (smooth ? clampSymSmooth(rawTau, limA, 40.0) : clamp(rawTau, -limA, limA));
        reqTau[a] = cl * mScale;
      }
    }

    // 4. Shift 42-slot 4-channel hip_torque_ring & read per-hip delayed torque
    ring.copyWithin(4, 0, 41 * 4);
    ring[0] = reqTau[0];
    ring[1] = reqTau[1];
    ring[2] = reqTau[3];
    ring[3] = reqTau[4];

    const tauReqHip = this._subTauReqHip || (this._subTauReqHip = new Float32Array(4));
    const tau1Hip = this._subTau1Hip || (this._subTau1Hip = new Float32Array(4));
    const tauAppHip = this._subTauAppHip || (this._subTauAppHip = new Float32Array(4));

    for (let h = 0; h < 4; h++) {
      const dStep = clamp(Math.round(pTotal[32 + h]), 0, HIP_RING_CAP - 1);
      const delayed = ring[dStep * 4 + h];
      const fbc = clamp(pTotal[46 + h], 0.0, 40.0);
      tauReqHip[h] = fbc <= 1e-6 ? 0.0 : (smooth ? clampSymSmooth(delayed, fbc, 40.0) : clamp(delayed, -fbc, fbc));
    }

    // 5. 2-pass DM-J8009P BEMF + copper loss + quadratic ESR bus sag V_eff + supercap ODE E_cap
    let eCap = qOut[204];
    const vCap0 = Math.sqrt(Math.max((2.0 * eCap) / cBus, 16.5 * 16.5));
    const vSrc = capEn * vCap0 + (1.0 - capEn) * v0;

    this._bemfClip4(tauReqHip, dqTrueM, vSrc, wKnee24, wNoload24, smooth, tau1Hip);
    let pMech1 = 0.0;
    for (let h = 0; h < 4; h++) {
      const pr = tau1Hip[h] * dqTrueM[HIP_IDX[h]];
      pMech1 += smooth ? softplus(pr, 25.0) : Math.max(0.0, pr);
    }
    const pElec1 = pMech1 + this._copperLoss4(tau1Hip, rPh, smooth);

    const rawDisc = vSrc * vSrc - 4.0 * rBus * pElec1;
    let vEff;
    if (smooth) {
      const disc = softplus(rawDisc, 25.0) + 1e-6;
      const vEffRaw = 0.5 * (vSrc + Math.sqrt(disc));
      vEff = Math.min(clampRangeSmooth(vEffRaw, 16.5, 26.2, 40.0), vSrc);
    } else {
      const vEffRaw = 0.5 * (vSrc + Math.sqrt(Math.max(0.0, rawDisc)));
      vEff = Math.min(clamp(vEffRaw, 16.5, 26.2), vSrc);
    }

    this._bemfClip4(tauReqHip, dqTrueM, vEff, wKnee24, wNoload24, smooth, tauAppHip);

    if (pCapW > 0.0) {
      let pPos = 0.0;
      for (let h = 0; h < 4; h++) {
        const pr = tauAppHip[h] * dqTrueM[HIP_IDX[h]];
        pPos += smooth ? softplus(pr, 25.0) : Math.max(0.0, pr);
      }
      let pScale;
      if (smooth) {
        const ratio = Math.max(1.0, pCapW) / (pPos + 1e-4);
        pScale = 1.0 - softplus(40.0 * (1.0 - ratio), 1.0) / 40.0;
      } else {
        pScale = clamp(Math.max(1.0, pCapW) / Math.max(1e-6, pPos), 0.0, 1.0);
      }
      for (let h = 0; h < 4; h++) tauAppHip[h] *= pScale;
    }

    let pM = 0.0, pR = 0.0;
    for (let h = 0; h < 4; h++) {
      const pr = tauAppHip[h] * dqTrueM[HIP_IDX[h]];
      if (smooth) {
        pM += softplus(pr, 25.0);
        pR += softplus(-pr, 25.0);
      } else {
        if (pr > 0) pM += pr;
        else pR -= pr;
      }
    }
    const pCu = this._copperLoss4(tauAppHip, rPh, smooth);
    const pE = pM + pCu;
    const chargeGate = smooth ? sigmoid(2000.0 * ((v0 - 1e-3) - vCap0)) : (vCap0 < v0 - 1e-3 ? 1.0 : 0.0);
    const de = capEn * (pCharge * chargeGate - pE + 0.35 * pR) * PHYSICS_DT;
    eCap = smooth ? clampRangeSmooth(eCap + de, eMin, eMax, 40.0) : clamp(eCap + de, eMin, eMax);
    qOut[204] = eCap;
    const vCapNext = Math.sqrt(Math.max((2.0 * eCap) / cBus, 16.5 * 16.5));

    const tau6 = outTau6 || new Float32Array(6);
    tau6[0] = tauAppHip[0];
    tau6[1] = tauAppHip[1];
    tau6[2] = reqTau[2];
    tau6[3] = tauAppHip[2];
    tau6[4] = tauAppHip[3];
    tau6[5] = reqTau[5];
    return { tau6, vEff, vCapNext, eCap, pElec: pE };
  }

  /** Wrap hip queue channels to `(-π, π]` and shift wheel channels by `-(dWh0, dWh1)` at step end. */
  shiftActuatorQueueGauge(qNext, dWh0, dWh1) {
    qNext[0] = wrapAngle(qNext[0]);
    qNext[1] = wrapAngle(qNext[1]);
    qNext[3] = wrapAngle(qNext[3]);
    qNext[4] = wrapAngle(qNext[4]);
    for (let sl = 0; sl < 2; sl++) {
      const fo = 12 + sl * 6;
      qNext[fo + 0] = wrapAngle(qNext[fo + 0]);
      qNext[fo + 1] = wrapAngle(qNext[fo + 1]);
      qNext[fo + 3] = wrapAngle(qNext[fo + 3]);
      qNext[fo + 4] = wrapAngle(qNext[fo + 4]);
    }
    qNext[24 + 0] = wrapAngle(qNext[24 + 0]);
    qNext[24 + 1] = wrapAngle(qNext[24 + 1]);
    qNext[24 + 2] -= dWh0;
    qNext[24 + 3] = wrapAngle(qNext[24 + 3]);
    qNext[24 + 4] = wrapAngle(qNext[24 + 4]);
    qNext[24 + 5] -= dWh1;
    for (let sl = 0; sl < ENC_RING_CAP; sl++) {
      const eo = 218 + sl * 6;
      qNext[eo + 0] = wrapAngle(qNext[eo + 0]);
      qNext[eo + 1] = wrapAngle(qNext[eo + 1]);
      qNext[eo + 2] -= dWh0;
      qNext[eo + 3] = wrapAngle(qNext[eo + 3]);
      qNext[eo + 4] = wrapAngle(qNext[eo + 4]);
      qNext[eo + 5] -= dWh1;
    }
    return qNext;
  }

  /** Exact 20 x 0.5 ms `DiffActuatorBusLayer` step on flat `qFlat[278]`. */
  _runActuatorBus(q6_0, dq6_0, aDelta, qFlat, pTotal, targetHeightM, qdd24Est, smooth) {
    const qOut = new Float32Array(qFlat);
    const delta6 = this.prepareActuatorDelta(aDelta, smooth);

    const v0 = clamp(pTotal[38], 16.5, 28.0);
    const cBus = clamp(pTotal[41], 0.05, 12.0);
    const capEn = clamp(pTotal[45], 0.0, 1.0);

    // Quarter-step knots if qdd24Est is provided
    let qKnots = null, dqKnots = null;
    const tQ = 0.0025;
    if (qdd24Est) {
      qKnots = [new Float32Array(6), new Float32Array(6), new Float32Array(6), new Float32Array(6)];
      dqKnots = [new Float32Array(6), new Float32Array(6), new Float32Array(6), new Float32Array(6)];
      qKnots[0].set(q6_0);
      dqKnots[0].set(dq6_0);
      for (let s = 0; s < 3; s++) {
        for (let a = 0; a < 6; a++) {
          const acc = qdd24Est[s * 6 + a];
          qKnots[s + 1][a] = qKnots[s][a] + dqKnots[s][a] * tQ + 0.5 * tQ * tQ * acc;
          dqKnots[s + 1][a] = dqKnots[s][a] + tQ * acc;
        }
      }
    }

    const tauH1Acc = new Float32Array(6);
    const tauH2Acc = new Float32Array(6);
    const tauLast = new Float32Array(6);
    const tauSub = new Float32Array(6);
    const qTrueM = new Float32Array(6);
    const dqTrueM = new Float32Array(6);

    const vCap0 = Math.sqrt(Math.max((2.0 * qOut[204]) / cBus, 16.5 * 16.5));
    let vEffMin = capEn * vCap0 + (1.0 - capEn) * v0;
    let vCapNext = vCap0;
    let pElecMax = 0.0;

    for (let m = 0; m < DECIMATION; m++) {
      if (!qdd24Est) {
        const tm = m * PHYSICS_DT;
        for (let a = 0; a < 6; a++) {
          qTrueM[a] = q6_0[a] + dq6_0[a] * tm;
          dqTrueM[a] = dq6_0[a];
        }
      } else {
        const seg = (m / 5) | 0;
        const tauM = (m - 5 * seg) * PHYSICS_DT;
        for (let a = 0; a < 6; a++) {
          const acc = qdd24Est[seg * 6 + a];
          qTrueM[a] = qKnots[seg][a] + dqKnots[seg][a] * tauM + 0.5 * tauM * tauM * acc;
          dqTrueM[a] = dqKnots[seg][a] + tauM * acc;
        }
      }

      const sub = this.stepActuatorSubstep(qOut, qTrueM, dqTrueM, delta6, pTotal, targetHeightM, m, smooth, tauSub);
      const acc = m < 10 ? tauH1Acc : tauH2Acc;
      for (let a = 0; a < 6; a++) acc[a] += tauSub[a];
      if (m === DECIMATION - 1) tauLast.set(tauSub);
      if (sub.vEff < vEffMin) vEffMin = sub.vEff;
      if (sub.pElec > pElecMax) pElecMax = sub.pElec;
      vCapNext = sub.vCapNext;
    }

    for (let a = 0; a < 6; a++) {
      tauH1Acc[a] *= 0.1;
      tauH2Acc[a] *= 0.1;
    }
    qOut.set(qFlat.subarray(205, 211), 211); // prev2_delta = old prev_delta
    qOut.set(delta6, 205);                   // prev_delta = delta6

    return {
      qNext: qOut,
      tauH1: tauH1Acc,
      tauH2: tauH2Acc,
      tauLast,
      vEffMin,
      vCapNext,
      eCapNext: qOut[204],
      pElecMax
    };
  }

  _copperLoss4(tau4, rPh, smooth) {
    let sum = 0.0;
    for (let h = 0; h < 4; h++) {
      const at = smooth ? Math.sqrt(tau4[h] * tau4[h] + 1e-6) : Math.abs(tau4[h]);
      const iq = 0.75 * at + 0.0125 * at * at;
      sum += 1.5 * rPh * iq * iq;
    }
    return sum;
  }

  _bemfClip4(tauReq4, dq6, vBus, wKnee24, wNoload24, smooth, out4) {
    const sc = vBus / V_BUS_SCALE;
    const wk = wKnee24 * sc;
    const wnl = wNoload24 * sc;
    const span = Math.max(1.0, wnl - wk);
    for (let h = 0; h < 4; h++) {
      const tr = tauReq4[h];
      const dq = dq6[HIP_IDX[h]];
      if (!smooth) {
        const frac = clamp(Math.max(0.0, Math.abs(dq) - wk) / span, 0.0, 1.0);
        const tEnv = 40.0 * (1.0 - frac);
        out4[h] = (tr * dq > 0.0) ? clamp(tr, -tEnv, tEnv) : tr;
      } else {
        const dqAbs = Math.sqrt(dq * dq + 1e-6);
        const over = softplus(dqAbs - wk, 40.0) / span;
        const frac = 1.0 - softplus(1.0 - over, 40.0);
        const tEnv = 40.0 * (1.0 - frac);
        const tauEnv = clampSymSmooth(tr, tEnv, 40.0);
        const gate = sigmoid((tr * dq) / 2.0);
        out4[h] = gate * tauEnv + (1.0 - gate) * tr;
      }
    }
  }

  _buildMlpInputs(s, hRel, geoFeat, pTotal, actOut) {
    const x = this.mlpIn;
    // 1. 38-D scalar inputs -> sc_norm
    for (let i = 0; i < 24; i++) {
      const idx = MLP_SCALAR_IDX[i];
      const raw = idx === 19 ? hRel : s[idx];
      x[i] = (raw - this.scMean[i]) / this.scStd[i];
    }
    const [legL, phiL] = vmcLegLP(s[7], s[6]);
    const [legR, phiR] = vmcLegLP(s[9], s[8]);
    x[24] = (legL - this.scMean[24]) / this.scStd[24];
    x[25] = (legR - this.scMean[25]) / this.scStd[25];
    for (let a = 0; a < 6; a++) {
      const th1 = actOut.tauH1[a] / NOM_LIMITS[a];
      const th2 = actOut.tauH2[a] / NOM_LIMITS[a];
      x[26 + a] = (th1 - this.scMean[26 + a]) / this.scStd[26 + a];
      x[32 + a] = (th2 - this.scMean[32 + a]) / this.scStd[32 + a];
    }

    // 2. 12-D periodic trig: sin([hip_q(4), leg_phi(2)]), cos([hip_q(4), leg_phi(2)])
    const ang6 = [s[6], s[7], s[8], s[9], phiL, phiR];
    for (let i = 0; i < 6; i++) {
      x[38 + i] = Math.sin(ang6[i]);
      x[44 + i] = Math.cos(ang6[i]);
    }

    // 3. 70-D cond_norm([p_mech(56), geo_feat(14)])
    const pMechOff = 38 + 13;
    for (let i = 0; i < 56; i++) {
      x[50 + i] = (pTotal[pMechOff + i] - this.condMean[i]) / this.condStd[i];
    }
    for (let i = 0; i < 14; i++) {
      x[106 + i] = (geoFeat[i] - this.condMean[56 + i]) / this.condStd[56 + i];
    }
    return x;
  }

  _runQddHead(mlpIn) {
    matVecLinear(mlpIn, this.t['qdd_head.0.weight'], this.t['qdd_head.0.bias'], 120, 160, this.qddH0);
    layerNormSilu(this.qddH0, this.t['qdd_head.1.weight'], this.t['qdd_head.1.bias'], 160, this.qddH1);
    matVecLinear(this.qddH1, this.t['qdd_head.3.weight'], this.t['qdd_head.3.bias'], 160, 24, this.qdd24);
    for (let i = 0; i < 24; i++) {
      this.qdd24[i] = clamp(this.qdd24[i], -12000.0, 12000.0);
    }
    return this.qdd24;
  }

  _runEnsemble(mlpIn, numMembers = this.E) {
    const M = Math.min(this.E, Math.max(1, numMembers));
    const W = this.W;
    this.dnAcc.fill(0.0);
    this.dnSqAcc.fill(0.0);

    for (let mi = 0; mi < M; mi++) {
      const pfx = `members.${mi}`;
      matVecLinear(mlpIn, this.t[`${pfx}.inp.weight`], this.t[`${pfx}.inp.bias`], 120, W, this.memH);
      for (let bi = 0; bi < this.B; bi++) {
        const bp = `${pfx}.blocks.${bi}`;
        layerNormSilu(this.memH, this.t[`${bp}.ln.weight`], this.t[`${bp}.ln.bias`], W, this.memTmp);
        matVecLinear(this.memTmp, this.t[`${bp}.fc.weight`], this.t[`${bp}.fc.bias`], W, W, this.memLin);
        for (let k = 0; k < W; k++) this.memH[k] += this.memLin[k];
      }
      layerNormSilu(this.memH, this.t[`${pfx}.ln.weight`], this.t[`${pfx}.ln.bias`], W, this.memTmp);
      matVecLinear(this.memTmp, this.t[`${pfx}.out.weight`], this.t[`${pfx}.out.bias`], W, 29, this.memOut);

      for (let d = 0; d < 28; d++) {
        const v = this.memOut[d];
        this.dnAcc[d] += v;
        this.dnSqAcc[d] += v * v;
      }
    }

    let stdSum = 0.0;
    const invM = 1.0 / M;
    for (let d = 0; d < 28; d++) {
      const mean = this.dnAcc[d] * invM;
      const variance = Math.max(0.0, this.dnSqAcc[d] * invM - mean * mean);
      stdSum += Math.sqrt(variance);
      this.dPhys[d] = mean * this.dStd[d] + this.dMean[d];
    }
    return stdSum / 28.0;
  }

  _assembleNextState(s, dPhys, actOut, xNext, yNext, yawNext, terrainFn) {
    const sn = new Float32Array(34);
    for (let i = 0; i < 20; i++) sn[i] = s[i] + dPhys[i];
    const gn = Math.sqrt(Math.max(sn[3] * sn[3] + sn[4] * sn[4] + sn[5] * sn[5], 1e-10));
    sn[3] /= gn; sn[4] /= gn; sn[5] /= gn;
    for (let i = 6; i < 10; i++) sn[i] = wrapAngle(sn[i]);
    for (let i = 0; i < 6; i++) sn[20 + i] = actOut.tauLast[i] * 0.05;

    sn[26] = softClamp(s[26] + dPhys[20], -0.5, 30.0, 4.0);
    sn[27] = softClamp(s[27] + dPhys[21], -0.5, 30.0, 4.0);
    sn[28] = softClamp(s[28] + dPhys[22], 0.0, 1.0, 8.0);
    sn[29] = softClamp(s[29] + dPhys[23], 0.0, 10.0, 4.0);

    // Exact 3D wheel & knee clearances above terrainFn(x, y) (default flat z = 0)
    const [legL, phiL] = vmcLegLP(sn[7], sn[6]);
    const [legR, phiR] = vmcLegLP(sn[9], sn[8]);
    const legs = [legL, legR];
    const phis = [phiL, phiR];
    const qfs = [sn[6], sn[8]];
    const qbs = [sn[7], sn[9]];
    const yws = [WHEEL_HALF_TRACK_M, -WHEEL_HALF_TRACK_M];
    const yks = [HIP_HALF_Y_M, -HIP_HALF_Y_M];

    for (let side = 0; side < 2; side++) {
      const ww = bodyToWorldVec(
        -legs[side] * Math.cos(phis[side]),
        yws[side],
        legs[side] * Math.sin(phis[side]),
        sn[3], sn[4], sn[5], yawNext
      );
      const zTerrW = terrainFn ? terrainFn(xNext + ww[0], yNext + ww[1]) : 0.0;
      sn[30 + side] = clamp((sn[19] + ww[2]) - WHEEL_RADIUS_M - zTerrW, -0.05, 1.0);

      const kfw = bodyToWorldVec(
        -L1_M * Math.cos(qfs[side]),
        yks[side],
        L1_M * Math.sin(qfs[side]),
        sn[3], sn[4], sn[5], yawNext
      );
      const kbw = bodyToWorldVec(
        -L1_M * Math.cos(qbs[side]),
        yks[side],
        L1_M * Math.sin(qbs[side]),
        sn[3], sn[4], sn[5], yawNext
      );
      const zTerrKf = terrainFn ? terrainFn(xNext + kfw[0], yNext + kfw[1]) : 0.0;
      const zTerrKb = terrainFn ? terrainFn(xNext + kbw[0], yNext + kbw[1]) : 0.0;
      const clrF = (sn[19] + kfw[2]) - KNEE_RADIUS_M - zTerrKf;
      const clrB = (sn[19] + kbw[2]) - KNEE_RADIUS_M - zTerrKb;
      sn[32 + side] = clamp(Math.min(clrF, clrB), -0.05, 1.0);
    }
    return sn;
  }

  // ==================== JADE-WM v2.1 Dual-Branch Contact-Gated Ballistic Grey-Box ====================
  _wholeRobotComBodyV21(qLf, qLb, qRf, qRb, dqLf, dqLb, dqRf, dqRb, pTotal, outCb, outDotCb) {
    const [lL, phL, ldL, pdL] = vmcLegLPWithVel(qLb, qLf, dqLb, dqLf);
    const [lR, phR, ldR, pdR] = vmcLegLPWithVel(qRb, qRf, dqRb, dqRf);
    const cL = Math.cos(phL), sL = Math.sin(phL);
    const cR = Math.cos(phR), sR = Math.sin(phR);
    const cqfL = Math.cos(qLf), sqfL = Math.sin(qLf), cqbL = Math.cos(qLb), sqbL = Math.sin(qLb);
    const cqfR = Math.cos(qRf), sqfR = Math.sin(qRf), cqbR = Math.cos(qRb), sqbR = Math.sin(qRb);

    const f12 = [
      -lL * cL, lL * sL, -L1_M * cqfL, L1_M * sqfL, -L1_M * cqbL, L1_M * sqbL,
      -lR * cR, lR * sR, -L1_M * cqfR, L1_M * sqfR, -L1_M * cqbR, L1_M * sqbR
    ];
    const df12 = [
      -ldL * cL + lL * sL * pdL, ldL * sL + lL * cL * pdL,
      L1_M * sqfL * dqLf, L1_M * cqfL * dqLf, L1_M * sqbL * dqLb, L1_M * cqbL * dqLb,
      -ldR * cR + lR * sR * pdR, ldR * sR + lR * cR * pdR,
      L1_M * sqfR * dqRf, L1_M * cqfR * dqRf, L1_M * sqbR * dqRb, L1_M * cqbR * dqRb
    ];

    const pMechOff = 51;
    for (let j = 0; j < 3; j++) {
      let cSum = this.comBiasB[j] + this.baseMassFrac * pTotal[pMechOff + 29 + j];
      let dcSum = 0.0;
      for (let i = 0; i < 12; i++) {
        const w = this.comW12x3[i][j];
        cSum += f12[i] * w;
        dcSum += df12[i] * w;
      }
      outCb[j] = cSum;
      outDotCb[j] = dcSum;
    }
  }

  _computeSignoriniGateV21(s, hRel) {
    const gn = Math.sqrt(Math.max(s[3] * s[3] + s[4] * s[4] + s[5] * s[5], 1e-12));
    const gx = s[3] / gn, gy = s[4] / gn, gz = s[5] / gn;
    let minHullDz = 1e9;
    for (let k = 0; k < this.chassisHullPtsB.length; k++) {
      const pt = this.chassisHullPtsB[k];
      const dz = -(gx * pt[0] + gy * pt[1] + gz * pt[2]);
      if (dz < minHullDz) minHullDz = dz;
    }
    const chassisClr = hRel + minHullDz;
    const minWk = Math.min(s[30], s[31], s[32], s[33]);
    const cMin0 = Math.min(minWk, chassisClr);
    const vzW0 = -(gx * s[16] + gy * s[17] + gz * s[18]);
    const cEff = cMin0 + Math.min(0.0, vzW0 * POLICY_DT);
    const gC = sigmoid((this.c0Signorini - cEff) / this.tauSignorini);
    return [gC, chassisClr];
  }

  _buildDualInputsV21(s, hRel, geoFeat, pTotal, actOut) {
    const dqLf = s[10] / 0.05, dqLb = s[11] / 0.05, dqRf = s[13] / 0.05, dqRb = s[14] / 0.05;
    const [legL, phiL, ldL] = vmcLegLPWithVel(s[7], s[6], dqLb, dqLf);
    const [legR, phiR, ldR] = vmcLegLPWithVel(s[9], s[8], dqRb, dqRf);
    const pMechOff = 51;
    const lmaxL = 0.355 + 0.10 * pTotal[pMechOff + 54];
    const lmaxR = 0.355 + 0.10 * pTotal[pMechOff + 55];

    const tmL = softClamp(lmaxL - legL, -0.04, 0.25, 25.0);
    const tmR = softClamp(lmaxR - legR, -0.04, 0.25, 25.0);
    const toL = softplus(legL + ldL * POLICY_DT - lmaxL, 80.0) * 20.0;
    const toR = softplus(legR + ldR * POLICY_DT - lmaxR, 80.0) * 20.0;

    const raw32 = [
      s[0], s[1], s[2], s[3], s[4], s[5],
      s[10], s[11], s[12], s[13], s[14], s[15],
      legL, legR, ldL, ldR, tmL, tmR, toL, toR,
      actOut.tauH1[0] / NOM_LIMITS[0], actOut.tauH1[1] / NOM_LIMITS[1], actOut.tauH1[2] / NOM_LIMITS[2],
      actOut.tauH1[3] / NOM_LIMITS[3], actOut.tauH1[4] / NOM_LIMITS[4], actOut.tauH1[5] / NOM_LIMITS[5],
      actOut.tauH2[0] / NOM_LIMITS[0], actOut.tauH2[1] / NOM_LIMITS[1], actOut.tauH2[2] / NOM_LIMITS[2],
      actOut.tauH2[3] / NOM_LIMITS[3], actOut.tauH2[4] / NOM_LIMITS[4], actOut.tauH2[5] / NOM_LIMITS[5]
    ];
    for (let i = 0; i < 32; i++) {
      this.xInt[i] = (raw32[i] - this.scIntMean[i]) / this.scIntStd[i];
    }
    const ang6 = [s[6], s[7], s[8], s[9], phiL, phiR];
    for (let i = 0; i < 6; i++) {
      this.xInt[32 + i] = Math.sin(ang6[i]);
      this.xInt[38 + i] = Math.cos(ang6[i]);
    }
    for (let i = 0; i < 54; i++) {
      const pmVal = pTotal[pMechOff + this.pMechIntIdx[i]];
      this.xInt[44 + i] = (pmVal - this.pIntMean[i]) / this.pIntStd[i];
    }

    const [gC, chassisClr] = this._computeSignoriniGateV21(s, hRel);
    this.xExt.set(this.xInt, 0);
    const ext29 = [
      softClamp(s[16], -4.5, 4.5, 2.0),
      softClamp(s[17], -4.5, 4.5, 2.0),
      softClamp(s[18], -4.5, 4.5, 2.0),
      softClamp(hRel, 0.04, 0.48, 12.0),
      softClamp(s[30], -0.04, 0.20, 20.0),
      softClamp(s[31], -0.04, 0.20, 20.0),
      softClamp(s[32], -0.04, 0.24, 20.0),
      softClamp(s[33], -0.04, 0.24, 20.0),
      softClamp(chassisClr, -0.05, 0.26, 20.0),
      gC * s[26], gC * s[27], gC * s[28], gC * s[29],
      pTotal[pMechOff + 46], pTotal[pMechOff + 47],
      softClamp(geoFeat[0], -0.48, 0.42, 12.0), softClamp(geoFeat[1], -0.48, 0.42, 12.0),
      softClamp(geoFeat[2], -0.48, 0.42, 12.0), softClamp(geoFeat[3], -0.48, 0.42, 12.0),
      softClamp(geoFeat[4], -0.48, 0.42, 12.0), softClamp(geoFeat[5], -0.48, 0.42, 12.0),
      softClamp(geoFeat[6], -0.48, 0.42, 12.0), softClamp(geoFeat[7], -0.48, 0.42, 12.0),
      softClamp(geoFeat[8], -0.48, 0.42, 12.0), softClamp(geoFeat[9], -0.48, 0.42, 12.0),
      softClamp(geoFeat[10], -0.48, 0.42, 12.0), softClamp(geoFeat[11], -0.48, 0.42, 12.0),
      softClamp(geoFeat[12], -0.48, 0.42, 12.0), softClamp(geoFeat[13], -0.48, 0.42, 12.0)
    ];
    for (let i = 0; i < 29; i++) {
      this.xExt[98 + i] = (ext29[i] - this.extLocMean[i]) / this.extLocStd[i];
    }
    return gC;
  }

  _runDualQddHeadV21(gC) {
    matVecLinear(this.xInt, this.t['qdd_int_head.0.weight'], this.t['qdd_int_head.0.bias'], 98, 160, this.qddH0);
    layerNormSilu(this.qddH0, this.t['qdd_int_head.1.weight'], this.t['qdd_int_head.1.bias'], 160, this.qddH1);
    matVecLinear(this.qddH1, this.t['qdd_int_head.3.weight'], this.t['qdd_int_head.3.bias'], 160, 24, this.qddInt24);

    matVecLinear(this.xExt, this.t['qdd_ext_head.0.weight'], this.t['qdd_ext_head.0.bias'], 127, 160, this.qddH0);
    layerNormSilu(this.qddH0, this.t['qdd_ext_head.1.weight'], this.t['qdd_ext_head.1.bias'], 160, this.qddH1);
    matVecLinear(this.qddH1, this.t['qdd_ext_head.3.weight'], this.t['qdd_ext_head.3.bias'], 160, 24, this.qddExt24);

    for (let i = 0; i < 24; i++) {
      this.qdd24[i] = clamp(this.qddInt24[i] + gC * this.qddExt24[i], -12000.0, 12000.0);
    }
    return this.qdd24;
  }

  _runResMlpV21(x, inDim, W, B, pfx, outDim, outBuf) {
    const h = this.memH.subarray(0, W);
    const tmp = this.memTmp.subarray(0, W);
    const lin = this.memLin.subarray(0, W);
    matVecLinear(x, this.t[`${pfx}.inp.weight`], this.t[`${pfx}.inp.bias`], inDim, W, h);
    for (let bi = 0; bi < B; bi++) {
      const bp = `${pfx}.blocks.${bi}`;
      layerNormSilu(h, this.t[`${bp}.ln.weight`], this.t[`${bp}.ln.bias`], W, tmp);
      matVecLinear(tmp, this.t[`${bp}.fc.weight`], this.t[`${bp}.fc.bias`], W, W, lin);
      for (let k = 0; k < W; k++) h[k] += lin[k];
    }
    layerNormSilu(h, this.t[`${pfx}.ln.weight`], this.t[`${pfx}.ln.bias`], W, tmp);
    matVecLinear(tmp, this.t[`${pfx}.out.weight`], this.t[`${pfx}.out.bias`], W, outDim, outBuf);
  }

  _runDualEnsembleV21(gC, numMembers = this.E) {
    const M = Math.min(this.E, Math.max(1, numMembers));
    this.intAcc.fill(0.0);
    this.intSqAcc.fill(0.0);
    this.extAcc.fill(0.0);
    this.extSqAcc.fill(0.0);

    for (let mi = 0; mi < M; mi++) {
      this._runResMlpV21(this.xInt, 98, this.intW, this.intB, `members.${mi}.int_net`, 13, this.intOut13);
      this._runResMlpV21(this.xExt, 127, this.extW, this.extB, `members.${mi}.ext_net`, 25, this.extOut25);
      for (let d = 0; d < 13; d++) {
        const v = this.intOut13[d];
        this.intAcc[d] += v;
        this.intSqAcc[d] += v * v;
      }
      for (let d = 0; d < 24; d++) {
        const v = this.extOut25[d];
        this.extAcc[d] += v;
        this.extSqAcc[d] += v * v;
      }
    }

    const invM = 1.0 / M;
    let stdInt = 0.0, stdExt = 0.0;
    for (let d = 0; d < 13; d++) {
      const m = this.intAcc[d] * invM;
      stdInt += Math.sqrt(Math.max(0.0, this.intSqAcc[d] * invM - m * m));
      this.dInt[d] = m * this.dIntStd[d] + this.dIntMean[d];
    }
    for (let d = 0; d < 24; d++) {
      const m = this.extAcc[d] * invM;
      stdExt += Math.sqrt(Math.max(0.0, this.extSqAcc[d] * invM - m * m));
      this.dExt[d] = m * this.dExtStd[d] + this.dExtMean[d];
    }
    return 0.5 * (stdInt / 13.0 + gC * (stdExt / 24.0));
  }

  _integrateCoreV21(s, pTotal, gC) {
    const sn = new Float32Array(34);
    const di = this.dInt, de = this.dExt;

    for (let i = 0; i < 3; i++) sn[i] = s[i] + di[i] + gC * de[i];
    const wx0 = s[0] / 0.25, wy0 = s[1] / 0.25, wz0 = s[2] / 0.25;
    const wx1 = sn[0] / 0.25, wy1 = sn[1] / 0.25, wz1 = sn[2] / 0.25;

    for (let i = 0; i < 6; i++) sn[10 + i] = s[10 + i] + di[7 + i] + gC * de[10 + i];
    const dqLf0 = s[10] / 0.05, dqLb0 = s[11] / 0.05, dqRf0 = s[13] / 0.05, dqRb0 = s[14] / 0.05;
    const dqLf1 = sn[10] / 0.05, dqLb1 = sn[11] / 0.05, dqRf1 = sn[13] / 0.05, dqRb1 = sn[14] / 0.05;

    sn[6] = wrapAngle(s[6] + 0.5 * (dqLf0 + dqLf1) * POLICY_DT + di[3] + gC * de[6]);
    sn[7] = wrapAngle(s[7] + 0.5 * (dqLb0 + dqLb1) * POLICY_DT + di[4] + gC * de[7]);
    sn[8] = wrapAngle(s[8] + 0.5 * (dqRf0 + dqRf1) * POLICY_DT + di[5] + gC * de[8]);
    sn[9] = wrapAngle(s[9] + 0.5 * (dqRb0 + dqRb1) * POLICY_DT + di[6] + gC * de[9]);

    const g0n = Math.sqrt(Math.max(s[3] * s[3] + s[4] * s[4] + s[5] * s[5], 1e-12));
    const g0x = s[3] / g0n, g0y = s[4] / g0n, g0z = s[5] / g0n;
    this.tmpGb[0] = g0x; this.tmpGb[1] = g0y; this.tmpGb[2] = g0z;

    this._wholeRobotComBodyV21(s[6], s[7], s[8], s[9], dqLf0, dqLb0, dqRf0, dqRb0, pTotal, this.tmpCb0, this.tmpDcb0);
    let vcx = s[16] + (wy0 * this.tmpCb0[2] - wz0 * this.tmpCb0[1]) + this.tmpDcb0[0];
    let vcy = s[17] + (wz0 * this.tmpCb0[0] - wx0 * this.tmpCb0[2]) + this.tmpDcb0[1];
    let vcz = s[18] + (wx0 * this.tmpCb0[1] - wy0 * this.tmpCb0[0]) + this.tmpDcb0[2];

    const subDt = POLICY_DT * 0.25;
    let dzComBal = 0.0;
    for (let k = 0; k < 4; k++) {
      const aMid = (k + 0.5) * 0.25;
      const wmx = (1.0 - aMid) * wx0 + aMid * wx1;
      const wmy = (1.0 - aMid) * wy0 + aMid * wy1;
      const wmz = (1.0 - aMid) * wz0 + aMid * wz1;
      rodriguesRotateVec3(
        this.tmpGb[0], this.tmpGb[1], this.tmpGb[2],
        -0.5 * subDt * wmx, -0.5 * subDt * wmy, -0.5 * subDt * wmz,
        this.tmpGbMid
      );
      const k1x = 9.81 * this.tmpGb[0] - (wmy * vcz - wmz * vcy);
      const k1y = 9.81 * this.tmpGb[1] - (wmz * vcx - wmx * vcz);
      const k1z = 9.81 * this.tmpGb[2] - (wmx * vcy - wmy * vcx);
      const vmx = vcx + 0.5 * subDt * k1x;
      const vmy = vcy + 0.5 * subDt * k1y;
      const vmz = vcz + 0.5 * subDt * k1z;
      const k2x = 9.81 * this.tmpGbMid[0] - (wmy * vmz - wmz * vmy);
      const k2y = 9.81 * this.tmpGbMid[1] - (wmz * vmx - wmx * vmz);
      const k2z = 9.81 * this.tmpGbMid[2] - (wmx * vmy - wmy * vmx);
      vcx += subDt * k2x;
      vcy += subDt * k2y;
      vcz += subDt * k2z;
      dzComBal += subDt * (-(this.tmpGbMid[0] * vmx + this.tmpGbMid[1] * vmy + this.tmpGbMid[2] * vmz));
      rodriguesRotateVec3(
        this.tmpGb[0], this.tmpGb[1], this.tmpGb[2],
        -subDt * wmx, -subDt * wmy, -subDt * wmz,
        this.tmpGb
      );
    }

    const grx = this.tmpGb[0] + gC * de[3];
    const gry = this.tmpGb[1] + gC * de[4];
    const grz = this.tmpGb[2] + gC * de[5];
    const grn = Math.sqrt(Math.max(grx * grx + gry * gry + grz * grz, 1e-12));
    sn[3] = grx / grn; sn[4] = gry / grn; sn[5] = grz / grn;

    const dvEx = gC * de[16], dvEy = gC * de[17], dvEz = gC * de[18];
    vcx += dvEx; vcy += dvEy; vcz += dvEz;

    this._wholeRobotComBodyV21(sn[6], sn[7], sn[8], sn[9], dqLf1, dqLb1, dqRf1, dqRb1, pTotal, this.tmpCb1, this.tmpDcb1);
    sn[16] = vcx - (wy1 * this.tmpCb1[2] - wz1 * this.tmpCb1[1]) - this.tmpDcb1[0];
    sn[17] = vcy - (wz1 * this.tmpCb1[0] - wx1 * this.tmpCb1[2]) - this.tmpDcb1[1];
    sn[18] = vcz - (wx1 * this.tmpCb1[1] - wy1 * this.tmpCb1[0]) - this.tmpDcb1[2];

    const g1DotC1 = sn[3] * this.tmpCb1[0] + sn[4] * this.tmpCb1[1] + sn[5] * this.tmpCb1[2];
    const g0DotC0 = g0x * this.tmpCb0[0] + g0y * this.tmpCb0[1] + g0z * this.tmpCb0[2];
    const extDz = 0.5 * POLICY_DT * (-(sn[3] * dvEx + sn[4] * dvEy + sn[5] * dvEz)) + gC * de[19];
    sn[19] = s[19] + dzComBal + (g1DotC1 - g0DotC0) + extDz;

    sn[26] = gC * softClamp(s[26] + de[20], -0.5, 30.0, 4.0);
    sn[27] = gC * softClamp(s[27] + de[21], -0.5, 30.0, 4.0);
    sn[28] = gC * softClamp(s[28] + de[22], 0.0, 1.0, 8.0);
    sn[29] = gC * softClamp(s[29] + de[23], 0.0, 10.0, 4.0);
    return sn;
  }

  _finalizeClearancesV21(snCore, actOut, xNext, yNext, yawNext, terrainFn) {
    const sn = new Float32Array(snCore);
    for (let i = 0; i < 6; i++) sn[20 + i] = actOut.tauLast[i] * 0.05;
    const [legL, phiL] = vmcLegLP(sn[7], sn[6]);
    const [legR, phiR] = vmcLegLP(sn[9], sn[8]);
    const legs = [legL, legR], phis = [phiL, phiR];
    const qfs = [sn[6], sn[8]], qbs = [sn[7], sn[9]];
    const yws = [WHEEL_HALF_TRACK_M, -WHEEL_HALF_TRACK_M];
    const yks = [HIP_HALF_Y_M, -HIP_HALF_Y_M];

    for (let side = 0; side < 2; side++) {
      const ww = bodyToWorldVec(
        -legs[side] * Math.cos(phis[side]), yws[side], legs[side] * Math.sin(phis[side]),
        sn[3], sn[4], sn[5], yawNext
      );
      const zTerrW = terrainFn ? terrainFn(xNext + ww[0], yNext + ww[1]) : 0.0;
      sn[30 + side] = clamp((sn[19] + ww[2]) - WHEEL_RADIUS_M - zTerrW, -0.05, 1.0);

      const kfw = bodyToWorldVec(
        -L1_M * Math.cos(qfs[side]), yks[side], L1_M * Math.sin(qfs[side]),
        sn[3], sn[4], sn[5], yawNext
      );
      const kbw = bodyToWorldVec(
        -L1_M * Math.cos(qbs[side]), yks[side], L1_M * Math.sin(qbs[side]),
        sn[3], sn[4], sn[5], yawNext
      );
      const zTerrKf = terrainFn ? terrainFn(xNext + kfw[0], yNext + kfw[1]) : 0.0;
      const zTerrKb = terrainFn ? terrainFn(xNext + kbw[0], yNext + kbw[1]) : 0.0;
      const clrF = (sn[19] + kfw[2]) - KNEE_RADIUS_M - zTerrKf;
      const clrB = (sn[19] + kbw[2]) - KNEE_RADIUS_M - zTerrKb;
      sn[32 + side] = clamp(Math.min(clrF, clrB), -0.05, 1.0);
    }
    return sn;
  }

  /**
   * Advance `(s[34], qFlat[278], x, y, yaw)` by one 10 ms step in strict IEEE-FP32!
   */
  step(s, qFlat, aDelta, pTotal, xLoc, yLoc, yaw, {
    targetHeightM = 0.26,
    smoothActuator = true,
    numMembers = this.E,
    terrainFn = null
  } = {}) {
    const q6_0 = new Float32Array([s[6], s[7], 0.0, s[8], s[9], 0.0]);
    const dq6_0 = new Float32Array([
      s[10] / 0.05, s[11] / 0.05, s[12] / 0.05,
      s[13] / 0.05, s[14] / 0.05, s[15] / 0.05
    ]);

    // Query 14-point dual-track terrain features
    const c = Math.cos(yaw), snY = Math.sin(yaw);
    let zCenterL = 0.0, zCenterR = 0.0;
    for (let k = 0; k < 7; k++) {
      const off = GEO_OFFSETS[k];
      const xl = xLoc + off * c - WHEEL_HALF_TRACK_M * snY;
      const yl = yLoc + off * snY + WHEEL_HALF_TRACK_M * c;
      const xr = xLoc + off * c + WHEEL_HALF_TRACK_M * snY;
      const yr = yLoc + off * snY - WHEEL_HALF_TRACK_M * c;
      const zl = terrainFn ? terrainFn(xl, yl) : 0.0;
      const zr = terrainFn ? terrainFn(xr, yr) : 0.0;
      if (k === 3) { zCenterL = zl; zCenterR = zr; }
      this.geoFeat[k] = clamp(zl - s[19], -1.0, 0.6);
      this.geoFeat[7 + k] = clamp(zr - s[19], -1.0, 0.6);
    }
    const hRel = s[19] - 0.5 * (zCenterL + zCenterR);

    let actOut, ensStd, sProv, xNext, yNext, yawNext, sNext;
    if (this.isV21) {
      const actPilot = this._runActuatorBus(q6_0, dq6_0, aDelta, qFlat, pTotal, targetHeightM, null, smoothActuator);
      const gC0 = this._buildDualInputsV21(s, hRel, this.geoFeat, pTotal, actPilot);
      const qdd24Est = this._runDualQddHeadV21(gC0);

      actOut = this._runActuatorBus(q6_0, dq6_0, aDelta, qFlat, pTotal, targetHeightM, qdd24Est, smoothActuator);
      const gC = this._buildDualInputsV21(s, hRel, this.geoFeat, pTotal, actOut);
      ensStd = this._runDualEnsembleV21(gC, numMembers);

      const snCore = this._integrateCoreV21(s, pTotal, gC);
      sProv = this._finalizeClearancesV21(snCore, actOut, xLoc, yLoc, yaw, terrainFn);
      const vw = bodyToWorldVec(sProv[16], sProv[17], sProv[18], sProv[3], sProv[4], sProv[5], yaw);
      const gy = sProv[4], gz = sProv[5];
      const wy = sProv[1] / 0.25, wz = sProv[2] / 0.25;
      const gNorm = Math.sqrt(Math.max(sProv[3] * sProv[3] + gy * gy + gz * gz, 1e-12));
      const gyU = gy / gNorm, gzU = gz / gNorm;
      const wzEuler = -(wy * gyU + wz * gzU) / Math.max(1e-4, gyU * gyU + gzU * gzU);
      xNext = xLoc + POLICY_DT * vw[0];
      yNext = yLoc + POLICY_DT * vw[1];
      yawNext = wrapAngle(yaw + POLICY_DT * wzEuler);
      sNext = this._finalizeClearancesV21(snCore, actOut, xNext, yNext, yawNext, terrainFn);
    } else {
      // Pass 1: pilot actuator bus -> qdd_head
      const actPilot = this._runActuatorBus(q6_0, dq6_0, aDelta, qFlat, pTotal, targetHeightM, null, smoothActuator);
      const qddIn = this._buildMlpInputs(s, hRel, this.geoFeat, pTotal, actPilot);
      const qdd24Est = this._runQddHead(qddIn);

      // Pass 2: 4x2.5 ms piecewise-C^1 joint acceleration spline -> ensemble residual prediction
      actOut = this._runActuatorBus(q6_0, dq6_0, aDelta, qFlat, pTotal, targetHeightM, qdd24Est, smoothActuator);
      const xIn = this._buildMlpInputs(s, hRel, this.geoFeat, pTotal, actOut);
      ensStd = this._runEnsemble(xIn, numMembers);

      sProv = this._assembleNextState(s, this.dPhys, actOut, xLoc, yLoc, yaw, terrainFn);
      const vw = bodyToWorldVec(sProv[16], sProv[17], sProv[18], sProv[3], sProv[4], sProv[5], yaw);
      // Exact Z-Y-X Euler yaw rate without pitch->yaw crosstalk
      const gy = sProv[4], gz = sProv[5];
      const wy = sProv[1] / 0.25, wz = sProv[2] / 0.25;
      const gNorm = Math.sqrt(Math.max(sProv[3] * sProv[3] + gy * gy + gz * gz, 1e-12));
      const gyU = gy / gNorm, gzU = gz / gNorm;
      const wzEuler = -(wy * gyU + wz * gzU) / Math.max(1e-4, gyU * gyU + gzU * gzU);

      xNext = xLoc + POLICY_DT * vw[0];
      yNext = yLoc + POLICY_DT * vw[1];
      yawNext = wrapAngle(yaw + POLICY_DT * wzEuler);
      sNext = this._assembleNextState(s, this.dPhys, actOut, xNext, yNext, yawNext, terrainFn);
    }

    // Shift wheel gauge in qNext (`previous_q` and `enc_q_ring`)
    const qNext = actOut.qNext;
    const dWh0 = 0.5 * (dq6_0[2] + sNext[12] / 0.05) * POLICY_DT;
    const dWh1 = 0.5 * (dq6_0[5] + sNext[15] / 0.05) * POLICY_DT;
    this.shiftActuatorQueueGauge(qNext, dWh0, dWh1);

    return {
      sNext,
      qNext,
      xNext,
      yNext,
      yawNext,
      dWheel0: dWh0,
      dWheel1: dWh1,
      vEffMin: actOut.vEffMin,
      vCapNext: actOut.vCapNext,
      eCapNext: actOut.eCapNext,
      pElecMax: actOut.pElecMax,
      ensStd
    };
  }
}
