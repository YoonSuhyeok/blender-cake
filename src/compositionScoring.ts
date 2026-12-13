import { clamp } from './optics';

export type CompositionZoom = 1 | 2 | 3;

export interface CompositionState {
  /** Framing horizontal offset in original UV space (-0.35 ~ +0.35) */
  panX: number;
  /** Framing vertical offset in original UV space (-0.35 ~ +0.35) */
  panY: number;
  /** Camera roll angle in degrees (-15 ~ +15; 0 = perfectly level) */
  rollDeg: number;
  /** Optical zoom level (1x, 2x, 3x) */
  zoom: CompositionZoom;
  /** Current focus depth (0.0 = far, 1.0 = near) */
  focusDepth: number;
}

export interface CompositionMission {
  id: string;
  title: string;
  imageUrl: string;
  fallbackImageUrl: string;
  depthUrl: string;
  /** Main subject center in original image UV space (0..1, WebGL bottom-left origin) */
  subjectUv: { x: number; y: number };
  /** Main subject depth value (0..1) */
  subjectDepth: number;
  /** Preferred Rule-of-Thirds target (any of the 4 intersections is accepted, closest wins) */
  targetThirdsPoint: { x: number; y: number };
  /** Minimum recommended zoom to crop out surrounding clutter */
  recommendedZoom: CompositionZoom;
  /** Deliberately tilted, cluttered, out-of-focus starting state */
  initialState: CompositionState;
}

export const CAFE_STAGE_MISSION: CompositionMission = {
  id: 'cafe-composition-1',
  title: '지저분한 배경을 쳐내고 디저트를 3분할에 담아보세요',
  imageUrl: '/stage-cafe-wide.jpg',
  fallbackImageUrl: '/bg-cafe.jpg',
  depthUrl: '/stage-cafe-wide-depth.png',
  subjectUv: { x: 0.52, y: 0.56 },
  subjectDepth: 0.84,
  targetThirdsPoint: { x: 0.666, y: 0.666 },
  recommendedZoom: 2,
  initialState: {
    panX: -0.14,
    panY: 0.10,
    rollDeg: -6.5,
    zoom: 1,
    focusDepth: 0.25,
  },
};

export interface CompositionCriterionResult {
  key: 'thirds' | 'level' | 'framing' | 'focus';
  label: string;
  score: number;
  max: number;
  passed: boolean;
  tip: string;
}

export interface CompositionEvaluation {
  totalScore: number;
  passed: boolean;
  title: string;
  summary: string;
  subjectScreenUv: { x: number; y: number };
  criteria: CompositionCriterionResult[];
  snapshotUrl?: string;
}

/**
 * Maps a viewfinder screen UV (0..1, bottom-left origin) into original image UV space
 * using the exact same transform as the Fragment Shader (cover aspect + overscan*zoom + roll + pan).
 */
