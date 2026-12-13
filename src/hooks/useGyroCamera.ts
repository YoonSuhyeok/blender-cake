import { useCallback, useEffect, useRef, useState } from 'react';
import { clamp } from '../optics';
import {
  expDampFactor,
  getScreenOrientationAngle,
  OneEuroFilter,
  Quat,
  quatAngleRad,
  quatFromDeviceOrientation,
  quatSlerp,
  quatToCameraAngles,
} from '../motion/orientationMath';

export interface GyroReading {
  /** Tabletop elevation angle in degrees (14° low ~ 85° flatlay) */
  dessertAngleDeg: number;
  /** Portrait pitch tilt in degrees (-22° down ~ +22° up) */
  portraitTiltDeg: number;
  /** Camera roll angle in degrees (-30° ~ +30°) */
  rollDeg: number;
  /** Normalized lateral pan (-1 ~ +1) from turning phone left/right */
  panNorm: number;
}

export type GyroStatus = 'off' | 'waiting' | 'active' | 'unsupported';

interface UseGyroCameraOptions {
  enabled: boolean;
  onReading: (reading: GyroReading) => void;
}

const DEADZONE_RAD = (0.15 * Math.PI) / 180;
const SLERP_SMOOTHING = 12;

function shortestAngleDeltaDeg(current: number, reference: number): number {
  return ((current - reference + 540) % 360) - 180;
}

export function useGyroCamera({ enabled, onReading }: UseGyroCameraOptions) {
  const [status, setStatus] = useState<GyroStatus>('off');
  const onReadingRef = useRef(onReading);
  onReadingRef.current = onReading;

  // Sensor callback only writes targetQuat; rAF render loop interpolates currentQuat
  const targetQuatRef = useRef<Quat | null>(null);
  const currentQuatRef = useRef<Quat | null>(null);
  const zeroYawRef = useRef<number | null>(null);
  const screenAngleRef = useRef<number>(0);

  const recenter = useCallback(() => {
    zeroYawRef.current = null;
  }, []);

  const requestPermissionIfNeeded = useCallback(async (): Promise<boolean> => {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setStatus('unsupported');
      return false;
    }

    const DOE = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };

    if (typeof DOE.requestPermission === 'function') {
      try {
        const res = await DOE.requestPermission();
        if (res !== 'granted') {
          setStatus('unsupported');
          return false;
        }
      } catch {
        setStatus('unsupported');
        return false;
      }
    }
    return true;
  }, []);

  useEffect(() => {
    if (!enabled) {
      setStatus('off');
      targetQuatRef.current = null;
      currentQuatRef.current = null;
      zeroYawRef.current = null;
      return;
    }

    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setStatus('unsupported');
      return;
    }

    setStatus('waiting');
    screenAngleRef.current = getScreenOrientationAngle();

    let receivedAny = false;
    let rafId = 0;
    let lastTimeMs = performance.now();

    const pitchFilter = new OneEuroFilter(1.4, 0.08, 1.0);
    const yawFilter = new OneEuroFilter(1.4, 0.08, 1.0);
    const rollFilter = new OneEuroFilter(1.4, 0.08, 1.0);

    const fallbackTimer = window.setTimeout(() => {
      if (!receivedAny) {
        setStatus('unsupported');
      }
    }, 1400);

    // Track Fold 7 cover/main/landscape orientation changes dynamically
    const handleScreenOrientation = () => {
      screenAngleRef.current = getScreenOrientationAngle();
      zeroYawRef.current = null;
    };
    window.screen?.orientation?.addEventListener('change', handleScreenOrientation);
    window.addEventListener('orientationchange', handleScreenOrientation);

    // 1. Sensor callback: ONLY convert Euler -> Quaternion & store targetQuat
    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (typeof e.beta !== 'number' || typeof e.alpha !== 'number') return;

      const gamma = typeof e.gamma === 'number' ? e.gamma : 0;
      const q = quatFromDeviceOrientation(
        e.alpha,
        e.beta,
        gamma,
        screenAngleRef.current
      );
      targetQuatRef.current = q;

      if (!receivedAny) {
        receivedAny = true;
        window.clearTimeout(fallbackTimer);
        currentQuatRef.current = q;
        setStatus('active');
      }
    };

    // 2. Render loop (60Hz / 120Hz frame-rate independent SLERP + 1€ Filter)
    const tick = (nowMs: number) => {
      rafId = window.requestAnimationFrame(tick);

      const target = targetQuatRef.current;
      if (!target) return;

      const dt = clamp((nowMs - lastTimeMs) / 1000, 0.001, 0.1);
      lastTimeMs = nowMs;

      if (!currentQuatRef.current) {
        currentQuatRef.current = target;
      } else {
        const angleDiff = quatAngleRad(currentQuatRef.current, target);
        if (angleDiff >= DEADZONE_RAD) {
          const t = expDampFactor(SLERP_SMOOTHING, dt);
          currentQuatRef.current = quatSlerp(currentQuatRef.current, target, t);
        }
      }

      const { pitchDeg, yawDeg, rollDeg } = quatToCameraAngles(currentQuatRef.current);

      if (zeroYawRef.current === null) {
        zeroYawRef.current = yawDeg;
      }

      const dYaw = shortestAngleDeltaDeg(yawDeg, zeroYawRef.current);
      const smoothPitch = pitchFilter.filter(pitchDeg, dt);
      const smoothYaw = yawFilter.filter(dYaw, dt);
      const smoothRoll = rollFilter.filter(rollDeg, dt);

      // Map gimbal-lock-free camera pitch:
      // Looking straight down (-90°) -> 85° flatlay, -45° -> 45° dessert angle, horizon (0°) -> 14°
      const dessertAngleDeg = clamp(-smoothPitch, 14, 85);
      // Portrait tilt: horizon (0°) -> 0°, tilting up (+10°) -> +10°, down (-10°) -> -10°
      const portraitTiltDeg = clamp(smoothPitch, -22, 22);
      // Lateral pan from yaw (±32° turn maps to -1..+1)
      const panNorm = clamp(-smoothYaw / 32, -1, 1);

      onReadingRef.current({
        dessertAngleDeg,
        portraitTiltDeg,
        rollDeg: clamp(smoothRoll, -30, 30),
        panNorm,
      });
    };

    window.addEventListener('deviceorientation', handleOrientation);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.clearTimeout(fallbackTimer);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('deviceorientation', handleOrientation);
      window.screen?.orientation?.removeEventListener('change', handleScreenOrientation);
      window.removeEventListener('orientationchange', handleScreenOrientation);
    };
  }, [enabled]);

  return { status, recenter, requestPermissionIfNeeded };
}
