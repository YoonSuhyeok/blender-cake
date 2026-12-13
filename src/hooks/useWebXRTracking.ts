import { useCallback, useEffect, useRef, useState } from 'react';
import { clamp } from '../optics';
import {
  expDampFactor,
  OneEuroFilter,
  Quat,
  quatAngleRad,
  quatSlerp,
  quatToCameraAngles,
} from '../motion/orientationMath';

interface XRRigidTransformLike {
  position: { x: number; y: number; z: number };
  orientation: Quat;
}

interface XRViewerPoseLike {
  transform: XRRigidTransformLike;
}

interface XRFrameLike {
  getViewerPose: (refSpace: unknown) => XRViewerPoseLike | null;
}

interface XRSessionLike {
  updateRenderState: (state: { baseLayer: unknown }) => void;
  requestReferenceSpace: (type: string) => Promise<unknown>;
  requestAnimationFrame: (cb: (time: number, frame: XRFrameLike) => void) => number;
  end: () => Promise<void>;
  addEventListener: (event: string, cb: () => void) => void;
  removeEventListener: (event: string, cb: () => void) => void;
}

interface XRSystemLike {
  isSessionSupported: (mode: string) => Promise<boolean>;
  requestSession: (mode: string, options?: Record<string, unknown>) => Promise<XRSessionLike>;
}

export interface XRDeltaPose {
  /** Local right (+) / left (-) movement in meters relative to initial facing direction */
  dx: number;
  /** Vertical up (+) / down (-) movement in meters */
  dy: number;
  /** Local backward (+) / forward (-) movement in meters relative to initial facing direction */
  dz: number;
  /** Relative pitch change in degrees (tilting up +, tilting down -) */
  dPitchDeg: number;
  /** Relative yaw change in degrees (turning left +, turning right -) */
  dYawDeg: number;
  /** Absolute pitch angle in degrees */
  pitchDeg: number;
}

export type XRStatus = 'idle' | 'starting' | 'active' | 'unsupported' | 'error';

interface UseWebXRTrackingOptions {
  overlayRootRef: React.RefObject<HTMLElement | null>;
  onPose: (delta: XRDeltaPose) => void;
}

interface OriginFrame {
  x: number;
  y: number;
  z: number;
  rx: number;
  rz: number;
  bx: number;
  bz: number;
  pitch0: number;
  yaw0: number;
}

const DEADZONE_RAD = (0.08 * Math.PI) / 180;
const SLERP_SMOOTHING = 28;

function shortestAngleDeltaDeg(current: number, reference: number): number {
  return ((current - reference + 540) % 360) - 180;
}

