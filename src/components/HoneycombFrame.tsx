import { memo, useMemo } from "react";

const points = "25,1 75,1 99,43.3 75,85.6 25,85.6 1,43.3";
const noise = (value: number) => {
  const n = Math.sin(value * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
};
const fixed = (value: number) => value.toFixed(2);

function etchedStrokes(seed: number) {
  // Keep the existing two edge runs and their density envelope. Placement is
  // separate from the fiber treatment: fine wisps, body hairs and short roots.
  const layers = [
    { count: 210, length: 1, width: 0.22, opacity: 0.62 },
    { count: 180, length: 0.78, width: 0.3, opacity: 0.86 },
    { count: 170, length: 0.34, width: 0.34, opacity: 0.96 },
  ];
  return layers.flatMap((layer, layerIndex) => {
    const batches = ["", "", "", ""];
    const rightCount = Math.round((layer.count * 90) / 142);
    for (let i = 0; i < layer.count; i++) {
      const key = seed * 151 + i * 13 + layerIndex * 7919;
      const random = noise(key);
      const right = i < rightCount;
      const count = right ? rightCount : layer.count - rightCount;
      const index = right ? i : i - rightCount;
      // Jitter within the same edge run instead of evenly spaced comb teeth.
      const t = Math.max(
        0,
        Math.min(1, (index + noise(key + 2) - 0.5) / (count - 1)),
      );
      const x = right ? 99 - 24 * t : 75 - 42 * t;
      const y = right ? 43.3 + 42.3 * t : 85.6;
      const envelope = right ? Math.sin(t * Math.PI * 0.8) : (1 - t) ** 0.65;
      const depth =
        (1.5 + random * 10) *
        envelope *
        (0.75 + noise(seed) * 0.4) *
        layer.length;
      const dx = right ? -depth : depth * (0.15 + noise(key + 3) * 0.7);
      const dy = -depth * (0.4 + noise(key + 4) * 0.8);
      // Small changes in bend and direction make overlapping hairline fibers,
      // rather than a row of rigid, parallel hatch marks.
      const bend = (noise(key + 5) - 0.5) * depth * 0.24;
      const midX = x + dx * 0.48 + bend;
      const midY = y + dy * 0.48 - bend * 0.45;
      const bucket = Math.floor(noise(key + 6) * batches.length);
      batches[bucket] +=
        `M${fixed(x)},${fixed(y)}Q${fixed(midX)},${fixed(midY)} ${fixed(x + dx)},${fixed(y + dy)}`;
    }
    // Batch fibers by ink weight: twelve SVG paths instead of hundreds of nodes.
    return batches.map((d, tone) => ({
      d,
      width: layer.width * (0.8 + tone * 0.12),
      opacity: layer.opacity * (0.4 + tone * 0.2),
    }));
  });
}

/** Layered hairline etching along the existing lower-right edge runs. */
export const HoneycombFrame = memo(function HoneycombFrame({
  seed,
}: {
  seed: number;
}) {
  const strokes = useMemo(() => etchedStrokes(seed), [seed]);
  return (
    <svg
      className="honeycomb-frame"
      viewBox="0 0 100 86.6"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <polygon className="hex-surface" points={points} />
      <g className="hex-etch">
        {strokes.map((stroke, i) => (
          <path
            key={i}
            d={stroke.d}
            strokeWidth={stroke.width}
            opacity={stroke.opacity}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </g>
      <polygon className="hex-outline" points={points} />
    </svg>
  );
});
