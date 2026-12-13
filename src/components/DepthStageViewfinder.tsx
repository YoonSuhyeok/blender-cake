import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

/**
 * 2.5D Depth Map Parallax + Bokeh Shader tuning constants.
 */
export const DEPTH_CONFIG = {
  parallaxStrength: 0.035, // 0.025 ~ 0.045 recommended to avoid edge stretching
  overscan: 1.08, // 1.08x overscan prevents black border artifacts during parallax
  baseBlur: 0.011, // Base CoC radius scaled by zoom multiplier
  damping: 10.0, // Exponential damping speed for 60Hz/120Hz frame-rate independence
  focusDamping: 8.5, // Smooth rack-focus transition speed on Tap-to-Focus
  zoomScale: {
    0.5: 1.0,
    1: 1.12,
    2: 1.75,
    3: 2.45,
  } as Record<number, number>,
  zoomBlurMultiplier: {
    0.5: 0.45,
    1: 0.75,
    2: 1.65,
    3: 2.75,
  } as Record<number, number>,
};

export interface DepthStageViewfinderProps {
  imageUrl?: string;
  depthUrl?: string;
  tiltX: number; // -1 ~ 1
  tiltY: number; // -1 ~ 1
  zoom: number; // 0.5, 1, 2, 3
  focusDepth?: number; // 0.0 ~ 1.0 (default 0.65)
  onFocusDepthChange?: (depth: number) => void;
  showGrid?: boolean;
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
  uniform float uTiltX;
  uniform float uTiltY;
  uniform float uFocusDepth;
  uniform float uParallaxStrength;
  uniform float uBlurStrength;
  uniform float uOverscan;
  uniform float uZoomScale;
  uniform float uImageAspect;
  uniform float uCanvasAspect;

  varying vec2 vUv;

  // Aspect-correct cover UV + overscan & zoom crop around center
  vec2 computeBaseUv(vec2 uv) {
    vec2 centered = uv - 0.5;
    if (uCanvasAspect > uImageAspect) {
      centered.y *= uImageAspect / uCanvasAspect;
    } else {
      centered.x *= uCanvasAspect / uImageAspect;
    }
    float totalScale = max(1.0, uOverscan * uZoomScale);
    return centered / totalScale + 0.5;
  }

  void main() {
    vec2 baseUv = computeBaseUv(vUv);

    // 1. Parallax Displacement anchored at uFocusDepth
    float rawDepth = texture2D(uDepthMap, clamp(baseUv, 0.002, 0.998)).r;
    vec2 parallaxOffset = vec2(uTiltX, uTiltY) * (rawDepth - uFocusDepth) * uParallaxStrength;
    vec2 displacedUv = clamp(baseUv + parallaxOffset, 0.002, 0.998);

    // 2. Depth-of-Field Blur (13-tap circular bokeh kernel)
    float centerDepth = texture2D(uDepthMap, displacedUv).r;
    float coc = abs(centerDepth - uFocusDepth) * uBlurStrength;

    if (coc < 0.0005) {
      gl_FragColor = texture2D(uColorMap, displacedUv);
      return;
    }

    vec2 aspectFix = vec2(1.0 / max(uCanvasAspect, 0.2), 1.0);

    // 13-tap circular disc: center + 4 inner ring + 8 outer ring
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
      // Soft weight to reduce sharp foreground bleeding into blurred background
      float w = (sampleDepth > centerDepth + 0.12) ? 0.35 : 1.0;
      acc += texture2D(uColorMap, sampleUv) * w;
      totalW += w;
    }

    gl_FragColor = acc / totalW;
  }
