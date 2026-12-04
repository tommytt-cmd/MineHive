import { useEffect, useState } from 'react';
import {TIMING, gameAt, roundPlan, type Phase} from '../lib/simulation';
export function useSimulation() {
  const [speed, setSpeed] = useState(1), [paused, setPaused] = useState(false);
  const [clock, setClock] = useState({ elapsed: 0, round: 1, loading: true });
  useEffect(() => {
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now(), delta = Math.min(now - last, 250) * speed;
      last = now;
      if (paused) return;
      setClock(c => {
        const elapsed = c.elapsed + delta;
        if (c.loading) return elapsed >= TIMING.loading ? { elapsed: 0, round: c.round, loading: false } : { ...c, elapsed };
        const duration = TIMING.betting + TIMING.resolving + (c.round % 2 === 0 ? 4000 : 0) + TIMING.reveal + TIMING.winner + TIMING.reset;
        return elapsed >= duration ? { elapsed: elapsed - duration, round: c.round + 1, loading: false } : { ...c, elapsed };
      });
    }, 100);
    return () => clearInterval(timer);
  }, [speed, paused]);
  const state = clock.loading ? { phase: 'loading' as Phase, phaseElapsed: clock.elapsed, duration: TIMING.loading } : gameAt(clock.elapsed, clock.round);
  const seconds = state.phase === 'betting' ? Math.max(0, Math.ceil((TIMING.betting - state.phaseElapsed) / 1000)) : Math.max(0, Math.ceil(((state.phase === 'reveal' ? TIMING.reveal - state.phaseElapsed + TIMING.winner : state.phase === 'winner' ? TIMING.winner - state.phaseElapsed : 0) + TIMING.reset) / 1000));
  const plan = roundPlan(clock.round);
  const locked = state.phase !== 'betting' || seconds <= 2;
  const waveCount = state.phase === 'reveal' ? Math.max(0, Math.min(24, Math.floor((state.phaseElapsed - 600) / 420 + 1) * 3)) : state.phase === 'winner' ? 24 : 0;
  const eliminated = plan.losers.slice(0, waveCount);
  const liveStep = state.phase === 'betting' ? Math.floor(state.phaseElapsed / 8000) : 7;
  const pool = 0.0236 + clock.round * 0.0003 + liveStep * 0.0023;
  return { ...state, ...plan, seconds, round: clock.round, eliminated, pool, liveStep, locked, speed, setSpeed, paused, setPaused,
    restart: () => setClock({ elapsed: 0, round: 1, loading: true }),
    nextReveal: () => setClock(c => ({ ...c, loading: false, elapsed: TIMING.betting + TIMING.resolving + (c.round % 2 === 0 ? 4000 : 0) })),
  };
}
export type Game = ReturnType<typeof useSimulation>;
