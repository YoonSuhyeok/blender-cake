import React, { useRef } from 'react';
import { CameraState, ViewMode } from '../types';
import {
  CAM_LIMITS,
  clamp,
  getHFovRad,
  getVFovRad,
  LENS_SPECS_LABEL,
  SUBJECT_HEIGHT,
} from './simHelpers';

interface SimulatorCanvasProps {
  cam: CameraState;
  viewMode: ViewMode;
  onChange: (next: Partial<CameraState>) => void;
}

const SIM_W = 400;
const SIM_H = 216;

// Top-view coordinate helpers
const TOP_BG_Y = 26;
const TOP_SUBJ_Y = 76;
const TOP_CAM_MIN_Y = 92; // distance = 0.9m
const TOP_CAM_MAX_Y = 200; // distance = 7.8m
const TOP_CX = SIM_W / 2;
const TOP_PX_PER_M_X = 56; // lateral scale

function distToTopY(d: number): number {
  const t = (d - CAM_LIMITS.minDist) / (CAM_LIMITS.maxDist - CAM_LIMITS.minDist);
  return TOP_CAM_MIN_Y + t * (TOP_CAM_MAX_Y - TOP_CAM_MIN_Y);
}

function topYToDist(y: number): number {
  const t = (y - TOP_CAM_MIN_Y) / (TOP_CAM_MAX_Y - TOP_CAM_MIN_Y);
  return clamp(
    CAM_LIMITS.minDist + t * (CAM_LIMITS.maxDist - CAM_LIMITS.minDist),
    CAM_LIMITS.minDist,
    CAM_LIMITS.maxDist
  );
}

function offsetToTopX(offsetX: number): number {
  return TOP_CX + offsetX * TOP_PX_PER_M_X;
}

function topXToOffset(x: number): number {
  return clamp(
    (x - TOP_CX) / TOP_PX_PER_M_X,
    CAM_LIMITS.minOffsetX,
    CAM_LIMITS.maxOffsetX
  );
}

// Side-view coordinate helpers
const SIDE_GROUND_Y = 190;
const SIDE_PX_PER_M_Y = 66;
const SIDE_SUBJ_X = 278;
const SIDE_CAM_MIN_X = 54; // far (7.8m)
const SIDE_CAM_MAX_X = 224; // near (0.9m)

function distToSideX(d: number): number {
  const t = (d - CAM_LIMITS.minDist) / (CAM_LIMITS.maxDist - CAM_LIMITS.minDist);
  return SIDE_CAM_MAX_X - t * (SIDE_CAM_MAX_X - SIDE_CAM_MIN_X);
}

function sideXToDist(x: number): number {
  const t = (SIDE_CAM_MAX_X - x) / (SIDE_CAM_MAX_X - SIDE_CAM_MIN_X);
  return clamp(
    CAM_LIMITS.minDist + t * (CAM_LIMITS.maxDist - CAM_LIMITS.minDist),
    CAM_LIMITS.minDist,
    CAM_LIMITS.maxDist
  );
}

function heightToSideY(h: number): number {
  return SIDE_GROUND_Y - h * SIDE_PX_PER_M_Y;
}

function sideYToHeight(y: number): number {
  return clamp(
    (SIDE_GROUND_Y - y) / SIDE_PX_PER_M_Y,
    CAM_LIMITS.minHeight,
    CAM_LIMITS.maxHeight
  );
}

