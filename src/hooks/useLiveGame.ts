import { useEffect, useReducer, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useGameQuery } from "./useHiveQueries";
import { getRoundSnapshot } from "../lib/hive-api";
import { units } from "../lib/chain";
import type { Phase } from "../lib/simulation";
import {
  presentationReducer,
  initialPresentation,
  eliminationOrder,
  REVEAL_MS,
  WINNER_MS,
  presentationDuration,
  roundClock,
} from "../lib/round-presentation";
export function useLiveGame() {
  const query = useGameQuery();
  const [state, dispatch] = useReducer(
    presentationReducer,
    initialPresentation,
  );
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (query.data)
      dispatch({ type: "snapshot", data: query.data, now: Date.now() });
  }, [query.data]);
  const recovery = useQuery({
    queryKey: ["hive", "round-recovery", String(state.pending?.round.id ?? 0n)],
    queryFn: () => getRoundSnapshot(state.pending!.round.id),
    enabled: !!state.pending,
    refetchInterval: 3000,
    staleTime: 1000,
  });
  useEffect(() => {
    if (recovery.data)
      dispatch({ type: "recovered", ...recovery.data, now: Date.now() });
  }, [recovery.data]);
  const data = state.live;
  const show =
    state.result && now - state.result.at < presentationDuration(state.result)
      ? state.result
      : null;
  const elapsed = show ? Math.max(0, now - show.at) : 0;
  const frame = show ?? state.pending;
  const round = frame?.round ?? data?.round;
  const clock = data ? roundClock(data, now) : null;
  const estimatedTimestamp = clock?.timestamp ?? 0;
  const liveSeconds = clock?.liveSeconds ?? 0;
  const stale = !!data && (now - data.fetchedAt > 20000 || !!query.error);
  const phase: Phase = !data
    ? "loading"
    : show
      ? show.kind === "empty"
        ? "reset"
        : elapsed < REVEAL_MS
          ? "reveal"
          : elapsed < REVEAL_MS + WINNER_MS
            ? "winner"
            : "reset"
      : state.pending
        ? "resolving"
        : clock?.waiting
          ? "waiting"
          : liveSeconds > 0 && data.started
            ? "betting"
            : "resolving";
  const emptyRound =
    !!data?.started &&
    !state.pending &&
    (show
      ? show.kind === "empty"
      : phase === "resolving" && data.round.deployed === 0n);
  const winner = show?.kind === "winner" ? show.round.winningCell + 1 : null;
  const losers =
    show?.kind === "winner" ? eliminationOrder(show.round.id, winner!) : [];
  const count =
    phase === "winner"
      ? 24
      : phase === "reveal"
        ? Math.max(0, Math.min(24, Math.floor((elapsed - 600) / 420 + 1) * 3))
        : 0;
  const resolvingStatus = !data?.started
    ? "Mining has not started"
    : state.pending
      ? "Loading the completed round"
      : data?.round.deployed === 0n
        ? "No entries this round · waiting for the keeper to advance"
        : data?.ready
          ? "Beacon verified · awaiting settlement"
          : estimatedTimestamp < Number(data?.beaconTime ?? 0n)
            ? "Betting closed · awaiting the committed drand beacon"
            : "Awaiting beacon verification and settlement";
  return {
    phase,
    emptyRound,
    phaseElapsed:
      phase === "betting" ? Math.max(0, 60000 - liveSeconds * 1000) : elapsed,
    duration: 60000,
    seconds:
      phase === "waiting"
        ? (clock?.nextSeconds ?? 0)
        : phase === "betting"
          ? liveSeconds
          : 0,
    round: Number(round?.id ?? 0n),
    liveRound: Number(data?.id ?? 0n),
    liveSeconds,
    nextSeconds: clock?.nextSeconds ?? 0,
    winner,
    roll: 0,
    losers,
    eliminated: losers.slice(0, count),
    pool: units(round?.deployed ?? 0n),
    nativeReward: units(round?.winnings ?? 0n),
    cells: frame?.cells ?? data?.cells ?? Array<bigint>(25).fill(0n),
    minerCount: Number(round?.miners ?? 0n),
    liveStep: 0,
    locked: phase !== "betting" || liveSeconds <= 2 || stale,
    speed: 1,
    paused: false,
    started: !!data?.started,
    stale,
    error: query.error ?? recovery.error,
    loading: query.isPending,
    refetch: () => {
      void query.refetch();
      if (state.pending) void recovery.refetch();
    },
    blockNumber: data?.blockNumber,
    ready: !!data?.ready,
    beaconTime: data?.beaconTime ?? 0n,
    isPresenting: !!frame,
    resolvingStatus,
    skipReveal: () => dispatch({ type: "dismiss" }),
  };
}
export type LiveGame = ReturnType<typeof useLiveGame>;
