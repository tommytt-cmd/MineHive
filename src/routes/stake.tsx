import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Hexagon, Wallet, Flame, Calculator } from "lucide-react";
import { useWallet } from "../hooks/useWallet";
import { useDemoStaking } from "../hooks/useDemoStaking";

const APR = 12.4,
  OTHER_STAKED = 125000,
  DEMO_PRICE = 7.5351;
const number = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 2 });
export function Stake() {
  const { connected } = useWallet();
  const { position, deposit, withdraw, claim } = useDemoStaking();
  const [tab, setTab] = useState<"stake" | "unstake">("stake"),
    [amount, setAmount] = useState(""),
    [estimate, setEstimate] = useState("100"),
    [notice, setNotice] = useState("");
  useEffect(() => {
    document.title = "Stake · HIVE";
  }, []);
  const total = OTHER_STAKED + position.staked,
    available = tab === "stake" ? position.wallet : position.staked,
    value = Number(amount);
  const valid = Number.isFinite(value) && value > 0 && value <= available;
  const principal = Number(estimate),
    yearly =
      Number.isFinite(principal) && principal > 0 ? (principal * APR) / 100 : 0;
  const submit = () => {
    if (!connected || !valid) return;
    if (tab === "stake") deposit(value);
    else withdraw(value);
    setAmount("");
    setNotice(
      `${number(value)} HIVE ${tab === "stake" ? "staked" : "withdrawn"} in the demo. No transaction was sent.`,
    );
  };
  return (
    <div className="app stake-app">
      <div className="silk" aria-hidden="true" />
      <main className="stake-layout flexible-stake">
        <div className="stake-heading">
          <div>
            <span className="stake-eyebrow">A SHARE OF THE HIVE</span>
            <h1>Stake. Earn. Stay flexible.</h1>
            <p>Put your HIVE to work. Withdraw whenever you choose.</p>
          </div>
          <span className="mock-indicator">Demo staking</span>
        </div>
        <section className="stake-summary" aria-label="Staking overview">
          <div>
            <span>Total deposits</span>
            <strong>
              {number(total)} <small>HIVE</small>
            </strong>
          </div>
          <div>
            <span>Illustrative APR</span>
            <strong className="stake-apr">{APR}%</strong>
            <small>Variable · sample rate</small>
          </div>
          <div>
            <span>Total value locked</span>
            <strong>${number(total * DEMO_PRICE)}</strong>
            <small>At a simulated token price</small>
          </div>
        </section>
        <div className="flex-stake-grid">
          <section className="stake-panel" aria-label="Manage staking">
            <div
              className="stake-tabs"
              role="tablist"
              aria-label="Staking action"
            >
              {(["stake", "unstake"] as const).map((t) => (
                <button
                  key={t}
                  id={`stake-tab-${t}`}
                  role="tab"
                  aria-selected={t === tab}
                  aria-controls="stake-content"
                  onClick={() => {
                    setTab(t);
                    setAmount("");
                    setNotice("");
                  }}
                >
                  {t === "stake" ? "Stake HIVE" : "Unstake"}
                </button>
              ))}
            </div>
            <form
              id="stake-content"
              role="tabpanel"
              aria-labelledby={`stake-tab-${tab}`}
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <label className="stake-label" htmlFor="stake-amount">
                Amount{" "}
                <span>
                  {tab === "stake" ? "Wallet" : "Staked"}: {number(available)}{" "}
                  HIVE
                </span>
              </label>
              <div className="stake-amount">
                <img src="/assets/hive-icon.svg" alt="" />
                <input
                  id="stake-amount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  aria-describedby="stake-validation"
                />
                <span>HIVE</span>
                <button
                  type="button"
                  onClick={() => setAmount(String(available / 2))}
                >
                  Half
                </button>
                <button
                  type="button"
                  onClick={() => setAmount(String(available))}
                >
                  Max
                </button>
              </div>
              <p id="stake-validation" className="stake-validation">
                {amount && !valid
                  ? "Enter an amount above zero within your available balance."
                  : tab === "stake"
                    ? "Rewards are proportional to your share of the staking pool."
                    : "Withdraw immediately. No cooldown or withdrawal penalty."}
              </p>
              <div className="flex-stake-terms">
                <span>
                  Lockup <b>None</b>
                </span>
                <span>
                  Withdrawal fee <b>0%</b>
                </span>
              </div>
              <button className="stake-submit" disabled={!connected || !valid}>
                {!connected
                  ? "Connect wallet in the header"
                  : tab === "stake"
                    ? "Stake HIVE"
                    : "Withdraw HIVE"}
              </button>
            </form>
            <p className="stake-status" role="status">
              {notice}
            </p>
          </section>
          <section
            className="stake-panel stake-position"
            aria-labelledby="position-title"
          >
            <div className="flex-section-title">
              <Hexagon size={18} />
              <h2 id="position-title">Your position</h2>
            </div>
            <div className="flex-position-main">
              <span>Staked HIVE</span>
              <strong>{number(position.staked)}</strong>
              <small>
                {((position.staked / total) * 100).toFixed(4)}% of the pool
              </small>
            </div>
            <div className="flex-position-wallet">
              <Wallet size={15} />
              <span>Wallet balance</span>
              <b>{number(position.wallet)} HIVE</b>
            </div>
            <div className="flex-rewards">
              <div>
                <span>Claimable rewards</span>
                <strong>
                  {number(position.rewards)} <small>HIVE</small>
                </strong>
              </div>
              <button
                disabled={!connected || position.rewards <= 0}
                onClick={() => {
                  if (!connected) return;
                  claim();
                  setNotice(
                    "Demo rewards claimed to your wallet. They were not automatically restaked.",
                  );
                }}
              >
                {position.rewards > 0 ? "Claim rewards" : "No rewards"}
              </button>
            </div>
            <p className="stake-explanation">
              Rewards go to your wallet when claimed. Stake them separately to
              increase your position.
            </p>
          </section>
        </div>
        <div className="flex-stake-secondary">
          <section
            className="stake-panel stake-calculator"
            aria-labelledby="calculator-title"
          >
            <div className="flex-section-title">
              <Calculator size={18} />
              <h2 id="calculator-title">Estimate your rewards</h2>
            </div>
            <label className="stake-label" htmlFor="stake-estimate">
              HIVE to stake
            </label>
            <div className="stake-amount">
              <input
                id="stake-estimate"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                value={estimate}
                onChange={(e) => setEstimate(e.target.value)}
              />
              <span>HIVE</span>
            </div>
            <div className="flex-estimates" aria-live="polite">
              {[
                ["Daily", yearly / 365],
                ["Weekly", (yearly * 7) / 365],
                ["Monthly", yearly / 12],
                ["Yearly", yearly],
              ].map(([label, n]) => (
                <div key={label}>
                  <span>{label}</span>
                  <strong>{Number(n).toFixed(4)}</strong>
                  <small>HIVE</small>
                </div>
              ))}
            </div>
            <p className="stake-explanation">
              Simple estimates at {APR}% sample APR, without compounding. Actual
              yield would vary with buybacks and total deposits.
            </p>
          </section>
          <aside className="stake-guide flex-stake-guide">
            <div className="flex-section-title">
              <Flame size={18} />
              <h2>Where rewards come from</h2>
            </div>
            <p>
              Protocol fees fund market buybacks. A share of purchased HIVE can
              reward stakers; another share is burned.
            </p>
            <p>Rewards use existing tokens. No new HIVE is minted.</p>
            <div className="flex-model-note">
              MineBean uses a 90% burn / 10% staker split. HIVE’s split is not
              finalized.
            </div>
            <Link to="/about" hash="staking">
              Read about staking
            </Link>
          </aside>
        </div>
        <p className="stake-preview-note flex-stake-disclaimer">
          All balances, rates, and pool values are simulated. Demo positions
          persist between page visits and reset on reload. No funds move.
        </p>
      </main>
    </div>
  );
}
