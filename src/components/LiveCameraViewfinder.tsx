import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Grid3X3,
  RefreshCw,
  Sliders,
  Sun,
  SwitchCamera,
} from 'lucide-react';
import { LENS_SPECS, MissionId, ZoomLevel } from '../types';

export interface LiveCameraHandle {
  capturePhoto: () => string | null;
  getMeasuredTilt: () => number;
}

interface LiveCameraViewfinderProps {
  zoom: ZoomLevel;
  exposure: number;
  showGrid: boolean;
  onToggleGrid: () => void;
  onSwitchToSim: () => void;
  activeMission: MissionId;
  shutterFlashing: boolean;
}

export const LiveCameraViewfinder = forwardRef<LiveCameraHandle, LiveCameraViewfinderProps>(
  (
    {
      zoom,
      exposure,
      showGrid,
      onToggleGrid,
      onSwitchToSim,
      activeMission,
      shutterFlashing,
    },
    ref
  ) => {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const containerRef = useRef<HTMLDivElement | null>(null);

    const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
    const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    const [errorMsg, setErrorMsg] = useState<string>('');
    const [hardwareZoomActive, setHardwareZoomActive] = useState<boolean>(false);
    const [deviceTilt, setDeviceTilt] = useState<number>(0);
    const [hasGyro, setHasGyro] = useState<boolean>(false);
    const [focusBox, setFocusBox] = useState<{ x: number; y: number; key: number } | null>(null);

    const stopStream = useCallback(() => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    }, []);

    const startCamera = useCallback(
      async (mode: 'environment' | 'user', isCancelled?: () => boolean) => {
        stopStream();
        setStatus('loading');
        setErrorMsg('');
        setHardwareZoomActive(false);

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          setStatus('error');
          setErrorMsg(
            '이 브라우저에서는 카메라 API를 지원하지 않거나 HTTPS 보안 연결이 필요합니다.'
          );
          return;
        }

        try {
          let stream: MediaStream;
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: { ideal: mode },
                width: { ideal: 1920 },
                height: { ideal: 1080 },
              },
              audio: false,
            });
          } catch {
            // Fallback for desktops without environment/user preference
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          }

          if (isCancelled?.()) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }

          streamRef.current = stream;
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            try {
              await videoRef.current.play();
            } catch {
              // Ignore benign autoplay/interrupt errors when video is already playing
            }
          }
          if (!isCancelled?.()) {
            setStatus('ready');
          }
        } catch (err) {
          if (isCancelled?.()) return;
          setStatus('error');
          const name = err instanceof Error ? err.name : '';
          if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
            setErrorMsg('카메라 권한이 거부되었습니다. 브라우저 주소창에서 카메라 권한을 허용해주세요.');
          } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
            setErrorMsg('연결된 카메라를 찾을 수 없습니다. 모바일 기기나 웹캠이 있는 환경에서 이용해주세요.');
          } else {
            setErrorMsg('카메라를 시작할 수 없습니다. 다른 앱이 카메라를 사용 중인지 확인해주세요.');
          }
        }
      },
      [stopStream]
    );

    // Start camera on mount or facingMode change (React StrictMode safe)
    useEffect(() => {
      let cancelled = false;
      void startCamera(facingMode, () => cancelled);
      return () => {
        cancelled = true;
        stopStream();
      };
    }, [facingMode, startCamera, stopStream]);

    // Apply hardware zoom if supported by the device camera track
    useEffect(() => {
      const track = streamRef.current?.getVideoTracks()[0];
      if (!track || status !== 'ready') return;
      const caps = (track.getCapabilities?.() ?? {}) as {
        zoom?: { min: number; max: number };
      };
      if (caps.zoom) {
        const clampedZoom = Math.max(caps.zoom.min, Math.min(caps.zoom.max, zoom));
        track
          .applyConstraints({
            advanced: [{ zoom: clampedZoom } as MediaTrackConstraintSet],
          })
          .then(() => setHardwareZoomActive(true))
          .catch(() => setHardwareZoomActive(false));
      } else {
        setHardwareZoomActive(false);
      }
    }, [zoom, status]);

    // Listen to mobile DeviceOrientation for real-time tilt horizon level
    useEffect(() => {
      const handleOrientation = (e: DeviceOrientationEvent) => {
        if (typeof e.beta === 'number') {
          setHasGyro(true);
          // Portrait upright phone has beta ~ 90°. Tilting up -> beta > 90° (+), down -> beta < 90° (-)
          const tiltDeg = Math.max(-30, Math.min(30, Math.round(e.beta - 90)));
          setDeviceTilt(tiltDeg);
        }
      };
      window.addEventListener('deviceorientation', handleOrientation);
      return () => window.removeEventListener('deviceorientation', handleOrientation);
    }, []);

    // Auto-hide tap-to-focus box
    useEffect(() => {
      if (!focusBox) return;
      const t = window.setTimeout(() => setFocusBox(null), 2200);
      return () => window.clearTimeout(t);
    }, [focusBox]);

    // Digital fallback scale if hardware zoom isn't supported
    const digitalScale = hardwareZoomActive
      ? 1
      : zoom === 0.5
        ? 1
        : zoom === 1
          ? 1.15
          : zoom === 2
            ? 1.85
            : 2.6;

    const brightnessVal = Math.max(0.4, Math.min(1.65, 1 + exposure * 0.28));

    useImperativeHandle(
      ref,
      () => ({
        getMeasuredTilt: () => deviceTilt,
        capturePhoto: () => {
          const video = videoRef.current;
          if (!video || video.readyState < 2 || !video.videoWidth) return null;

          const vw = video.videoWidth;
          const vh = video.videoHeight;
          const canvas = document.createElement('canvas');
          // Capture 4:3 crop matching viewfinder
          const targetAspect = 4 / 3;
          let cropW = vw;
          let cropH = vh;
          if (vw / vh > targetAspect) {
            cropW = vh * targetAspect;
          } else {
            cropH = vw / targetAspect;
          }

          // Apply digital zoom crop
          cropW /= digitalScale;
          cropH /= digitalScale;

          const sx = (vw - cropW) / 2;
          const sy = (vh - cropH) / 2;

          canvas.width = 1200;
          canvas.height = 900;
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;

          ctx.filter = `brightness(${brightnessVal.toFixed(2)})`;
          if (facingMode === 'user') {
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
          }
          ctx.drawImage(video, sx, sy, cropW, cropH, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/jpeg', 0.92);
        },
      }),
      [brightnessVal, deviceTilt, digitalScale, facingMode]
    );

    const handleTapFocus = (e: React.MouseEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setFocusBox({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
        key: Date.now(),
      });
    };

    const lens = LENS_SPECS[zoom];
    const isLevel = Math.abs(deviceTilt) <= 2;
    const pitchOffsetPx = Math.max(-22, Math.min(22, -deviceTilt * 1.1));

    return (
      <div
        ref={containerRef}
        onClick={handleTapFocus}
        className="relative w-full h-full bg-zinc-950 overflow-hidden select-none"
      >
        {/* Real Camera Video Stream */}
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="w-full h-full object-cover transition-transform duration-150 ease-out"
          style={{
            transform: `${facingMode === 'user' ? 'scaleX(-1) ' : ''}scale(${digitalScale})`,
            filter: exposure !== 0 ? `brightness(${brightnessVal.toFixed(2)})` : undefined,
          }}
        />

        {/* Loading / Error State Overlay */}
        {status !== 'ready' && (
          <div className="absolute inset-0 bg-zinc-950/95 flex flex-col items-center justify-center px-6 text-center gap-3 z-10">
            {status === 'loading' ? (
              <>
                <RefreshCw className="w-6 h-6 text-amber-400 animate-spin" />
                <p className="text-xs text-zinc-300">실제 카메라를 연결하는 중...</p>
              </>
            ) : (
              <>
                <AlertCircle className="w-7 h-7 text-rose-400" />
                <p className="text-xs text-zinc-200 leading-relaxed max-w-[290px]">
                  {errorMsg}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void startCamera(facingMode)}
                    className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-semibold"
                  >
                    다시 시도
                  </button>
                  <button
                    type="button"
                    onClick={onSwitchToSim}
                    className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold"
                  >
                    시뮬레이터로 돌아가기
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Rule of Thirds Grid + Mission Framing Guides */}
        {status === 'ready' && (
          <svg
            viewBox="0 0 400 310"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 w-full h-full"
          >
            {showGrid && (
              <g stroke="#ffffff" strokeOpacity={0.35} strokeWidth={0.9}>
                <line x1={133.3} y1={0} x2={133.3} y2={310} />
                <line x1={266.6} y1={0} x2={266.6} y2={310} />
                <line x1={0} y1={103.3} x2={400} y2={103.3} />
                <line x1={0} y1={206.6} x2={400} y2={206.6} />
              </g>
            )}

            {activeMission === 'mission1' && (
              <g>
                <rect
                  x={138}
                  y={50}
                  width={124}
                  height={210}
                  rx={6}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth={1.6}
                  strokeDasharray="6 5"
                />
                <text
                  x={200}
                  y={43}
                  textAnchor="middle"
                  fill="#fbbf24"
                  fontSize={10}
                  fontWeight={700}
                >
                  2x/3x로 피사체를 이 안에 맞추세요
                </text>
              </g>
            )}

            {activeMission === 'mission2' && (
              <g>
                <rect
                  x={110}
                  y={224}
                  width={180}
                  height={68}
                  rx={4}
                  fill="#38bdf8"
                  fillOpacity={0.12}
                  stroke="#38bdf8"
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                />
                <text
                  x={200}
                  y={218}
                  textAnchor="middle"
                  fill="#38bdf8"
                  fontSize={10}
                  fontWeight={700}
                >
                  허리 아래 높이 · 발끝 정렬 구간
                </text>
              </g>
            )}
          </svg>
        )}

        {/* Top Live Status Bar */}
        <div className="absolute top-0 inset-x-0 flex items-center justify-between px-2.5 py-2 bg-gradient-to-b from-black/80 via-black/40 to-transparent z-20">
          <div className="flex items-center gap-1.5">
            <span className="px-2 py-0.5 rounded-full bg-rose-500/25 border border-rose-400/60 text-rose-300 text-[10px] font-bold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
              LIVE
            </span>
            <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[11px] font-semibold">
              {lens.label} · {lens.mm}mm
            </span>
            {exposure !== 0 && (
              <span className="px-1.5 py-0.5 rounded bg-black/60 text-amber-300 text-[10px] font-mono">
                EV {exposure > 0 ? `+${exposure.toFixed(1)}` : exposure.toFixed(1)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onSwitchToSim}
              className="px-2 py-1 rounded-full bg-sky-500/90 hover:bg-sky-400 text-zinc-950 text-[10px] font-bold flex items-center gap-1 transition-colors"
            >
              <Sliders className="w-3 h-3" />
              시뮬레이터
            </button>
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              aria-label="전후면 카메라 전환"
              className="p-1.5 rounded-full bg-zinc-900/75 border border-zinc-700/60 text-zinc-200 hover:text-white transition-colors"
            >
              <SwitchCamera className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleGrid}
              aria-label="3분할 그리드 토글"
              className={`p-1.5 rounded-full border transition-colors ${
                showGrid
                  ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                  : 'bg-zinc-900/70 border-zinc-700/60 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Tap-to-Focus Box */}
        {focusBox && status === 'ready' && (
          <div
            key={focusBox.key}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5"
            style={{ left: focusBox.x, top: focusBox.y }}
          >
            <div className="w-12 h-12 border-[1.5px] border-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]" />
            <Sun className="w-3.5 h-3.5 text-amber-300" />
          </div>
        )}

        {/* Live Horizon Tilt Level Indicator */}
        {status === 'ready' && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="relative flex items-center justify-center">
              <div className="flex items-center gap-8">
                <div className="w-3 h-[1.5px] bg-white/55" />
                <div className="w-3 h-[1.5px] bg-white/55" />
              </div>
              <div
                className={`absolute w-8 h-[2px] rounded-full ${
                  isLevel
                    ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                    : 'bg-sky-400'
                }`}
                style={{ transform: `translateY(${pitchOffsetPx}px)` }}
              />
              <span className="absolute left-12 text-[10px] font-mono px-1 py-0.5 rounded bg-black/55 text-zinc-200">
                {hasGyro
                  ? deviceTilt > 0
                    ? `+${deviceTilt}°`
                    : `${deviceTilt}°`
                  : '수평'}
              </span>
            </div>
          </div>
        )}

        {/* Shutter Flash */}
        {shutterFlashing && (
          <div className="pointer-events-none absolute inset-0 bg-white animate-shutter z-30" />
        )}
      </div>
    );
  }
);

LiveCameraViewfinder.displayName = 'LiveCameraViewfinder';
