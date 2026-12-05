import type { getGame, getRound } from "./hive-api";
export type GameSnapshot = Awaited<ReturnType<typeof getGame>>;
export type Round = Awaited<ReturnType<typeof getRound>>;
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
const present = (
  round: Round,
  cells: readonly bigint[],
  at: number,
): Presentation => ({
  round,
  cells: [...cells],
  at,
  kind: round.deployed > 0n ? "winner" : "empty",
});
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
      result: present(action.round, action.cells, action.now),
    };
  }
  const { data, now } = action;
  if (!state.live)
    return {
      ...state,
      live: data,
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
      result: present(data.last, data.lastCells, now),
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
