import React, { useState, useEffect } from "react";
import { motion, AnimatePresence, MotionConfig } from "framer-motion";
import {
  ChevronDown,
  Grid3X3,
  Shuffle,
  MessageSquare,
  Plus,
  Minus,
  X,
  Pickaxe,
  ChartNoAxesCombined,
  Layers,
  ArrowLeftRight,
  Send,
  Ellipsis,
  Flame,
  Zap,
} from "lucide-react";

import { Activity } from "../components/Activity";
import { useWallet } from "../hooks/useWallet";
import { Bee } from "../components/Bee";
import { HoneycombFrame } from "../components/HoneycombFrame";
import { useLiveGame, type LiveGame as Game } from "../hooks/useLiveGame";
import { useAccountQuery, useRoundEntryQuery } from "../hooks/useHiveQueries";
import { useTransactions } from "../hooks/useTransactions";
import {
  amountText,
  units,
  readErrorMessage,
  nativeSymbol,
} from "../lib/chain";
import { formatRoundAmount } from "../lib/round-presentation";
import { RollingNumber } from "../components/RollingNumber";
const asset = (name: string) => `/assets/${name}`;
const allTiles = Array.from({ length: 25 }, (_, i) => i + 1);
function Eth() {
  return nativeSymbol === "ETH" ? (
    <img className="eth" src={asset("eth-rhc.png")} alt={nativeSymbol} />
  ) : (
    <span aria-label={nativeSymbol}>◈</span>
  );
}
export function App() {
  const { connected, connect } = useWallet();
  const account = useAccountQuery();
  const tx = useTransactions();
  useEffect(() => {
    document.title = "HIVE — Grid Mining";
  }, []);
  const game = useLiveGame();
  const roundEntry = useRoundEntryQuery(game.round);
  const [selected, setSelected] = useState<number[]>([]),
    [theme, setTheme] = useState("Ice"),
    [mode, setMode] = useState("Manual"),
    [amount, setAmount] = useState("0"),
    [rounds, setRounds] = useState(1);
  useEffect(() => {
    setSelected([]);
  }, [game.liveRound]);
  const total =
    (Number(amount) || 0) * selected.length * (mode === "Auto" ? rounds : 1);
  const entryMask =
    roundEntry.data?.[0] ??
    (account.data?.entryRound === BigInt(game.round)
      ? account.data.entryMask
      : 0n);
  const entryPerCell =
    roundEntry.data?.[1] ??
    (account.data?.entryRound === BigInt(game.round)
      ? account.data.entryPerCell
      : 0n);
  const currentDeployed =
    units(entryPerCell) * entryMask.toString(2).replaceAll("0", "").length;
  const alreadyEntered = game.round === game.liveRound && entryMask > 0n;
  const selectionLocked =
    tx.pending ||
    game.loading ||
    game.isPresenting ||
    (mode === "Manual" && (game.locked || alreadyEntered));
  const visibleSelected =
    game.isPresenting || alreadyEntered
      ? allTiles.filter((n) => (entryMask & (1n << BigInt(n - 1))) !== 0n)
      : selected;
  const chooseAll = () => setSelected(selected.length === 25 ? [] : allTiles);
  const changeTiles = (count: number) =>
    setSelected(allTiles.slice(0, Math.max(0, Math.min(25, count))));
  const random = () =>
    setSelected([...allTiles].sort(() => Math.random() - 0.5).slice(0, 5));
  const deploy = async () => {
    if (!connected) {
      await connect();
      return;
    }
    if (mode === "Manual" && game.locked) return;
    await tx.deploy(selected, amount, rounds, mode === "Auto");
  };

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={`app mine-app theme-${theme.toLowerCase()} phase-${game.phase}`}
        data-phase={game.phase}
        data-round={game.round}
      >
        <div className="silk" aria-hidden="true" />
        <main className="mine-layout">
          <div
            className={`live-data-status ${game.error || game.stale ? "has-error" : ""}`}
            role="status"
          >
            {game.loading ? (
              "Loading on-chain round…"
            ) : game.error ? (
              <>
                {readErrorMessage(game.error)}{" "}
                <button onClick={() => void game.refetch()}>Retry</button>
              </>
            ) : game.stale ? (
              "Chain data is stale. Entries are paused until it refreshes."
            ) : !game.started && !game.loading ? (
              "Mining has not started."
            ) : (
              `On-chain round ${game.round} · ${game.phase === "resolving" ? game.resolvingStatus : game.isPresenting ? "Confirmed result" : "Live chain"}`
            )}
          </div>
          <div className="mine-game">
            <section className="mining">
              <div className="mobile-stats">
                <LiveRound game={game} deployed={currentDeployed} />
              </div>
              <div className="tile-grid" aria-label="Honeycomb mining tiles">
                <Bee game={game} />
                {allTiles.map((n) => (
                  <div
                    key={`${game.round}-${n}`}
                    className={`tile-scene ${game.eliminated.includes(n) ? "is-eliminated" : ""} ${game.phase === "winner" && n === game.winner ? "is-winner" : ""}`}
                    data-tile={n}
                    style={{
                      left: `${((n - 1) % 5) * 18.75}%`,
                      top: `${((Math.floor((n - 1) / 5) + (((n - 1) % 5) % 2) * 0.5) * 100) / 5.5}%`,
                    }}
                  >
                    <motion.button
                      aria-label={`Tile ${n}`}
                      aria-pressed={visibleSelected.includes(n)}
                      disabled={selectionLocked}
                      className={`tile ${visibleSelected.includes(n) ? "selected" : ""}`}
                      style={
                        {
                          "--lm-x": `${((n - 1) * 41) % 100}%`,
                          "--lm-y": `${((n - 1) * 67) % 100}%`,
                        } as React.CSSProperties
                      }
                      whileHover={
                        selectionLocked ? undefined : { y: -3, scale: 1.05 }
                      }
                      whileTap={selectionLocked ? undefined : { scale: 0.94 }}
                      onClick={() =>
                        setSelected((s) =>
                          s.includes(n) ? s.filter((x) => x !== n) : [...s, n],
                        )
                      }
                    >
                      <div className="tile-face">
                        <HoneycombFrame seed={n} />
                        <div className="tile-meta">
                          <span>{n}</span>
                          <span>
                            {game.phase === "loading" ? (
                              <i className="skeleton counter-skeleton" />
                            ) : (
                              ""
                            )}
                          </span>
                        </div>
                        <span className="tile-value">
                          {game.phase === "loading" ? (
                            <i className="skeleton tile-skeleton" />
                          ) : (
                            <RollingNumber
                              value={formatRoundAmount(
                                units(game.cells[n - 1] ?? 0n),
                              )}
                            />
                          )}
                        </span>
                        {visibleSelected.includes(n) && (
                          <span className="tile-check">✓</span>
                        )}
                      </div>
                      <div className="winner-back" aria-hidden="true">
                        <HoneycombFrame seed={n} />
                        <span className="tile-meta">{n}</span>
                        <span className="tile-value">
                          <RollingNumber
                            value={formatRoundAmount(
                              units(game.cells[n - 1] ?? 0n),
                            )}
                          />
                        </span>
                        <svg
                          className="winner-chase"
                          viewBox="0 0 100 86.6"
                          preserveAspectRatio="none"
                          aria-hidden="true"
                        >
                          <polygon
                            pathLength="300"
                            points="25,1 75,1 99,43.3 75,85.6 25,85.6 1,43.3"
                          />
                        </svg>
                      </div>
                    </motion.button>
                    <span className="knockout-flash" />
                    {game.phase === "winner" && n === game.winner && (
                      <div className="winner-rings" aria-hidden="true">
                        <span />
                        <span />
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="grid-controls">
                <div
                  className="swatches"
                  role="radiogroup"
                  aria-label="Tile theme"
                >
                  {["Ice", "Acid", "Thermal"].map((t) => (
                    <button
                      key={t}
                      title={t}
                      aria-label={t}
                      role="radio"
                      aria-checked={theme === t}
                      className={`swatch ${t.toLowerCase()} ${theme === t ? "active" : ""}`}
                      onClick={() => setTheme(t)}
                    />
                  ))}
                </div>
                <div className="grid-selection-actions">
                  {game.isPresenting && (
                    <button
                      className="grid-action return-live"
                      onClick={game.skipReveal}
                    >
                      Return to live round
                    </button>
                  )}
                  <button
                    className="grid-action"
                    aria-pressed={selected.length === 25}
                    disabled={selectionLocked}
                    onClick={chooseAll}
                  >
                    <Grid3X3 size={20} />
                    {selected.length === 25 ? "Deselect all" : "Select all"}
                  </button>
                  <button
                    className="grid-action"
                    disabled={selectionLocked}
                    onClick={random}
                  >
                    <Shuffle size={16} />
                    Random
                  </button>
                </div>
                <span
                  className="grid-selection-count"
                  aria-label={`${selected.length} of 25 cells selected`}
                >
                  {selected.length}
                  <small>/25</small>
                </span>
              </div>
            </section>
            <section className="rail">
              <div className="desktop-stats">
                <LiveRound game={game} deployed={currentDeployed} />
              </div>
              <div className="deploy-panel">
                <div className="deploy-toolbar">
                  <div className="tabs" role="tablist">
                    {["Manual", "Auto"].map((m) => (
                      <button
                        key={m}
                        role="tab"
                        aria-selected={mode === m}
                        className={mode === m ? "metal" : ""}
                        onClick={() => {
                          setMode(m);
                          setRounds(1);
                        }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <p className="balance">
                    <span>
                      {account.data
                        ? `${amountText(account.data.native, 7)} ${nativeSymbol}`
                        : `— ${nativeSymbol}`}
                    </span>
                    <small>Balance</small>
                  </p>
                </div>
                <div className="form-body">
                  <label className="amount-label" htmlFor="deploy-amount">
                    Amount per cell
                  </label>
                  <div className="amount-box">
                    <input
                      id="deploy-amount"
                      aria-label="Amount"
                      inputMode="decimal"
                      value={amount}
                      onChange={(e) =>
                        /^\d*\.?\d{0,18}$/.test(e.target.value) &&
                        setAmount(e.target.value)
                      }
                      onFocus={(e) => e.target.select()}
                    />
                    <span className="amount-currency">
                      <Eth />
                      {nativeSymbol}
                    </span>
                  </div>
                  <div className="tiles-control">
                    <b>Cells</b>
                    <div className="cell-selection">
                      <button
                        className="cells-all"
                        onClick={chooseAll}
                        disabled={selectionLocked}
                      >
                        All
                      </button>
                      <div
                        className="cell-stepper"
                        role="group"
                        aria-label="Cell count"
                      >
                        <button
                          aria-label="Decrease Tiles"
                          disabled={selectionLocked || selected.length === 0}
                          onClick={() => changeTiles(selected.length - 1)}
                        >
                          <Minus size={14} />
                        </button>
                        <span aria-label={`${selected.length} cells selected`}>
                          {selected.length}
                          <small>/ 25</small>
                        </span>
                        <button
                          aria-label="Increase Tiles"
                          disabled={selectionLocked || selected.length === 25}
                          onClick={() => changeTiles(selected.length + 1)}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                  <AnimatePresence>
                    {mode === "Auto" && (
                      <motion.div
                        className="round-control"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                      >
                        <label htmlFor="rounds">Rounds</label>
                        <input
                          id="rounds"
                          type="number"
                          min="1"
                          max="100"
                          value={rounds}
                          onChange={(e) =>
                            setRounds(
                              Math.max(
                                1,
                                Math.min(100, Number(e.target.value)),
                              ),
                            )
                          }
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>
                  <div className="deploy-footer">
                    <div className="total">
                      <span>Total</span>
                      <b>
                        {total ? total.toFixed(7) : "0"} {nativeSymbol}
                      </b>
                    </div>
                    <button
                      className={`deploy ${total > 0 ? "metal" : ""}`}
                      disabled={
                        !total ||
                        tx.pending ||
                        (mode === "Manual" &&
                          (game.locked || alreadyEntered)) ||
                        (mode === "Auto" && !!account.data?.auto[2])
                      }
                      onClick={deploy}
                    >
                      {tx.pending
                        ? "Confirming…"
                        : mode === "Auto"
                          ? "Configure AutoMiner"
                          : alreadyEntered
                            ? "Entered this round"
                            : game.phase === "waiting"
                              ? "Starts soon"
                              : game.locked
                                ? "Round closed"
                                : "Deploy"}
                    </button>
                  </div>
                </div>
              </div>
            </section>
          </div>
          <section className="live-account-panel">
            <h2>AutoMiner & mining rewards</h2>
            {account.error && (
              <p role="alert">
                Account data could not be refreshed. Retry before sending.
              </p>
            )}
            {!connected ? (
              <button onClick={() => void connect()}>Connect wallet</button>
            ) : (
              <>
                <p>
                  Claimable: {amountText(account.data?.pendingHIVE ?? 0n)} HIVE
                  · {amountText(account.data?.pendingETH ?? 0n, 8)}{" "}
                  {nativeSymbol}
                </p>
                <div className="live-actions">
                  <button
                    disabled={tx.pending || !account.data?.pendingHIVE}
                    onClick={() => void tx.claimHIVE()}
                  >
                    Claim HIVE
                  </button>
                  <button
                    disabled={tx.pending || !account.data?.pendingETH}
                    onClick={() => void tx.claimETH()}
                  >
                    Claim native rewards
                  </button>
                  <button
                    disabled={tx.pending || !account.data?.auto[2]}
                    onClick={() => void tx.stopAuto()}
                  >
                    Stop auto & refund
                  </button>
                  <button
                    disabled={tx.pending || !account.data?.refund}
                    onClick={() => void tx.refund()}
                  >
                    Withdraw refund (
                    {amountText(account.data?.refund ?? 0n, 18)})
                  </button>
                </div>
                <p>
                  {account.data?.auto[2]
                    ? "AutoMiner active"
                    : "AutoMiner inactive"}{" "}
                  · {String(account.data?.auto[7] ?? 0n)} /{" "}
                  {String(account.data?.auto[6] ?? 0n)} executions · Unspent{" "}
                  {amountText(account.data?.remaining ?? 0n, 8)} {nativeSymbol}
                </p>
              </>
            )}
          </section>
          <Activity />
        </main>
      </div>
    </MotionConfig>
  );
}
function LiveRound({ game, deployed }: { game: Game; deployed: number }) {
  const loading = game.phase === "loading";
  const winner = game.phase === "winner";
  const reveal = game.phase === "reveal";
  const betting = game.phase === "betting";
  const resetting = game.phase === "reset";
  const waiting = game.phase === "waiting";
  const progress = waiting
    ? Math.min(1, game.seconds / 10)
    : betting
      ? Math.max(0, 1 - game.phaseElapsed / 60000)
      : winner
        ? 1
        : 0;
  const timer = `${String(Math.floor(game.seconds / 60)).padStart(2, "0")}:${String(game.seconds % 60).padStart(2, "0")}`;
  return (
    <section
      className={`live-round ${betting && game.seconds <= 5 ? "live-round-danger" : betting && game.seconds <= 10 ? "live-round-urgent" : ""}`}
      aria-label="Live round"
    >
      <div className="live-round-main">
        <div className="round-clock">
          <div className="clock-content">
            <small>
              {game.emptyRound && !resetting
                ? "ROUND CLOSED"
                : winner
                  ? "WINNER"
                  : waiting
                    ? "NEXT IN"
                    : betting
                      ? "CLOSES IN"
                      : reveal
                        ? "REVEALING"
                        : game.phase === "resolving"
                          ? "RESOLVING"
                          : game.phase === "reset"
                            ? "NEXT ROUND"
                            : "LOADING"}
            </small>
            <strong
              className={
                game.emptyRound && !resetting
                  ? "empty-round-message"
                  : undefined
              }
              aria-label={
                waiting
                  ? `Next round in ${game.seconds} seconds`
                  : betting
                    ? `${game.seconds} seconds remaining`
                    : undefined
              }
            >
              {loading ? (
                "—"
              ) : winner ? (
                `#${game.winner}`
              ) : betting || waiting ? (
                <>
                  {timer.slice(0, 2)}
                  <span className="clock-colon">:</span>
                  {timer.slice(3)}
                </>
              ) : game.emptyRound ? (
                "No entries this round"
              ) : game.phase === "resolving" || reveal ? (
                "•••"
              ) : game.phase === "reset" ? (
                "•••"
              ) : (
                "—"
              )}
            </strong>
          </div>
          <div className="countdown-track" aria-hidden="true">
            <span style={{ transform: `scaleX(${progress})` }} />
          </div>
        </div>
        <div className="round-reward">
          <span>{winner ? "Reward" : "Pool"}</span>
          <strong>
            {loading
              ? "—"
              : formatRoundAmount(winner ? game.nativeReward : game.pool)}{" "}
            <small>{nativeSymbol}</small>
          </strong>
          {(winner || (game.emptyRound && resetting)) && (
            <p className="round-result" role="status">
              {game.emptyRound
                ? "No entries this round"
                : "Verified drand result"}
            </p>
          )}
        </div>
      </div>
      <div className="round-totals">
        <div>
          <span>Total</span>
          <strong>
            {loading ? "—" : formatRoundAmount(game.pool)}{" "}
            <small>{nativeSymbol}</small>
          </strong>
        </div>
        <div>
          <span>Yours</span>
          <strong>
            {loading ? "—" : formatRoundAmount(deployed)}{" "}
            <small>{nativeSymbol}</small>
          </strong>
        </div>
      </div>
    </section>
  );
}
