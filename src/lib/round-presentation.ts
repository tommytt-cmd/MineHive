import type { getGame, getRound } from "./hive-api";
export type GameSnapshot = Awaited<ReturnType<typeof getGame>>;
export type Round = Awaited<ReturnType<typeof getRound>>;
export const NEXT_ROUND_MS = 5000;
export const REVEAL_MS = 4800;
export const WINNER_MS = 5000;
export const RESET_MS = 700;
export const PRESENTATION_MS = REVEAL_MS + WINNER_MS + RESET_MS;
type FrozenRound = { round: Round; cells: readonly bigint[] };
export type Presentation = FrozenRound & {
  at: number;
  kind: "winner" | "empty";
};
export const presentationDuration = (result: Presentation) =>
  result.kind === "empty" ? RESET_MS : PRESENTATION_MS;
export function roundClock(data: GameSnapshot, now: number) {
  const sampleAt = data.clockSampleAt ?? data.fetchedAt;
  const timestamp =
    Number(data.blockTimestamp) + Math.max(0, (now - sampleAt) / 1000);
  return {
    timestamp,
    waiting: data.started && timestamp < Number(data.round.start),
    nextSeconds: Math.max(0, Math.ceil(Number(data.round.start) - timestamp)),
    liveSeconds: data.started
      ? Math.max(0, Math.min(60, Math.ceil(Number(data.round.end) - timestamp)))
      : 0,
  };
}
const present = (
  round: Round,
  cells: readonly bigint[],
  at: number,
  live?: GameSnapshot,
): Presentation => {
  const kind = round.deployed > 0n ? "winner" : "empty";
  // Join the shared on-chain timeline; never start a private extra countdown.
  if (live && live.id === round.id + 1n && roundClock(live, at).waiting) {
    const sampleAt = live.clockSampleAt ?? live.fetchedAt;
    const opensAt =
      sampleAt + Number(live.round.start - live.blockTimestamp) * 1000;
    at =
      opensAt -
      NEXT_ROUND_MS -
      (kind === "winner" ? PRESENTATION_MS : RESET_MS);
  }
  return { round, cells: [...cells], at, kind };
};
export type PresentationState = {
  live: GameSnapshot | null;
  result: Presentation | null;
  pending: FrozenRound | null;
  handledRound: bigint;
};
export const initialPresentation: PresentationState = {
  live: null,
  result: null,
  pending: null,
  handledRound: 0n,
};
export type PresentationAction =
  | { type: "snapshot"; data: GameSnapshot; now: number }
  | { type: "recovered"; round: Round; cells: readonly bigint[]; now: number }
  | { type: "dismiss" };
export function presentationReducer(
  state: PresentationState,
  action: PresentationAction,
): PresentationState {
  if (action.type === "dismiss")
    return {
      ...state,
      handledRound: state.pending?.round.id ?? state.handledRound,
      result: null,
      pending: null,
    };
  if (action.type === "recovered") {
    if (
      !state.pending ||
      state.pending.round.id !== action.round.id ||
      !action.round.settled
    )
      return state;
    return {
      ...state,
      pending: null,
      handledRound: action.round.id,
      result: present(
        action.round,
        action.cells,
        action.now,
        state.live ?? undefined,
      ),
    };
  }
  const { data, now } = action;
  if (!state.live)
    return {
      ...state,
      live: data,
      result:
        data.last?.settled && roundClock(data, now).waiting
          ? present(data.last, data.lastCells, now, data)
          : null,
      handledRound: data.id > 0n ? data.id - 1n : 0n,
    };
  if (data.blockNumber < state.live.blockNumber || data.id < state.live.id)
    return state;
  const next = {
    ...state,
    live: data,
    result:
      state.result && now - state.result.at < presentationDuration(state.result)
        ? state.result
        : null,
  };
  if (data.id === state.live.id) return next;
  const previous = state.live;
  // Take the result and its deposits together, before exposing the next board.
  if (data.last?.id === previous.id && data.last.settled) {
    if (data.last.id <= state.handledRound) return next;
    return {
      ...next,
      handledRound: data.last.id,
      pending: null,
      result: present(data.last, data.lastCells, now, data),
    };
  }
  // A delayed poll may skip rounds. Recover the round we actually displayed,
  // rather than accidentally showing the newest empty round as its result.
  if (
    previous.round.deployed > 0n &&
    previous.id > state.handledRound &&
    !state.pending
  )
    return {
      ...next,
      pending: { round: previous.round, cells: [...previous.cells] },
    };
  return next;
}
export function eliminationOrder(round: bigint, winner: number) {
  return Array.from({ length: 25 }, (_, i) => i + 1)
    .filter((n) => n !== winner)
    .sort(
      (a, b) =>
        Math.sin(a * 73 + Number(round % 100000n) * 37) -
        Math.sin(b * 73 + Number(round % 100000n) * 37),
    );
}

// Match the compact reference while keeping tiny nonzero testnet amounts visible.
export const formatRoundAmount = (value: number) =>
  value.toFixed(value !== 0 && Math.abs(value) < 0.0001 ? 7 : 4);
