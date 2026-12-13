import { LENS_SPECS, ZoomLevel } from '../types';
export { CAM_LIMITS, clamp, getHFovRad, getVFovRad, SUBJECT_HEIGHT } from '../optics';

export function LENS_SPECS_LABEL(zoom: ZoomLevel): string {
  return LENS_SPECS[zoom].label;
}