export function useWebXRTracking({ overlayRootRef, onPose }: UseWebXRTrackingOptions) {
  const [status, setStatus] = useState<XRStatus>('idle');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const sessionRef = useRef<XRSessionLike | null>(null);
  const originRef = useRef<OriginFrame | null>(null);
  const currentQuatRef = useRef<Quat | null>(null);
  const lastEmittedRef = useRef<XRDeltaPose | null>(null);
  const onPoseRef = useRef(onPose);
  onPoseRef.current = onPose;

  const stop = useCallback(async () => {
    const sess = sessionRef.current;
    sessionRef.current = null;
    originRef.current = null;
    currentQuatRef.current = null;
    lastEmittedRef.current = null;
    if (sess) {
      try {
        await sess.end();
      } catch {
        // ignore if already ended
      }
    }
    setStatus('idle');
  }, []);

  const recenter = useCallback(() => {
    originRef.current = null;
    currentQuatRef.current = null;
    lastEmittedRef.current = null;
  }, []);

  const start = useCallback(async (): Promise<boolean> => {
    setErrorMsg('');
    const xr = (navigator as unknown as { xr?: XRSystemLike }).xr;
    if (!xr) {
      setStatus('unsupported');
      setErrorMsg('이 브라우저는 WebXR을 지원하지 않습니다. 폴드 7의 Chrome(HTTPS)에서 실행해 주세요.');
      return false;
    }

    try {
      setStatus('starting');
      const supported = await xr.isSessionSupported('immersive-ar');
      if (!supported) {
        setStatus('unsupported');
        setErrorMsg('ARCore 공간 추적이 지원되지 않는 기기/브라우저입니다. (Android Chrome 권장)');
        return false;
      }

      const overlayRoot = overlayRootRef.current ?? document.getElementById('root') ?? document.body;

      const session = await xr.requestSession('immersive-ar', {
        requiredFeatures: ['local'],
        optionalFeatures: ['dom-overlay'],
        domOverlay: { root: overlayRoot },
      });

      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl', { xrCompatible: true }) as
        | (WebGLRenderingContext & { makeXRCompatible?: () => Promise<void> })
        | null;

      if (!gl) {
        await session.end();
        setStatus('error');
        setErrorMsg('WebGL 컨텍스트를 생성할 수 없습니다.');
        return false;
      }

      if (typeof gl.makeXRCompatible === 'function') {
        await gl.makeXRCompatible();
      }

      const XRWebGLLayerCtor = (
        window as unknown as {
          XRWebGLLayer: new (s: XRSessionLike, ctx: WebGLRenderingContext) => unknown;
        }
      ).XRWebGLLayer;

      const layer = new XRWebGLLayerCtor(session, gl);
      session.updateRenderState({ baseLayer: layer });

      const refSpace = await session.requestReferenceSpace('local');
      sessionRef.current = session;
      originRef.current = null;
      currentQuatRef.current = null;

      // High-responsiveness dt-aware 1€ Filters tuned specifically for meter-scale hand motion
      const dxFilter = new OneEuroFilter(3.5, 18.0, 1.5);
      const dyFilter = new OneEuroFilter(3.5, 18.0, 1.5);
      const dzFilter = new OneEuroFilter(3.5, 18.0, 1.5);
      let prevTimeMs: number | null = null;

      const handleEnd = () => {
        sessionRef.current = null;
        originRef.current = null;
        currentQuatRef.current = null;
        setStatus('idle');
      };
      session.addEventListener('end', handleEnd);

      const onXRFrame = (timeMs: number, frame: XRFrameLike) => {
        if (!sessionRef.current) return;
        session.requestAnimationFrame(onXRFrame);

        const pose = frame.getViewerPose(refSpace);
        if (!pose) return;

        const dt = prevTimeMs === null ? 1 / 60 : clamp((timeMs - prevTimeMs) / 1000, 0.001, 0.1);
        prevTimeMs = timeMs;

        const { position, orientation: targetQuat } = pose.transform;

        if (!currentQuatRef.current) {
          currentQuatRef.current = targetQuat;
        } else if (quatAngleRad(currentQuatRef.current, targetQuat) >= DEADZONE_RAD) {
          currentQuatRef.current = quatSlerp(
            currentQuatRef.current,
            targetQuat,
            expDampFactor(SLERP_SMOOTHING, dt)
          );
        }

        const { pitchDeg, yawDeg, fx, fz } = quatToCameraAngles(currentQuatRef.current);

        if (!originRef.current) {
          const hLen = Math.hypot(fx, fz);
          const fwdX = hLen > 0.01 ? fx / hLen : 0;
          const fwdZ = hLen > 0.01 ? fz / hLen : -1;
          originRef.current = {
            x: position.x,
            y: position.y,
            z: position.z,
            rx: -fwdZ,
            rz: fwdX,
            bx: -fwdX,
            bz: -fwdZ,
            pitch0: pitchDeg,
            yaw0: yawDeg,
          };
          dxFilter.reset();
          dyFilter.reset();
          dzFilter.reset();
        }

        const o = originRef.current;
        const wx = position.x - o.x;
        const wy = position.y - o.y;
        const wz = position.z - o.z;

        const rawDx = wx * o.rx + wz * o.rz;
        const rawDy = wy;
        const rawDz = wx * o.bx + wz * o.bz;

        const nextPose: XRDeltaPose = {
          dx: dxFilter.filter(rawDx, dt),
          dy: dyFilter.filter(rawDy, dt),
          dz: dzFilter.filter(rawDz, dt),
          dPitchDeg: pitchDeg - o.pitch0,
          dYawDeg: shortestAngleDeltaDeg(yawDeg, o.yaw0),
          pitchDeg,
        };

        const prev = lastEmittedRef.current;
        if (
          !prev ||
          Math.abs(nextPose.dx - prev.dx) > 0.0005 ||
          Math.abs(nextPose.dy - prev.dy) > 0.0005 ||
          Math.abs(nextPose.dz - prev.dz) > 0.0005 ||
          Math.abs(nextPose.dPitchDeg - prev.dPitchDeg) > 0.03 ||
          Math.abs(nextPose.dYawDeg - prev.dYawDeg) > 0.03
        ) {
          lastEmittedRef.current = nextPose;
          onPoseRef.current(nextPose);
        }
      };

      session.requestAnimationFrame(onXRFrame);
      setStatus('active');
      return true;
    } catch (err) {
      setStatus('error');
      const msg = err instanceof Error ? err.message : '';
      setErrorMsg(
        msg
          ? `3D 공간 추적 시작 실패: ${msg}`
          : '카메라/AR 권한이 거부되었거나 ARCore 서비스가 필요합니다.'
      );
      return false;
    }
  }, [overlayRootRef]);

  useEffect(() => {
    return () => {
      void stop();
    };
  }, [stop]);

  return { status, errorMsg, start, stop, recenter };
}
