import React from 'react';
import { BackgroundStyle, CameraState, LENS_SPECS, MissionId } from '../types';
import {
  BG_FAR_Z,
  BG_MID_Z,
  clamp,
  getHorizonY,
  projectPoint,
  VF_CX,
  VF_CY,
  VF_HEIGHT,
  VF_WIDTH,
} from '../optics';

interface ViewfinderSceneProps {
  cam: CameraState;
  showGrid?: boolean;
  missionGuide?: MissionId | null;
  bgStyle?: BackgroundStyle;
  className?: string;
}

interface BuildingDef {
  id: string;
  x: number;
  w: number;
  h: number;
  z: number;
  tone: string;
  landmark?: boolean;
  windows?: boolean;
}

const FAR_BUILDINGS: BuildingDef[] = [
  { id: 'f1', x: -16, w: 4.5, h: 9.5, z: BG_FAR_Z + 4, tone: '#182238' },
  { id: 'f2', x: -11, w: 3.8, h: 12.0, z: BG_FAR_Z + 2, tone: '#1b2740', windows: true },
  { id: 'f3', x: -6.5, w: 3.6, h: 10.0, z: BG_FAR_Z + 1, tone: '#1e2c48' },
  { id: 'f4', x: -2.8, w: 2.6, h: 8.5, z: BG_FAR_Z + 2, tone: '#1c2842', windows: true },
  // Central architectural landmark tower that looks dramatic when compressed!
  { id: 'landmark', x: 0, w: 3.4, h: 15.5, z: BG_FAR_Z, tone: '#243556', landmark: true, windows: true },
  { id: 'f5', x: 3.2, w: 2.8, h: 9.0, z: BG_FAR_Z + 2, tone: '#1c2842', windows: true },
  { id: 'f6', x: 7.0, w: 4.0, h: 11.5, z: BG_FAR_Z + 1, tone: '#1b2740' },
  { id: 'f7', x: 12.0, w: 4.2, h: 10.2, z: BG_FAR_Z + 3, tone: '#182238', windows: true },
  { id: 'f8', x: 17.0, w: 4.8, h: 8.8, z: BG_FAR_Z + 4, tone: '#161f33' },
];

const MID_TREES = [
  { id: 't1', x: -2.5, z: BG_MID_Z, h: 4.2, r: 1.35 },
  { id: 't2', x: 2.6, z: BG_MID_Z + 0.5, h: 4.6, r: 1.45 },
  { id: 't3', x: -8.2, z: BG_MID_Z + 1.5, h: 3.9, r: 1.2 },
  { id: 't4', x: 8.4, z: BG_MID_Z + 1.2, h: 4.1, r: 1.25 },
];

