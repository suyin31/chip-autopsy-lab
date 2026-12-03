import * as React from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useReducedMotionPreference } from '@/ui/motion/hooks';
import { CountUp } from './count-up';

const formatPercent = (value: number): string => `${(value * 100).toFixed(1)}%`;

function ReducedProbe(): React.ReactElement {
  const reduced = useReducedMotionPreference();
  return React.createElement('span', { 'data-reduced': reduced ? 'true' : 'false' });
}

describe('SSR markup', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('CountUp prints the real final value, never a 0 placeholder', () => {
    for (const props of [{}, { triggerOnVisible: true }, { play: false }]) {
      const html = renderToString(
        React.createElement(CountUp, { value: 0.938, format: formatPercent, ...props }),
      );
      expect(html).toContain('>93.8%<');
      expect(html).not.toContain('0.0%');
    }
  });

  it('useReducedMotionPreference renders the stable server value even when the media query matches', () => {
    // A hydrating client sees `matches: true`; its first render must still equal the server HTML.
    vi.stubGlobal('window', {
      matchMedia: () => ({
        matches: true,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
    const html = renderToString(React.createElement(ReducedProbe));
    expect(html).toContain('data-reduced="false"');
  });
});
