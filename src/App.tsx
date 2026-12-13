import { useCallback, useRef, useState } from 'react';
import {
  Box,
  Camera,
  Check,
  Compass,
  Crosshair,
  Focus,
  Grid3X3,
  MoveVertical,
  Sliders,
  Smartphone,
  Sun,
  Video,
} from 'lucide-react';
import {
  BackgroundStyle,
  CameraMode,
  CameraState,
  EvaluationResult,
  LENS_SPECS,
  MissionId,
  ViewMode,
  ZOOM_OPTIONS,
  ZoomLevel,
} from './types';
import { CAM_LIMITS, clamp } from './optics';
import { evaluateShot, MISSIONS } from './missions';
import {
  DESSERT_LIMITS,
  DessertCameraState,
  DessertEvaluation,
  evaluateStage1Dessert,
  STAGE1_INITIAL_DESSERT,
} from './dessertOptics';
import { VirtualViewfinder } from './components/VirtualViewfinder';
import { DessertVirtualViewfinder } from './components/DessertVirtualViewfinder';
import { DessertThreeHandle } from './components/DessertThreeScene';
import {
  LiveCameraHandle,
  LiveCameraViewfinder,
} from './components/LiveCameraViewfinder';
import { SimulatorCanvas } from './components/SimulatorCanvas';
import { DessertSimulatorCanvas } from './components/DessertSimulatorCanvas';
import { ResultModal } from './components/ResultModal';
import { DessertResultModal } from './components/DessertResultModal';
import {
  COMPOSITION_CONFIG,
  DepthCompositionHandle,
  DepthCompositionViewfinder,
} from './components/DepthCompositionViewfinder';
import { CompositionResultModal } from './components/CompositionResultModal';
import {
  CAFE_STAGE_MISSION,
  CompositionEvaluation,
  CompositionState,
  CompositionZoom,
  evaluateComposition,
} from './compositionScoring';
import { GyroReading, useGyroCamera } from './hooks/useGyroCamera';
import { useWebXRTracking, XRDeltaPose } from './hooks/useWebXRTracking';

type StageKey = 'dessert1' | 'depth25d' | 'mission1' | 'mission2';

const STAGE_LIST: { key: StageKey; badge: string; title: string; objective: string; defaultView: ViewMode }[] = [
  {
    key: 'dessert1',
    badge: 'Stage 1',
    title: '카페 디저트샷',
    objective: '2x 배율 + 45° 각도로 케이크와 라떼를 감성있게 담으세요',
    defaultView: 'side',
  },
  {
    key: 'depth25d',
    badge: '2.5D 구도',
    title: '구도 잡기 미션',
    objective: CAFE_STAGE_MISSION.title,
    defaultView: 'side',
  },
  {
    key: 'mission1',
    badge: 'Stage 2',
    title: '배경 압축 인물',
    objective: '뒤로 물러나 2x/3x로 당겨 인물을 가이드에 맞추세요',
    defaultView: 'top',
  },
  {
    key: 'mission2',
    badge: 'Stage 3',
    title: '8등신 로우앵글',
    objective: '카메라를 허리 아래로 낮추고 발끝을 하단선에 맞추세요',
    defaultView: 'side',
  },
];

const BG_ORDER: BackgroundStyle[] = ['photo', 'illust', 'vector'];

const LIVE_COACH_TIPS: Record<StageKey, string[]> = {
  dessert1: [
    '① 디저트에서 50~70cm 살짝 떨어지고 2x(52mm)를 선택하세요.',
    '② 스마트폰을 테이블 기준 45° 각도로 기울여 케이크 단면을 살리세요.',
    '③ 화면을 탭해 케이크에 초점을 맞추고 셔터를 누르세요.',
  ],
  depth25d: [
    '① 화면을 탭해 앞쪽 피사체 또는 뒤쪽 배경으로 초점을 옮겨보세요.',
    '② 자이로를 켜고 폰을 좌우·상하로 살짝 기울여 2.5D 시차를 체감하세요.',
    '③ 1x → 2x → 3x로 배율을 높이면 아웃포커싱이 더 깊어집니다.',
  ],
  mission1: [
    '① 피사체에서 3~5걸음 충분히 뒤로 물러나세요.',
    '② 아래 배율에서 2x(52mm) 또는 3x(77mm)를 선택하세요.',
    '③ 노란 점선 가이드에 피사체를 맞추고 셔터를 누르세요.',
  ],
  mission2: [
    '① 스마트폰을 내 허리~무릎 높이까지 낮춰 잡으세요.',
    '② 카메라를 살짝 위(+5°~+12°)로 기울여 수평계를 확인하세요.',
    '③ 발끝을 파란 하단 정렬 구간에 맞추고 촬영하세요.',
  ],
};