export const ViewfinderScene: React.FC<ViewfinderSceneProps> = ({
  cam,
  showGrid = false,
  missionGuide = null,
  bgStyle = 'photo',
  className = 'w-full h-full',
}) => {
  const horizonY = getHorizonY(cam);

  // Optical background plate math for 'photo' and 'illust' (16:9 plates)
  const bgOpticalFactor =
    (LENS_SPECS[cam.zoom].mm / 26) * (14.3 / (cam.distance + 12.0));
  const bgImgH = 380 * (0.62 + 0.76 * bgOpticalFactor);
  const bgImgW = bgImgH * (16 / 9);
  // Subtle lateral parallax (background moves less than foreground subject)
  const bgShiftX = -cam.offsetX * 16 * bgOpticalFactor;
  // Horizon-synced vertical shift: align image's eye-level horizon (~53% height) near horizonY
  const idealHorizonOffsetY = (horizonY - VF_CY) * 0.62 + (cam.height - 1.35) * 18;
  const maxVertPan = Math.max(0, (bgImgH - VF_HEIGHT) / 2);
  const bgCenterY = VF_CY + clamp(idealHorizonOffsetY, -maxVertPan, maxVertPan);
  const maxHorizPan = Math.max(0, (bgImgW - VF_WIDTH) / 2);
  const bgCenterX = VF_CX + clamp(bgShiftX, -maxHorizPan, maxHorizPan);

  // Realistic optical DoF blur driven by aperture (f-stop) + telephoto focal length
  const apertureBlurBase =
    cam.aperture === 1.4
      ? 4.0
      : cam.aperture === 2.0
        ? 2.6
        : cam.aperture === 2.8
          ? 1.5
          : cam.aperture === 5.6
            ? 0.45
            : 0;
  const teleDofBoost = cam.zoom === 3 ? 1.35 : cam.zoom === 2 ? 1.15 : cam.zoom === 0.5 ? 0.45 : 1.0;
  const bgBlurPx = Number((apertureBlurBase * teleDofBoost).toFixed(2));
  const bgImageHref = bgStyle === 'photo' ? '/bg-street-photo.jpg' : '/bg-street.jpg';
  const exposureBrightness = clamp(1 + cam.exposure * 0.28, 0.4, 1.65);

  // Project ground perspective lines (sidewalk tiles / street lanes)
  const groundLines = [-8, -5, -2.5, -1.2, 1.2, 2.5, 5, 8].map((gx) => {
    const nearP = projectPoint(gx, 0, Math.max(-cam.distance + 0.35, -3), cam);
    const farP = projectPoint(gx, 0, 28, cam);
    return { gx, nearP, farP };
  });

  // Project subject keypoints with realistic depth nuance for low/high-angle leg proportion
  const lowAngleBoost = Math.max(0, 1.25 - cam.height) * 0.14;
  const highAngleFactor = Math.max(0, cam.height - 1.35) * 0.14;
  const zFeet = -0.1 - lowAngleBoost + highAngleFactor;
  const zKnee = -0.05 - lowAngleBoost * 0.5 + highAngleFactor * 0.5;
  const zHip = 0;
  const zShoulder = 0.04 + lowAngleBoost * 0.4 - highAngleFactor * 0.5;
  const zHead = 0.08 + lowAngleBoost * 0.7 - highAngleFactor * 0.9;

  const pFeet = projectPoint(0, 0, zFeet, cam);
  const pAnkle = projectPoint(0, 0.1, zFeet * 0.85, cam);
  const pKnee = projectPoint(0, 0.48, zKnee, cam);
  const pHip = projectPoint(0, 0.94, zHip, cam);
  const pWaist = projectPoint(0, 1.08, zHip, cam);
  const pShoulder = projectPoint(0, 1.42, zShoulder, cam);
  const pNeck = projectPoint(0, 1.49, zShoulder, cam);
  const pHead = projectPoint(0, 1.61, zHead, cam);
  const pHeadTop = projectPoint(0, 1.72, zHead, cam);

  const headRadius = Math.max(3, (pNeck.v - pHeadTop.v) * 0.52);
  const shoulderHalfW = Math.max(5, pShoulder.scale * 0.21);
  const waistHalfW = Math.max(4, pWaist.scale * 0.13);
  const hipHalfW = Math.max(4.5, pHip.scale * 0.155);
  const kneeOffset = Math.max(2.5, pKnee.scale * 0.085);
  const footOffset = Math.max(3, pFeet.scale * 0.11);
  const legW = Math.max(2.5, pKnee.scale * 0.068);
  const armW = Math.max(2, pShoulder.scale * 0.052);

  // Project mid-ground street clutter (visible in 0.5x / 1x wide angle, cropped out in 2x / 3x!)
  const clutterSignL = projectPoint(-4.6, 0, BG_MID_Z - 1.5, cam);
  const clutterTrashL = projectPoint(-3.4, 0, BG_MID_Z - 2.5, cam);
  const clutterCarR = projectPoint(5.2, 0, BG_MID_Z - 1.2, cam);
  const clutterConeR = projectPoint(3.6, 0, BG_MID_Z - 3.0, cam);

  // Project distant warm sun/moon glow behind landmark
  const sunP = projectPoint(1.2, 7.5, 36, cam);

  return (
    <svg
      viewBox={`0 0 ${VF_WIDTH} ${VF_HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      className={className}
      style={
        cam.exposure !== 0
          ? { filter: `brightness(${exposureBrightness.toFixed(2)})` }
          : undefined
      }
    >
      <defs>
        <linearGradient id="vf-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0b132b" />
          <stop offset="52%" stopColor="#1c2f54" />
          <stop offset="86%" stopColor="#464b6e" />
          <stop offset="100%" stopColor="#a8685c" />
        </linearGradient>
        <linearGradient id="vf-ground" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1e2433" />
          <stop offset="100%" stopColor="#11141d" />
        </linearGradient>
        <radialGradient id="vf-sun" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fde68a" stopOpacity="0.65" />
          <stop offset="45%" stopColor="#f59e0b" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="vf-coat" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f8fafc" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </linearGradient>
        <linearGradient id="vf-pants" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#334155" />
          <stop offset="100%" stopColor="#1e293b" />
        </linearGradient>
        <radialGradient id="vf-vignette" cx="50%" cy="50%" r="72%">
          <stop offset="60%" stopColor="#000000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.34" />
        </radialGradient>
        <filter id="vf-person-shadow" x="-25%" y="-15%" width="150%" height="130%">
          <feDropShadow dx="0" dy="3" stdDeviation="3.5" floodColor="#09090b" floodOpacity="0.45" />
        </filter>
      </defs>

      {/* Sky & Background Layer */}
      {bgStyle !== 'vector' ? (
        <g>
          <rect x={0} y={0} width={VF_WIDTH} height={VF_HEIGHT} fill="#0b132b" />
          <image
            href={bgImageHref}
            x={bgCenterX - bgImgW / 2}
            y={bgCenterY - bgImgH / 2}
            width={bgImgW}
            height={bgImgH}
            preserveAspectRatio="xMidYMid slice"
            style={bgBlurPx > 0 ? { filter: `blur(${bgBlurPx}px)` } : undefined}
          />
          {/* Subtle vignette for realistic lens look & UI legibility */}
          <rect
            x={0}
            y={0}
            width={VF_WIDTH}
            height={VF_HEIGHT}
            fill="url(#vf-vignette)"
            pointerEvents="none"
          />
        </g>
      ) : (
        <>
          {/* Sky Backdrop */}
          <rect x={0} y={0} width={VF_WIDTH} height={VF_HEIGHT} fill="url(#vf-sky)" />

      {/* Warm sunset glow */}
      {sunP.visible && (
        <circle
          cx={sunP.u}
          cy={sunP.v}
          r={Math.max(36, sunP.scale * 4.5)}
          fill="url(#vf-sun)"
        />
      )}

      {/* Ground Plane */}
      <rect
        x={0}
        y={Math.max(-40, Math.min(VF_HEIGHT + 40, horizonY))}
        width={VF_WIDTH}
        height={VF_HEIGHT * 2}
        fill="url(#vf-ground)"
      />

      {/* Horizon highlight */}
      <line
        x1={0}
        y1={horizonY}
        x2={VF_WIDTH}
        y2={horizonY}
        stroke="#f59e0b"
        strokeOpacity={0.28}
        strokeWidth={1}
      />

      {/* Perspective Ground Grid / Sidewalk Lines */}
      <g stroke="#94a3b8" strokeOpacity={0.14} strokeWidth={1}>
        {groundLines.map(({ gx, nearP, farP }) =>
          nearP.visible && farP.visible ? (
            <line
              key={gx}
              x1={nearP.u}
              y1={nearP.v}
              x2={farP.u}
              y2={farP.v}
            />
          ) : null
        )}
        {/* Horizontal depth crosswalk lines */}
        {[0, 2.5, 5.5, 9.0, 14.0].map((zLine) => {
          const pL = projectPoint(-14, 0, zLine, cam);
          const pR = projectPoint(14, 0, zLine, cam);
          if (!pL.visible || !pR.visible) return null;
          return (
            <line
              key={zLine}
              x1={pL.u}
              y1={pL.v}
              x2={pR.u}
              y2={pR.v}
              strokeOpacity={zLine === 0 ? 0.25 : 0.1}
            />
          );
        })}
      </g>

      {/* Far City Skyline */}
      <g>
        {FAR_BUILDINGS.map((b) => {
          const base = projectPoint(b.x, 0, b.z, cam);
          const top = projectPoint(b.x, b.h, b.z, cam);
          if (!base.visible || !top.visible) return null;
          const bw = b.w * base.scale;
          const bh = Math.max(2, base.v - top.v);
          const bx = base.u - bw / 2;
          const by = top.v;

          if (bx + bw < -40 || bx > VF_WIDTH + 40) return null;

          return (
            <g key={b.id}>
              <rect
                x={bx}
                y={by}
                width={bw}
                height={bh}
                fill={b.tone}
                stroke="#334155"
                strokeWidth={0.6}
              />
              {b.landmark && (
                <>
                  {/* Stylized spire & warm arch on central landmark */}
                  <polygon
                    points={`${base.u - bw * 0.35},${by} ${base.u},${by - bh * 0.22} ${base.u + bw * 0.35},${by}`}
                    fill="#2d436e"
                  />
                  <line
                    x1={base.u}
                    y1={by - bh * 0.22}
                    x2={base.u}
                    y2={by - bh * 0.36}
                    stroke="#fbbf24"
                    strokeWidth={1.2}
                    strokeOpacity={0.7}
                  />
                  <circle
                    cx={base.u}
                    cy={by - bh * 0.36}
                    r={1.6}
                    fill="#fbbf24"
                  />
                </>
              )}
              {b.windows && bw > 14 && (
                <g fill="#fde68a" fillOpacity={0.22}>
                  {[0.18, 0.34, 0.5, 0.66, 0.8].map((ry) => (
                    <g key={ry}>
                      <rect
                        x={bx + bw * 0.18}
                        y={by + bh * ry}
                        width={bw * 0.22}
                        height={Math.max(1.5, bh * 0.04)}
                        rx={0.5}
                      />
                      <rect
                        x={bx + bw * 0.6}
                        y={by + bh * ry}
                        width={bw * 0.22}
                        height={Math.max(1.5, bh * 0.04)}
                        rx={0.5}
                      />
                    </g>
                  ))}
                </g>
              )}
            </g>
          );
        })}
      </g>

      {/* Mid-ground Trees (Frame nicely in telephoto) */}
      <g>
        {MID_TREES.map((t) => {
          const base = projectPoint(t.x, 0, t.z, cam);
          const crown = projectPoint(t.x, t.h * 0.72, t.z, cam);
          if (!base.visible || !crown.visible) return null;
          const r = t.r * crown.scale;
          if (base.u + r < -30 || base.u - r > VF_WIDTH + 30) return null;
          const trunkW = Math.max(2, base.scale * 0.22);

          return (
            <g key={t.id}>
              <rect
                x={base.u - trunkW / 2}
                y={crown.v}
                width={trunkW}
                height={Math.max(2, base.v - crown.v)}
                fill="#1e293b"
              />
              <circle
                cx={crown.u}
                cy={crown.v}
                r={r}
                fill="#164e4a"
                fillOpacity={0.92}
              />
              <circle
                cx={crown.u - r * 0.25}
                cy={crown.v - r * 0.2}
                r={r * 0.65}
                fill="#1f6f68"
                fillOpacity={0.65}
              />
            </g>
          );
        })}
      </g>

      {/* Distracting Side Clutter (visible in 0.5x / 1x, cleanly cropped out in 2x / 3x!) */}
      <g>
        {/* Left neon signboard */}
        {clutterSignL.visible && (
          <g>
            <rect
              x={clutterSignL.u - clutterSignL.scale * 0.07}
              y={clutterSignL.v - clutterSignL.scale * 2.7}
              width={clutterSignL.scale * 0.14}
              height={clutterSignL.scale * 2.7}
              fill="#475569"
            />
            <rect
              x={clutterSignL.u - clutterSignL.scale * 0.65}
              y={clutterSignL.v - clutterSignL.scale * 2.9}
              width={clutterSignL.scale * 1.3}
              height={clutterSignL.scale * 0.85}
              rx={2}
              fill="#be123c"
              stroke="#fda4af"
              strokeWidth={0.8}
            />
          </g>
        )}

        {/* Left street trash bin */}
        {clutterTrashL.visible && (
          <g>
            <rect
              x={clutterTrashL.u - clutterTrashL.scale * 0.28}
              y={clutterTrashL.v - clutterTrashL.scale * 0.95}
              width={clutterTrashL.scale * 0.56}
              height={clutterTrashL.scale * 0.95}
              rx={1.5}
              fill="#3f3f46"
              stroke="#71717a"
              strokeWidth={0.7}
            />
          </g>
        )}

        {/* Right parked car silhouette */}
        {clutterCarR.visible && (
          <g>
            <rect
              x={clutterCarR.u - clutterCarR.scale * 1.15}
              y={clutterCarR.v - clutterCarR.scale * 0.85}
              width={clutterCarR.scale * 2.3}
              height={clutterCarR.scale * 0.65}
              rx={3}
              fill="#334155"
              stroke="#64748b"
              strokeWidth={0.7}
            />
            <path
              d={`M ${clutterCarR.u - clutterCarR.scale * 0.7} ${clutterCarR.v - clutterCarR.scale * 0.85}
                  L ${clutterCarR.u - clutterCarR.scale * 0.45} ${clutterCarR.v - clutterCarR.scale * 1.35}
                  L ${clutterCarR.u + clutterCarR.scale * 0.55} ${clutterCarR.v - clutterCarR.scale * 1.35}
                  L ${clutterCarR.u + clutterCarR.scale * 0.85} ${clutterCarR.v - clutterCarR.scale * 0.85} Z`}
              fill="#475569"
            />
            <circle
              cx={clutterCarR.u - clutterCarR.scale * 0.68}
              cy={clutterCarR.v - clutterCarR.scale * 0.22}
              r={clutterCarR.scale * 0.22}
              fill="#0f172a"
            />
            <circle
              cx={clutterCarR.u + clutterCarR.scale * 0.68}
              cy={clutterCarR.v - clutterCarR.scale * 0.22}
              r={clutterCarR.scale * 0.22}
              fill="#0f172a"
            />
          </g>
        )}

        {/* Right traffic cone */}
        {clutterConeR.visible && (
          <polygon
            points={`${clutterConeR.u - clutterConeR.scale * 0.22},${clutterConeR.v} ${clutterConeR.u},${clutterConeR.v - clutterConeR.scale * 0.68} ${clutterConeR.u + clutterConeR.scale * 0.22},${clutterConeR.v}`}
            fill="#ea580c"
          />
        )}
      </g>
        </>
      )}

      {/* Subject: Clean 2D Vector Person */}
      {pFeet.visible && pHead.visible && (
        <g filter={bgStyle !== 'vector' ? 'url(#vf-person-shadow)' : undefined}>
          {/* Ground contact shadow */}
          <ellipse
            cx={pFeet.u}
            cy={pFeet.v + 1}
            rx={Math.max(8, footOffset * 2.1)}
            ry={Math.max(2, footOffset * 0.35)}
            fill="#020617"
            fillOpacity={0.55}
          />

          {/* Left & Right Legs (Trousers) */}
          <path
            d={`M ${pHip.u - hipHalfW * 0.9} ${pHip.v}
                L ${pKnee.u - kneeOffset - legW * 0.5} ${pKnee.v}
                L ${pAnkle.u - footOffset - legW * 0.35} ${pAnkle.v}
                L ${pAnkle.u - footOffset + legW * 0.55} ${pAnkle.v}
                L ${pKnee.u - kneeOffset + legW * 0.6} ${pKnee.v}
                L ${pHip.u - 1} ${pHip.v + (pKnee.v - pHip.v) * 0.12} Z`}
            fill="url(#vf-pants)"
          />
          <path
            d={`M ${pHip.u + hipHalfW * 0.9} ${pHip.v}
                L ${pKnee.u + kneeOffset + legW * 0.5} ${pKnee.v}
                L ${pAnkle.u + footOffset + legW * 0.35} ${pAnkle.v}
                L ${pAnkle.u + footOffset - legW * 0.55} ${pAnkle.v}
                L ${pKnee.u + kneeOffset - legW * 0.6} ${pKnee.v}
                L ${pHip.u + 1} ${pHip.v + (pKnee.v - pHip.v) * 0.12} Z`}
            fill="url(#vf-pants)"
          />

          {/* Sneakers */}
          <ellipse
            cx={pFeet.u - footOffset}
            cy={pFeet.v - Math.max(1.5, (pFeet.v - pAnkle.v) * 0.35)}
            rx={Math.max(3, legW * 0.85)}
            ry={Math.max(2, (pFeet.v - pAnkle.v) * 0.45)}
            fill="#f1f5f9"
          />
          <ellipse
            cx={pFeet.u + footOffset}
            cy={pFeet.v - Math.max(1.5, (pFeet.v - pAnkle.v) * 0.35)}
            rx={Math.max(3, legW * 0.85)}
            ry={Math.max(2, (pFeet.v - pAnkle.v) * 0.45)}
            fill="#f1f5f9"
          />

          {/* Arms */}
          <path
            d={`M ${pShoulder.u - shoulderHalfW} ${pShoulder.v + 2}
                L ${pHip.u - hipHalfW * 1.45} ${pHip.v + (pKnee.v - pHip.v) * 0.08}`}
            stroke="#cbd5e1"
            strokeWidth={armW * 1.8}
            strokeLinecap="round"
          />
          <path
            d={`M ${pShoulder.u + shoulderHalfW} ${pShoulder.v + 2}
                L ${pHip.u + hipHalfW * 1.45} ${pHip.v + (pKnee.v - pHip.v) * 0.08}`}
            stroke="#cbd5e1"
            strokeWidth={armW * 1.8}
            strokeLinecap="round"
          />

          {/* Torso / Jacket */}
          <path
            d={`M ${pShoulder.u - shoulderHalfW} ${pShoulder.v}
                Q ${pNeck.u} ${pShoulder.v - 3} ${pShoulder.u + shoulderHalfW} ${pShoulder.v}
                L ${pWaist.u + waistHalfW} ${pWaist.v}
                L ${pHip.u + hipHalfW} ${pHip.v + 2}
                L ${pHip.u - hipHalfW} ${pHip.v + 2}
                L ${pWaist.u - waistHalfW} ${pWaist.v} Z`}
            fill="url(#vf-coat)"
          />
          {/* Subtle jacket center lapel / accent */}
          <line
            x1={pNeck.u}
            y1={pShoulder.v}
            x2={pHip.u}
            y2={pHip.v + 2}
            stroke="#94a3b8"
            strokeWidth={Math.max(0.8, shoulderHalfW * 0.06)}
          />

          {/* Neck & Head */}
          <rect
            x={pNeck.u - headRadius * 0.32}
            y={pHead.v + headRadius * 0.5}
            width={headRadius * 0.64}
            height={Math.max(2, pShoulder.v - pHead.v - headRadius * 0.3)}
            fill="#e2e8f0"
          />
          <circle cx={pHead.u} cy={pHead.v} r={headRadius} fill="#f1f5f9" />
          {/* Clean minimalist hair silhouette */}
          <path
            d={`M ${pHead.u - headRadius * 1.02} ${pHead.v - headRadius * 0.05}
                A ${headRadius * 1.04} ${headRadius * 1.08} 0 0 1 ${pHead.u + headRadius * 1.02} ${pHead.v - headRadius * 0.05}
                Q ${pHead.u} ${pHead.v - headRadius * 0.45} ${pHead.u - headRadius * 1.02} ${pHead.v - headRadius * 0.05} Z`}
            fill="#1e293b"
          />
        </g>
      )}

      {/* Mission Guide Overlays (subtle, non-intrusive) */}
      {missionGuide === 'mission1' && (
        <g pointerEvents="none">
          {/* Target framing bracket for Mission 1: keep person inside this height */}
          <rect
            x={VF_CX - 62}
            y={VF_HEIGHT * 0.16}
            width={124}
            height={VF_HEIGHT * 0.68}
            rx={6}
            fill="none"
            stroke="#fbbf24"
            strokeWidth={1.3}
            strokeDasharray="6 5"
            strokeOpacity={0.72}
          />
          <text
            x={VF_CX}
            y={VF_HEIGHT * 0.16 - 6}
            textAnchor="middle"
            fill="#fbbf24"
            fontSize={9.5}
            fontWeight={600}
            opacity={0.85}
          >
            인물 크기 가이드
          </text>
        </g>
      )}

      {missionGuide === 'mission2' && (
        <g pointerEvents="none">
          {/* Target zone near bottom 3rd line for feet */}
          <rect
            x={VF_CX - 90}
            y={VF_HEIGHT * 0.72}
            width={180}
            height={VF_HEIGHT * 0.22}
            rx={4}
            fill="#38bdf8"
            fillOpacity={0.09}
            stroke="#38bdf8"
            strokeWidth={1.2}
            strokeDasharray="5 4"
            strokeOpacity={0.8}
          />
          <text
            x={VF_CX}
            y={VF_HEIGHT * 0.72 - 5}
            textAnchor="middle"
            fill="#38bdf8"
            fontSize={9.5}
            fontWeight={600}
            opacity={0.9}
          >
            발끝 정렬 구간
          </text>
        </g>
      )}

      {/* Rule of Thirds Grid */}
      {showGrid && (
        <g stroke="#ffffff" strokeOpacity={0.28} strokeWidth={0.8} pointerEvents="none">
          <line x1={VF_WIDTH / 3} y1={0} x2={VF_WIDTH / 3} y2={VF_HEIGHT} />
          <line x1={(VF_WIDTH * 2) / 3} y1={0} x2={(VF_WIDTH * 2) / 3} y2={VF_HEIGHT} />
          <line x1={0} y1={VF_HEIGHT / 3} x2={VF_WIDTH} y2={VF_HEIGHT / 3} />
          <line x1={0} y1={(VF_HEIGHT * 2) / 3} x2={VF_WIDTH} y2={(VF_HEIGHT * 2) / 3} />
        </g>
      )}
    </svg>
  );
};
