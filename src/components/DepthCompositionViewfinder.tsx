import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import {
  CompositionState,
  CompositionZoom,
  screenUvToSourceUv,
} from '../compositionScoring';
import { clamp } from '../optics';

export const COMPOSITION_CONFIG = {
  overscan: 1.12, // Extra margin so 15° roll + parallax never exposes black borders
  parallaxStrength: 0.035,
  baseBlur: 0.011,
  damping: 10.0, // Frame-rate independent exponential smoothing (60Hz / Fold 7 120Hz)
  focusDamping: 9.0,
  panLimit: 0.35,
  rollLimit: 15,
  levelToleranceDeg: 1.5, // ±1.5° turns horizon level green
  zoomBlurMultiplier: {
    1: 0.72,
    2: 1.65,
    3: 2.8,
  } as Record<CompositionZoom, number>,
};

export interface DepthCompositionHandle {
  captureSnapshot: () => string | null;
  getAspects: () => { canvasAspect: number; imageAspect: number };
}

export interface DepthCompositionViewfinderProps {
  imageUrl: string;
  fallbackImageUrl?: string;
  depthUrl: string;
  state: CompositionState;
  onChange: (patch: Partial<CompositionState>) => void;
  showGrid?: boolean;
  shutterFlashing?: boolean;
  className?: string;
}

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uColorMap;
  uniform sampler2D uDepthMap;
  uniform float uPanX;
  uniform float uPanY;
  uniform float uRollRad;
  uniform float uZoom;
  uniform float uFocusDepth;
  uniform float uParallaxStrength;
  uniform float uBlurStrength;
  uniform float uOverscan;
  uniform float uImageAspect;
  uniform float uCanvasAspect;

  varying vec2 vUv;

  vec2 computeFramedUv(vec2 screenUv) {
    float totalScale = max(1.0, uOverscan * uZoom);
    vec2 c = screenUv - 0.5;

    // Aspect-correct rotation by roll angle
    float cosR = cos(uRollRad);
    float sinR = sin(uRollRad);
    vec2 rot = vec2(
      c.x * cosR * uCanvasAspect - c.y * sinR,
      c.x * sinR * uCanvasAspect + c.y * cosR
    );
    vec2 unaspect = vec2(rot.x / max(uCanvasAspect, 0.2), rot.y);

    // Cover-fit to source image aspect
    vec2 fit = unaspect;
    if (uCanvasAspect > uImageAspect) {
      fit.y *= uImageAspect / uCanvasAspect;
    } else {
      fit.x *= uCanvasAspect / uImageAspect;
    }

    return fit / totalScale + 0.5 + vec2(uPanX, uPanY);
  }

  void main() {
    vec2 baseUv = computeFramedUv(vUv);
    vec2 clampedBase = clamp(baseUv, 0.002, 0.998);

    // 1. 2.5D Depth Parallax driven by pan framing offset
    float rawDepth = texture2D(uDepthMap, clampedBase).r;
    vec2 parallaxDir = clamp(vec2(uPanX, uPanY) * 2.4, -1.0, 1.0);
    vec2 displacedUv = clamp(
      clampedBase + parallaxDir * (rawDepth - uFocusDepth) * uParallaxStrength,
      0.002,
      0.998
    );

    // 2. Depth-of-Field Blur (13-tap circular bokeh)
    float centerDepth = texture2D(uDepthMap, displacedUv).r;
    float coc = abs(centerDepth - uFocusDepth) * uBlurStrength;

    if (coc < 0.0005) {
      gl_FragColor = texture2D(uColorMap, displacedUv);
      return;
    }

    vec2 aspectFix = vec2(1.0 / max(uCanvasAspect, 0.2), 1.0);
    vec2 taps[12];
    taps[0]  = vec2( 0.5000,  0.0000);
    taps[1]  = vec2( 0.0000,  0.5000);
    taps[2]  = vec2(-0.5000,  0.0000);
    taps[3]  = vec2( 0.0000, -0.5000);
    taps[4]  = vec2( 1.0000,  0.0000);
    taps[5]  = vec2( 0.7071,  0.7071);
    taps[6]  = vec2( 0.0000,  1.0000);
    taps[7]  = vec2(-0.7071,  0.7071);
    taps[8]  = vec2(-1.0000,  0.0000);
    taps[9]  = vec2(-0.7071, -0.7071);
    taps[10] = vec2( 0.0000, -1.0000);
    taps[11] = vec2( 0.7071, -0.7071);

    vec4 acc = texture2D(uColorMap, displacedUv);
    float totalW = 1.0;

    for (int i = 0; i < 12; i++) {
      vec2 sampleUv = clamp(displacedUv + taps[i] * coc * aspectFix, 0.002, 0.998);
      float sampleDepth = texture2D(uDepthMap, sampleUv).r;
      float w = (sampleDepth > centerDepth + 0.12) ? 0.35 : 1.0;
      acc += texture2D(uColorMap, sampleUv) * w;
      totalW += w;
    }

    gl_FragColor = acc / totalW;
  }
