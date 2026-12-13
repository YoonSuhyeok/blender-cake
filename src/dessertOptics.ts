import { ApertureValue, LENS_SPECS, ScoreBreakdownItem, ZoomLevel } from './types';
import { clamp, VF_CX, VF_CY, VF_HEIGHT, VF_WIDTH } from './optics';

export interface DessertCameraState {
  /** Distance from cake center in cm (24 ~ 92) */
  distanceCm: number;
  /** Camera elevation angle above table in degrees (14° low side ~ 85° flatlay) */
  angleDeg: number;
  /** Lateral framing offset in cm (-20 ~ +20) */
  offsetXCm: number;
  /** Optical zoom */
  zoom: ZoomLevel;
  /** Exposure EV (-2.0 ~ +2.0) */
  exposure: number;
  /** Aperture f-stop */
  aperture: ApertureValue;
  /** Horizontal orbit angle around cake in degrees (-45 ~ +45) */
  azimuthDeg: number;
  /** Framing pan offset in meters for Rule-of-Thirds placement */
  panOffset: { x: number; y: number };
  /** Optional free pitch offset in degrees (used in 3D spatial tracking for 1:1 wrist tilt sync) */
  tiltOffsetDeg?: number;
}

export const DESSERT_LIMITS = {
  minDist: 35,
  maxDist: 160,
  minAngle: 10,
  maxAngle: 88,
  minOffsetX: -20,
  maxOffsetX: 20,
  minAzimuth: -80,
  maxAzimuth: 80,
  minPanX: -0.35,
  maxPanX: 0.35,
  minPanY: -0.22,
  maxPanY: 0.22,
};

/** Stage 1 Before state: typical beginner mistake (close 1x, steep 68°, flat lighting, clutter visible) */
export const STAGE1_INITIAL_DESSERT: DessertCameraState = {
  distanceCm: 42,
  angleDeg: 68,
  offsetXCm: 0,
  zoom: 1,
  exposure: 0,
  aperture: 11,
  azimuthDeg: 0,
  panOffset: { x: 0, y: 0 },
};

const BASE_HFOV_1X_DEG = 68;
const BASE_FOCAL_PX = VF_WIDTH / 2 / Math.tan((BASE_HFOV_1X_DEG * Math.PI) / 360);

export function getDessertFocalPx(zoom: ZoomLevel): number {
  return BASE_FOCAL_PX * (LENS_SPECS[zoom].mm / 26);
}

export interface DessertProjectedPoint {
  u: number;
  v: number;
  zCam: number;
  scale: number; // px per cm
  visible: boolean;
}

/**
 * 3D-to-2D pinhole projection for tabletop dessert scene (units: cm).
 * World origin (0, 0, 0) = center of ceramic plate on table surface (y = 0).
 * Camera orbits around lookAt target (0, 3.6, 0) at (distanceCm, angleDeg) + lateral offsetXCm.
 */
export function projectTablePoint(
  x: number,
  y: number,
  z: number,
  cam: DessertCameraState
): DessertProjectedPoint {
  const f = getDessertFocalPx(cam.zoom);
  const elevRad = (cam.angleDeg * Math.PI) / 180;
  const sinE = Math.sin(elevRad);
  const cosE = Math.cos(elevRad);

  const lookY = 3.6;
  const camX = cam.offsetXCm;
  const camY = lookY + cam.distanceCm * sinE;
  const camZ = -cam.distanceCm * cosE;

  // Vector from camera to world point
  const dx = x - camX;
  const dy = y - camY;
  const dz = z - camZ;

  // Camera looks downward by (elevRad - tiltOffsetRad) along +Z / -Y
  const pitchRad = elevRad - ((cam.tiltOffsetDeg ?? 0) * Math.PI) / 180;
  const sinP = Math.sin(pitchRad);
  const cosP = Math.cos(pitchRad);

  const xCam = dx;
  const yCam = dy * cosP + dz * sinP;
  const zCam = -dy * sinP + dz * cosP;

  if (zCam <= 2) {
    return { u: VF_CX, v: VF_CY, zCam, scale: 0, visible: false };
  }

  const u = VF_CX + (xCam / zCam) * f;
  const v = VF_CY - (yCam / zCam) * f;
  const scale = f / zCam;

  return { u, v, zCam, scale, visible: true };
}

export interface DessertEvaluation {
  score: number;
  stars: 1 | 2 | 3;
  passed: boolean;
  title: string;
  feedback: string;
  caption: string;
  likes: number;
  breakdown: ScoreBreakdownItem[];
  beforeState: DessertCameraState;
  afterState: DessertCameraState;
  beforeImageUrl?: string;
  afterImageUrl?: string;
}

/**
 * Stage 1 Grading: "성수동 카페 45° 2x 감성 디저트샷"
 * - Zoom: 2x or 3x (clean plate proportions, removes table clutter)
 * - Angle: 30° ~ 50° (classic 45° dessert angle showing both cake layers & top berries)
 * - Distance / Framing: cake plate occupies ~34% ~ 62% of frame width cleanly
 * - Depth & Mood: aperture f/1.4 ~ f/2.8 + bright warm exposure (-0.1 ~ +0.8)
 */
