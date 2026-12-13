import { clamp } from '../optics';

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

export function quatIdentity(): Quat {
  return { x: 0, y: 0, z: 0, w: 1 };
}

export function quatNormalize(q: Quat): Quat {
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (len < 1e-8) return quatIdentity();
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

export function quatConjugate(q: Quat): Quat {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

export function quatMultiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function quatFromAxisAngle(ax: number, ay: number, az: number, rad: number): Quat {
  const half = rad * 0.5;
  const s = Math.sin(half);
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(half) };
}

/**
 * Angle between two unit quaternions in radians [0, pi].
 */
export function quatAngleRad(a: Quat, b: Quat): number {
  const dot = clamp(Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w), 0, 1);
  return 2 * Math.acos(dot);
}

/**
 * Shortest-arc Spherical Linear Interpolation (SLERP).
 */
export function quatSlerp(a: Quat, b: Quat, t: number): Quat {
  const clampedT = clamp(t, 0, 1);
  let bx = b.x;
  let by = b.y;
  let bz = b.z;
  let bw = b.w;

  let dot = a.x * bx + a.y * by + a.z * bz + a.w * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }

  if (dot > 0.9995) {
    return quatNormalize({
      x: a.x + (bx - a.x) * clampedT,
      y: a.y + (by - a.y) * clampedT,
      z: a.z + (bz - a.z) * clampedT,
      w: a.w + (bw - a.w) * clampedT,
    });
  }

  const theta0 = Math.acos(clamp(dot, -1, 1));
  const theta = theta0 * clampedT;
  const sinTheta = Math.sin(theta);
  const sinTheta0 = Math.sin(theta0);
  const s0 = Math.cos(theta) - (dot * sinTheta) / sinTheta0;
  const s1 = sinTheta / sinTheta0;

  return {
    x: s0 * a.x + s1 * bx,
    y: s0 * a.y + s1 * by,
    z: s0 * a.z + s1 * bz,
    w: s0 * a.w + s1 * bw,
  };
}

/**
 * Frame-rate independent exponential smoothing factor:
 * Identical feel on 60Hz and Fold 7 120Hz displays.
 */
export function expDampFactor(smoothing: number, dt: number): number {
  const safeDt = clamp(dt, 0.001, 0.1);
  return 1 - Math.exp(-smoothing * safeDt);
}

/**
 * Converts W3C DeviceOrientation (alpha, beta, gamma) + current screen orientation angle
 * into a gimbal-lock-free camera Quaternion in right-handed Y-up world space.
 *
 * Handles Fold 7 cover/main/landscape screen orientation remapping automatically.
 */
export function quatFromDeviceOrientation(
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
  screenOrientationDeg: number
): Quat {
  // Intrinsic Z-X'-Y'' Tait-Bryan angles (W3C DeviceOrientation spec)
  const z = alphaDeg * DEG2RAD;
  const x = betaDeg * DEG2RAD;
  const y = gammaDeg * DEG2RAD;

  const c1 = Math.cos(z * 0.5);
  const c2 = Math.cos(x * 0.5);
  const c3 = Math.cos(y * 0.5);
  const s1 = Math.sin(z * 0.5);
  const s2 = Math.sin(x * 0.5);
  const s3 = Math.sin(y * 0.5);

  // Order 'YXZ' in Three.js convention maps (beta=x, alpha=y? Wait: standard W3C is ZXY intrinsic = YXZ extrinsic)
  // Using explicit axis-angle multiplication guarantees zero sign ambiguity:
  // qDevice = Rz(alpha) * Rx(beta) * Ry(gamma)
  const qZ = { x: 0, y: 0, z: s1, w: c1 };
  const qX = { x: s2, y: 0, z: 0, w: c2 };
  const qY = { x: 0, y: s3, z: 0, w: c3 };
  const qDevice = quatMultiply(quatMultiply(qZ, qX), qY);

  // Rotate -90° around X so rear camera (-Z in local space) points out the back of the phone
  const qCamAlign = quatFromAxisAngle(1, 0, 0, -Math.PI * 0.5);
  // Compensate for screen rotation (0°, 90°, 180°, 270° on Fold 7 fold/unfold/rotate)
  const qScreen = quatFromAxisAngle(0, 0, 1, -screenOrientationDeg * DEG2RAD);

  return quatNormalize(quatMultiply(quatMultiply(qDevice, qCamAlign), qScreen));
}

/**
 * Extracts forward vector (local -Z rotated by q) and computes pitch & yaw in degrees.
 * Pitch: +90° looking straight up, 0° horizon, -90° looking straight down.
 */
export function quatToCameraAngles(q: Quat): {
  pitchDeg: number;
  yawDeg: number;
  rollDeg: number;
  fx: number;
  fy: number;
  fz: number;
} {
  const { x: qx, y: qy, z: qz, w: qw } = q;
  // Local -Z forward vector in world space
  const fx = -2 * (qx * qz + qw * qy);
  const fy = -2 * (qy * qz - qw * qx);
  const fz = -(1 - 2 * (qx * qx + qy * qy));

  // Local +X right vector Y-component & Local +Y up vector Y-component for true gimbal-free roll
  const rightY = 2 * (qx * qy + qw * qz);
  const upY = 1 - 2 * (qx * qx + qz * qz);

  const pitchDeg = Math.asin(clamp(fy, -1, 1)) * RAD2DEG;
  const yawDeg = Math.atan2(-fx, -fz) * RAD2DEG;
  const rollDeg = Math.atan2(rightY, upY) * RAD2DEG;
  return { pitchDeg, yawDeg, rollDeg, fx, fy, fz };
}

export function getScreenOrientationAngle(): number {
  if (typeof window === 'undefined') return 0;
  if (window.screen?.orientation && typeof window.screen.orientation.angle === 'number') {
    return window.screen.orientation.angle;
  }
  const legacy = (window as unknown as { orientation?: number }).orientation;
  return typeof legacy === 'number' ? legacy : 0;
}

/**
 * Classic One Euro Filter (1€ Filter) for low-latency, jitter-free sensor smoothing.
 * - Stationary: strong low-pass (minCutoff) eliminates hand tremor.
 * - Moving fast: cutoff rises proportionally to speed (beta), eliminating lag.
 */
export class OneEuroFilter {
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;
  private xPrev: number | null = null;
  private dxPrev = 0;

  constructor(minCutoff = 1.2, beta = 0.08, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  private alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }

  filter(value: number, dtSeconds: number): number {
    const dt = clamp(dtSeconds, 0.001, 0.1);
    if (this.xPrev === null) {
      this.xPrev = value;
      this.dxPrev = 0;
      return value;
    }

    const dx = (value - this.xPrev) / dt;
    const aD = this.alpha(this.dCutoff, dt);
    const dxHat = aD * dx + (1 - aD) * this.dxPrev;

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const aX = this.alpha(cutoff, dt);
    const xHat = aX * value + (1 - aX) * this.xPrev;

    this.xPrev = xHat;
    this.dxPrev = dxHat;
    return xHat;
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
  }
}
