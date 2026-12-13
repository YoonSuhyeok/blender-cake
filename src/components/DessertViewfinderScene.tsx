import React from 'react';
import {
  DessertCameraState,
  projectTablePoint,
  VF_HEIGHT,
  VF_WIDTH,
} from '../dessertOptics';
import { clamp, VF_CX, VF_CY } from '../optics';
import { LENS_SPECS } from '../types';

interface DessertViewfinderSceneProps {
  cam: DessertCameraState;
  showGrid?: boolean;
  showGuide?: boolean;
  className?: string;
}

export const DessertViewfinderScene: React.FC<DessertViewfinderSceneProps> = ({
  cam,
  showGrid = false,
  showGuide = false,
  className = 'w-full h-full',
}) => {
  // Optical foreshortening factor: sin(angle) = ellipse vertical squash
  const elevRad = (cam.angleDeg * Math.PI) / 180;
  const sinE = Math.sin(elevRad);
  const cosE = Math.cos(elevRad);

  // Far edge of wood table (z = +38cm) defines where cafe background wall meets table
  const tableBackL = projectTablePoint(-75, 0, 38, cam);
  const tableBackR = projectTablePoint(75, 0, 38, cam);
  const tableBackY = tableBackL.visible ? tableBackL.v : -80;

  // Cafe background image scaling & bokeh (compressed when zoomed to 2x/3x!)
  const bgFactor = (LENS_SPECS[cam.zoom].mm / 26) * (110 / (cam.distanceCm + 75));
  const bgH = 380 * (0.65 + 0.72 * bgFactor);
  const bgW = bgH * (16 / 9);
  const bgShiftX = clamp(-cam.offsetXCm * 2.2 * bgFactor, -(bgW - VF_WIDTH) / 2, (bgW - VF_WIDTH) / 2);
  // As camera lowers (smaller angleDeg), more cafe wall is revealed
  const bgCenterY = clamp(
    tableBackY - bgH * 0.22,
    VF_CY - (bgH - VF_HEIGHT) / 2,
    VF_CY + (bgH - VF_HEIGHT) / 2
  );

  // Aperture + Telephoto depth-of-field blur for background & latte
  const apertureBlur =
    cam.aperture === 1.4
      ? 5.2
      : cam.aperture === 2.0
        ? 3.4
        : cam.aperture === 2.8
          ? 2.0
          : cam.aperture === 5.6
            ? 0.7
            : 0;
  const teleBoost = cam.zoom === 3 ? 1.3 : cam.zoom === 2 ? 1.15 : cam.zoom === 0.5 ? 0.5 : 1.0;
  const bgBlurPx = Number((apertureBlur * teleBoost).toFixed(2));
  const latteBlurPx = Number((apertureBlur * teleBoost * 0.42).toFixed(2));

  const exposureBrightness = clamp(1 + cam.exposure * 0.28, 0.42, 1.65);

  // Project main props on table
  const plateP = projectTablePoint(0, 0, 0, cam);
  const cakeBaseP = projectTablePoint(0, 1.0, 0, cam);
  const cakeTopP = projectTablePoint(0, 8.0, 0, cam);

  const latteBaseP = projectTablePoint(14.5, 0, 15.5, cam);
  const latteTopP = projectTablePoint(14.5, 13.5, 15.5, cam);

  const forkStartP = projectTablePoint(-12.5, 0.3, -6.5, cam);
  const forkEndP = projectTablePoint(-9.5, 0.3, 6.5, cam);

  // Distracting table clutter at wide edges (cropped out nicely in 2x/3x!)
  const receiptP = projectTablePoint(-24, 0.1, 8, cam);
  const tissueP = projectTablePoint(25, 0.4, 4, cam);
  const napkinP = projectTablePoint(-20, 0.1, -13, cam);

  // Plate & Cake radii in screen pixels
  const plateRx = 9.8 * plateP.scale;
  const plateRy = Math.max(3, plateRx * sinE);

  const cakeBaseRx = 5.6 * cakeBaseP.scale;
  const cakeBaseRy = Math.max(2.5, cakeBaseRx * sinE);
  const cakeTopRx = 5.6 * cakeTopP.scale;
  const cakeTopRy = Math.max(2.5, cakeTopRx * sinE);
  const cakeSideH = Math.max(0, cakeBaseP.v - cakeTopP.v);

  // Helper to interpolate seamlessly along the cake cylinder from top (t=0) to base (t=1)
  const cakeAt = (t: number) => ({
    u: cakeTopP.u + (cakeBaseP.u - cakeTopP.u) * t,
    v: cakeTopP.v + (cakeBaseP.v - cakeTopP.v) * t,
    rx: cakeTopRx + (cakeBaseRx - cakeTopRx) * t,
    ry: cakeTopRy + (cakeBaseRy - cakeTopRy) * t,
  });
  const cTop = cakeAt(0);
  const cDrip = cakeAt(0.2);
  const cCreamTop = cakeAt(0.36);
  const cCreamMid = cakeAt(0.5);
  const cCreamBot = cakeAt(0.64);
  const cBot = cakeAt(1);

  // Iced Latte dimensions
  const latteRx = 3.6 * latteBaseP.scale;
  const latteRy = Math.max(2, latteRx * sinE);
  const latteTopRx = 4.1 * latteTopP.scale;
  const latteTopRy = Math.max(2, latteTopRx * sinE);

  // Table wood plank lines for perspective depth
  const woodLines = [-45, -28, -12, 4, 20, 36, 52].map((wx) => {
    const pNear = projectTablePoint(wx, 0, -28, cam);
    const pFar = projectTablePoint(wx, 0, 38, cam);
    return { wx, pNear, pFar };
  });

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
        <linearGradient id="ds-table" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#9c734b" />
          <stop offset="45%" stopColor="#855d38" />
          <stop offset="100%" stopColor="#694628" />
        </linearGradient>
        <linearGradient id="ds-sunbeam" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fef3c7" stopOpacity="0.28" />
          <stop offset="55%" stopColor="#fde68a" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#fde68a" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="ds-latte" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#451a03" stopOpacity="0.88" />
          <stop offset="38%" stopColor="#92400e" stopOpacity="0.82" />
          <stop offset="68%" stopColor="#e7d3be" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#f5ede4" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id="ds-sponge" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#e7c288" />
          <stop offset="50%" stopColor="#f6dba8" />
          <stop offset="100%" stopColor="#d9ae70" />
        </linearGradient>
        <linearGradient id="ds-cream" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#f1ece4" />
          <stop offset="50%" stopColor="#fffdf9" />
          <stop offset="100%" stopColor="#e7dfd4" />
        </linearGradient>
        <radialGradient id="ds-vignette" cx="50%" cy="50%" r="72%">
          <stop offset="60%" stopColor="#000000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.28" />
        </radialGradient>
      </defs>

      {/* 1. Photorealistic Sunlit Seongsu Cafe Background */}
      <rect x={0} y={0} width={VF_WIDTH} height={VF_HEIGHT} fill="#2c221b" />
      <image
        href="/bg-cafe.jpg"
        x={VF_CX + bgShiftX - bgW / 2}
        y={bgCenterY - bgH / 2}
        width={bgW}
        height={bgH}
        preserveAspectRatio="xMidYMid slice"
        style={bgBlurPx > 0 ? { filter: `blur(${bgBlurPx}px)` } : undefined}
      />

      {/* 2. Warm Oak Cafe Tabletop Surface */}
      <polygon
        points={`${Math.min(-60, tableBackL.u)},${tableBackY} ${Math.max(VF_WIDTH + 60, tableBackR.u)},${tableBackY} ${VF_WIDTH + 80},${VF_HEIGHT + 80} -80,${VF_HEIGHT + 80}`}
        fill="url(#ds-table)"
      />
      {/* Table edge highlight */}
      <line
        x1={-40}
        y1={tableBackY}
        x2={VF_WIDTH + 40}
        y2={tableBackY}
        stroke="#c69b6d"
        strokeWidth={1.6}
        strokeOpacity={0.7}
      />

      {/* Perspective Wood Grain Lines */}
      <g stroke="#4a2e16" strokeOpacity={0.22} strokeWidth={1}>
        {woodLines.map(({ wx, pNear, pFar }) =>
          pNear.visible && pFar.visible ? (
            <line key={wx} x1={pNear.u} y1={pNear.v} x2={pFar.u} y2={pFar.v} />
          ) : null
        )}
      </g>

      {/* Diagonal Afternoon Window Sunbeam on Table */}
      <polygon
        points={`0,${tableBackY} ${VF_WIDTH * 0.65},${tableBackY} ${VF_WIDTH * 0.95},${VF_HEIGHT} ${VF_WIDTH * 0.12},${VF_HEIGHT}`}
        fill="url(#ds-sunbeam)"
        pointerEvents="none"
      />

      {/* 3. Wide-Angle Table Clutter (Receipt, Wet Tissue, Crumpled Napkin — vanishes at 2x/3x!) */}
      <g>
        {/* Crumpled white cafe receipt (left-back) */}
        {receiptP.visible && (
          <g transform={`translate(${receiptP.u}, ${receiptP.v}) rotate(-14)`}>
            <rect
              x={-receiptP.scale * 3.8}
              y={-receiptP.scale * 5.2 * sinE}
              width={receiptP.scale * 7.6}
              height={receiptP.scale * 10.4 * sinE}
              rx={1.5}
              fill="#f4f4f5"
              stroke="#d4d4d8"
              strokeWidth={0.8}
            />
            <line
              x1={-receiptP.scale * 2.5}
              y1={-receiptP.scale * 2 * sinE}
              x2={receiptP.scale * 2.5}
              y2={-receiptP.scale * 2 * sinE}
              stroke="#a1a1aa"
              strokeWidth={1}
            />
            <line
              x1={-receiptP.scale * 2.5}
              y1={receiptP.scale * 0.6 * sinE}
              x2={receiptP.scale * 1.5}
              y2={receiptP.scale * 0.6 * sinE}
              stroke="#a1a1aa"
              strokeWidth={1}
            />
          </g>
        )}

        {/* Blue plastic wet tissue packet (right) */}
        {tissueP.visible && (
          <g transform={`translate(${tissueP.u}, ${tissueP.v}) rotate(12)`}>
            <rect
              x={-tissueP.scale * 4.5}
              y={-tissueP.scale * 3.0 * sinE}
              width={tissueP.scale * 9.0}
              height={tissueP.scale * 6.0 * sinE}
              rx={3}
              fill="#e0f2fe"
              stroke="#38bdf8"
              strokeWidth={1.1}
            />
            <rect
              x={-tissueP.scale * 2.2}
              y={-tissueP.scale * 1.1 * sinE}
              width={tissueP.scale * 4.4}
              height={tissueP.scale * 2.2 * sinE}
              rx={1}
              fill="#0284c7"
              fillOpacity={0.75}
            />
          </g>
        )}

        {/* Crumpled brown napkin (front-left) */}
        {napkinP.visible && (
          <ellipse
            cx={napkinP.u}
            cy={napkinP.v}
            rx={napkinP.scale * 4.4}
            ry={Math.max(2, napkinP.scale * 3.2 * sinE)}
            fill="#d6c2a8"
            stroke="#a89074"
            strokeWidth={0.8}
          />
        )}
      </g>

      {/* 4. Iced Cafe Latte Glass (Mid-background right, softly blurred at f/1.4~2.8!) */}
      {latteBaseP.visible && latteTopP.visible && (
        <g style={latteBlurPx > 0 ? { filter: `blur(${latteBlurPx}px)` } : undefined}>
          {/* Cast shadow */}
          <ellipse
            cx={latteBaseP.u + latteRx * 0.35}
            cy={latteBaseP.v + latteRy * 0.25}
            rx={latteRx * 1.25}
            ry={latteRy * 1.15}
            fill="#2b180a"
            fillOpacity={0.38}
          />
          {/* Glass body */}
          <path
            d={`M ${latteTopP.u - latteTopRx} ${latteTopP.v}
                L ${latteBaseP.u - latteRx} ${latteBaseP.v}
                A ${latteRx} ${latteRy} 0 0 0 ${latteBaseP.u + latteRx} ${latteBaseP.v}
                L ${latteTopP.u + latteTopRx} ${latteTopP.v} Z`}
            fill="url(#ds-latte)"
            stroke="#ffffff"
            strokeOpacity={0.45}
            strokeWidth={1}
          />
          {/* Top coffee surface + ice cubes */}
          <ellipse
            cx={latteTopP.u}
            cy={latteTopP.v}
            rx={latteTopRx}
            ry={latteTopRy}
            fill="#5c2d16"
            stroke="#ffffff"
            strokeOpacity={0.6}
            strokeWidth={1}
          />
          <rect
            x={latteTopP.u - latteTopRx * 0.45}
            y={latteTopP.v - latteTopRy * 0.4}
            width={latteTopRx * 0.42}
            height={latteTopRy * 0.65}
            rx={1.5}
            fill="#fef3c7"
            fillOpacity={0.55}
          />
          {/* Straw */}
          <line
            x1={latteTopP.u + latteTopRx * 0.22}
            y1={latteTopP.v}
            x2={latteTopP.u + latteTopRx * 0.55}
            y2={latteTopP.v - latteTopRx * 1.45 * cosE - 4}
            stroke="#fef9c3"
            strokeWidth={Math.max(1.8, latteTopP.scale * 0.45)}
            strokeLinecap="round"
          />
        </g>
      )}

      {/* 5. Vintage Gold Dessert Fork (left of plate) */}
      {forkStartP.visible && forkEndP.visible && (
        <g>
          <line
            x1={forkStartP.u + 2}
            y1={forkStartP.v + 2}
            x2={forkEndP.u + 2}
            y2={forkEndP.v + 2}
            stroke="#2b180a"
            strokeOpacity={0.35}
            strokeWidth={Math.max(2, plateP.scale * 0.55)}
            strokeLinecap="round"
          />
          <line
            x1={forkStartP.u}
            y1={forkStartP.v}
            x2={forkEndP.u}
            y2={forkEndP.v}
            stroke="#e2c07d"
            strokeWidth={Math.max(1.8, plateP.scale * 0.48)}
            strokeLinecap="round"
          />
        </g>
      )}

      {/* 6. MAIN SUBJECT: Ceramic Plate + Layered Strawberry Shortcake */}
      {plateP.visible && cakeTopP.visible && (
        <g>
          {/* Soft warm contact shadow under plate */}
          <ellipse
            cx={plateP.u + plateRx * 0.14}
            cy={plateP.v + plateRy * 0.18}
            rx={plateRx * 1.08}
            ry={plateRy * 1.06}
            fill="#2b180a"
            fillOpacity={0.44}
          />

          {/* Ceramic Plate Rim & Inner Well */}
          <ellipse
            cx={plateP.u}
            cy={plateP.v + Math.max(1.5, plateP.scale * 0.65 * cosE)}
            rx={plateRx}
            ry={plateRy}
            fill="#d6cfc7"
          />
          <ellipse
            cx={plateP.u}
            cy={plateP.v}
            rx={plateRx}
            ry={plateRy}
            fill="#f7f3ee"
            stroke="#e2dad0"
            strokeWidth={1.1}
          />
          <ellipse
            cx={plateP.u}
            cy={plateP.v}
            rx={plateRx * 0.72}
            ry={plateRy * 0.72}
            fill="#efe9e1"
            fillOpacity={0.7}
          />

          {/* Cake Shadow on Plate */}
          <ellipse
            cx={cBot.u + cBot.rx * 0.16}
            cy={cBot.v + cBot.ry * 0.14}
            rx={cBot.rx * 1.06}
            ry={cBot.ry * 1.04}
            fill="#451a03"
            fillOpacity={0.22}
          />

          {/* Cake Cylindrical Side (Watertight perspective taper from cTop to cBot) */}
          {cakeSideH > 0.5 && (
            <g>
              {/* Sponge body */}
              <path
                d={`M ${cTop.u - cTop.rx} ${cTop.v}
                    L ${cBot.u - cBot.rx} ${cBot.v}
                    A ${cBot.rx} ${cBot.ry} 0 0 0 ${cBot.u + cBot.rx} ${cBot.v}
                    L ${cTop.u + cTop.rx} ${cTop.v} Z`}
                fill="url(#ds-sponge)"
              />
              {/* Middle cream band */}
              <path
                d={`M ${cCreamTop.u - cCreamTop.rx} ${cCreamTop.v}
                    L ${cCreamBot.u - cCreamBot.rx} ${cCreamBot.v}
                    A ${cCreamBot.rx} ${cCreamBot.ry} 0 0 0 ${cCreamBot.u + cCreamBot.rx} ${cCreamBot.v}
                    L ${cCreamTop.u + cCreamTop.rx} ${cCreamTop.v}
                    A ${cCreamTop.rx} ${cCreamTop.ry} 0 0 1 ${cCreamTop.u - cCreamTop.rx} ${cCreamTop.v} Z`}
                fill="url(#ds-cream)"
              />
              {/* Visible sliced strawberries nestled in the middle cream layer */}
              {cakeSideH > 6 && (
                <g>
                  {[-0.58, -0.18, 0.22, 0.58].map((pos, idx) => (
                    <ellipse
                      key={idx}
                      cx={cCreamMid.u + cCreamMid.rx * pos}
                      cy={cCreamMid.v + cCreamMid.ry * Math.sqrt(Math.max(0, 1 - pos * pos)) * 0.85}
                      rx={Math.max(2, cCreamMid.rx * 0.16)}
                      ry={Math.max(1.5, cakeSideH * 0.13)}
                      fill="#e11d48"
                    />
                  ))}
                </g>
              )}
              {/* Top cream frosting drip band */}
              <path
                d={`M ${cTop.u - cTop.rx} ${cTop.v}
                    L ${cDrip.u - cDrip.rx} ${cDrip.v}
                    A ${cDrip.rx} ${cDrip.ry} 0 0 0 ${cDrip.u + cDrip.rx} ${cDrip.v}
                    L ${cTop.u + cTop.rx} ${cTop.v} Z`}
                fill="url(#ds-cream)"
              />
            </g>
          )}

          {/* Cake Top Frosting Face */}
          <ellipse
            cx={cTop.u}
            cy={cTop.v}
            rx={cTop.rx}
            ry={cTop.ry}
            fill="#fffdf9"
            stroke="#efe7dc"
            strokeWidth={0.9}
          />

          {/* Whipped Cream Swirl + Glossy Fresh Strawberries on Top */}
          <g>
            {/* Central whipped cream mound */}
            <ellipse
              cx={cTop.u}
              cy={cTop.v - cTop.rx * 0.08 * cosE}
              rx={cTop.rx * 0.45}
              ry={Math.max(2, cTop.ry * 0.48)}
              fill="#f8f4ed"
            />
            {/* Three fresh strawberries */}
            {[
              { ox: -0.26, oy: 0.06, r: 0.22 },
              { ox: 0.26, oy: 0.1, r: 0.21 },
              { ox: 0.0, oy: -0.16, r: 0.25 },
            ].map((b, i) => {
              const bx = cTop.u + cTop.rx * b.ox;
              const by = cTop.v + cTop.ry * b.oy - cTop.rx * b.r * 0.65 * cosE;
              const br = Math.max(2.5, cTop.rx * b.r);
              return (
                <g key={i}>
                  <ellipse cx={bx} cy={by} rx={br} ry={br * 0.92} fill="#e11d48" />
                  {/* Glossy highlight */}
                  <ellipse
                    cx={bx - br * 0.28}
                    cy={by - br * 0.25}
                    rx={br * 0.22}
                    ry={br * 0.14}
                    fill="#fda4af"
                    fillOpacity={0.85}
                  />
                </g>
              );
            })}
            {/* Fresh green mint leaf accent */}
            <ellipse
              cx={cTop.u + cTop.rx * 0.2}
              cy={cTop.v - cTop.rx * 0.34 * cosE - cTop.ry * 0.16}
              rx={Math.max(2, cTop.rx * 0.18)}
              ry={Math.max(1.2, cTop.rx * 0.09)}
              transform={`rotate(-24 ${cTop.u + cTop.rx * 0.2} ${cTop.v - cTop.rx * 0.34 * cosE - cTop.ry * 0.16})`}
              fill="#15803d"
            />
          </g>
        </g>
      )}

      {/* Subtle warm film vignette */}
      <rect
        x={0}
        y={0}
        width={VF_WIDTH}
        height={VF_HEIGHT}
        fill="url(#ds-vignette)"
        pointerEvents="none"
      />

      {/* Stage 1 Framing Guide (Subtle Instagram Dessert Center/Lower-Third Bracket) */}
      {showGuide && (
        <g pointerEvents="none">
          <rect
            x={VF_CX - 95}
            y={VF_CY - 68}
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
            x={VF_CX}
            y={VF_CY - 75}
            textAnchor="middle"
            fill="#fbbf24"
            fontSize={9.5}
            fontWeight={600}
            opacity={0.9}
          >
            케이크 접시 가이드 (2x · 45°)
          </text>
        </g>
      )}

      {/* Rule of Thirds Grid */}
      {showGrid && (
        <g stroke="#ffffff" strokeOpacity={0.3} strokeWidth={0.8} pointerEvents="none">
          <line x1={VF_WIDTH / 3} y1={0} x2={VF_WIDTH / 3} y2={VF_HEIGHT} />
          <line x1={(VF_WIDTH * 2) / 3} y1={0} x2={(VF_WIDTH * 2) / 3} y2={VF_HEIGHT} />
          <line x1={0} y1={VF_HEIGHT / 3} x2={VF_WIDTH} y2={VF_HEIGHT / 3} />
          <line x1={0} y1={(VF_HEIGHT * 2) / 3} x2={VF_WIDTH} y2={(VF_HEIGHT * 2) / 3} />
        </g>
      )}
    </svg>
  );
};
