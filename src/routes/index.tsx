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
import { useSimulation, type Game } from "../hooks/useSimulation";
import { RollingNumber } from "../components/RollingNumber";
const asset = (name: string) => `/assets/${name}`;
const allTiles = Array.from({ length: 25 }, (_, i) => i + 1);
function Eth() {
  return <img className="eth" src={asset("eth-rhc.png")} alt="ETH" />;
}
export function App() {
  const { connected, setConnected } = useWallet();
  useEffect(() => {
    document.title = "HIVE — Grid Mining";
  }, []);
  const game = useSimulation();
  const [selected, setSelected] = useState<number[]>([]),
    [theme, setTheme] = useState("Ice"),
    [mode, setMode] = useState("Manual"),
    [amount, setAmount] = useState("0"),
    [modal, setModal] = useState<string | null>(null),
    [chat, setChat] = useState(false),
    [deployed, setDeployed] = useState(0),
    [rounds, setRounds] = useState(1),
    [message, setMessage] = useState(""),
    [messages, setMessages] = useState([
      "Welcome to HIVE. Choose your tiles and join the next round.",
    ]);
  useEffect(() => {
    setDeployed(0);
    setSelected([]);
  }, [game.round]);
  const [lastDeployment, setLastDeployment] = useState(0);
  const total = (Number(amount) || 0) * selected.length * rounds;
  const chooseAll = () => setSelected(selected.length === 25 ? [] : allTiles);
  const changeTiles = (count: number) =>
    setSelected(allTiles.slice(0, Math.max(0, Math.min(25, count))));
  const random = () =>
    setSelected([...allTiles].sort(() => Math.random() - 0.5).slice(0, 5));
  const deploy = () => {
    if (game.locked) return;
    if (!connected) {
      setModal("Connect wallet");
      return;
    }
    setDeployed((v) => v + total);
    setLastDeployment(total);
    setModal("Deployment confirmed");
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
          <div className="mine-game">
            <section className="mining">
              <div className="mobile-stats">
                <LiveRound game={game} deployed={deployed} />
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
                      aria-pressed={selected.includes(n)}
                      disabled={game.locked}
                      className={`tile ${selected.includes(n) ? "selected" : ""}`}
                      style={
                        {
                          "--lm-x": `${((n - 1) * 41) % 100}%`,
                          "--lm-y": `${((n - 1) * 67) % 100}%`,
                        } as React.CSSProperties
                      }
                      whileHover={
                        game.locked ? undefined : { y: -3, scale: 1.05 }
                      }
                      whileTap={game.locked ? undefined : { scale: 0.94 }}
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
                              `${3 + game.liveStep}/${3 + game.liveStep}`
                            )}
                          </span>
                        </div>
                        <span className="tile-value">
                          {game.phase === "loading" ? (
                            <i className="skeleton tile-skeleton" />
                          ) : (
                            <RollingNumber
                              value={(game.pool / 25).toFixed(4)}
                            />
                          )}
                        </span>
                        {selected.includes(n) && (
                          <span className="tile-check">✓</span>
                        )}
                      </div>
                      <div className="winner-back" aria-hidden="true">
                        <HoneycombFrame seed={n} />
                        <span className="tile-meta">{n}</span>
                        <span className="tile-value">
                          <RollingNumber value={(game.pool / 25).toFixed(4)} />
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
                  <button
                    className="grid-action"
                    aria-pressed={selected.length === 25}
                    disabled={
                      game.phase === "loading" ||
                      game.phase === "reveal" ||
                      game.phase === "winner"
                    }
                    onClick={chooseAll}
                  >
                    <Grid3X3 size={20} />
                    {selected.length === 25 ? "Deselect all" : "Select all"}
                  </button>
                  <button
                    className="grid-action"
                    disabled={
                      game.phase === "loading" ||
                      game.phase === "reveal" ||
                      game.phase === "winner"
                    }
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
                <LiveRound game={game} deployed={deployed} />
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
                    <span>{connected ? "0.2500 ETH" : "— ETH"}</span>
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
                        /^\d*\.?\d{0,6}$/.test(e.target.value) &&
                        setAmount(e.target.value)
                      }
                      onFocus={(e) => e.target.select()}
                    />
                    <span className="amount-currency">
                      <Eth />
                      ETH
                    </span>
                  </div>
                  <div className="tiles-control">
                    <b>Cells</b>
                    <div className="cell-selection">
                      <button className="cells-all" onClick={chooseAll}>
                        All
                      </button>
                      <div
                        className="cell-stepper"
                        role="group"
                        aria-label="Cell count"
                      >
                        <button
                          aria-label="Decrease Tiles"
                          disabled={selected.length === 0}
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
                          disabled={selected.length === 25}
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
                      <b>{total ? total.toFixed(4) : "0"} ETH</b>
                    </div>
                    <button
                      className={`deploy ${total > 0 ? "metal" : ""}`}
                      disabled={!total || game.locked}
                      onClick={deploy}
                    >
                      {game.phase !== "loading" && game.locked
                        ? "Round closing…"
                        : "Deploy"}
                    </button>
                  </div>
                </div>
              </div>
            </section>
          </div>
          <Activity />
        </main>
        {/*<details className="simulation-tools">
          <summary>Simulation · Round {game.round}</summary>
          <div>
            <label>
              Speed{" "}
              <select
                aria-label="Simulation speed"
                value={game.speed}
                onChange={(e) => game.setSpeed(Number(e.target.value))}
              >
                <option value="1">1×</option>
                <option value="4">4×</option>
                <option value="12">12×</option>
              </select>
            </label>
            <button onClick={() => game.setPaused(!game.paused)}>
              {game.paused ? "Resume" : "Pause"}
            </button>
            <button onClick={game.nextReveal}>Preview reveal</button>
            <button onClick={game.restart}>Restart</button>
            <span role="status">{game.phase} · Mock data</span>
          </div>
        </details>*/}
        {/*<button
          className="chat-toggle"
          aria-label="Open chat"
          onClick={() => setChat(!chat)}
        >
          <MessageSquare size={13} />
          <span>CHAT</span>
        </button>*/}
        <AnimatePresence>
          {chat && (
            <motion.aside
              className="chat-panel"
              initial={{ x: -340 }}
              animate={{ x: 0 }}
              exit={{ x: -340 }}
            >
              <div className="chat-header">
                CHAT
                <button aria-label="Close chat" onClick={() => setChat(false)}>
                  <X size={18} />
                </button>
              </div>
              <div className="messages">
                {messages.map((m, i) => (
                  <p key={i}>
                    <span>{i ? "YOU" : "HIVE"}</span>
                    {m}
                  </p>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (message.trim()) {
                    setMessages([...messages, message]);
                    setMessage("");
                  }
                }}
              >
                <input
                  aria-label="Chat message"
                  placeholder={
                    connected ? "Message…" : "Connect wallet to chat"
                  }
                  disabled={!connected}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
                <button aria-label="Send message" disabled={!connected}>
                  <Send size={18} />
                </button>
              </form>
              <button
                className="chat-connect"
                onClick={() => setModal("Connect wallet")}
              >
                {connected
                  ? "Connected in demo mode"
                  : "Connect wallet to chat"}
              </button>
            </motion.aside>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {modal && (
            <motion.div
              className="modal-backdrop"
              onClick={() => setModal(null)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label={modal}
                className="modal"
                onClick={(e) => e.stopPropagation()}
                initial={{ y: 15, scale: 0.97 }}
                animate={{ y: 0, scale: 1 }}
              >
                <button
                  className="modal-close"
                  aria-label="Close"
                  onClick={() => setModal(null)}
                >
                  <X size={20} />
                </button>
                <img
                  className="modal-logo"
                  src={asset("hive-logo.svg")}
                  alt="HIVE"
                />
                <h2>{modal}</h2>
                {modal === "Connect wallet" ? (
                  <>
                    <p>Choose a wallet to explore the mining experience.</p>
                    {["MetaMask", "Coinbase Wallet", "WalletConnect"].map(
                      (w) => (
                        <button
                          className="wallet-option"
                          key={w}
                          onClick={() => {
                            setConnected(true);
                            setModal(null);
                          }}
                        >
                          {w}
                          <span>Connect</span>
                        </button>
                      ),
                    )}
                    <small>
                      Demo connection · no wallet access or transactions
                    </small>
                  </>
                ) : modal === "Deployment confirmed" ? (
                  <>
                    <p>
                      Your mock deployment of {lastDeployment.toFixed(4)} ETH
                      across {selected.length} tiles is ready for the next
                      round.
                    </p>
                    <button
                      className="metal modal-action"
                      onClick={() => setModal(null)}
                    >
                      Back to mining
                    </button>
                  </>
                ) : (
                  <>
                    <p>
                      {modal === "How to mine"
                        ? "Select your tiles, choose an ETH amount per tile, then deploy before the timer ends. One tile wins each round."
                        : "Explore HIVE with mock data. The mining screen is fully interactive."}
                    </p>
                    <button
                      className="metal modal-action"
                      onClick={() => setModal(null)}
                    >
                      Back to mining
                    </button>
                  </>
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
function LiveRound({ game, deployed }: { game: Game; deployed: number }) {
  const loading = game.phase === "loading";
  const winner = game.phase === "winner";
  const reveal = game.phase === "reveal";
  const betting = game.phase === "betting";
  const progress = betting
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
              {winner
                ? "WINNER"
                : betting
                  ? "CLOSES IN"
                  : reveal
                    ? "REVEALING"
                    : game.phase === "resolving"
                      ? "RESOLVING"
                      : "NEXT ROUND"}
            </small>
            <strong
              aria-label={
                betting ? `${game.seconds} seconds remaining` : undefined
              }
            >
              {loading ? (
                "—"
              ) : winner ? (
                `#${game.winner}`
              ) : betting ? (
                <>
                  {timer.slice(0, 2)}
                  <span className="clock-colon">:</span>
                  {timer.slice(3)}
                </>
              ) : game.phase === "resolving" || reveal ? (
                "•••"
              ) : (
                "01:00"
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
              : (
                  0.4687 +
                  game.round * 0.0007 +
                  (reveal || winner ? 0.0005 : 0)
                ).toFixed(4)}{" "}
            <small>ETH</small>
          </strong>
          {winner && (
            <p className="round-result" role="status">
              Roll {game.roll} / 750
            </p>
          )}
        </div>
      </div>
      <div className="round-totals">
        <div>
          <span>Total</span>
          <strong>
            {loading ? "—" : (game.pool + deployed).toFixed(4)}{" "}
            <small>ETH</small>
          </strong>
        </div>
        <div>
          <span>Yours</span>
          <strong>
            {loading ? "—" : deployed.toFixed(4)} <small>ETH</small>
          </strong>
        </div>
      </div>
    </section>
  );
}
