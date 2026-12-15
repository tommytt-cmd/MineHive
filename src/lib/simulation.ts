export const TIMING = { loading: 1800, betting: 60000, resolving: 8000, reveal: 4800, winner: 5000, reset: 700 };
export type Phase = 'loading' | 'betting' | 'resolving' | 'reveal' | 'winner' | 'reset' | 'waiting';
export function roundPlan(round: number) {
  const winner = ((round * 7) % 25) + 1;
  const losers = Array.from({ length: 25 }, (_, i) => i + 1).filter(n => n !== winner);
  // Stable pseudo-random order makes the simulation reproducible without row-wise waves.
  losers.sort((a, b) => Math.sin(a * 73 + round * 37) - Math.sin(b * 73 + round * 37));
  return { winner, losers, roll: ((round * 178 + 75) % 750) + 1 };
}
export function gameAt(elapsed: number, round: number) {
  const resolvingDuration = TIMING.resolving + (round % 2 === 0 ? 4000 : 0);
  const sections: [Phase, number][] = [['betting', TIMING.betting], ['resolving', resolvingDuration], ['reveal', TIMING.reveal], ['winner', TIMING.winner], ['reset', TIMING.reset]];
  let cursor = elapsed;
  for (const [phase, duration] of sections) {
    if (cursor < duration) return { phase, phaseElapsed: cursor, duration };
    cursor -= duration;
  }
  return { phase: 'reset' as Phase, phaseElapsed: TIMING.reset, duration: TIMING.reset };
}