export const SimulatorCanvas: React.FC<SimulatorCanvasProps> = ({
  cam,
  viewMode,
  onChange,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragModeRef = useRef<'none' | 'top-cam' | 'side-cam' | 'side-tilt'>('none');

  const getSvgCoords = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * SIM_W;
    const y = ((e.clientY - rect.top) / rect.height) * SIM_H;
    return { x, y };
  };

  // Precompute camera screen coordinates
  const topCamX = offsetToTopX(cam.offsetX);
  const topCamY = distToTopY(cam.distance);

  const sideCamX = distToSideX(cam.distance);
  const sideCamY = heightToSideY(cam.height);
  const tiltRad = (cam.tilt * Math.PI) / 180;
  const aimHandleDist = 66;
  const aimHandleX = sideCamX + Math.cos(tiltRad) * aimHandleDist;
  const aimHandleY = sideCamY - Math.sin(tiltRad) * aimHandleDist;

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = getSvgCoords(e);

    if (viewMode === 'top') {
      dragModeRef.current = 'top-cam';
      onChange({
        distance: Number(topYToDist(y).toFixed(2)),
        offsetX: Number(topXToOffset(x).toFixed(2)),
      });
    } else {
      // Check if pointer is closer to the aim/tilt handle or camera body
      const distToAim = Math.hypot(x - aimHandleX, y - aimHandleY);
      const distToCam = Math.hypot(x - sideCamX, y - sideCamY);
      if (distToAim < 28 && distToAim < distToCam) {
        dragModeRef.current = 'side-tilt';
      } else {
        dragModeRef.current = 'side-cam';
        onChange({
          height: Number(sideYToHeight(y).toFixed(2)),
          distance: Number(sideXToDist(x).toFixed(2)),
        });
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragModeRef.current === 'none') return;
    const { x, y } = getSvgCoords(e);

    if (dragModeRef.current === 'top-cam') {
      onChange({
        distance: Number(topYToDist(y).toFixed(2)),
        offsetX: Number(topXToOffset(x).toFixed(2)),
      });
    } else if (dragModeRef.current === 'side-cam') {
      onChange({
        height: Number(sideYToHeight(y).toFixed(2)),
        distance: Number(sideXToDist(x).toFixed(2)),
      });
    } else if (dragModeRef.current === 'side-tilt') {
      const dx = Math.max(12, x - sideCamX);
      const dy = sideCamY - y;
      const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      onChange({
        tilt: Math.round(clamp(deg, CAM_LIMITS.minTilt, CAM_LIMITS.maxTilt)),
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragModeRef.current !== 'none') {
      dragModeRef.current = 'none';
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
    }
  };

  // Top-view FOV cone geometry
  const hFov = getHFovRad(cam.zoom);
  const topConeDy = topCamY - TOP_BG_Y;
  const topHalfSpan = Math.tan(hFov / 2) * topConeDy;
  const topLeftBgX = topCamX - topHalfSpan;
  const topRightBgX = topCamX + topHalfSpan;

  // Side-view FOV cone geometry
  const vFov = getVFovRad(cam.zoom);
  const sideRayLen = 280;
  const upperAngle = tiltRad + vFov / 2;
  const lowerAngle = tiltRad - vFov / 2;
  const sideRayUpX = sideCamX + Math.cos(upperAngle) * sideRayLen;
  const sideRayUpY = sideCamY - Math.sin(upperAngle) * sideRayLen;
  const sideRayDnX = sideCamX + Math.cos(lowerAngle) * sideRayLen;
  const sideRayDnY = sideCamY - Math.sin(lowerAngle) * sideRayLen;
  const sideAxisEndX = sideCamX + Math.cos(tiltRad) * sideRayLen;
  const sideAxisEndY = sideCamY - Math.sin(tiltRad) * sideRayLen;

  return (
    <div className="relative w-full h-full rounded-xl overflow-hidden border border-sky-500/25 bg-[#060d18] shadow-inner">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${SIM_W} ${SIM_H}`}
        className="w-full h-full block touch-none select-none cursor-grab active:cursor-grabbing"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <defs>
          {/* Blueprint fine grid pattern */}
          <pattern id="bp-grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path
              d="M 20 0 L 0 0 0 20"
              fill="none"
              stroke="#38bdf8"
              strokeOpacity="0.09"
              strokeWidth="0.7"
            />
          </pattern>
          <linearGradient id="fov-grad-top" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.06" />
          </linearGradient>
          <linearGradient id="fov-grad-side" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.06" />
          </linearGradient>
        </defs>

        {/* Blueprint background */}
        <rect x={0} y={0} width={SIM_W} height={SIM_H} fill="url(#bp-grid)" />

        {viewMode === 'top' ? (
          /* ================= TOP VIEW (평면도) ================= */
          <g>
            {/* Center alignment axis */}
            <line
              x1={TOP_CX}
              y1={TOP_BG_Y}
              x2={TOP_CX}
              y2={SIM_H - 8}
              stroke="#38bdf8"
              strokeOpacity={0.22}
              strokeDasharray="4 4"
              strokeWidth={1}
            />

            {/* Distance guide rings / ruler ticks */}
            {[1.5, 3.0, 5.0, 7.0].map((d) => {
              const ry = distToTopY(d);
              return (
                <g key={d}>
                  <line
                    x1={28}
                    y1={ry}
                    x2={SIM_W - 14}
                    y2={ry}
                    stroke="#38bdf8"
                    strokeOpacity={0.12}
                    strokeWidth={0.8}
                  />
                  <text
                    x={8}
                    y={ry + 3}
                    fill="#7dd3fc"
                    fillOpacity={0.55}
                    fontSize={8.5}
                    fontFamily="monospace"
                  >
                    {d}m
                  </text>
                </g>
              );
            })}

            {/* Background Plane Line */}
            <line
              x1={16}
              y1={TOP_BG_Y}
              x2={SIM_W - 16}
              y2={TOP_BG_Y}
              stroke="#64748b"
              strokeWidth={2}
            />
            <text
              x={16}
              y={16}
              fill="#94a3b8"
              fontSize={9}
              fontWeight={600}
            >
              배경 (건물 · 나무 · 주변 요소)
            </text>

            {/* Background markers: Center landmark + trees + outer red clutter */}
            {/* Outer clutter (left & right) */}
            <rect x={44} y={TOP_BG_Y - 5} width={14} height={9} rx={2} fill="#f43f5e" fillOpacity={0.75} />
            <rect x={86} y={TOP_BG_Y - 4} width={10} height={8} rx={2} fill="#f43f5e" fillOpacity={0.6} />
            <rect x={304} y={TOP_BG_Y - 4} width={10} height={8} rx={2} fill="#f43f5e" fillOpacity={0.6} />
            <rect x={338} y={TOP_BG_Y - 5} width={18} height={9} rx={2} fill="#f43f5e" fillOpacity={0.75} />
            {/* Clean central trees & landmark */}
            <circle cx={148} cy={TOP_BG_Y} r={5} fill="#14b8a6" fillOpacity={0.85} />
            <rect x={TOP_CX - 18} y={TOP_BG_Y - 6} width={36} height={10} rx={2} fill="#fbbf24" fillOpacity={0.85} />
            <circle cx={252} cy={TOP_BG_Y} r={5} fill="#14b8a6" fillOpacity={0.85} />

            {/* FOV Cone (Top View) */}
            <polygon
              points={`${topCamX},${topCamY} ${topLeftBgX},${TOP_BG_Y} ${topRightBgX},${TOP_BG_Y}`}
              fill="url(#fov-grad-top)"
            />
            <line
              x1={topCamX}
              y1={topCamY}
              x2={topLeftBgX}
              y2={TOP_BG_Y}
              stroke="#38bdf8"
              strokeWidth={1.4}
              strokeOpacity={0.8}
            />
            <line
              x1={topCamX}
              y1={topCamY}
              x2={topRightBgX}
              y2={TOP_BG_Y}
              stroke="#38bdf8"
              strokeWidth={1.4}
              strokeOpacity={0.8}
            />
            {/* Highlighted visible slice of background */}
            <line
              x1={Math.max(16, topLeftBgX)}
              y1={TOP_BG_Y}
              x2={Math.min(SIM_W - 16, topRightBgX)}
              y2={TOP_BG_Y}
              stroke="#fbbf24"
              strokeWidth={3.2}
              strokeLinecap="round"
            />

            {/* Subject (Person - Top Down) */}
            <g transform={`translate(${TOP_CX}, ${TOP_SUBJ_Y})`}>
              <ellipse cx={0} cy={0} rx={13} ry={6.5} fill="#e2e8f0" stroke="#0f172a" strokeWidth={1.2} />
              <circle cx={0} cy={0} r={5.5} fill="#f8fafc" stroke="#1e293b" strokeWidth={1.2} />
              <text
                x={18}
                y={3}
                fill="#e2e8f0"
                fontSize={9}
                fontWeight={600}
              >
                피사체
              </text>
            </g>

            {/* Draggable Camera Marker */}
            <g transform={`translate(${topCamX}, ${topCamY})`}>
              <circle
                cx={0}
                cy={0}
                r={18}
                fill="#38bdf8"
                fillOpacity={0.14}
                stroke="#38bdf8"
                strokeOpacity={0.45}
                strokeDasharray="3 2"
              />
              {/* Smartphone top-down body */}
              <rect
                x={-11}
                y={-5}
                width={22}
                height={10}
                rx={3}
                fill="#0ea5e9"
                stroke="#e0f2fe"
                strokeWidth={1.4}
              />
              {/* Lens bump facing up */}
              <rect x={-4} y={-8} width={8} height={3.5} rx={1} fill="#fbbf24" />
              <text
                x={0}
                y={22}
                textAnchor="middle"
                fill="#bae6fd"
                fontSize={8.5}
                fontFamily="monospace"
                fontWeight={600}
              >
                {cam.distance.toFixed(1)}m · {LENS_SPECS_LABEL(cam.zoom)}
              </text>
            </g>

            {/* Hint Pill */}
            <text
              x={SIM_W - 10}
              y={SIM_H - 8}
              textAnchor="end"
              fill="#7dd3fc"
              fillOpacity={0.6}
              fontSize={8.5}
            >
              카메라를 앞뒤·좌우로 드래그
            </text>
          </g>
        ) : (
          /* ================= SIDE VIEW (측면도) ================= */
          <g>
            {/* Height reference lines */}
            {[
              { h: 0.55, label: '무릎 0.5m' },
              { h: 0.95, label: '허리 0.95m' },
              { h: 1.58, label: '눈높이 1.6m' },
            ].map((ref) => {
              const ry = heightToSideY(ref.h);
              return (
                <g key={ref.h}>
                  <line
                    x1={42}
                    y1={ry}
                    x2={SIM_W - 14}
                    y2={ry}
                    stroke="#38bdf8"
                    strokeOpacity={0.14}
                    strokeDasharray="3 3"
                    strokeWidth={0.8}
                  />
                  <text
                    x={6}
                    y={ry + 3}
                    fill="#7dd3fc"
                    fillOpacity={0.62}
                    fontSize={8}
                    fontFamily="monospace"
                  >
                    {ref.label}
                  </text>
                </g>
              );
            })}

            {/* Ground Line */}
            <line
              x1={12}
              y1={SIDE_GROUND_Y}
              x2={SIM_W - 12}
              y2={SIDE_GROUND_Y}
              stroke="#64748b"
              strokeWidth={2}
            />

            {/* Background Building Silhouette on Right */}
            <g opacity={0.45}>
              <rect
                x={338}
                y={34}
                width={42}
                height={SIDE_GROUND_Y - 34}
                fill="#1e293b"
                stroke="#475569"
                strokeWidth={1}
              />
              <text x={359} y={26} textAnchor="middle" fill="#94a3b8" fontSize={8.5}>
                배경
              </text>
            </g>

            {/* Vertical FOV Cone */}
            <polygon
              points={`${sideCamX},${sideCamY} ${sideRayUpX},${sideRayUpY} ${sideRayDnX},${sideRayDnY}`}
              fill="url(#fov-grad-side)"
            />
            <line
              x1={sideCamX}
              y1={sideCamY}
              x2={sideRayUpX}
              y2={sideRayUpY}
              stroke="#38bdf8"
              strokeWidth={1.3}
              strokeOpacity={0.8}
            />
            <line
              x1={sideCamX}
              y1={sideCamY}
              x2={sideRayDnX}
              y2={sideRayDnY}
              stroke="#38bdf8"
              strokeWidth={1.3}
              strokeOpacity={0.8}
            />
            {/* Optical center axis */}
            <line
              x1={sideCamX}
              y1={sideCamY}
              x2={sideAxisEndX}
              y2={sideAxisEndY}
              stroke="#fbbf24"
              strokeWidth={1.1}
              strokeDasharray="4 3"
              strokeOpacity={0.75}
            />

            {/* Standing Person Silhouette (Side View) */}
            <g>
              {/* Head */}
              <circle
                cx={SIDE_SUBJ_X}
                cy={heightToSideY(1.61)}
                r={7.5}
                fill="#f8fafc"
              />
              {/* Torso */}
              <rect
                x={SIDE_SUBJ_X - 7}
                y={heightToSideY(1.47)}
                width={14}
                height={heightToSideY(0.94) - heightToSideY(1.47)}
                rx={5}
                fill="#e2e8f0"
              />
              {/* Legs */}
              <line
                x1={SIDE_SUBJ_X - 2}
                y1={heightToSideY(0.95)}
                x2={SIDE_SUBJ_X - 4}
                y2={SIDE_GROUND_Y}
                stroke="#94a3b8"
                strokeWidth={5.5}
                strokeLinecap="round"
              />
              <line
                x1={SIDE_SUBJ_X + 2}
                y1={heightToSideY(0.95)}
                x2={SIDE_SUBJ_X + 5}
                y2={SIDE_GROUND_Y}
                stroke="#cbd5e1"
                strokeWidth={5.5}
                strokeLinecap="round"
              />
              <text
                x={SIDE_SUBJ_X}
                y={heightToSideY(SUBJECT_HEIGHT) - 10}
                textAnchor="middle"
                fill="#e2e8f0"
                fontSize={8.5}
                fontWeight={600}
              >
                1.7m
              </text>
            </g>

            {/* Draggable Aim / Tilt Handle */}
            <g>
              <circle
                cx={aimHandleX}
                cy={aimHandleY}
                r={10}
                fill="#fbbf24"
                fillOpacity={0.18}
                stroke="#fbbf24"
                strokeWidth={1.3}
              />
              <circle cx={aimHandleX} cy={aimHandleY} r={3.5} fill="#fbbf24" />
            </g>

            {/* Draggable Camera Icon (Side View) */}
            <g transform={`translate(${sideCamX}, ${sideCamY}) rotate(${-cam.tilt})`}>
              <circle
                cx={0}
                cy={0}
                r={16}
                fill="#38bdf8"
                fillOpacity={0.16}
                stroke="#38bdf8"
                strokeOpacity={0.5}
                strokeDasharray="3 2"
              />
              {/* Smartphone side profile */}
              <rect
                x={-4}
                y={-11}
                width={8}
                height={22}
                rx={2.5}
                fill="#0ea5e9"
                stroke="#e0f2fe"
                strokeWidth={1.3}
              />
              {/* Lens pointing right */}
              <rect x={4} y={-5} width={3.5} height={7} rx={1} fill="#fbbf24" />
            </g>

            {/* Live height & tilt badge near camera */}
            <text
              x={sideCamX}
              y={Math.min(SIDE_GROUND_Y - 6, sideCamY + 28)}
              textAnchor="middle"
              fill="#bae6fd"
              fontSize={8.5}
              fontFamily="monospace"
              fontWeight={600}
            >
              H {cam.height.toFixed(2)}m · {Math.round(cam.tilt) > 0 ? `+${Math.round(cam.tilt)}°` : `${Math.round(cam.tilt)}°`}
            </text>

            {/* Hint */}
            <text
              x={SIM_W - 10}
              y={SIM_H - 6}
              textAnchor="end"
              fill="#7dd3fc"
              fillOpacity={0.6}
              fontSize={8.5}
            >
              카메라 드래그(높이/거리) · 노란 점(틸트)
            </text>
          </g>
        )}
      </svg>
    </div>
  );
};