export function evaluateStage1Dessert(cam: DessertCameraState): DessertEvaluation {
  const cakeCenter = projectTablePoint(0, 3.6, 0, cam);
  const plateWidthPx = 19 * cakeCenter.scale; // 19cm diameter plate
  const plateRatioW = plateWidthPx / VF_WIDTH;

  // 1. Zoom lens (30 pts): 2x or 3x eliminates wide-angle distortion & table clutter
  const zoomScore = cam.zoom === 2 ? 30 : cam.zoom === 3 ? 28 : cam.zoom === 1 ? 10 : 0;

  // 2. Angle 45° sweet spot (30 pts): ideal 30° ~ 50°
  let angleScore = 0;
  if (cam.angleDeg >= 30 && cam.angleDeg <= 50) {
    angleScore = 30;
  } else if (cam.angleDeg >= 20 && cam.angleDeg <= 60) {
    const dist = cam.angleDeg < 30 ? 30 - cam.angleDeg : cam.angleDeg - 50;
    angleScore = Math.max(12, Math.round(30 - dist * 1.6));
  } else {
    angleScore = 6;
  }

  // 3. Framing & Scale (25 pts): plate fits nicely (32% ~ 68% of width) and centered/rule-of-thirds
  const horizNorm = Math.abs(cakeCenter.u - VF_CX) / (VF_WIDTH * 0.5);
  let frameScore = 0;
  if (plateRatioW >= 0.34 && plateRatioW <= 0.68 && horizNorm <= 0.42) {
    frameScore = 25;
  } else if (plateRatioW >= 0.24 && plateRatioW <= 0.82 && horizNorm <= 0.6) {
    frameScore = 15;
  } else {
    frameScore = 5;
  }

  // 4. Cafe Mood: Bokeh (f/1.4~2.8) + Clean Brightness (15 pts)
  const bokehPts = cam.aperture <= 2.8 ? 10 : cam.aperture === 5.6 ? 6 : 2;
  const evPts = cam.exposure >= -0.1 && cam.exposure <= 0.9 ? 5 : 2;
  const moodScore = bokehPts + evPts;

  const score = clamp(zoomScore + angleScore + frameScore + moodScore, 0, 100);
  const passed = score >= 78 && cam.zoom >= 2 && cam.angleDeg >= 24 && cam.angleDeg <= 56;
  const stars: 1 | 2 | 3 = score >= 92 ? 3 : score >= 78 ? 2 : 1;

  const breakdown: ScoreBreakdownItem[] = [
    { label: '망원 2x/3x 왜곡 제거', score: zoomScore, max: 30, passed: zoomScore >= 25 },
    { label: '감성 45° 촬영 각도', score: angleScore, max: 30, passed: angleScore >= 24 },
    { label: '접시 프레이밍 비율', score: frameScore, max: 25, passed: frameScore >= 18 },
    { label: '아웃포커싱 & 밝기', score: moodScore, max: 15, passed: moodScore >= 11 },
  ];

  let feedback = '';
  if (passed) {
    feedback =
      score >= 92
        ? '완벽한 성수동 인스타 디저트샷! 2x 망원으로 영수증·물티슈를 깔끔히 덜어내고 45° 각도로 케이크 단면과 카페 햇살을 동시에 살렸어요.'
        : '인스타에 바로 올려도 좋을 구도예요! 조리개를 f/2.0 이하로 열고 밝기를 살짝(+0.2EV) 높이면 별 3개 완벽 클리어!';
  } else if (cam.zoom < 2) {
    feedback =
      '1x 광각이라 접시가 찌그러지고 양옆 영수증·물티슈가 다 잡혔어요. 카메라를 뒤로 빼고 2x 배율로 바꿔보세요!';
  } else if (cam.angleDeg > 55) {
    feedback =
      '각도가 아직 너무 위쪽이에요. 측면도에서 카메라를 35°~48°(45° 근처)까지 낮추면 케이크 딸기 단면이 훨씬 맛있어 보여요!';
  } else if (cam.angleDeg < 22) {
    feedback =
      '각도가 너무 낮아 위쪽 딸기 토핑이 잘 안 보여요. 35°~48° 정도로 살짝만 올려보세요.';
  } else if (plateRatioW > 0.72) {
    feedback =
      '디저트가 화면에 너무 꽉 찼어요. 카메라를 조금 뒤로 빼서 숨 쉴 여백을 만들어주세요.';
  } else {
    feedback =
      '접시가 너무 작거나 한쪽으로 많이 치우쳤어요. 거리를 조금 좁혀 케이크를 화면 중심~3분할선에 맞춰보세요.';
  }

  return {
    score,
    stars,
    passed,
    title: passed ? 'Stage 1 클리어!' : '조금만 더 다듬어볼까요?',
    feedback,
    caption:
      '#성수동카페 #딸기케이크 #45도2배줌 🍓 가까이서 1x 대신 한 걸음 뒤에서 2x·45°로 찍으니 카페 감성 완성!',
    likes: passed ? 128 + score : 18 + Math.round(score * 0.4),
    breakdown,
    beforeState: STAGE1_INITIAL_DESSERT,
    afterState: { ...cam },
  };
}

export { VF_HEIGHT, VF_WIDTH };
