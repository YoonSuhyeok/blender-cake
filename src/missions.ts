import {
  CameraState,
  EvaluationResult,
  MissionConfig,
  MissionId,
  ScoreBreakdownItem,
} from './types';
import { getSubjectMetrics, VF_CX, VF_WIDTH } from './optics';

export const MISSIONS: Record<MissionId, MissionConfig> = {
  mission1: {
    id: 'mission1',
    shortTitle: '미션 1',
    title: '배경 압축 체험',
    objective: '뒤로 물러나 2x/3x로 당겨 인물을 가이드에 맞추세요',
    defaultViewMode: 'top',
    initialState: {
      distance: 2.3,
      offsetX: 0,
      height: 1.25,
      tilt: -2,
      zoom: 1,
      exposure: 0,
      aperture: 5.6,
    },
  },
  mission2: {
    id: 'mission2',
    shortTitle: '미션 2',
    title: '비율 좋은 로우앵글',
    objective: '카메라를 허리 아래로 낮추고 발끝을 하단선에 맞추세요',
    defaultViewMode: 'side',
    initialState: {
      distance: 2.7,
      offsetX: 0,
      height: 1.65,
      tilt: -7,
      zoom: 1,
      exposure: 0,
      aperture: 5.6,
    },
  },
  free: {
    id: 'free',
    shortTitle: '자유 모드',
    title: '자유 촬영 시뮬레이터',
    objective: '거리·배율·높이·기울기를 자유롭게 조작해보세요',
    defaultViewMode: 'top',
    initialState: {
      distance: 2.6,
      offsetX: 0,
      height: 1.35,
      tilt: 0,
      zoom: 1,
      exposure: 0,
      aperture: 2.8,
    },
  },
};

export function evaluateShot(
  missionId: MissionId,
  cam: CameraState
): EvaluationResult {
  const beforeState = MISSIONS[missionId].initialState;
  const metrics = getSubjectMetrics(cam);

  if (missionId === 'mission1') {
    return evaluateMission1(cam, beforeState, metrics);
  }
  if (missionId === 'mission2') {
    return evaluateMission2(cam, beforeState, metrics);
  }
  return evaluateFreeMode(cam, beforeState, metrics);
}