`;

/**
 * Fallback procedural perspective depth canvas when depthUrl hasn't been added yet.
 * Bright (near) at foreground bottom/sides -> dark (far) toward upper center background.
 */
function createFallbackDepthCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 144;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, c.height);
  grad.addColorStop(0.0, '#222222'); // distant ceiling / sky
  grad.addColorStop(0.45, '#4c4c4c'); // far wall / buildings
  grad.addColorStop(0.72, '#9a9a9a'); // midground cafe / sidewalk
  grad.addColorStop(1.0, '#f2f2f2'); // near foreground
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle side-foreground depth boost (windows / side walls closer than center)
  const rad = ctx.createRadialGradient(
    c.width * 0.55,
    c.height * 0.42,
    c.width * 0.08,
    c.width * 0.55,
    c.height * 0.42,
    c.width * 0.65
  );
  rad.addColorStop(0.0, 'rgba(0,0,0,0.28)');
  rad.addColorStop(1.0, 'rgba(255,255,255,0.24)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, c.width, c.height);

  return c;
}

export const DepthStageViewfinder: React.FC<DepthStageViewfinderProps> = ({
  imageUrl = '/bg-cafe.jpg',
  depthUrl = '/bg-cafe-depth.png',
  tiltX,
  tiltY,
  zoom,
  focusDepth = 0.65,
  onFocusDepthChange,
  showGrid = true,
  className = 'w-full h-full',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const depthCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageAspectRef = useRef<number>(16 / 9);

  // Live reactive refs read inside the WebGL animation loop (zero re-mounts)
  const targetTiltRef = useRef<{ x: number; y: number }>({ x: tiltX, y: tiltY });
  const dragTiltRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isDraggingRef = useRef<boolean>(false);
  const pointerDownPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const targetZoomRef = useRef<number>(zoom);
  const targetFocusRef = useRef<number>(focusDepth);

  const [usingFallbackDepth, setUsingFallbackDepth] = useState<boolean>(false);
  const [focusReticle, setFocusReticle] = useState<{
    x: number;
    y: number;
    depth: number;
    key: number;
  } | null>(null);

  targetTiltRef.current = {
    x: Math.max(-1, Math.min(1, tiltX)),
    y: Math.max(-1, Math.min(1, tiltY)),
  };
  targetZoomRef.current = zoom;
  targetFocusRef.current = Math.max(0, Math.min(1, focusDepth));

  // Auto-hide yellow Tap-to-Focus reticle after 0.8s
  useEffect(() => {
    if (!focusReticle) return;
    const t = window.setTimeout(() => setFocusReticle(null), 800);
    return () => window.clearTimeout(t);
  }, [focusReticle]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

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

    // Prepare fallback depth canvas immediately so rendering starts cleanly on frame 1
    const fallbackCanvas = createFallbackDepthCanvas();
    depthCanvasRef.current = fallbackCanvas;
    const fallbackDepthTex = new THREE.CanvasTexture(fallbackCanvas);
    fallbackDepthTex.minFilter = THREE.LinearFilter;
    fallbackDepthTex.magFilter = THREE.LinearFilter;

    // 1x1 dark placeholder until image loads
    const placeholderTex = new THREE.DataTexture(
      new Uint8Array([24, 20, 18, 255]),
      1,
      1,
      THREE.RGBAFormat
    );
    placeholderTex.needsUpdate = true;

    const uniforms = {
      uColorMap: { value: placeholderTex as THREE.Texture },
      uDepthMap: { value: fallbackDepthTex as THREE.Texture },
      uTiltX: { value: 0 },
      uTiltY: { value: 0 },
      uFocusDepth: { value: targetFocusRef.current },
      uParallaxStrength: { value: DEPTH_CONFIG.parallaxStrength },
      uBlurStrength: { value: DEPTH_CONFIG.baseBlur },
      uOverscan: { value: DEPTH_CONFIG.overscan },
      uZoomScale: { value: DEPTH_CONFIG.zoomScale[targetZoomRef.current] ?? 1.12 },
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

    let colorTex: THREE.Texture | null = null;
    let realDepthTex: THREE.Texture | null = null;

    // 1. Load real color photo
    const texLoader = new THREE.TextureLoader();
    texLoader.load(
      imageUrl,
      (tex) => {
        if (disposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        colorTex = tex;
        uniforms.uColorMap.value = tex;

        const img = tex.image as { width?: number; height?: number } | undefined;
        if (img?.width && img?.height) {
          const aspect = img.width / img.height;
          imageAspectRef.current = aspect;
          uniforms.uImageAspect.value = aspect;
        }
      },
      undefined,
      () => {
        // Keep clean placeholder if image fails
      }
    );

    // 2. Safely load real grayscale depth map (graceful fallback if missing)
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
        const objectUrl = URL.createObjectURL(blob);
        imgEl.onload = () => {
          URL.revokeObjectURL(objectUrl);
          if (disposed) return;

          // Draw onto offscreen canvas for pixel-accurate Tap-to-Focus sampling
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
          URL.revokeObjectURL(objectUrl);
          if (!disposed) setUsingFallbackDepth(true);
        };
        imgEl.src = objectUrl;
      } catch {
        if (!disposed) setUsingFallbackDepth(true);
      }
    };
    void loadDepthMap();

    // 3. Frame-rate independent rAF loop (60Hz / Fold 7 120Hz identical feel)
    const timer = new THREE.Timer();
    timer.connect(document);

    renderer.setAnimationLoop(() => {
      timer.update();
      const dt = Math.min(Math.max(timer.getDelta(), 0.001), 0.1);
      const t = 1 - Math.exp(-DEPTH_CONFIG.damping * dt);
      const focusT = 1 - Math.exp(-DEPTH_CONFIG.focusDamping * dt);

      const ext = targetTiltRef.current;
      const useExternal = Math.abs(ext.x) > 0.001 || Math.abs(ext.y) > 0.001;
      const desiredX = useExternal ? ext.x : dragTiltRef.current.x;
      const desiredY = useExternal ? ext.y : dragTiltRef.current.y;

      uniforms.uTiltX.value += (desiredX - uniforms.uTiltX.value) * t;
      uniforms.uTiltY.value += (desiredY - uniforms.uTiltY.value) * t;

      const z = targetZoomRef.current;
      const desiredZoomScale = DEPTH_CONFIG.zoomScale[z] ?? 1.12;
      const desiredBlur =
        DEPTH_CONFIG.baseBlur * (DEPTH_CONFIG.zoomBlurMultiplier[z] ?? 1.0);

      uniforms.uZoomScale.value += (desiredZoomScale - uniforms.uZoomScale.value) * t;
      uniforms.uBlurStrength.value += (desiredBlur - uniforms.uBlurStrength.value) * t;
      uniforms.uFocusDepth.value += (targetFocusRef.current - uniforms.uFocusDepth.value) * focusT;

      renderer.render(scene, camera);
    });

    // 4. ResizeObserver
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(1, Math.floor(entry.contentRect.width));
      const h = Math.max(1, Math.floor(entry.contentRect.height));
      renderer.setSize(w, h);
      uniforms.uCanvasAspect.value = w / h;
    });
    ro.observe(container);

    return () => {
      disposed = true;
      ro.disconnect();
      timer.dispose();
      renderer.setAnimationLoop(null);
      quad.geometry.dispose();
      material.dispose();
      colorTex?.dispose();
      realDepthTex?.dispose();
      fallbackDepthTex.dispose();
      placeholderTex.dispose();
      renderer.dispose();
    };
  }, [imageUrl, depthUrl]);

  // Sample exact depth pixel at tapped screen coordinates (Tap-to-Focus!)
  const sampleDepthAtPoint = (clientX: number, clientY: number) => {
    const el = containerRef.current;
    const dCanvas = depthCanvasRef.current;
    if (!el || !dCanvas) return;

    const rect = el.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const uNorm = localX / rect.width;
    const vNorm = 1.0 - localY / rect.height; // WebGL UV origin is bottom-left

    // Match Fragment Shader's computeBaseUv() exactly
    const canvasAspect = rect.width / rect.height;
    const imgAspect = imageAspectRef.current;
    let cx = uNorm - 0.5;
    let cy = vNorm - 0.5;
    if (canvasAspect > imgAspect) {
      cy *= imgAspect / canvasAspect;
    } else {
      cx *= canvasAspect / imgAspect;
    }
    const zScale = DEPTH_CONFIG.zoomScale[targetZoomRef.current] ?? 1.12;
    const totalScale = Math.max(1.0, DEPTH_CONFIG.overscan * zScale);
    const imgU = Math.max(0, Math.min(0.999, cx / totalScale + 0.5));
    const imgV = Math.max(0, Math.min(0.999, cy / totalScale + 0.5));

    const px = Math.floor(imgU * dCanvas.width);
    const py = Math.floor((1.0 - imgV) * dCanvas.height); // 2D canvas origin is top-left
    const ctx = dCanvas.getContext('2d');
    if (!ctx) return;

    const pixel = ctx.getImageData(px, py, 1, 1).data;
    const sampledDepth = Number((pixel[0] / 255).toFixed(2));

    targetFocusRef.current = sampledDepth;
    onFocusDepthChange?.(sampledDepth);
    setFocusReticle({ x: localX, y: localY, depth: sampledDepth, key: Date.now() });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    isDraggingRef.current = true;
    pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const dx = (e.clientX - rect.left) / rect.width;
    const dy = (e.clientY - rect.top) / rect.height;
    // Map pointer position across viewfinder to [-1, 1] for easy desktop/touch parallax testing
    dragTiltRef.current = {
      x: Math.max(-1, Math.min(1, (dx - 0.5) * 2)),
      y: Math.max(-1, Math.min(1, (0.5 - dy) * 2)),
    };
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    // If movement was tiny (< 8px), treat as Tap-to-Focus!
    const moved = Math.hypot(
      e.clientX - pointerDownPosRef.current.x,
      e.clientY - pointerDownPosRef.current.y
    );
    if (moved < 8) {
      sampleDepthAtPoint(e.clientX, e.clientY);
    }
  };

  return (
    <div
      className={`relative overflow-hidden bg-black select-none touch-none cursor-crosshair ${className}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* WebGL 2.5D Depth Shader Canvas */}
      <div ref={containerRef} className="w-full h-full block" />

      {/* Rule of Thirds Grid */}
      {showGrid && (
        <svg
          viewBox="0 0 400 310"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 w-full h-full"
        >
          <g stroke="#ffffff" strokeOpacity={0.3} strokeWidth={0.85}>
            <line x1={133.3} y1={0} x2={133.3} y2={310} />
            <line x1={266.6} y1={0} x2={266.6} y2={310} />
            <line x1={0} y1={103.3} x2={400} y2={103.3} />
            <line x1={0} y1={206.6} x2={400} y2={206.6} />
          </g>
        </svg>
      )}

      {/* Yellow Smartphone Tap-to-Focus Reticle (0.8s animation) */}
      {focusReticle && (
        <div
          key={focusReticle.key}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1 animate-pulse"
          style={{ left: focusReticle.x, top: focusReticle.y }}
        >
          <div className="w-12 h-12 border-2 border-amber-400 rounded-sm shadow-[0_0_12px_rgba(251,191,36,0.75)] relative">
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[1.5px] h-1.5 bg-amber-400" />
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[1.5px] h-1.5 bg-amber-400" />
            <div className="absolute left-0 top-1/2 -translate-y-1/2 h-[1.5px] w-1.5 bg-amber-400" />
            <div className="absolute right-0 top-1/2 -translate-y-1/2 h-[1.5px] w-1.5 bg-amber-400" />
          </div>
          <span className="px-1.5 py-0.5 rounded bg-black/70 text-amber-300 text-[9px] font-mono">
            AF · D {focusReticle.depth.toFixed(2)}
          </span>
        </div>
      )}

      {/* Subtle status badge when using procedural fallback depth map */}
      {usingFallbackDepth && (
        <div className="pointer-events-none absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-black/65 border border-white/15 text-[9.5px] text-zinc-300">
          임시 깊이맵 · <span className="font-mono text-amber-300">{depthUrl}</span> 추가 시 자동 교체
        </div>
      )}
    </div>
  );
};
