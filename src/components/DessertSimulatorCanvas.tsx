import React, { useRef } from 'react';
import {
  DESSERT_LIMITS,
  DessertCameraState,
} from '../dessertOptics';
import { clamp, getHFovRad, getVFovRad } from '../optics';
import { LENS_SPECS, ViewMode } from '../types';

interface DessertSimulatorCanvasProps {
  cam: DessertCameraState;
  viewMode: ViewMode;
  onChange: (patch: Partial<DessertCameraState>) => void;
}

const SIM_W = 400;
const SIM_H = 210;

// Side-view orbit pivot (cake center on table) — scaled for 35cm ~ 160cm range
const SIDE_PIVOT_X = 290;
const SIDE_TABLE_Y = 178;
const SIDE_PX_PER_CM = 1.02;

// Top-view polar orbit coordinates around cake center (supports ±80° azimuth + 35..160cm distance)
const TOP_CX = SIM_W / 2;
const TOP_CAKE_Y = 74;
const TOP_PX_PER_CM = 0.78;

export const DessertSimulatorCanvas: React.FC<DessertSimulatorCanvasProps> = ({
  cam,
  viewMode,
  onChange,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef<boolean>(false);

  const getSvgCoords = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * SIM_W,
      y: ((e.clientY - rect.top) / rect.height) * SIM_H,
    };
  };

  const applyPointer = (x: number, y: number) => {
    if (viewMode === 'side') {
      // Polar coordinates from cake pivot (camera sits to the left and above the cake)
      const dx = Math.max(8, SIDE_PIVOT_X - x);
      const dy = Math.max(8, SIDE_TABLE_Y - y);
      const distCm = clamp(
        Math.hypot(dx, dy) / SIDE_PX_PER_CM,
        DESSERT_LIMITS.minDist,
        DESSERT_LIMITS.maxDist
      );
      const angleDeg = clamp(
        (Math.atan2(dy, dx) * 180) / Math.PI,
        DESSERT_LIMITS.minAngle,
        DESSERT_LIMITS.maxAngle
      );
      onChange({
        distanceCm: Math.round(distCm),
        angleDeg: Math.round(angleDeg),
      });
    } else {
      // Polar drag around cake center in Top-View -> updates BOTH distanceCm and azimuthDeg!
      const dx = x - TOP_CX;
      const dy = Math.max(8, y - TOP_CAKE_Y);
      const distCm = clamp(
        Math.hypot(dx, dy) / TOP_PX_PER_CM,
        DESSERT_LIMITS.minDist,
        DESSERT_LIMITS.maxDist
      );
      const azDeg = clamp(
        (Math.atan2(dx, dy) * 180) / Math.PI,
        DESSERT_LIMITS.minAzimuth,
        DESSERT_LIMITS.maxAzimuth
      );
      onChange({ distanceCm: Math.round(distCm), azimuthDeg: Math.round(azDeg), offsetXCm: 0 });
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    const { x, y } = getSvgCoords(e);
    applyPointer(x, y);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    const { x, y } = getSvgCoords(e);
    applyPointer(x, y);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  // Side-view camera position
  const elevRad = (cam.angleDeg * Math.PI) / 180;
  const sideCamX = SIDE_PIVOT_X - Math.cos(elevRad) * (cam.distanceCm * SIDE_PX_PER_CM);
  const sideCamY = SIDE_TABLE_Y - Math.sin(elevRad) * (cam.distanceCm * SIDE_PX_PER_CM);

  // Side-view FOV cone: starts aimed at cake pivot, then applies real-time wrist tiltOffsetDeg (1:1 sync!)
  const vFov = getVFovRad(cam.zoom);
  const baseAimAngle = Math.atan2(SIDE_TABLE_Y - sideCamY, SIDE_PIVOT_X - sideCamX);
  const tiltOffsetRad = ((cam.tiltOffsetDeg ?? 0) * Math.PI) / 180;
  // Positive tiltOffsetDeg = tilting phone UP (counter-clockwise in SVG where +Y is down, so subtract!)
  const aimAngle = baseAimAngle - tiltOffsetRad;
  const effectiveAngleDeg = Math.round(clamp(cam.angleDeg - (cam.tiltOffsetDeg ?? 0), 0, 90));
  const rayLen = 230;
  const ray1X = sideCamX + Math.cos(aimAngle - vFov / 2) * rayLen;
  const ray1Y = sideCamY + Math.sin(aimAngle - vFov / 2) * rayLen;
  const ray2X = sideCamX + Math.cos(aimAngle + vFov / 2) * rayLen;
  const ray2Y = sideCamY + Math.sin(aimAngle + vFov / 2) * rayLen;
  const axisEndX = sideCamX + Math.cos(aimAngle) * rayLen;
  const axisEndY = sideCamY + Math.sin(aimAngle) * rayLen;

  // Top-view polar camera position & FOV cone aimed at cake center (synced with 3D azimuthDeg!)
  const azRad = ((cam.azimuthDeg ?? 0) * Math.PI) / 180;
  const topR = cam.distanceCm * TOP_PX_PER_CM;
  const topCamX = TOP_CX + Math.sin(azRad) * topR;
  const topCamY = TOP_CAKE_Y + Math.cos(azRad) * topR;
  const hFov = getHFovRad(cam.zoom);
  const topAimAngle = Math.atan2(TOP_CAKE_Y - topCamY, TOP_CX - topCamX);
  const topRayLen = 210;
  const topRay1X = topCamX + Math.cos(topAimAngle - hFov / 2) * topRayLen;
  const topRay1Y = topCamY + Math.sin(topAimAngle - hFov / 2) * topRayLen;
  const topRay2X = topCamX + Math.cos(topAimAngle + hFov / 2) * topRayLen;
  const topRay2Y = topCamY + Math.sin(topAimAngle + hFov / 2) * topRayLen;

  // 45° sweet spot arc helper in Side-View (radius 130px)
  const sweetR = 130;
  const aStart = (30 * Math.PI) / 180;
  const aEnd = (50 * Math.PI) / 180;
  const sweetX1 = SIDE_PIVOT_X - Math.cos(aStart) * sweetR;
  const sweetY1 = SIDE_TABLE_Y - Math.sin(aStart) * sweetR;
  const sweetX2 = SIDE_PIVOT_X - Math.cos(aEnd) * sweetR;
  const sweetY2 = SIDE_TABLE_Y - Math.sin(aEnd) * sweetR;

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
          <pattern id="ds-bp-grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path
              d="M 20 0 L 0 0 0 20"
              fill="none"
              stroke="#38bdf8"
              strokeOpacity="0.09"
              strokeWidth="0.7"
            />
          </pattern>
          <linearGradient id="ds-fov-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.05" />
          </linearGradient>
        </defs>

        <rect x={0} y={0} width={SIM_W} height={SIM_H} fill="url(#ds-bp-grid)" />

        {viewMode === 'side' ? (
          /* ================= SIDE VIEW (각도 & 거리 조작) ================= */
          <g>
            {/* Distance guide arcs (50cm, 100cm, 150cm) */}
            {[50, 100, 150].map((cm) => {
              const r = cm * SIDE_PX_PER_CM;
              return (
                <path
                  key={cm}
                  d={`M ${SIDE_PIVOT_X - r} ${SIDE_TABLE_Y} A ${r} ${r} 0 0 1 ${SIDE_PIVOT_X} ${SIDE_TABLE_Y - r}`}
                  fill="none"
                  stroke="#38bdf8"
                  strokeOpacity={0.14}
                  strokeDasharray="3 3"
                  strokeWidth={0.9}
                />
              );
            })}

            {/* 45° Sweet-spot highlighted arc */}
            <path
              d={`M ${sweetX1} ${sweetY1} A ${sweetR} ${sweetR} 0 0 1 ${sweetX2} ${sweetY2}`}
              fill="none"
              stroke="#fbbf24"
              strokeWidth={4}
              strokeOpacity={0.45}
              strokeLinecap="round"
            />
            <text
              x={SIDE_PIVOT_X - Math.cos((42 * Math.PI) / 180) * (sweetR + 18)}
              y={SIDE_TABLE_Y - Math.sin((42 * Math.PI) / 180) * (sweetR + 18)}
              textAnchor="middle"
              fill="#fbbf24"
              fontSize={9}
              fontWeight={700}
            >
              감성 45°
            </text>

            {/* Angle reference rays (15°, 45°, 85°) */}
            {[
              { deg: 15, label: '15° 로우' },
              { deg: 45, label: '45°' },
              { deg: 85, label: '85° 항공' },
            ].map((item) => {
              const rad = (item.deg * Math.PI) / 180;
              const rx = SIDE_PIVOT_X - Math.cos(rad) * 165;
              const ry = SIDE_TABLE_Y - Math.sin(rad) * 165;
              return (
                <g key={item.deg}>
                  <line
                    x1={SIDE_PIVOT_X}
                    y1={SIDE_TABLE_Y}
                    x2={rx}
                    y2={ry}
                    stroke={item.deg === 45 ? '#fbbf24' : '#38bdf8'}
                    strokeOpacity={item.deg === 45 ? 0.35 : 0.14}
                    strokeDasharray="3 3"
                    strokeWidth={0.9}
                  />
                  <text
                    x={SIDE_PIVOT_X - Math.cos(rad) * 176}
                    y={Math.max(14, SIDE_TABLE_Y - Math.sin(rad) * 176)}
                    textAnchor="middle"
                    fill={item.deg === 45 ? '#fbbf24' : '#7dd3fc'}
                    fillOpacity={0.7}
                    fontSize={8}
                    fontFamily="monospace"
                  >
                    {item.label}
                  </text>
                </g>
              );
            })}

            {/* Cafe Table Line */}
            <line
              x1={30}
              y1={SIDE_TABLE_Y}
              x2={SIM_W - 18}
              y2={SIDE_TABLE_Y}
              stroke="#94a3b8"
              strokeWidth={2.5}
            />
            <text x={34} y={SIDE_TABLE_Y + 14} fill="#64748b" fontSize={8.5}>
              카페 테이블
            </text>

            {/* FOV Cone */}
            <polygon
              points={`${sideCamX},${sideCamY} ${ray1X},${ray1Y} ${ray2X},${ray2Y}`}
              fill="url(#ds-fov-grad)"
            />
            <line
              x1={sideCamX}
              y1={sideCamY}
              x2={ray1X}
              y2={ray1Y}
              stroke="#38bdf8"
              strokeWidth={1.3}
              strokeOpacity={0.78}
            />
            <line
              x1={sideCamX}
              y1={sideCamY}
              x2={ray2X}
              y2={ray2Y}
              stroke="#38bdf8"
              strokeWidth={1.3}
              strokeOpacity={0.78}
            />
            <line
              x1={sideCamX}
              y1={sideCamY}
              x2={axisEndX}
              y2={axisEndY}
              stroke="#fbbf24"
              strokeDasharray="4 3"
              strokeWidth={1}
              strokeOpacity={0.7}
            />

            {/* Iced Latte Silhouette (behind cake) */}
            <g transform={`translate(${SIDE_PIVOT_X + 46}, ${SIDE_TABLE_Y})`}>
              <rect x={-7} y={-28} width={14} height={28} rx={2} fill="#78350f" stroke="#d97706" strokeWidth={1} />
              <line x1={2} y1={-28} x2={7} y2={-38} stroke="#fef3c7" strokeWidth={1.5} />
              <text x={0} y={13} textAnchor="middle" fill="#94a3b8" fontSize={8}>
                라떼
              </text>
            </g>

            {/* Strawberry Cake Icon (Pivot) */}
            <g transform={`translate(${SIDE_PIVOT_X}, ${SIDE_TABLE_Y})`}>
              <ellipse cx={0} cy={-1} rx={20} ry={3} fill="#e2e8f0" />
              <rect x={-12} y={-18} width={24} height={16} rx={2} fill="#fde68a" stroke="#fffbeb" strokeWidth={1} />
              <rect x={-12} y={-12} width={24} height={4} fill="#ffffff" />
              <circle cx={-4} cy={-21} r={3.5} fill="#e11d48" />
              <circle cx={4} cy={-21} r={3.5} fill="#e11d48" />
              <text x={0} y={13} textAnchor="middle" fill="#f8fafc" fontSize={8.5} fontWeight={700}>
                케이크
              </text>
            </g>

            {/* Draggable Smartphone Camera */}
            <g
              transform={`translate(${sideCamX}, ${sideCamY}) rotate(${(aimAngle * 180) / Math.PI})`}
            >
              <circle
                cx={0}
                cy={0}
                r={17}
                fill="#38bdf8"
                fillOpacity={0.16}
                stroke="#38bdf8"
                strokeOpacity={0.55}
                strokeDasharray="3 2"
              />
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
              <rect x={4} y={-4} width={3.5} height={8} rx={1} fill="#fbbf24" />
            </g>

            {/* Live Angle & Distance Readout */}
            <text
              x={12}
              y={18}
              fill="#bae6fd"
              fontSize={9.5}
              fontFamily="monospace"
              fontWeight={700}
            >
              각도 {effectiveAngleDeg}° · 거리 {Math.round(cam.distanceCm)}cm · {LENS_SPECS[cam.zoom].label}
            </text>
            <text
              x={SIM_W - 10}
              y={SIM_H - 6}
              textAnchor="end"
              fill="#7dd3fc"
              fillOpacity={0.65}
              fontSize={8.5}
            >
              카메라를 드래그해 각도(45°)·거리를 조절하세요
            </text>
          </g>
        ) : (
          /* ================= TOP VIEW (테이블 평면도) ================= */
          <g>
            {/* Table surface boundary */}
            <rect
              x={26}
              y={22}
              width={SIM_W - 52}
              height={110}
              rx={8}
              fill="#1e293b"
              fillOpacity={0.45}
              stroke="#475569"
              strokeWidth={1.3}
            />
            <text x={34} y={36} fill="#94a3b8" fontSize={8.5} fontWeight={600}>
              카페 테이블 위 (빨간 요소 = 영수증·물티슈)
            </text>

            {/* Table Clutter markers (Red) */}
            <rect x={54} y={54} width={22} height={14} rx={2} fill="#f43f5e" fillOpacity={0.75} />
            <text x={65} y={80} textAnchor="middle" fill="#fda4af" fontSize={7.5}>영수증</text>
            <rect x={316} y={58} width={26} height={15} rx={3} fill="#f43f5e" fillOpacity={0.75} />
            <text x={329} y={84} textAnchor="middle" fill="#fda4af" fontSize={7.5}>물티슈</text>

            {/* Iced Latte (top-right behind cake) */}
            <circle cx={TOP_CX + 66} cy={48} r={9} fill="#92400e" stroke="#fbbf24" strokeWidth={1.1} />
            <text x={TOP_CX + 66} y={35} textAnchor="middle" fill="#fde68a" fontSize={7.5}>라떼</text>

            {/* FOV Cone (rotates smoothly with azimuthDeg!) */}
            <polygon
              points={`${topCamX},${topCamY} ${topRay1X},${topRay1Y} ${topRay2X},${topRay2Y}`}
              fill="url(#ds-fov-grad)"
            />
            <line
              x1={topCamX}
              y1={topCamY}
              x2={topRay1X}
              y2={topRay1Y}
              stroke="#38bdf8"
              strokeWidth={1.3}
              strokeOpacity={0.8}
            />
            <line
              x1={topCamX}
              y1={topCamY}
              x2={topRay2X}
              y2={topRay2Y}
              stroke="#38bdf8"
              strokeWidth={1.3}
              strokeOpacity={0.8}
            />

            {/* Main Cake Plate */}
            <g transform={`translate(${TOP_CX}, ${TOP_CAKE_Y})`}>
              <circle cx={0} cy={0} r={18} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={1.2} />
              <circle cx={0} cy={0} r={10} fill="#fde68a" />
              <circle cx={0} cy={0} r={4} fill="#e11d48" />
              <text x={0} y={29} textAnchor="middle" fill="#f8fafc" fontSize={8.5} fontWeight={700}>
                케이크
              </text>
            </g>

            {/* Draggable Camera (rotated toward cake!) */}
            <g transform={`translate(${topCamX}, ${topCamY}) rotate(${-(cam.azimuthDeg ?? 0)})`}>
              <circle
                cx={0}
                cy={0}
                r={17}
                fill="#38bdf8"
                fillOpacity={0.16}
                stroke="#38bdf8"
                strokeOpacity={0.5}
                strokeDasharray="3 2"
              />
              <rect
                x={-11}
                y={-5}
                width={22}
                height={10}
                rx={3}
                fill="#0ea5e9"
                stroke="#e0f2fe"
                strokeWidth={1.3}
              />
              <rect x={-4} y={-8} width={8} height={3.5} rx={1} fill="#fbbf24" />
            </g>

            <text
              x={SIM_W - 10}
              y={SIM_H - 6}
              textAnchor="end"
              fill="#7dd3fc"
              fillOpacity={0.65}
              fontSize={8.5}
            >
              카메라를 앞뒤·좌우로 드래그 (2x에서 잡동사니 제거 확인)
            </text>
          </g>
        )}
      </svg>
    </div>
  );
};
