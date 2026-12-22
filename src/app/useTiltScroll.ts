import { useCallback, useEffect, useRef, useState } from 'react';

const DEAD_ZONE_DEGREES = 5;
const FULL_SPEED_DEGREES = 30;
const MAX_SLICES_PER_SECOND = 45;

/**
 * Slices per second for a phone tilted this far from where it was held when
 * tilt scrolling started. Small tilts do nothing, so a resting hand holds the
 * slice still; speed then grows gently for fine control.
 */
export function tiltSpeed(degrees: number): number {
  // Beta wraps at ±180°.
  const turn = ((((degrees + 180) % 360) + 360) % 360) - 180;
  const beyond = Math.abs(turn) - DEAD_ZONE_DEGREES;
  if (!Number.isFinite(beyond) || beyond <= 0) return 0;
  const amount = Math.min(1, beyond / (FULL_SPEED_DEGREES - DEAD_ZONE_DEGREES));
  return Math.sign(turn) * amount ** 1.6 * MAX_SLICES_PER_SECOND;
}

type AskingEvent = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

export type TiltState = 'off' | 'on' | 'denied' | 'missing';

/** Experimental: move through slices by tilting the phone. */
export function useTiltScroll(onStep: (slices: number) => void) {
  const [state, setState] = useState<TiltState>('off');
  const step = useRef(onStep);
  useEffect(() => {
    step.current = onStep;
  });
  const start = useCallback(async () => {
    if (typeof DeviceOrientationEvent === 'undefined') return setState('missing');
    const ask = (DeviceOrientationEvent as AskingEvent).requestPermission;
    // iOS shows its question only as a direct answer to a tap.
    if (ask && (await ask().catch(() => 'denied')) !== 'granted')
      return setState('denied');
    setState('on');
  }, []);
  const stop = useCallback(() => setState('off'), []);

  useEffect(() => {
    if (state !== 'on') return;
    let held: number | null = null;
    let tilt = 0;
    let owed = 0;
    let last = performance.now();
    let raf = 0;
    const onTilt = (event: DeviceOrientationEvent) => {
      if (event.beta == null) return;
      held ??= event.beta;
      tilt = event.beta - held;
    };
    // A phone turned on its side is held anew.
    const onTurn = () => {
      held = null;
      tilt = 0;
    };
    const tick = (now: number) => {
      const seconds = Math.min(0.1, (now - last) / 1000);
      last = now;
      const speed = tiltSpeed(tilt);
      owed = speed ? owed + speed * seconds : 0;
      const whole = Math.trunc(owed);
      if (whole) {
        owed -= whole;
        step.current(whole);
      }
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener('deviceorientation', onTilt);
    window.addEventListener('orientationchange', onTurn);
    raf = requestAnimationFrame(tick);
    const missing = window.setTimeout(() => {
      if (held === null) setState('missing');
    }, 1500);
    return () => {
      window.clearTimeout(missing);
      cancelAnimationFrame(raf);
      window.removeEventListener('deviceorientation', onTilt);
      window.removeEventListener('orientationchange', onTurn);
    };
  }, [state]);
  return { state, start, stop };
}
