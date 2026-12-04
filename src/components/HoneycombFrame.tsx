import { memo } from 'react';

const points = '25,1 75,1 99,43.3 75,85.6 25,85.6 1,43.3';
const noise = (value: number) => {
  const n = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
};

/** Fine, irregular feathering follows the lower-right edges of the reference. */
export const HoneycombFrame = memo(function HoneycombFrame({ seed }: { seed: number }) {
  return (
    <svg className="honeycomb-frame" viewBox="0 0 100 86.6" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <polygon className="hex-surface" points={points} />
      <g className="hex-etch">
        {Array.from({ length: 142 }, (_, i) => {
          const random = noise(i + seed * 151);
          const right = i < 90;
          const t = right ? i / 89 : (i - 90) / 51;
          const x = right ? 99 - 24 * t : 75 - 42 * t;
          const y = right ? 43.3 + 42.3 * t : 85.6;
          // A soft tuft near the shared corner, with different density per cell.
          const envelope = right ? Math.sin(t * Math.PI * .8) : (1 - t) ** .65;
          const depth = (1.5 + random * 10) * envelope * (.75 + noise(seed) * .4);
          const dx = right ? -depth : depth * (.15 + random * .7);
          const dy = -depth * (.4 + noise(i * 2 + seed) * .8);
          return <path key={i} opacity={.25 + random * .65} d={`M${x.toFixed(2)},${y.toFixed(2)}l${dx.toFixed(2)},${dy.toFixed(2)}`} />;
        })}
      </g>
      <polygon className="hex-outline" points={points} />
    </svg>
  );
});
