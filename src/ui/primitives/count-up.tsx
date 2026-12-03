'use client';

import * as React from 'react';
import { useReducedMotionPreference } from '@/ui/motion/hooks';
import {
  readPrefersReducedMotionSync,
  STAT_INITIAL_COUNTUP_MS,
  sampleStatCountUp,
} from '@/ui/wafer-map/probe-sweep';
import { cn } from './cn';

/**
 * True once input in the verdict column asked every reveal to finish (premium §8.2 interrupt).
 * Count-ups inside the column read it and write their final text at once.
 */
export const CountUpCompleteContext = React.createContext(false);

export interface CountUpProps {
  readonly value: number;
  /** Final-format formatter (for example `formatPercent`); every frame uses it, so the format never changes. */
  readonly format: (value: number) => string;
  /** The count plays once per key (for example the lot ID); other value changes show the final text at once. */
  readonly playKey?: string | number;
  /** False shows the final text at once (a row that mounts after the reveal, for example). */
  readonly play?: boolean;
  readonly triggerOnVisible?: boolean;
  readonly rootMargin?: string;
  readonly delayMs?: number;
  readonly className?: string;
  readonly 'data-testid'?: string;
}

const NOT_PLAYED = Symbol('not-played');

function subscribeNever(): () => void {
  return () => {};
}

/** `false` on the server and during the hydration render; `true` for client-only renders. */
function useIsClientRender(): boolean {
  return React.useSyncExternalStore(subscribeNever, () => true, () => false);
}

/**
 * A number that counts from 0 to its value over 600 ms `ease-out-quart` (premium §11.5, §8.2).
 * Text is written to `textContent` through a ref (no React render per frame); `.count-up` keeps
 * the width of the final string, and only the digits change (the percent sign and units stay).
 * Reduced motion and an interrupt show the final value at once.
 *
 * The markup (server HTML and hydration) always holds the real final text, never a placeholder 0.
 * A count mounted on the client resets to 0 in a layout effect, before its first paint. A count
 * that hydrated from server HTML keeps the final text if it is already on screen, and counts from
 * 0 only when it scrolls into view later.
 */
export function CountUp({
  value,
  format,
  playKey = 0,
  play = true,
  delayMs = 0,
  triggerOnVisible = false,
  rootMargin = '0px 0px -8% 0px',
  className,
  'data-testid': testId,
}: CountUpProps): React.JSX.Element {
  const ref = React.useRef<HTMLSpanElement | null>(null);
  const playedKeyRef = React.useRef<string | number | typeof NOT_PLAYED>(NOT_PLAYED);
  const rafRef = React.useRef<number | null>(null);
  const prefersReduced = useReducedMotionPreference();
  const hydratedRef = React.useRef(!useIsClientRender());
  const completed = React.useContext(CountUpCompleteContext);
  const finalText = format(value);

  // The running count reads the latest value and format, so a new value mid-count retargets it
  const latestRef = React.useRef({ value, format, finalText });
  latestRef.current = { value, format, finalText };

  const stop = React.useCallback((): boolean => {
    if (rafRef.current === null) {
      return false;
    }
    cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    return true;
  }, []);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const firstRunForKey = playedKeyRef.current !== playKey;
    playedKeyRef.current = playKey;
    // A hydrated count already painted its final text: count only if it is still below the fold
    const hydrated = hydratedRef.current;
    const waitForView = triggerOnVisible || hydrated;
    const onScreen = hydrated && el.getBoundingClientRect().top < window.innerHeight;
    if (completed || prefersReduced || readPrefersReducedMotionSync(null) || onScreen ||
        typeof requestAnimationFrame !== 'function' ||
        (waitForView && typeof IntersectionObserver !== 'function')) {
      hydratedRef.current = false;
      stop();
      el.textContent = finalText;
      el.dataset.settled = 'true';
      return;
    }
    if (!firstRunForKey) {
      if (rafRef.current === null) {
        el.textContent = finalText;
        el.dataset.settled = 'true';
      }
      return;
    }
    stop();
    if (!play) {
      el.textContent = finalText;
      el.dataset.settled = 'true';
      return;
    }

    el.dataset.settled = 'false';
    if (!hydrated) {
      el.textContent = format(0);
    }
    const start = (): void => {
      hydratedRef.current = false;
      el.textContent = format(0);
      const startMs = performance.now() + Math.max(0, delayMs);
      const tick = (nowMs: number): void => {
        const latest = latestRef.current;
        const elapsedMs = nowMs - startMs;
        if (elapsedMs >= STAT_INITIAL_COUNTUP_MS) {
          rafRef.current = null;
          el.textContent = latest.finalText;
          el.dataset.settled = 'true';
          return;
        }
        el.textContent = latest.format(
          sampleStatCountUp({
            from: 0,
            to: latest.value,
            elapsedMs,
            durationMs: STAT_INITIAL_COUNTUP_MS,
            prefersReducedMotion: false,
            easing: 'quart',
          }),
        );
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    };
    if (!waitForView) {
      start();
      return;
    }
    let pending = true;
    const observer = new IntersectionObserver(entries => {
      if (!pending || !entries.some(entry => entry.isIntersecting)) return;
      pending = false;
      observer.unobserve(el);
      observer.disconnect();
      start();
    }, { rootMargin });
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (pending) playedKeyRef.current = NOT_PLAYED;
      pending = false;
    };
  }, [finalText, format, playKey, play, delayMs, completed, prefersReduced, stop, triggerOnVisible, rootMargin]);

  // Unmount stops the count; a strict-mode remount replays it
  React.useEffect(
    () => () => {
      if (stop()) {
        playedKeyRef.current = NOT_PLAYED;
      }
    },
    [stop],
  );

  return (
    <span
      ref={ref}
      data-testid={testId}
      data-final={finalText}
      className={cn('count-up', className)}
    >
      {finalText}
    </span>
  );
}