`;

function createFallbackDepthCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 144;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, c.height);
  grad.addColorStop(0.0, '#202020');
  grad.addColorStop(0.45, '#4c4c4c');
  grad.addColorStop(0.75, '#a2a2a2');
  grad.addColorStop(1.0, '#f0f0f0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

export const DepthCompositionViewfinder = forwardRef<
  DepthCompositionHandle,
  DepthCompositionViewfinderProps
>(
  (
    {
      imageUrl,
      fallbackImageUrl = '/bg-cafe.jpg',
      depthUrl,
      state,
      onChange,
      showGrid = true,
      shutterFlashing = false,
      className = 'w-full h-full',
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const depthCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const stateRef = useRef<CompositionState>(state);
    stateRef.current = state;

    const aspectRef = useRef<{ canvasAspect: number; imageAspect: number }>({
      canvasAspect: 4 / 3,
      imageAspect: 16 / 9,
    });

    const threeRef = useRef<{
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
      camera: THREE.OrthographicCamera;
    } | null>(null);

    const dragRef = useRef<{
      active: boolean;
      startClientX: number;
      startClientY: number;
      startPanX: number;
      startPanY: number;
    }>({
      active: false,
      startClientX: 0,
      startClientY: 0,
      startPanX: 0,
      startPanY: 0,
    });

    const [usingFallbackDepth, setUsingFallbackDepth] = useState<boolean>(false);
    const [focusReticle, setFocusReticle] = useState<{
      x: number;
      y: number;
      depth: number;
      key: number;
    } | null>(null);
    const [devPickMsg, setDevPickMsg] = useState<string | null>(null);

    useImperativeHandle(ref, () => ({
      captureSnapshot: () => {
        const ctx = threeRef.current;
        if (!ctx) return null;
        ctx.renderer.render(ctx.scene, ctx.camera);
        return ctx.renderer.domElement.toDataURL('image/jpeg', 0.92);
      },
      getAspects: () => ({ ...aspectRef.current }),
    }));

    useEffect(() => {
      if (!focusReticle) return;
      const t = window.setTimeout(() => setFocusReticle(null), 800);
      return () => window.clearTimeout(t);
    }, [focusReticle]);

    useEffect(() => {
      if (!devPickMsg) return;
      const t = window.setTimeout(() => setDevPickMsg(null), 3200);
      return () => window.clearTimeout(t);
    }, [devPickMsg]);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      let disposed = false;
      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);
      aspectRef.current.canvasAspect = width / height;

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height);
      renderer.outputColorSpace = THREE.SRGBColorSpace;

      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

      const fallbackCanvas = createFallbackDepthCanvas();
      depthCanvasRef.current = fallbackCanvas;
      const fallbackDepthTex = new THREE.CanvasTexture(fallbackCanvas);
      fallbackDepthTex.minFilter = THREE.LinearFilter;
      fallbackDepthTex.magFilter = THREE.LinearFilter;

      const placeholderTex = new THREE.DataTexture(
        new Uint8Array([24, 20, 18, 255]),
        1,
        1,
        THREE.RGBAFormat
      );
      placeholderTex.needsUpdate = true;

      const init = stateRef.current;
      const uniforms = {
        uColorMap: { value: placeholderTex as THREE.Texture },
        uDepthMap: { value: fallbackDepthTex as THREE.Texture },
        uPanX: { value: init.panX },
        uPanY: { value: init.panY },
        uRollRad: { value: (init.rollDeg * Math.PI) / 180 },
        uZoom: { value: init.zoom },
        uFocusDepth: { value: init.focusDepth },
        uParallaxStrength: { value: COMPOSITION_CONFIG.parallaxStrength },
        uBlurStrength: {
          value:
            COMPOSITION_CONFIG.baseBlur *
            (COMPOSITION_CONFIG.zoomBlurMultiplier[init.zoom] ?? 1.0),
        },
        uOverscan: { value: COMPOSITION_CONFIG.overscan },
        uImageAspect: { value: 16 / 9 },
        uCanvasAspect: { value: width / height },
      };

      const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        uniforms,
        depthTest: false,
        depthWrite: false,
      });

      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
      scene.add(quad);
      threeRef.current = { renderer, scene, camera };

      let colorTex: THREE.Texture | null = null;
      let realDepthTex: THREE.Texture | null = null;

      // Load primary image (auto-fallback to /bg-cafe.jpg if stage-cafe-wide.jpg not yet added)
      const loadColorImage = async () => {
        const tryUrl = async (url: string): Promise<HTMLImageElement | null> => {
          try {
            const res = await fetch(url);
            const ct = res.headers.get('content-type') ?? '';
            if (!res.ok || !ct.startsWith('image/')) return null;
            const blob = await res.blob();
            return await new Promise<HTMLImageElement | null>((resolve) => {
              const img = new Image();
              const objUrl = URL.createObjectURL(blob);
              img.onload = () => {
                URL.revokeObjectURL(objUrl);
                resolve(img);
              };
              img.onerror = () => {
                URL.revokeObjectURL(objUrl);
                resolve(null);
              };
              img.src = objUrl;
            });
          } catch {
            return null;
          }
        };

        const loadedImg = (await tryUrl(imageUrl)) ?? (await tryUrl(fallbackImageUrl));
        if (!loadedImg || disposed) return;

        const tex = new THREE.Texture(loadedImg);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        colorTex = tex;
        uniforms.uColorMap.value = tex;

        if (loadedImg.naturalWidth && loadedImg.naturalHeight) {
          const imgAspect = loadedImg.naturalWidth / loadedImg.naturalHeight;
          aspectRef.current.imageAspect = imgAspect;
          uniforms.uImageAspect.value = imgAspect;
        }
      };
      void loadColorImage();

      // Safely load grayscale depth map
      const loadDepthMap = async () => {
        try {
          const res = await fetch(depthUrl);
          const ct = res.headers.get('content-type') ?? '';
          if (!res.ok || !ct.startsWith('image/')) {
            if (!disposed) setUsingFallbackDepth(true);
            return;
          }
          const blob = await res.blob();
          if (disposed) return;

          const imgEl = new Image();
          const objUrl = URL.createObjectURL(blob);
          imgEl.onload = () => {
            URL.revokeObjectURL(objUrl);
            if (disposed) return;

            const off = document.createElement('canvas');
            off.width = Math.min(512, imgEl.naturalWidth || 256);
            off.height = Math.min(512, imgEl.naturalHeight || 256);
            const ctx = off.getContext('2d');
            if (ctx) {
              ctx.drawImage(imgEl, 0, 0, off.width, off.height);
              depthCanvasRef.current = off;
            }

            const dTex = new THREE.Texture(imgEl);
            dTex.minFilter = THREE.LinearFilter;
            dTex.magFilter = THREE.LinearFilter;
            dTex.needsUpdate = true;
            realDepthTex = dTex;
            uniforms.uDepthMap.value = dTex;
            setUsingFallbackDepth(false);
          };
          imgEl.onerror = () => {
            URL.revokeObjectURL(objUrl);
            if (!disposed) setUsingFallbackDepth(true);
          };
          imgEl.src = objUrl;
        } catch {
          if (!disposed) setUsingFallbackDepth(true);
        }
      };
      void loadDepthMap();

      // Frame-rate independent rAF render loop (60Hz / Fold 7 120Hz)
      const timer = new THREE.Timer();
      timer.connect(document);

      renderer.setAnimationLoop(() => {
        timer.update();
        const dt = clamp(timer.getDelta(), 0.001, 0.1);
        const t = 1 - Math.exp(-COMPOSITION_CONFIG.damping * dt);
        const focusT = 1 - Math.exp(-COMPOSITION_CONFIG.focusDamping * dt);
        const s = stateRef.current;

        uniforms.uPanX.value += (s.panX - uniforms.uPanX.value) * t;
        uniforms.uPanY.value += (s.panY - uniforms.uPanY.value) * t;
        uniforms.uRollRad.value +=
          ((s.rollDeg * Math.PI) / 180 - uniforms.uRollRad.value) * t;
        uniforms.uZoom.value += (s.zoom - uniforms.uZoom.value) * t;
        uniforms.uFocusDepth.value += (s.focusDepth - uniforms.uFocusDepth.value) * focusT;

        const targetBlur =
          COMPOSITION_CONFIG.baseBlur *
          (COMPOSITION_CONFIG.zoomBlurMultiplier[s.zoom] ?? 1.0);
        uniforms.uBlurStrength.value += (targetBlur - uniforms.uBlurStrength.value) * t;

        renderer.render(scene, camera);
      });

      const ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        renderer.setSize(w, h);
        aspectRef.current.canvasAspect = w / h;
        uniforms.uCanvasAspect.value = w / h;
      });
      ro.observe(container);

      return () => {
        disposed = true;
        ro.disconnect();
        timer.dispose();
        renderer.setAnimationLoop(null);
        threeRef.current = null;
        quad.geometry.dispose();
        material.dispose();
        colorTex?.dispose();
        realDepthTex?.dispose();
        fallbackDepthTex.dispose();
        placeholderTex.dispose();
        renderer.dispose();
      };
    }, [imageUrl, fallbackImageUrl, depthUrl]);

    const sampleAtClientPoint = (clientX: number, clientY: number, isDevShiftClick: boolean) => {
      const el = containerRef.current;
      const dCanvas = depthCanvasRef.current;
      if (!el || !dCanvas) return;

      const rect = el.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      const screenU = localX / rect.width;
      const screenV = 1.0 - localY / rect.height;

      const srcUv = screenUvToSourceUv(
        screenU,
        screenV,
        stateRef.current,
        aspectRef.current.canvasAspect,
        aspectRef.current.imageAspect,
        COMPOSITION_CONFIG.overscan
      );

      const clampedU = clamp(srcUv.x, 0, 0.999);
      const clampedV = clamp(srcUv.y, 0, 0.999);
      const px = Math.floor(clampedU * dCanvas.width);
      const py = Math.floor((1.0 - clampedV) * dCanvas.height);
      const ctx = dCanvas.getContext('2d');
      if (!ctx) return;

      const pixel = ctx.getImageData(px, py, 1, 1).data;
      const sampledDepth = Number((pixel[0] / 255).toFixed(2));

      if (isDevShiftClick) {
        const roundedUv = {
          x: Number(clampedU.toFixed(3)),
          y: Number(clampedV.toFixed(3)),
        };
        console.log('[Stage Dev Helper] subjectUv & subjectDepth:', {
          subjectUv: roundedUv,
          subjectDepth: sampledDepth,
        });
        setDevPickMsg(`UV (${roundedUv.x}, ${roundedUv.y}) · Depth ${sampledDepth}`);
      }

      onChange({ focusDepth: sampledDepth });
      setFocusReticle({ x: localX, y: localY, depth: sampledDepth, key: Date.now() });
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('button')) return;
      dragRef.current = {
        active: true,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: stateRef.current.panX,
        startPanY: stateRef.current.panY,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragRef.current.active) return;
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();

      const dxNorm = (e.clientX - dragRef.current.startClientX) / rect.width;
      const dyNorm = (e.clientY - dragRef.current.startClientY) / rect.height;
      // Dragging photo right moves camera framing left (natural drag-to-pan feel)
      const panScale = 0.65 / Math.max(1, stateRef.current.zoom * 0.7);
      const nextPanX = clamp(
        dragRef.current.startPanX - dxNorm * panScale,
        -COMPOSITION_CONFIG.panLimit,
        COMPOSITION_CONFIG.panLimit
      );
      const nextPanY = clamp(
        dragRef.current.startPanY + dyNorm * panScale,
        -COMPOSITION_CONFIG.panLimit,
        COMPOSITION_CONFIG.panLimit
      );
      onChange({ panX: nextPanX, panY: nextPanY });
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!dragRef.current.active) return;
      dragRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }

      const moved = Math.hypot(
        e.clientX - dragRef.current.startClientX,
        e.clientY - dragRef.current.startClientY
      );
      if (moved < 8) {
        sampleAtClientPoint(e.clientX, e.clientY, e.shiftKey);
      }
    };

    const isLevel = Math.abs(state.rollDeg) <= COMPOSITION_CONFIG.levelToleranceDeg;

    return (
      <div
        className={`relative overflow-hidden bg-black select-none touch-none cursor-grab active:cursor-grabbing ${className}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div ref={containerRef} className="w-full h-full block" />

        {/* Rule of Thirds Grid + Intersection Dots */}
        {showGrid && (
          <svg
            viewBox="0 0 400 310"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 w-full h-full"
          >
            <g stroke="#ffffff" strokeOpacity={0.32} strokeWidth={0.85}>
              <line x1={133.3} y1={0} x2={133.3} y2={310} />
              <line x1={266.6} y1={0} x2={266.6} y2={310} />
              <line x1={0} y1={103.3} x2={400} y2={103.3} />
              <line x1={0} y1={206.6} x2={400} y2={206.6} />
            </g>
            {/* Subtle glowing dots at the 4 Rule-of-Thirds power points */}
            {[
              [133.3, 103.3],
              [266.6, 103.3],
              [133.3, 206.6],
              [266.6, 206.6],
            ].map(([cx, cy], idx) => (
              <circle
                key={idx}
                cx={cx}
                cy={cy}
                r={3}
                fill="#fbbf24"
                fillOpacity={0.65}
              />
            ))}
          </svg>
        )}

        {/* Center Roll Horizon Level (turns Emerald Green within ±1.5°) */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative flex items-center justify-center">
            <div className="flex items-center gap-12">
              <div className="w-3.5 h-[1.5px] bg-white/60" />
              <div className="w-3.5 h-[1.5px] bg-white/60" />
            </div>
            <div
              className={`absolute w-10 h-[2px] rounded-full transition-colors duration-100 ${
                isLevel
                  ? 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.95)]'
                  : 'bg-white/85'
              }`}
              style={{ transform: `rotate(${-state.rollDeg}deg)` }}
            />
            <span
              className={`absolute -bottom-5 text-[10px] font-mono px-1.5 py-0.5 rounded bg-black/60 ${
                isLevel ? 'text-emerald-300 font-bold' : 'text-zinc-200'
              }`}
            >
              {state.rollDeg > 0
                ? `+${state.rollDeg.toFixed(1)}°`
                : `${state.rollDeg.toFixed(1)}°`}
            </span>
          </div>
        </div>

        {/* Tap-to-Focus Yellow AF Box (0.8s) */}
        {focusReticle && (
          <div
            key={focusReticle.key}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1 animate-pulse"
            style={{ left: focusReticle.x, top: focusReticle.y }}
          >
            <div className="w-12 h-12 border-2 border-amber-400 rounded-sm shadow-[0_0_12px_rgba(251,191,36,0.8)] relative">
              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[1.5px] h-1.5 bg-amber-400" />
              <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[1.5px] h-1.5 bg-amber-400" />
              <div className="absolute left-0 top-1/2 -translate-y-1/2 h-[1.5px] w-1.5 bg-amber-400" />
              <div className="absolute right-0 top-1/2 -translate-y-1/2 h-[1.5px] w-1.5 bg-amber-400" />
            </div>
            <span className="px-1.5 py-0.5 rounded bg-black/75 text-amber-300 text-[9px] font-mono">
              AF · {focusReticle.depth.toFixed(2)}
            </span>
          </div>
        )}

        {/* Dev Shift+Click Coordinate Helper Toast */}
        {devPickMsg && (
          <div className="pointer-events-none absolute top-10 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-sky-950/90 border border-sky-400/60 text-sky-200 text-[10px] font-mono shadow-lg">
            DEV PICK: {devPickMsg}
          </div>
        )}

        {usingFallbackDepth && (
          <div className="pointer-events-none absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-black/65 border border-white/15 text-[9.5px] text-zinc-300">
            임시 깊이맵 · <span className="font-mono text-amber-300">{depthUrl}</span> 추가 시 자동 적용
          </div>
        )}

        {shutterFlashing && (
          <div className="pointer-events-none absolute inset-0 bg-white animate-shutter" />
        )}
      </div>
    );
  }
);

DepthCompositionViewfinder.displayName = 'DepthCompositionViewfinder';