export function App() {
  const [cameraMode, setCameraMode] = useState<CameraMode>('sim');
  const [activeStage, setActiveStage] = useState<StageKey>('dessert1');
  const [viewMode, setViewMode] = useState<ViewMode>('side');

  // Stage 1 (Dessert) state
  const [dessertCam, setDessertCam] = useState<DessertCameraState>({
    ...STAGE1_INITIAL_DESSERT,
  });
  const [dessertResult, setDessertResult] = useState<DessertEvaluation | null>(null);

  // Stage 2 & 3 (Street Portrait) state
  const [cam, setCam] = useState<CameraState>({ ...MISSIONS.mission1.initialState });
  const [result, setResult] = useState<EvaluationResult | null>(null);

  // 2.5D Composition Mission state (starts deliberately tilted & cluttered)
  const [compState, setCompState] = useState<CompositionState>({
    ...CAFE_STAGE_MISSION.initialState,
  });
  const [compEvaluation, setCompEvaluation] = useState<CompositionEvaluation | null>(null);
  const compViewfinderRef = useRef<DepthCompositionHandle | null>(null);
  const compGyroOriginRef = useRef<{
    pitch0: number;
    roll0: number;
    basePanX: number;
    basePanY: number;
    baseRoll: number;
  } | null>(null);

  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [bgStyle, setBgStyle] = useState<BackgroundStyle>('photo');
  const [shutterFlashing, setShutterFlashing] = useState<boolean>(false);
  const [clearedStages, setClearedStages] = useState<Record<string, boolean>>({});
  const [recentShots, setRecentShots] = useState<string[]>([]);
  const [gyroEnabled, setGyroEnabled] = useState<boolean>(false);

  const liveCamRef = useRef<LiveCameraHandle | null>(null);
  const dessertThreeRef = useRef<DessertThreeHandle | null>(null);
  const appOverlayRef = useRef<HTMLDivElement | null>(null);
  const xrBaseDessertRef = useRef<DessertCameraState>({ ...STAGE1_INITIAL_DESSERT });
  const xrBaseStreetRef = useRef<CameraState>({ ...MISSIONS.mission1.initialState });

  const isDessertStage = activeStage === 'dessert1';
  const isDepthStage = activeStage === 'depth25d';
  const currentZoom: ZoomLevel = isDessertStage
    ? dessertCam.zoom
    : isDepthStage
      ? compState.zoom
      : cam.zoom;
  const currentExposure: number = isDessertStage ? dessertCam.exposure : cam.exposure;

  const handleXRPose = useCallback(
    (delta: XRDeltaPose) => {
      const yawRad = (delta.dYawDeg * Math.PI) / 180;
      const tanYaw = Math.tan(clamp(yawRad, -0.75, 0.75));

      if (isDessertStage) {
        const base = xrBaseDessertRef.current;
        // True 1:1 physical sync in centimeters:
        // - Moving hand forward/back (dz) changes distance 1:1 (1m = 100cm)
        // - Lifting hand up/down (dy) changes camera height/elevation over table
        // - Tilting wrist (dPitchDeg) pitches the viewfinder 1:1 like a real lens
        // - Turning wrist (dYawDeg) pans horizontally at exact optical FOV speed (dist * tan(yaw))
        const baseElevRad = (base.angleDeg * Math.PI) / 180;
        const baseY = base.distanceCm * Math.sin(baseElevRad);
        const baseZ = base.distanceCm * Math.cos(baseElevRad);

        const nextY = Math.max(8, baseY + delta.dy * 100);
        const nextZ = Math.max(8, baseZ + delta.dz * 100);
        const nextDist = Math.hypot(nextY, nextZ);
        const nextAngle = (Math.atan2(nextY, nextZ) * 180) / Math.PI;
        const nextOffsetX = base.offsetXCm + delta.dx * 100 - nextDist * tanYaw;

        setDessertCam((prev) => ({
          ...prev,
          distanceCm: clamp(nextDist, DESSERT_LIMITS.minDist, DESSERT_LIMITS.maxDist),
          offsetXCm: clamp(nextOffsetX, DESSERT_LIMITS.minOffsetX, DESSERT_LIMITS.maxOffsetX),
          angleDeg: clamp(nextAngle, DESSERT_LIMITS.minAngle, DESSERT_LIMITS.maxAngle),
          tiltOffsetDeg: clamp(delta.dPitchDeg, -35, 35),
        }));
      } else {
        const base = xrBaseStreetRef.current;
        // True 1:1 optical sync for street stages:
        // - Exact 1:1 wrist tilt (1.0x)
        // - Exact optical yaw pan (distance * tan(yaw))
        // - 1:1 vertical height (dy) & room-friendly depth (dz)
        const nextDist = clamp(base.distance + delta.dz * 1.2, CAM_LIMITS.minDist, CAM_LIMITS.maxDist);
        const nextOffsetX = base.offsetX + delta.dx - nextDist * tanYaw;

        setCam((prev) => ({
          ...prev,
          height: clamp(base.height + delta.dy, CAM_LIMITS.minHeight, CAM_LIMITS.maxHeight),
          distance: nextDist,
          offsetX: clamp(nextOffsetX, CAM_LIMITS.minOffsetX, CAM_LIMITS.maxOffsetX),
          tilt: clamp(base.tilt + delta.dPitchDeg, CAM_LIMITS.minTilt, CAM_LIMITS.maxTilt),
        }));
      }
    },
    [isDessertStage]
  );

  const {
    status: xrStatus,
    errorMsg: xrErrorMsg,
    start: startXR,
    stop: stopXR,
    recenter: recenterXR,
  } = useWebXRTracking({
    overlayRootRef: appOverlayRef,
    onPose: handleXRPose,
  });

  const isXRActive = xrStatus === 'active';

  const handleToggleXR = useCallback(async () => {
    if (xrStatus === 'active' || xrStatus === 'starting') {
      await stopXR();
      setDessertCam((prev) => ({ ...prev, tiltOffsetDeg: 0 }));
      return;
    }
    setGyroEnabled(false);
    xrBaseDessertRef.current = { ...dessertCam, tiltOffsetDeg: 0 };
    xrBaseStreetRef.current = { ...cam };
    await startXR();
  }, [cam, dessertCam, startXR, stopXR, xrStatus]);

  const handleRecenterXR = useCallback(() => {
    xrBaseDessertRef.current = { ...dessertCam };
    xrBaseStreetRef.current = { ...cam };
    recenterXR();
  }, [cam, dessertCam, recenterXR]);

  const handleGyroReading = useCallback(
    (reading: GyroReading) => {
      if (isDepthStage) {
        if (!compGyroOriginRef.current) {
          compGyroOriginRef.current = {
            pitch0: reading.portraitTiltDeg,
            roll0: reading.rollDeg,
            basePanX: compState.panX,
            basePanY: compState.panY,
            baseRoll: compState.rollDeg,
          };
        }
        const o = compGyroOriginRef.current;
        const dPitch = reading.portraitTiltDeg - o.pitch0;
        const dRoll = reading.rollDeg - o.roll0;
        setCompState((prev) => ({
          ...prev,
          panX: clamp(
            o.basePanX + reading.panNorm * 0.28,
            -COMPOSITION_CONFIG.panLimit,
            COMPOSITION_CONFIG.panLimit
          ),
          panY: clamp(
            o.basePanY + (dPitch / 22) * 0.25,
            -COMPOSITION_CONFIG.panLimit,
            COMPOSITION_CONFIG.panLimit
          ),
          rollDeg: clamp(
            o.baseRoll + dRoll,
            -COMPOSITION_CONFIG.rollLimit,
            COMPOSITION_CONFIG.rollLimit
          ),
        }));
      } else if (isDessertStage) {
        setDessertCam((prev) => ({
          ...prev,
          angleDeg: reading.dessertAngleDeg,
          offsetXCm: Number((reading.panNorm * 18).toFixed(1)),
        }));
      } else {
        setCam((prev) => ({
          ...prev,
          tilt: reading.portraitTiltDeg,
          offsetX: Number((reading.panNorm * 2.2).toFixed(2)),
        }));
      }
    },
    [compState.panX, compState.panY, compState.rollDeg, isDepthStage, isDessertStage]
  );

  const {
    status: gyroStatus,
    recenter: recenterGyroRaw,
    requestPermissionIfNeeded,
  } = useGyroCamera({
    enabled: gyroEnabled && cameraMode === 'sim',
    onReading: handleGyroReading,
  });

  const recenterGyro = useCallback(() => {
    compGyroOriginRef.current = null;
    recenterGyroRaw();
  }, [recenterGyroRaw]);

  const handleToggleGyro = useCallback(async () => {
    if (gyroEnabled) {
      setGyroEnabled(false);
      return;
    }
    if (xrStatus === 'active' || xrStatus === 'starting') {
      await stopXR();
    }
    const ok = await requestPermissionIfNeeded();
    if (ok) {
      setGyroEnabled(true);
    }
  }, [gyroEnabled, requestPermissionIfNeeded, stopXR, xrStatus]);

  const selectStage = useCallback(
    (stage: StageKey) => {
      setActiveStage(stage);
      const meta = STAGE_LIST.find((s) => s.key === stage)!;
      setViewMode(meta.defaultView);
      setResult(null);
      setDessertResult(null);

      if (stage === 'dessert1') {
        const init = { ...STAGE1_INITIAL_DESSERT };
        setDessertCam(init);
        xrBaseDessertRef.current = init;
      } else if (stage === 'depth25d') {
        compGyroOriginRef.current = null;
        setCompState({ ...CAFE_STAGE_MISSION.initialState });
        setCompEvaluation(null);
      } else {
        const init = { ...MISSIONS[stage].initialState };
        setCam(init);
        xrBaseStreetRef.current = init;
      }
      if (isXRActive) {
        recenterXR();
      }
    },
    [isXRActive, recenterXR]
  );

  const updateCam = useCallback((patch: Partial<CameraState>) => {
    setCam((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateDessertCam = useCallback((patch: Partial<DessertCameraState>) => {
    setDessertCam((prev) => ({ ...prev, tiltOffsetDeg: 0, ...patch }));
  }, []);

  const handleZoom = useCallback(
    (zoom: ZoomLevel) => {
      if (isDessertStage) {
        setDessertCam((prev) => ({ ...prev, zoom }));
      } else if (isDepthStage) {
        const validCompZoom: CompositionZoom = zoom <= 1 ? 1 : zoom === 2 ? 2 : 3;
        setCompState((prev) => ({ ...prev, zoom: validCompZoom }));
      } else {
        setCam((prev) => ({ ...prev, zoom }));
      }
    },
    [isDepthStage, isDessertStage]
  );

  const handleExposure = useCallback(
    (exposure: number) => {
      if (isDessertStage) {
        setDessertCam((prev) => ({ ...prev, exposure }));
      } else {
        setCam((prev) => ({ ...prev, exposure }));
      }
    },
    [isDessertStage]
  );

  const handleReset = useCallback(() => {
    if (isDessertStage) {
      const init = { ...STAGE1_INITIAL_DESSERT };
      setDessertCam(init);
      xrBaseDessertRef.current = init;
    } else if (isDepthStage) {
      compGyroOriginRef.current = null;
      setCompState({ ...CAFE_STAGE_MISSION.initialState });
      setCompEvaluation(null);
    } else {
      const init = { ...MISSIONS[activeStage as MissionId].initialState };
      setCam(init);
      xrBaseStreetRef.current = init;
    }
    if (isXRActive) {
      recenterXR();
    }
  }, [activeStage, isDepthStage, isDessertStage, isXRActive, recenterXR]);

  const handleCycleBgStyle = useCallback(() => {
    setBgStyle((prev) => BG_ORDER[(BG_ORDER.indexOf(prev) + 1) % BG_ORDER.length]);
  }, []);

  const handleShutter = useCallback(() => {
    setShutterFlashing(true);
    window.setTimeout(() => setShutterFlashing(false), 230);

    if (cameraMode === 'live') {
      const dataUrl = liveCamRef.current?.capturePhoto();
      if (!dataUrl) return;
      const measuredTilt = liveCamRef.current?.getMeasuredTilt() ?? 0;
      setRecentShots((prev) => [dataUrl, ...prev].slice(0, 4));

      const isTeleOk = currentZoom >= 2;
      const liveScore = isTeleOk ? 94 : 74;
      const liveEval: EvaluationResult = {
        score: liveScore,
        passed: liveScore >= 80,
        title: '실전 카메라 촬영 완료',
        feedback: isTeleOk
          ? `${LENS_SPECS[currentZoom].label} 망원 화각으로 왜곡 없이 깔끔하게 촬영했어요! 아래 버튼으로 저장할 수 있어요.`
          : '촬영 완료! 다음엔 살짝 떨어져서 2x 배율로 당겨 찍어보면 피사체 비율이 훨씬 정돈돼요.',
        breakdown: [
          {
            label: `선택 배율 (${LENS_SPECS[currentZoom].label})`,
            score: isTeleOk ? 50 : 30,
            max: 50,
            passed: isTeleOk,
          },
          {
            label: `노출 (EV ${currentExposure > 0 ? `+${currentExposure.toFixed(1)}` : currentExposure.toFixed(1)})`,
            score: 44,
            max: 50,
            passed: true,
          },
        ],
        beforeState: MISSIONS.mission1.initialState,
        afterState: { ...cam, zoom: currentZoom, exposure: currentExposure, tilt: measuredTilt },
        missionId: 'free',
        capturedImageUrl: dataUrl,
      };
      window.setTimeout(() => setResult(liveEval), 120);
      return;
    }

    if (isDessertStage) {
      const evaluated = evaluateStage1Dessert(dessertCam);
      const afterImageUrl = dessertThreeRef.current?.captureSnapshot(dessertCam) ?? undefined;
      const beforeImageUrl =
        dessertThreeRef.current?.captureSnapshot(STAGE1_INITIAL_DESSERT) ?? undefined;
      if (evaluated.passed) {
        setClearedStages((prev) => ({ ...prev, dessert1: true }));
      }
      window.setTimeout(
        () => setDessertResult({ ...evaluated, beforeImageUrl, afterImageUrl }),
        120
      );
      return;
    }

    if (isDepthStage) {
      const snapshotUrl = compViewfinderRef.current?.captureSnapshot() ?? undefined;
      const aspects = compViewfinderRef.current?.getAspects() ?? {
        canvasAspect: 4 / 3,
        imageAspect: 16 / 9,
      };
      const evaluated = evaluateComposition(
        compState,
        CAFE_STAGE_MISSION,
        aspects.canvasAspect,
        aspects.imageAspect,
        COMPOSITION_CONFIG.overscan
      );
      if (evaluated.passed) {
        setClearedStages((prev) => ({ ...prev, depth25d: true }));
      }
      window.setTimeout(() => setCompEvaluation({ ...evaluated, snapshotUrl }), 120);
      return;
    }

    const missionId = activeStage as MissionId;
    const evaluated = evaluateShot(missionId, cam);
    if (evaluated.passed) {
      setClearedStages((prev) => ({ ...prev, [activeStage]: true }));
    }
    window.setTimeout(() => setResult(evaluated), 120);
  }, [activeStage, cam, cameraMode, currentExposure, currentZoom, dessertCam, isDessertStage]);

  const stageMeta = STAGE_LIST.find((s) => s.key === activeStage)!;

  return (
    <div ref={appOverlayRef} className="min-h-dvh w-full">
      {/* Opaque child backdrop hides WebXR AR camera passthrough completely (since Chrome forces :xr-overlay root transparent) */}
      <div className="fixed inset-0 w-full h-full bg-zinc-950 flex justify-center items-center">
      {/* Mobile-first 430px centered container */}
      <div className="w-full max-w-[430px] h-dvh max-h-[932px] bg-zinc-950 flex flex-col border-x border-zinc-800/80 shadow-2xl overflow-hidden">
        {/* ================= TOP 45%: VIRTUAL OR LIVE VIEWFINDER ================= */}
        <section className="h-[45%] w-full shrink-0 border-b border-zinc-800 relative">
          {cameraMode === 'live' ? (
            <LiveCameraViewfinder
              ref={liveCamRef}
              zoom={currentZoom}
              exposure={currentExposure}
              showGrid={showGrid}
              onToggleGrid={() => setShowGrid((g) => !g)}
              onSwitchToSim={() => setCameraMode('sim')}
              activeMission={isDessertStage ? 'mission1' : (activeStage as MissionId)}
              shutterFlashing={shutterFlashing}
            />
          ) : isDepthStage ? (
            <div className="relative w-full h-full">
              <DepthCompositionViewfinder
                ref={compViewfinderRef}
                imageUrl={CAFE_STAGE_MISSION.imageUrl}
                fallbackImageUrl={CAFE_STAGE_MISSION.fallbackImageUrl}
                depthUrl={CAFE_STAGE_MISSION.depthUrl}
                state={compState}
                onChange={(patch) => setCompState((prev) => ({ ...prev, ...patch }))}
                showGrid={showGrid}
                shutterFlashing={shutterFlashing}
                className="w-full h-full"
              />
              {/* Top Overlay Bar for 2.5D Composition Mission */}
              <div className="pointer-events-none absolute top-0 inset-x-0 flex items-center justify-between px-2.5 py-2 bg-gradient-to-b from-black/75 via-black/35 to-transparent">
                <div className="flex items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[11px] font-semibold">
                    {compState.zoom}x · 2.5D 구도
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-black/65 text-sky-300 text-[10px] font-mono">
                    AF {compState.focusDepth.toFixed(2)}
                  </span>
                </div>
                <div className="pointer-events-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowGrid((g) => !g)}
                    aria-label="3분할 그리드 토글"
                    className={`p-1.5 rounded-full border transition-colors ${
                      showGrid
                        ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                        : 'bg-zinc-900/70 border-zinc-700/60 text-zinc-400'
                    }`}
                  >
                    <Grid3X3 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ) : isDessertStage ? (
            <DessertVirtualViewfinder
              ref={dessertThreeRef}
              cam={dessertCam}
              showGrid={showGrid}
              onToggleGrid={() => setShowGrid((g) => !g)}
              onReset={handleReset}
              onSwitchToLive={() => setCameraMode('live')}
              onUpdateCam={updateDessertCam}
              shutterFlashing={shutterFlashing}
            />
          ) : (
            <VirtualViewfinder
              cam={cam}
              showGrid={showGrid}
              onToggleGrid={() => setShowGrid((g) => !g)}
              bgStyle={bgStyle}
              onCycleBgStyle={handleCycleBgStyle}
              onReset={handleReset}
              onSwitchToLive={() => setCameraMode('live')}
              onUpdateCam={updateCam}
              activeMission={activeStage as MissionId}
              shutterFlashing={shutterFlashing}
            />
          )}
        </section>

        {/* ================= BOTTOM 55%: SIMULATOR OR LIVE CONTROLLER ================= */}
        <section className="h-[55%] w-full flex flex-col bg-zinc-950 px-3 pt-2 pb-2.5 gap-2 overflow-hidden">
          {/* Stage Selector + View Switcher */}
          <div className="flex items-center justify-between gap-1.5 shrink-0">
            <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded-lg border border-zinc-800">
              {STAGE_LIST.map((stage) => {
                const isActive = activeStage === stage.key;
                const isCleared = Boolean(clearedStages[stage.key]);
                return (
                  <button
                    key={stage.key}
                    type="button"
                    onClick={() => selectStage(stage.key)}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                      isActive
                        ? 'bg-amber-400 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {isCleared && (
                      <Check
                        className={`w-3 h-3 ${isActive ? 'text-zinc-950' : 'text-emerald-400'}`}
                      />
                    )}
                    {stage.badge}
                  </button>
                );
              })}
            </div>

            {cameraMode === 'sim' ? (
              <div className="flex items-center gap-0.5 bg-zinc-900 p-0.5 rounded-lg border border-sky-500/25">
                <button
                  type="button"
                  onClick={() => setViewMode('side')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                    viewMode === 'side'
                      ? 'bg-sky-500/25 text-sky-300'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <MoveVertical className="w-3 h-3" />
                  측면도
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('top')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                    viewMode === 'top'
                      ? 'bg-sky-500/25 text-sky-300'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Compass className="w-3 h-3" />
                  평면도
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setCameraMode('sim')}
                className="px-2.5 py-1 rounded-lg bg-sky-500/15 border border-sky-500/35 text-sky-300 text-[11px] font-semibold flex items-center gap-1 hover:bg-sky-500/25 transition-colors"
              >
                <Sliders className="w-3 h-3" />
                도면 연습
              </button>
            )}
          </div>

          {/* One-line compact stage objective + Gyro sensor control */}
          <div className="shrink-0 flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-zinc-900/90 border border-zinc-800/90 text-[11px]">
            <div className="flex items-center min-w-0">
              <span className="font-semibold text-amber-300 shrink-0 mr-1.5">
                {stageMeta.title}
              </span>
              <span className="text-zinc-300 truncate">{stageMeta.objective}</span>
            </div>

            {cameraMode === 'sim' && (
              <div className="flex items-center gap-1 shrink-0">
                {((gyroEnabled && gyroStatus === 'active') || isXRActive) && (
                  <button
                    type="button"
                    onClick={isXRActive ? handleRecenterXR : recenterGyro}
                    title="현재 위치 영점 재설정"
                    className="p-1 rounded-md bg-zinc-800 hover:bg-zinc-700 text-emerald-300 transition-colors"
                  >
                    <Crosshair className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleToggleXR()}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1 border transition-colors ${
                    isXRActive
                      ? 'bg-violet-500/25 border-violet-400/70 text-violet-200'
                      : xrStatus === 'starting'
                        ? 'bg-violet-500/15 border-violet-400/40 text-violet-300'
                        : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:text-white'
                  }`}
                >
                  <Box className="w-3 h-3" />
                  {isXRActive ? '3D ON' : xrStatus === 'starting' ? '준비중' : '3D 공간'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleGyro()}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1 border transition-colors ${
                    gyroEnabled
                      ? gyroStatus === 'unsupported'
                        ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                        : 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                      : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3 h-3" />
                  {gyroEnabled
                    ? gyroStatus === 'active'
                      ? '자이로'
                      : gyroStatus === 'unsupported'
                        ? '없음'
                        : '연결'
                    : '자이로'}
                </button>
              </div>
            )}
          </div>

          {cameraMode === 'sim' && (isXRActive || xrErrorMsg) && (
            <div
              className={`shrink-0 px-2.5 py-1 rounded-md text-[10px] flex items-center justify-between ${
                xrErrorMsg && !isXRActive
                  ? 'bg-rose-500/10 border border-rose-500/30 text-rose-300'
                  : 'bg-violet-500/15 border border-violet-400/40 text-violet-200'
              }`}
            >
              <span>
                {xrErrorMsg && !isXRActive
                  ? xrErrorMsg
                  : isDessertStage
                    ? '3D 공간 추적 중 · 폰을 실제로 들어올리거나 앞뒤·좌우로 움직여보세요!'
                    : '3D 공간 추적 중 · 폰을 허리 아래로 내리거나 뒤로 걸어가 보세요!'}
              </span>
            </div>
          )}

          {gyroEnabled && cameraMode === 'sim' && (
            <div
              className={`shrink-0 px-2.5 py-1 rounded-md text-[10px] flex items-center justify-between ${
                gyroStatus === 'unsupported'
                  ? 'bg-rose-500/10 border border-rose-500/30 text-rose-300'
                  : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
              }`}
            >
              <span>
                {gyroStatus === 'unsupported'
                  ? '자이로 센서가 감지되지 않습니다. 스마트폰(HTTPS)에서 이용해 주세요.'
                  : isDessertStage
                    ? '폰을 실제로 기울여 각도(45°)·좌우를 맞추고, 아래 도면에서 거리만 드래그하세요!'
                    : '폰을 실제로 기울여 틸트·좌우를 맞추고, 아래 도면에서 거리·높이를 드래그하세요!'}
              </span>
            </div>
          )}

          {/* Middle Workspace */}
          {cameraMode === 'sim' ? (
            isDepthStage ? (
              /* 2.5D Composition Mission Controls (Roll, Focus, Recenter, Dev Hint) */
              <div className="flex-1 min-h-0 flex flex-col justify-between gap-2 rounded-xl border border-sky-500/25 bg-[#060d18] p-3 overflow-y-auto">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                    <Focus className="w-3.5 h-3.5" />
                    구도 4박자 체크
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={recenterGyro}
                      className="px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-emerald-300 text-[10px] font-semibold flex items-center gap-1"
                    >
                      <Crosshair className="w-3 h-3" />
                      영점 맞추기
                    </button>
                    <button
                      type="button"
                      onClick={handleReset}
                      className="px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 text-[10px] font-semibold"
                    >
                      초기화
                    </button>
                  </div>
                </div>

                {/* Live Roll Level Slider */}
                <div className="px-3 py-2 rounded-lg bg-zinc-900/90 border border-emerald-500/25 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-300 font-semibold">수평 조절 (Roll)</span>
                    <span
                      className={`font-mono font-bold ${
                        Math.abs(compState.rollDeg) <= COMPOSITION_CONFIG.levelToleranceDeg
                          ? 'text-emerald-400'
                          : 'text-amber-300'
                      }`}
                    >
                      {compState.rollDeg > 0
                        ? `+${compState.rollDeg.toFixed(1)}°`
                        : `${compState.rollDeg.toFixed(1)}°`}
                      {Math.abs(compState.rollDeg) <= COMPOSITION_CONFIG.levelToleranceDeg
                        ? ' · 수평!'
                        : ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    className="cam-slider w-full"
                    min={-COMPOSITION_CONFIG.rollLimit}
                    max={COMPOSITION_CONFIG.rollLimit}
                    step={0.5}
                    value={compState.rollDeg}
                    onChange={(e) =>
                      setCompState((prev) => ({
                        ...prev,
                        rollDeg: parseFloat(e.target.value),
                      }))
                    }
                  />
                </div>

                {/* Focus Depth Slider (synced with Tap-to-Focus) */}
                <div className="px-3 py-2 rounded-lg bg-zinc-900/90 border border-amber-400/25 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-300 font-semibold">초점 깊이 (화면 탭 AF)</span>
                    <span className="font-mono text-amber-300 font-bold">
                      {compState.focusDepth.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    className="cam-slider w-full"
                    min={0.05}
                    max={0.95}
                    step={0.01}
                    value={compState.focusDepth}
                    onChange={(e) =>
                      setCompState((prev) => ({
                        ...prev,
                        focusDepth: parseFloat(e.target.value),
                      }))
                    }
                  />
                </div>

                <p className="text-[10px] text-zinc-400 leading-snug">
                  드래그로 3분할 배치 · 수평 0° 맞추기 · 2x/3x 줌 · 피사체 탭(AF) 후 셔터!{' '}
                  <span className="text-sky-400/80">(Dev: Shift+클릭으로 UV/깊이 추출)</span>
                </p>
              </div>
            ) : isDessertStage ? (
              <div className="flex-1 min-h-0">
                <DessertSimulatorCanvas
                  cam={dessertCam}
                  viewMode={viewMode}
                  onChange={updateDessertCam}
                />
              </div>
            ) : (
              <>
                <div className="flex-1 min-h-0">
                  <SimulatorCanvas cam={cam} viewMode={viewMode} onChange={updateCam} />
                </div>
                {viewMode === 'side' && (
                  <div className="shrink-0 grid grid-cols-2 gap-2.5 px-2.5 py-1.5 rounded-lg bg-zinc-900/90 border border-sky-500/20">
                    <label className="flex flex-col gap-0.5">
                      <div className="flex justify-between text-[10px] font-mono text-sky-300">
                        <span className="font-sans text-zinc-400">높이</span>
                        <span>{cam.height.toFixed(2)}m</span>
                      </div>
                      <input
                        type="range"
                        className="cam-slider w-full"
                        min={CAM_LIMITS.minHeight}
                        max={CAM_LIMITS.maxHeight}
                        step={0.02}
                        value={cam.height}
                        onChange={(e) => updateCam({ height: parseFloat(e.target.value) })}
                      />
                    </label>
                    <label className="flex flex-col gap-0.5">
                      <div className="flex justify-between text-[10px] font-mono text-amber-300">
                        <span className="font-sans text-zinc-400">틸트</span>
                        <span>
                          {Math.round(cam.tilt) > 0
                            ? `+${Math.round(cam.tilt)}°`
                            : `${Math.round(cam.tilt)}°`}
                        </span>
                      </div>
                      <input
                        type="range"
                        className="cam-slider w-full"
                        min={CAM_LIMITS.minTilt}
                        max={CAM_LIMITS.maxTilt}
                        step={1}
                        value={cam.tilt}
                        onChange={(e) => updateCam({ tilt: parseInt(e.target.value, 10) })}
                      />
                    </label>
                  </div>
                )}
              </>
            )
          ) : (
            <div className="flex-1 min-h-0 flex flex-col justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 overflow-y-auto">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                    <Video className="w-3.5 h-3.5" />
                    실전 카메라 가이드
                  </span>
                  <span className="text-[10px] text-zinc-400">
                    화면 탭으로 초점 · 셔터로 촬영
                  </span>
                </div>
                <ul className="space-y-1.5 text-[11px] text-zinc-200 leading-snug">
                  {LIVE_COACH_TIPS[activeStage].map((tip) => (
                    <li
                      key={tip}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-950/70 border border-zinc-800/80"
                    >
                      {tip}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="px-3 py-2 rounded-lg bg-zinc-950/80 border border-amber-400/20 flex items-center gap-2.5">
                <Sun className="w-4 h-4 text-amber-300 shrink-0" />
                <span className="text-[11px] text-zinc-400 shrink-0">노출 EV</span>
                <input
                  type="range"
                  className="cam-slider flex-1"
                  min={-2}
                  max={2}
                  step={0.1}
                  value={currentExposure}
                  onChange={(e) => handleExposure(parseFloat(e.target.value))}
                />
                <span className="text-[11px] font-mono text-amber-300 w-9 text-right">
                  {currentExposure > 0
                    ? `+${currentExposure.toFixed(1)}`
                    : currentExposure.toFixed(1)}
                </span>
              </div>

              {recentShots.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-zinc-400 shrink-0 mr-1">최근 촬영</span>
                  {recentShots.map((url, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        setResult({
                          score: 95,
                          passed: true,
                          title: '촬영한 사진 보기',
                          feedback: '저장 버튼을 눌러 기기에 사진으로 보관할 수 있어요.',
                          breakdown: [],
                          beforeState: MISSIONS.mission1.initialState,
                          afterState: cam,
                          missionId: 'free',
                          capturedImageUrl: url,
                        })
                      }
                      className="w-11 h-9 rounded-md overflow-hidden border border-zinc-700 hover:border-amber-400 transition-colors shrink-0"
                    >
                      <img src={url} alt={`촬영 ${idx + 1}`} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Bottom Camera Controls: Zoom Selector + Shutter Button */}
          <div className="shrink-0 flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1 bg-zinc-900 p-1 rounded-full border border-zinc-800">
              {ZOOM_OPTIONS.map((z) => {
                const spec = LENS_SPECS[z];
                const active = currentZoom === z;
                return (
                  <button
                    key={z}
                    type="button"
                    onClick={() => handleZoom(z)}
                    className={`px-2.5 py-1.5 rounded-full flex flex-col items-center leading-none transition-all ${
                      active
                        ? 'bg-amber-400 text-zinc-950 font-bold shadow-sm'
                        : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
                    }`}
                  >
                    <span className="text-[11px]">{spec.label}</span>
                    <span
                      className={`text-[9px] font-mono mt-0.5 ${
                        active ? 'text-zinc-900/80' : 'text-zinc-500'
                      }`}
                    >
                      {spec.mm}mm
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleShutter}
              aria-label="촬영하기"
              className={`group relative w-14 h-14 rounded-full border-[3px] p-1 flex items-center justify-center active:scale-95 transition-transform shrink-0 ${
                cameraMode === 'live' ? 'border-rose-400' : 'border-white/90'
              }`}
            >
              <span className="w-full h-full rounded-full bg-white group-hover:bg-amber-300 transition-colors flex items-center justify-center">
                <Camera className="w-5 h-5 text-zinc-950" />
              </span>
            </button>
          </div>
        </section>
      </div>

      {/* 2.5D Composition Mission Scoring Modal */}
      {compEvaluation && (
        <CompositionResultModal
          evaluation={compEvaluation}
          onClose={() => setCompEvaluation(null)}
          onRetry={() => {
            setCompEvaluation(null);
            handleReset();
          }}
        />
      )}

      {/* Stage 1 Dessert Instagram Feed Clear Modal */}
      {dessertResult && (
        <DessertResultModal
          result={dessertResult}
          onClose={() => setDessertResult(null)}
          onRetry={() => setDessertResult(null)}
          onNextStage={() => selectStage('mission1')}
        />
      )}

      {/* Stage 2/3 & Live Capture Modal */}
      {result && (
        <ResultModal
          result={result}
          bgStyle={bgStyle}
          onClose={() => setResult(null)}
          onRetry={() => setResult(null)}
          onNextMission={
            activeStage === 'mission1'
              ? () => selectStage('mission2')
              : undefined
          }
        />
      )}
      </div>
    </div>
  );
}

export default App;
