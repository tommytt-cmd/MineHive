import { test, expect } from 'bun:test';
import { gameAt, roundPlan, TIMING } from '../src/lib/simulation';
test('round progresses beyond zero through resolving, reveal, hold and reset', () => {
 expect(gameAt(59999,1).phase).toBe('betting');
 expect(gameAt(60000,1).phase).toBe('resolving');
 expect(gameAt(67999,1).phase).toBe('resolving');
 expect(gameAt(68000,1).phase).toBe('reveal');
 expect(gameAt(72800,1).phase).toBe('winner');
 expect(gameAt(77800,1).phase).toBe('reset');
 expect(gameAt(60000+TIMING.resolving+4000-1,2).phase).toBe('resolving');
});
test('each reproducible round eliminates every tile except its winner exactly once', () => {
 for(let round=1;round<=100;round++){
  const plan=roundPlan(round);
  expect(new Set([...plan.losers,plan.winner]).size).toBe(25);
  expect(plan.losers.length).toBe(24);
  expect(plan.losers).not.toContain(plan.winner);
  expect(plan).toEqual(roundPlan(round));
  expect(plan.roll).toBeGreaterThanOrEqual(1);expect(plan.roll).toBeLessThanOrEqual(750);
 }
});