export function screenUvToSourceUv(
  screenU: number,
  screenV: number,
  state: CompositionState,
  canvasAspect: number,
  imageAspect: number,
  overscan: number
): { x: number; y: number } {
  const totalScale = Math.max(1.0, overscan * state.zoom);
  const cx = screenU - 0.5;
  const cy = screenV - 0.5;

  // Rotate by rollDeg in aspect-corrected space
  const rad = (state.rollDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  const rx = cx * cosR * canvasAspect - cy * sinR;
  const ry = cx * sinR * canvasAspect + cy * cosR;
  const unaspectX = rx / canvasAspect;
  const unaspectY = ry;

  // Cover-fit into source image aspect
  let fitX = unaspectX;
  let fitY = unaspectY;
  if (canvasAspect > imageAspect) {
    fitY *= imageAspect / canvasAspect;
  } else {
    fitX *= canvasAspect / imageAspect;
  }

  return {
    x: fitX / totalScale + 0.5 + state.panX,
    y: fitY / totalScale + 0.5 + state.panY,
  };
}

/**
 * Inverse transform: maps a source image UV (e.g. mission.subjectUv) to where it
 * lands inside the current viewfinder screen (0..1, bottom-left origin).
 */
export function sourceUvToScreenUv(
  srcX: number,
  srcY: number,
  state: CompositionState,
  canvasAspect = 4 / 3,
  imageAspect = 16 / 9,
  overscan = 1.12
): { x: number; y: number } {
  const totalScale = Math.max(1.0, overscan * state.zoom);

  let fitX = (srcX - 0.5 - state.panX) * totalScale;
  let fitY = (srcY - 0.5 - state.panY) * totalScale;

  if (canvasAspect > imageAspect) {
    fitY *= canvasAspect / imageAspect;
  } else {
    fitX *= imageAspect / canvasAspect;
  }

  // Inverse rotation (-rollDeg) in aspect-corrected space
  const rad = (-state.rollDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  const ax = fitX * canvasAspect;
  const ay = fitY;
  const rx = ax * cosR - ay * sinR;
  const ry = ax * sinR + ay * cosR;

  return {
    x: rx / canvasAspect + 0.5,
    y: ry + 0.5,
  };
}

const THIRDS_INTERSECTIONS = [
  { x: 1 / 3, y: 1 / 3 },
  { x: 2 / 3, y: 1 / 3 },
  { x: 1 / 3, y: 2 / 3 },
  { x: 2 / 3, y: 2 / 3 },
];

/**
 * Pure 100-point grading function for 2.5D Composition Missions.
 *  1. Rule of Thirds placement (35 pts)
 *  2. Horizon level accuracy (25 pts)
 *  3. Framing & clutter-removal zoom (20 pts)
 *  4. Depth-of-field focus accuracy (20 pts)
 */
export function evaluateComposition(
  state: CompositionState,
  mission: CompositionMission,
  canvasAspect = 4 / 3,
  imageAspect = 16 / 9,
  overscan = 1.12
): CompositionEvaluation {
  const subjectScreenUv = sourceUvToScreenUv(
    mission.subjectUv.x,
    mission.subjectUv.y,
    state,
    canvasAspect,
    imageAspect,
    overscan
  );

  const inFrame =
    subjectScreenUv.x >= 0.08 &&
    subjectScreenUv.x <= 0.92 &&
    subjectScreenUv.y >= 0.08 &&
    subjectScreenUv.y <= 0.92;

  // 1. Rule of Thirds (35 pts) — distance to closest of the 4 intersections
  let minDist = Infinity;
  for (const pt of THIRDS_INTERSECTIONS) {
    const d = Math.hypot(subjectScreenUv.x - pt.x, subjectScreenUv.y - pt.y);
    if (d < minDist) minDist = d;
  }
  let thirdsScore = 0;
  if (!inFrame) {
    thirdsScore = 0;
  } else if (minDist <= 0.075) {
    thirdsScore = 35;
  } else {
    thirdsScore = Math.round(clamp(35 * (1 - (minDist - 0.075) / 0.28), 4, 35));
  }
  const thirdsPassed = thirdsScore >= 26;
  const thirdsTip = !inFrame
    ? '메인 피사체가 화면 밖으로 벗어났어요. 프레임을 옮겨 피사체를 담아주세요.'
    : thirdsPassed
      ? '피사체가 3분할 교차점에 안정적으로 자리 잡았어요!'
      : '피사체를 3분할 선이 만나는 4곳의 교차점 중 하나에 조금 더 가까이 맞춰보세요.';

  // 2. Horizon Level (25 pts) — |rollDeg| <= 1.5° is full marks
  const absRoll = Math.abs(state.rollDeg);
  let levelScore = 0;
  if (absRoll <= 1.5) {
    levelScore = 25;
  } else {
    levelScore = Math.round(clamp(25 * (1 - (absRoll - 1.5) / 10.5), 0, 25));
  }
  const levelPassed = absRoll <= 2.0;
  const rollDir = state.rollDeg < 0 ? '왼쪽' : '오른쪽';
  const levelTip = levelPassed
    ? '수평이 깔끔하게 맞아서 사진이 편안해 보여요!'
    : `수평이 ${rollDir}으로 약 ${Math.round(absRoll)}° 기울었어요. 중앙 수평계가 초록색이 되게 맞춰보세요.`;

  // 3. Framing & Clutter Removal Zoom (20 pts)
  let framingScore = 0;
  if (!inFrame) {
    framingScore = 2;
  } else if (state.zoom >= mission.recommendedZoom) {
    framingScore = 20;
  } else {
    framingScore = 8;
  }
  const framingPassed = inFrame && state.zoom >= mission.recommendedZoom;
  const framingTip = !inFrame
    ? '줌을 당긴 상태에서 피사체가 잘렸어요. 화면을 드래그해 피사체를 안으로 넣으세요.'
    : framingPassed
      ? `${state.zoom}x 배율로 주변 잡동사니를 깔끔하게 쳐냈어요!`
      : `${mission.recommendedZoom}x 이상으로 당겨 주변의 산만한 배경을 더 정리해 보세요.`;

  // 4. Focus Accuracy (20 pts) — |focusDepth - subjectDepth| <= 0.12 is full marks
  const focusDiff = Math.abs(state.focusDepth - mission.subjectDepth);
  let focusScore = 0;
  if (focusDiff <= 0.12) {
    focusScore = 20;
  } else {
    focusScore = Math.round(clamp(20 * (1 - (focusDiff - 0.12) / 0.45), 2, 20));
  }
  const focusPassed = focusDiff <= 0.14;
  const focusTip = focusPassed
    ? '메인 피사체에 초점이 정확히 맞고 배경이 부드럽게 날아갔어요!'
    : state.focusDepth < mission.subjectDepth
      ? '초점이 뒤쪽 배경에 맞았어요. 메인 피사체를 직접 탭해 초점을 당겨보세요.'
      : '초점이 피사체보다 너무 앞쪽에 있어요. 메인 피사체를 탭해 맞춰보세요.';

  const totalScore = clamp(thirdsScore + levelScore + framingScore + focusScore, 0, 100);
  const passed = totalScore >= 80 && inFrame;

  const criteria: CompositionCriterionResult[] = [
    {
      key: 'thirds',
      label: '3분할 구도 배치',
      score: thirdsScore,
      max: 35,
      passed: thirdsPassed,
      tip: thirdsTip,
    },
    {
      key: 'level',
      label: '수평 정확도 (Roll)',
      score: levelScore,
      max: 25,
      passed: levelPassed,
      tip: levelTip,
    },
    {
      key: 'framing',
      label: '줌 & 배경 정리',
      score: framingScore,
      max: 20,
      passed: framingPassed,
      tip: framingTip,
    },
    {
      key: 'focus',
      label: '피사체 초점 (AF)',
      score: focusScore,
      max: 20,
      passed: focusPassed,
      tip: focusTip,
    },
  ];

  const weakest = [...criteria].sort((a, b) => a.score / a.max - b.score / b.max)[0];
  const summary = passed
    ? '완벽한 인스타 감성 구도예요! 수평·3분할·배경 정리·아웃포커싱 4박자가 모두 맞았습니다.'
    : weakest.tip;

  return {
    totalScore,
    passed,
    title: passed ? '구도 미션 클리어!' : '조금만 더 다듬어볼까요?',
    summary,
    subjectScreenUv,
    criteria,
  };
}
