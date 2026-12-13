import { CameraState, LENS_SPECS, ZoomLevel } from './types';

export const VF_WIDTH = 400;
export const VF_HEIGHT = 310;
export const VF_CX = VF_WIDTH / 2;
export const VF_CY = VF_HEIGHT / 2;

/** Base focal length in pixels for 1x (26mm) giving 68° horizontal FOV */
const BASE_HFOV_1X_DEG = 68;
const BASE_FOCAL_PX = VF_WIDTH / 2 / Math.tan((BASE_HFOV_1X_DEG * Math.PI) / 360);

export const SUBJECT_HEIGHT = 1.72; // meters
export const BG_MID_Z = 9.0; // meters behind subject
export const BG_FAR_Z = 19.0; // meters behind subject

export function getFocalPx(zoom: ZoomLevel): number {
  const mm = LENS_SPECS[zoom].mm;
  return BASE_FOCAL_PX * (mm / 26);
}

/** Horizontal full FOV in radians */
export function getHFovRad(zoom: ZoomLevel): number {
  const f = getFocalPx(zoom);
  return 2 * Math.atan(VF_WIDTH / 2 / f);
}

/** Vertical full FOV in radians */
export function getVFovRad(zoom: ZoomLevel): number {
  const f = getFocalPx(zoom);
  return 2 * Math.atan(VF_HEIGHT / 2 / f);
}

export interface ProjectedPoint {
  u: number;
  v: number;
  zCam: number;
  scale: number; // px per meter at this depth
  visible: boolean;
}

/**
 * Exact 2D pinhole camera projection with pitch (tilt) rotation.
 * World coords:
 *   x: right (+), left (-)
 *   y: up (+) from ground y=0
 *   z: depth behind subject (subject is at z=0, camera is at z=-distance)
 */
export function projectPoint(
  x: number,
  y: number,
  z: number,
  cam: CameraState
): ProjectedPoint {
  const f = getFocalPx(cam.zoom);
  const dx = x - cam.offsetX;
  const dy = y - cam.height;
  const dz = z + cam.distance;

  const theta = (cam.tilt * Math.PI) / 180; // positive = looking UP
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);

  // Camera coordinate frame (looking along +zCam, +yCam is up)
  const yCam = dy * cosT - dz * sinT;
  const zCam = dy * sinT + dz * cosT;
  const xCam = dx;

  if (zCam <= 0.12) {
    return { u: VF_CX, v: VF_CY, zCam, scale: 0, visible: false };
  }

  const u = VF_CX + (xCam / zCam) * f;
  const v = VF_CY - (yCam / zCam) * f;
  const scale = f / zCam;

  return { u, v, zCam, scale, visible: true };
}

/** Horizon Y coordinate in viewfinder pixels */
export function getHorizonY(cam: CameraState): number {
  const f = getFocalPx(cam.zoom);
  const theta = (cam.tilt * Math.PI) / 180;
  return VF_CY + Math.tan(theta) * f;
}

export interface SubjectMetrics {
  headV: number;
  hipsV: number;
  feetV: number;
  centerU: number;
  heightPx: number;
  heightRatio: number; // fraction of VF_HEIGHT (0..1+)
  feetRatioFromTop: number; // 0 = top, 1 = bottom
  headRatioFromTop: number;
  legRatio: number; // visual leg proportion (hips-to-feet / total)
  isHeadCutOff: boolean;
  isFeetCutOff: boolean;
  isHorizontallyCentered: boolean;
  compressionIndex: number; // relative background-to-subject scale factor
  bgVisibleWidthM: number; // width of background plane visible at BG_MID_Z
}

/**
 * Computes visual metrics of the subject in the viewfinder.
 * Incorporates subtle real-world low-angle perspective elongation & wide-angle proximity distortion.
 */
export function getSubjectMetrics(cam: CameraState): SubjectMetrics {
  // Subtle optical depth offsets so low-angle & wide-angle perspective feels unmistakable
  const feetP = projectPoint(0, 0, -0.06, cam);
  const hipsP = projectPoint(0, 0.94, 0, cam);
  const headP = projectPoint(0, SUBJECT_HEIGHT, 0.04, cam);

  const heightPx = Math.max(1, feetP.v - headP.v);
  const legPx = Math.max(0, feetP.v - hipsP.v);

  const heightRatio = heightPx / VF_HEIGHT;
  const feetRatioFromTop = feetP.v / VF_HEIGHT;
  const headRatioFromTop = headP.v / VF_HEIGHT;
  const legRatio = legPx / heightPx;

  const hFov = getHFovRad(cam.zoom);
  const bgVisibleWidthM = 2 * (cam.distance + BG_MID_Z) * Math.tan(hFov / 2);

  // Background compression ratio = d / (d + BG_MID_Z)
  const compressionIndex = cam.distance / (cam.distance + BG_MID_Z);

  return {
    headV: headP.v,
    hipsV: hipsP.v,
    feetV: feetP.v,
    centerU: hipsP.u,
    heightPx,
    heightRatio,
    feetRatioFromTop,
    headRatioFromTop,
    legRatio,
    isHeadCutOff: headP.v < 6,
    isFeetCutOff: feetP.v > VF_HEIGHT - 4,
    isHorizontallyCentered: Math.abs(hipsP.u - VF_CX) < VF_WIDTH * 0.24,
    compressionIndex,
    bgVisibleWidthM,
  };
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export const CAM_LIMITS = {
  minDist: 0.9,
  maxDist: 7.8,
  minOffsetX: -2.6,
  maxOffsetX: 2.6,
  minHeight: 0.45,
  maxHeight: 1.8,
  minTilt: -22,
  maxTilt: 22,
};
