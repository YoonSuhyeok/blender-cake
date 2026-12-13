import React, { useEffect, useRef, useState } from 'react';
import { Aperture, Grid3X3, Image as ImageIcon, RotateCcw, Sun, Video } from 'lucide-react';
import {
  APERTURE_OPTIONS,
  ApertureValue,
  BackgroundStyle,
  CameraState,
  LENS_SPECS,
  MissionId,
} from '../types';
import { ViewfinderScene } from './ViewfinderScene';

const BG_LABELS: Record<BackgroundStyle, string> = {
  photo: '실사',
  illust: '일러',
  vector: '벡터',
};

interface VirtualViewfinderProps {
  cam: CameraState;
  showGrid: boolean;
  onToggleGrid: () => void;
  bgStyle: BackgroundStyle;
  onCycleBgStyle: () => void;
  onReset: () => void;
  onSwitchToLive: () => void;
  onUpdateCam: (patch: Partial<CameraState>) => void;
  activeMission: MissionId;
  shutterFlashing: boolean;
}

export const VirtualViewfinder: React.FC<VirtualViewfinderProps> = ({
  cam,
  showGrid,
  onToggleGrid,
  bgStyle,
  onCycleBgStyle,
  onReset,
  onSwitchToLive,
  onUpdateCam,
  activeMission,
  shutterFlashing,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [focusBox, setFocusBox] = useState<{ x: number; y: number; key: number } | null>(null);
  const [activeTool, setActiveTool] = useState<'none' | 'ev' | 'aperture'>('none');

  const lens = LENS_SPECS[cam.zoom];
  const isLevel = Math.abs(cam.tilt) <= 1.5;
  const pitchOffsetPx = Math.max(-22, Math.min(22, -cam.tilt * 1.1));

  // Auto-hide tap-to-focus box after 2.4 seconds
  useEffect(() => {
    if (!focusBox) return;
    const t = window.setTimeout(() => setFocusBox(null), 2400);
    return () => window.clearTimeout(t);
  }, [focusBox]);

  const handleTapFocus = (e: React.MouseEvent<HTMLDivElement>) => {
    // Ignore clicks on buttons/controls
    if ((e.target as HTMLElement).closest('button, input')) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setFocusBox({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      key: Date.now(),
    });
  };

  return (
    <div
      ref={containerRef}
      onClick={handleTapFocus}
      className="relative w-full h-full bg-black overflow-hidden select-none cursor-crosshair"
    >
      {/* Live 2D Projected Scene */}
      <ViewfinderScene
        cam={cam}
        showGrid={showGrid}
        bgStyle={bgStyle}
        missionGuide={activeMission === 'free' ? null : activeMission}
        className="w-full h-full block"
      />

      {/* Top Camera Status Bar */}
      <div className="absolute top-0 inset-x-0 flex items-center justify-between px-2.5 py-2 bg-gradient-to-b from-black/80 via-black/40 to-transparent">
        <div className="flex items-center gap-1.5">
          <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[11px] font-semibold tracking-tight">
            {lens.label} · {lens.mm}mm
          </span>
          <span className="px-1.5 py-0.5 rounded bg-zinc-900/75 text-zinc-200 text-[10px] font-mono">
            f/{cam.aperture}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-zinc-900/75 text-zinc-300 text-[10px] font-mono">
            {cam.distance.toFixed(1)}m
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onSwitchToLive}
            aria-label="실제 카메라로 전환"
            className="px-2 py-1 rounded-full bg-rose-500/90 hover:bg-rose-400 text-white text-[10px] font-bold flex items-center gap-1 shadow-sm transition-colors"
          >
            <Video className="w-3 h-3" />
            실제 카메라
          </button>
          <button
            type="button"
            onClick={onCycleBgStyle}
            aria-label="배경 스타일 변경"
            className="px-1.5 py-1 rounded-full bg-zinc-900/80 border border-zinc-700/70 text-zinc-200 hover:border-amber-400/50 text-[10px] font-semibold flex items-center gap-1 transition-colors"
          >
            <ImageIcon className="w-3 h-3 text-amber-300" />
            {BG_LABELS[bgStyle]}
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
          <button
            type="button"
            onClick={onReset}
            aria-label="초기화"
            className="p-1.5 rounded-full bg-zinc-900/70 border border-zinc-700/60 text-zinc-400 hover:text-zinc-200 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tap-to-Focus AF/AE Reticle (iPhone/Galaxy style) */}
      {focusBox && (
        <div
          key={focusBox.key}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5"
          style={{ left: focusBox.x, top: focusBox.y }}
        >
          <div className="w-12 h-12 border-[1.5px] border-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.65)] relative">
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[1px] h-1.5 bg-amber-400" />
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[1px] h-1.5 bg-amber-400" />
            <div className="absolute left-0 top-1/2 -translate-y-1/2 h-[1px] w-1.5 bg-amber-400" />
            <div className="absolute right-0 top-1/2 -translate-y-1/2 h-[1px] w-1.5 bg-amber-400" />
          </div>
          <div className="flex flex-col items-center gap-0.5 text-amber-300">
            <Sun className="w-3.5 h-3.5 drop-shadow" />
            <span className="text-[9px] font-mono bg-black/60 px-1 rounded">
              AF/AE
            </span>
          </div>
        </div>
      )}

      {/* Smartphone Pitch / Tilt Horizon Level Indicator (Center) */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="relative flex items-center justify-center">
          <div className="flex items-center gap-8">
            <div className="w-3 h-[1.5px] bg-white/50" />
            <div className="w-3 h-[1.5px] bg-white/50" />
          </div>
          <div
            className={`absolute w-8 h-[2px] rounded-full transition-colors duration-75 ${
              isLevel
                ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                : 'bg-sky-400/90'
            }`}
            style={{ transform: `translateY(${pitchOffsetPx}px)` }}
          />
          <span
            className={`absolute left-12 text-[10px] font-mono px-1 py-0.5 rounded bg-black/55 ${
              isLevel ? 'text-amber-300' : 'text-sky-300'
            }`}
          >
            {cam.tilt > 0 ? `+${Math.round(cam.tilt)}°` : `${Math.round(cam.tilt)}°`}
          </span>
        </div>
      </div>

      {/* Bottom Pro Camera Drawer: Exposure (EV) & Aperture (f-stop) */}
      <div className="absolute bottom-2 inset-x-2.5 flex flex-col items-center gap-1.5">
        {activeTool === 'ev' && (
          <div className="w-full max-w-[260px] px-3 py-1.5 rounded-full bg-black/75 border border-amber-400/30 backdrop-blur-sm flex items-center gap-2">
            <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <input
              type="range"
              className="cam-slider flex-1"
              min={-2}
              max={2}
              step={0.1}
              value={cam.exposure}
              onChange={(e) => onUpdateCam({ exposure: parseFloat(e.target.value) })}
            />
            <span className="text-[10px] font-mono text-amber-300 w-9 text-right">
              {cam.exposure > 0 ? `+${cam.exposure.toFixed(1)}` : cam.exposure.toFixed(1)}
            </span>
          </div>
        )}

        {activeTool === 'aperture' && (
          <div className="px-2 py-1 rounded-full bg-black/75 border border-sky-400/30 backdrop-blur-sm flex items-center gap-1">
            {APERTURE_OPTIONS.map((fVal: ApertureValue) => {
              const selected = cam.aperture === fVal;
              return (
                <button
                  key={fVal}
                  type="button"
                  onClick={() => onUpdateCam({ aperture: fVal })}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono transition-colors ${
                    selected
                      ? 'bg-sky-400 text-zinc-950 font-bold'
                      : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  f/{fVal}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTool((t) => (t === 'ev' ? 'none' : 'ev'))}
            className={`px-2 py-0.5 rounded-full text-[10px] font-mono flex items-center gap-1 border backdrop-blur-sm transition-colors ${
              activeTool === 'ev' || cam.exposure !== 0
                ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                : 'bg-black/55 border-white/15 text-zinc-300 hover:text-white'
            }`}
          >
            <Sun className="w-3 h-3" />
            EV {cam.exposure > 0 ? `+${cam.exposure.toFixed(1)}` : cam.exposure.toFixed(1)}
          </button>
          <button
            type="button"
            onClick={() => setActiveTool((t) => (t === 'aperture' ? 'none' : 'aperture'))}
            className={`px-2 py-0.5 rounded-full text-[10px] font-mono flex items-center gap-1 border backdrop-blur-sm transition-colors ${
              activeTool === 'aperture' || cam.aperture <= 2.8
                ? 'bg-sky-400/20 border-sky-400/50 text-sky-300'
                : 'bg-black/55 border-white/15 text-zinc-300 hover:text-white'
            }`}
          >
            <Aperture className="w-3 h-3" />
            f/{cam.aperture}
          </button>
        </div>
      </div>

      {/* Subtle Viewfinder Corner Brackets */}
      <div className="pointer-events-none absolute inset-2.5">
        <div className="absolute top-0 left-0 w-3 h-3 border-t border-l border-white/30" />
        <div className="absolute top-0 right-0 w-3 h-3 border-t border-r border-white/30" />
        <div className="absolute bottom-0 left-0 w-3 h-3 border-b border-l border-white/30" />
        <div className="absolute bottom-0 right-0 w-3 h-3 border-b border-r border-white/30" />
      </div>

      {/* Shutter Flash Effect */}
      {shutterFlashing && (
        <div className="pointer-events-none absolute inset-0 bg-white animate-shutter" />
      )}
    </div>
  );
};