function evaluateMission1(
  cam: CameraState,
  beforeState: CameraState,
  m: ReturnType<typeof getSubjectMetrics>
): EvaluationResult {
  // 1. Zoom lens (35 pts): 2x or 3x gets full marks
  let zoomScore = 0;
  if (cam.zoom === 3) zoomScore = 35;
  else if (cam.zoom === 2) zoomScore = 33;
  else if (cam.zoom === 1) zoomScore = 8;
  else zoomScore = 0;

  // 2. Distance pulled back (30 pts)
  // Good distance is >= 3.8m for 2x or >= 5.2m for 3x
  const idealMinDist = cam.zoom === 3 ? 5.2 : 3.8;
  let distScore = 0;
  if (cam.distance >= idealMinDist) {
    distScore = 30;
  } else if (cam.distance > 2.3) {
    distScore = Math.round(((cam.distance - 2.3) / (idealMinDist - 2.3)) * 30);
  }

  // 3. Subject height fits guide box (25 pts): target heightRatio ~ 0.52 ~ 0.78
  let sizeScore = 0;
  if (m.heightRatio >= 0.54 && m.heightRatio <= 0.76 && !m.isHeadCutOff && !m.isFeetCutOff) {
    sizeScore = 25;
  } else if (m.heightRatio >= 0.42 && m.heightRatio <= 0.88) {
    const distFromRange =
      m.heightRatio < 0.54 ? 0.54 - m.heightRatio : m.heightRatio - 0.76;
    sizeScore = Math.max(8, Math.round(25 - distFromRange * 95));
  } else {
    sizeScore = 4;
  }

  // 4. Centering (10 pts)
  const offsetNorm = Math.abs(m.centerU - VF_CX) / (VF_WIDTH * 0.5);
  const centerScore =
    offsetNorm <= 0.16 ? 10 : Math.max(0, Math.round(10 - (offsetNorm - 0.16) * 28));

  const score = Math.min(100, zoomScore + distScore + sizeScore + centerScore);
  const passed = score >= 80 && (cam.zoom === 2 || cam.zoom === 3);

  const breakdown: ScoreBreakdownItem[] = [
    { label: '망원 화각 (2x/3x)', score: zoomScore, max: 35, passed: zoomScore >= 30 },
    { label: '촬영 거리 확보', score: distScore, max: 30, passed: distScore >= 24 },
    { label: '인물 가이드 맞춤', score: sizeScore, max: 25, passed: sizeScore >= 18 },
    { label: '수평 중앙 구도', score: centerScore, max: 10, passed: centerScore >= 7 },
  ];

  let feedback = '';
  if (passed) {
    feedback =
      cam.zoom === 3
        ? '완벽해요! 뒤로 충분히 물러나 3x 망원으로 촬영하니 좌우의 복잡한 배경이 깔끔하게 정리되고 배경이 웅장하게 압축됐어요.'
        : '좋아요! 거리를 벌리고 2x 배율로 당겨 찍으니 인물 크기는 유지되면서 불필요한 주변 배경이 자연스럽게 정리됐어요.';
  } else if (cam.zoom < 2) {
    feedback =
      '아직 광각(0.5x/1x) 상태라 배경이 넓고 산만하게 담겼어요. 카메라를 뒤로 쭉 빼고 2x 또는 3x로 전환해보세요!';
  } else if (m.heightRatio > 0.82 || m.isHeadCutOff || m.isFeetCutOff) {
    feedback =
      '배율은 잘 골랐지만 카메라가 너무 가까워 인물이 크게 잘렸어요. 평면도에서 카메라를 더 뒤로 이동해보세요.';
  } else if (m.heightRatio < 0.48) {
    feedback =
      '배경 정리는 좋지만 인물이 가이드보다 작게 찍혔어요. 조금 더 다가가거나 3x 배율로 당겨보세요.';
  } else if (centerScore < 7) {
    feedback =
      '인물이 화면 한쪽으로 치우쳤어요. 평면도에서 카메라를 중앙선 근처로 맞춰보세요.';
  } else {
    feedback =
      '거리를 조금 더 뒤로 확보하고 인물이 점선 가이드 안에 들어오도록 미세 조정해보세요.';
  }

  return {
    score,
    passed,
    title: passed ? '배경 압축 성공!' : '조금만 더 다듬어볼까요?',
    feedback,
    breakdown,
    beforeState,
    afterState: { ...cam },
    missionId: 'mission1',
  };
}

