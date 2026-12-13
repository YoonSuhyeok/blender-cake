import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Aperture, Grid3X3, RotateCcw, Sun, Video } from 'lucide-react';
import { DessertCameraState } from '../dessertOptics';
import { APERTURE_OPTIONS, ApertureValue, LENS_SPECS } from '../types';
import { DessertThreeHandle, DessertThreeScene } from './DessertThreeScene';

interface DessertVirtualViewfinderProps {
  cam: DessertCameraState;
  showGrid: boolean;
  onToggleGrid: () => void;
  onReset: () => void;
  onSwitchToLive: () => void;
  onUpdateCam: (patch: Partial<DessertCameraState>) => void;
  shutterFlashing: boolean;
}

export const DessertVirtualViewfinder = forwardRef<
  DessertThreeHandle,
  DessertVirtualViewfinderProps
>(
  (
    {
      cam,
      showGrid,
      onToggleGrid,
      onReset,
      onSwitchToLive,
      onUpdateCam,
      shutterFlashing,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const threeRef = useRef<DessertThreeHandle | null>(null);
    const [focusBox, setFocusBox] = useState<{ x: number; y: number; key: number } | null>(null);
    const [activeTool, setActiveTool] = useState<'none' | 'ev' | 'aperture'>('none');

    useImperativeHandle(ref, () => ({
      captureSnapshot: (overrideCam?: DessertCameraState) =>
        threeRef.current?.captureSnapshot(overrideCam) ?? null,
    }));

    const lens = LENS_SPECS[cam.zoom];
    const effectiveAngleDeg = Math.round(
      Math.max(0, Math.min(90, cam.angleDeg - (cam.tiltOffsetDeg ?? 0)))
    );
    const isSweetAngle = effectiveAngleDeg >= 30 && effectiveAngleDeg <= 50;

    useEffect(() => {
      if (!focusBox) return;
      const t = window.setTimeout(() => setFocusBox(null), 2200);
      return () => window.clearTimeout(t);
    }, [focusBox]);

    const handleTapFocus = (e: React.MouseEvent<HTMLDivElement>) => {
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
        {/* True 3D Three.js Cafe & Strawberry Cake Scene */}
        <DessertThreeScene ref={threeRef} cam={cam} className="w-full h-full block" />

        {/* Lightweight SVG Overlay for Rule-of-Thirds Grid & Framing Guide */}
        <svg
          viewBox="0 0 400 310"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 w-full h-full"
        >
          <rect
            x={105}
            y={87}
            width={190}
            height={146}
            rx={10}
            fill="none"
            stroke="#fbbf24"
            strokeWidth={1.3}
            strokeDasharray="6 5"
            strokeOpacity={0.78}
          />
          <text
            x={200}
            y={80}
            textAnchor="middle"
            fill="#fbbf24"
            fontSize={9.5}
            fontWeight={600}
            opacity={0.9}
          >
            케이크 접시 가이드 (2x · 45°)
          </text>

          {showGrid && (
            <g stroke="#ffffff" strokeOpacity={0.32} strokeWidth={0.85}>
              <line x1={133.3} y1={0} x2={133.3} y2={310} />
              <line x1={266.6} y1={0} x2={266.6} y2={310} />
              <line x1={0} y1={103.3} x2={400} y2={103.3} />
              <line x1={0} y1={206.6} x2={400} y2={206.6} />
            </g>
          )}
        </svg>

        {/* Top Camera Status Bar */}
        <div className="absolute top-0 inset-x-0 flex items-center justify-between px-2.5 py-2 bg-gradient-to-b from-black/80 via-black/40 to-transparent">
          <div className="flex items-center gap-1.5">
            <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-[11px] font-semibold">
              {lens.label} · {lens.mm}mm
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                isSweetAngle
                  ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                  : 'bg-zinc-900/75 text-zinc-200'
              }`}
            >
              {effectiveAngleDeg}°
            </span>
            <span className="px-1.5 py-0.5 rounded bg-zinc-900/75 text-zinc-300 text-[10px] font-mono">
              {Math.round(cam.distanceCm)}cm
            </span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onSwitchToLive}
              className="px-2 py-1 rounded-full bg-rose-500/90 hover:bg-rose-400 text-white text-[10px] font-bold flex items-center gap-1 transition-colors"
            >
              <Video className="w-3 h-3" />
              실제 카메라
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

        {/* Tap-to-Focus AF/AE Box */}
        {focusBox && (
          <div
            key={focusBox.key}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5"
            style={{ left: focusBox.x, top: focusBox.y }}
          >
            <div className="w-12 h-12 border-[1.5px] border-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]" />
            <div className="flex flex-col items-center gap-0.5 text-amber-300">
              <Sun className="w-3.5 h-3.5" />
              <span className="text-[9px] font-mono bg-black/60 px-1 rounded">AF</span>
            </div>
          </div>
        )}

        {/* Bottom Pro Drawer: EV & Aperture (f-stop) */}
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

        {/* Corner Viewfinder Brackets */}
        <div className="pointer-events-none absolute inset-2.5">
          <div className="absolute top-0 left-0 w-3 h-3 border-t border-l border-white/30" />
          <div className="absolute top-0 right-0 w-3 h-3 border-t border-r border-white/30" />
          <div className="absolute bottom-0 left-0 w-3 h-3 border-b border-l border-white/30" />
          <div className="absolute bottom-0 right-0 w-3 h-3 border-b border-r border-white/30" />
        </div>

        {shutterFlashing && (
          <div className="pointer-events-none absolute inset-0 bg-white animate-shutter" />
        )}
      </div>
    );
  }
);

DessertVirtualViewfinder.displayName = 'DessertVirtualViewfinder';