function evaluateMission2(
  cam: CameraState,
  beforeState: CameraState,
  m: ReturnType<typeof getSubjectMetrics>
): EvaluationResult {
  // 1. Low camera height (35 pts): ideal 0.55m ~ 1.05m (허리~가슴 아래)
  let heightScore = 0;
  if (cam.height >= 0.55 && cam.height <= 1.05) {
    heightScore = 35;
  } else if (cam.height < 0.55) {
    heightScore = 28; // very low is still okay
  } else if (cam.height <= 1.35) {
    heightScore = Math.round(((1.35 - cam.height) / 0.3) * 28);
  } else {
    heightScore = 4;
  }

  // 2. Slight upward tilt (25 pts): ideal +3° ~ +14°
  let tiltScore = 0;
  if (cam.tilt >= 3 && cam.tilt <= 14) {
    tiltScore = 25;
  } else if (cam.tilt > 14 && cam.tilt <= 19) {
    tiltScore = 18;
  } else if (cam.tilt >= 0 && cam.tilt < 3) {
    tiltScore = 14;
  } else {
    tiltScore = 4;
  }

  // 3. Feet near bottom guide (25 pts): ideal feetRatioFromTop in [0.68, 0.94] (near lower third / bottom line)
  let feetScore = 0;
  if (!m.isFeetCutOff && m.feetRatioFromTop >= 0.72 && m.feetRatioFromTop <= 0.94) {
    feetScore = 25;
  } else if (!m.isFeetCutOff && m.feetRatioFromTop >= 0.62 && m.feetRatioFromTop < 0.72) {
    feetScore = 16;
  } else if (m.isFeetCutOff) {
    feetScore = 5;
  } else {
    feetScore = 8;
  }

  // 4. Headroom & full body framing (15 pts)
  let frameScore = 0;
  if (!m.isHeadCutOff && !m.isFeetCutOff && m.heightRatio >= 0.38 && m.headRatioFromTop >= 0.1) {
    frameScore = 15;
  } else if (!m.isHeadCutOff && !m.isFeetCutOff) {
    frameScore = 10;
  } else {
    frameScore = 3;
  }

  const score = Math.min(100, heightScore + tiltScore + feetScore + frameScore);
  const passed = score >= 80 && cam.height <= 1.12 && !m.isFeetCutOff && !m.isHeadCutOff;

  const breakdown: ScoreBreakdownItem[] = [
    { label: '낮은 카메라 높이', score: heightScore, max: 35, passed: heightScore >= 28 },
    { label: '위로 틸트 각도', score: tiltScore, max: 25, passed: tiltScore >= 18 },
    { label: '발끝 하단 정렬', score: feetScore, max: 25, passed: feetScore >= 20 },
    { label: '전신 여백 확보', score: frameScore, max: 15, passed: frameScore >= 12 },
  ];

  let feedback = '';
  if (passed) {
    feedback =
      '멋진 로우앵글이에요! 카메라를 허리 아래로 낮추고 살짝 올려 찍어 다리 비율이 길어 보이고 위쪽 공간도 시원하게 살았어요.';
  } else if (cam.height > 1.12) {
    feedback =
      '카메라 높이가 아직 높아요(눈높이). 측면도에서 카메라를 허리~무릎 높이(0.6~1.0m)까지 쭉 내려보세요!';
  } else if (m.isFeetCutOff) {
    feedback =
      '발끝이 화면 아래로 잘렸어요! 틸트 각도를 조금 낮추거나 평면도에서 한 걸음만 뒤로 물러나보세요.';
  } else if (cam.tilt < 3) {
    feedback =
      '높이는 잘 낮췄어요! 이제 카메라를 위쪽(+4° ~ +12°)으로 살짝 기울여 발끝을 하단선 근처에 놓아보세요.';
  } else if (m.isHeadCutOff) {
    feedback =
      '머리가 위쪽으로 잘렸어요. 틸트를 조금 줄이거나 거리를 살짝 넓혀 전신이 여유 있게 들어오게 해보세요.';
  } else {
    feedback =
      '발끝이 화면 중앙에 너무 떠 있어요. 틸트 각도를 살짝 올려 발끝이 하단 3분할선 아래쪽에 오도록 맞춰보세요.';
  }

  return {
    score,
    passed,
    title: passed ? '인생 비율 로우앵글 완성!' : '조금만 더 조정해보세요',
    feedback,
    breakdown,
    beforeState,
    afterState: { ...cam },
    missionId: 'mission2',
  };
}

function evaluateFreeMode(
  cam: CameraState,
  beforeState: CameraState,
  m: ReturnType<typeof getSubjectMetrics>
): EvaluationResult {
  const isTele = cam.zoom >= 2 && cam.distance >= 3.5;
  const isLowAngle = cam.height <= 1.05 && cam.tilt >= 3;
  const wellFramed = !m.isHeadCutOff && !m.isFeetCutOff && m.heightRatio >= 0.35;

  const score = Math.min(
    100,
    (wellFramed ? 60 : 35) + (isTele ? 20 : 10) + (isLowAngle ? 20 : 10)
  );

  let feedback = '자연스러운 구도로 촬영되었어요.';
  if (isTele && isLowAngle) {
    feedback =
      '망원 배경 압축과 로우앵글을 동시에 활용했어요! 배경은 깔끔하고 인물 비율은 길어 보이는 프로 구도입니다.';
  } else if (isTele) {
    feedback =
      '망원 화각과 충분한 거리 덕분에 배경이 큼직하고 깔끔하게 압축되었어요.';
  } else if (isLowAngle) {
    feedback =
      '낮은 카메라 위치와 상향 틸트로 다리가 길어 보이는 시원한 로우앵글이 연출되었어요.';
  } else if (cam.zoom === 0.5) {
    feedback =
      '초광각(0.5x) 특유의 넓은 시야와 강한 원근감이 강조되었어요. 배경을 시원하게 담을 때 좋아요.';
  }

  return {
    score,
    passed: wellFramed,
    title: '자유 촬영 완료',
    feedback,
    breakdown: [
      { label: '전신 프레이밍', score: wellFramed ? 60 : 35, max: 60, passed: wellFramed },
      { label: '배경 압축 효과', score: isTele ? 20 : 10, max: 20, passed: isTele },
      { label: '로우앵글 비율', score: isLowAngle ? 20 : 10, max: 20, passed: isLowAngle },
    ],
    beforeState,
    afterState: { ...cam },
    missionId: 'free',
  };
}
