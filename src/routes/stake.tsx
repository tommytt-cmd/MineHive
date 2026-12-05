import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useWallet } from "../hooks/useWallet";
import { useAccountQuery, useProtocolQuery } from "../hooks/useHiveQueries";
import { useTransactions } from "../hooks/useTransactions";
import { amountText } from "../lib/chain";
import { parseEther, formatEther } from "viem";
export function Stake() {
  const wallet = useWallet(),
    account = useAccountQuery(),
    protocol = useProtocolQuery(),
    tx = useTransactions();
  const [tab, setTab] = useState<"stake" | "unstake">("stake"),
    [amount, setAmount] = useState("");
  useEffect(() => {
    document.title = "Stake · HIVE";
  }, []);
  const p = account.data;
  const available = tab === "stake" ? (p?.wallet ?? 0n) : (p?.staked ?? 0n);
  let raw = 0n;
  try {
    raw = parseEther(amount);
  } catch {}
  const valid =
    raw > 0n &&
    raw <= available &&
    (tab !== "stake" ||
      raw + (p?.staked ?? 0n) >= (p?.minStake ?? 100000000000000000n));
  const total = protocol.data?.totalStaked ?? 0n;
  const submit = async () => {
    if (!wallet.connected) {
      await wallet.connect();
      return;
    }
    const ok =
      tab === "stake" ? await tx.stake(amount) : await tx.withdraw(amount);
    if (ok) setAmount("");
  };
  return (
    <div className="app stake-app">
      <div className="silk" aria-hidden="true" />
      <main className="stake-layout flexible-stake">
        <div className="stake-heading">
          <div>
            <span className="stake-eyebrow">A SHARE OF THE HIVE</span>
            <h1>Stake. Earn. Stay flexible.</h1>
            <p>
              Yield comes from completed buybacks. Withdraw your stake whenever
              you choose.
            </p>
          </div>
          <span className="mock-indicator">Live testnet</span>
        </div>
        <section className="stake-summary">
          <div>
            <span>Total deposits</span>
            <strong>
              {protocol.data ? amountText(total) : "—"} <small>HIVE</small>
            </strong>
          </div>
          <div>
            <span>Staker share of buybacks</span>
            <strong>10%</strong>
            <small>When the staking pool has deposits</small>
          </div>
          <div>
            <span>Yield allocated to stakers</span>
            <strong>
              {protocol.data ? amountText(protocol.data.yield) : "—"} HIVE
            </strong>
            <small>No fixed APR</small>
          </div>
        </section>
        {(account.error || protocol.error) && (
          <p role="alert">
            Unable to refresh staking data.{" "}
            <button
              onClick={() => {
                void account.refetch();
                void protocol.refetch();
              }}
            >
              Retry
            </button>
          </p>
        )}
        <div className="flex-stake-grid">
          <section className="stake-panel">
            <div
              className="stake-tabs"
              role="tablist"
              aria-label="Staking action"
            >
              {(["stake", "unstake"] as const).map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => {
                    setTab(t);
                    setAmount("");
                  }}
                >
                  {t === "stake" ? "Stake HIVE" : "Unstake"}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <label className="stake-label" htmlFor="stake-amount">
                Amount{" "}
                <span>
                  {tab === "stake" ? "Wallet" : "Staked"}:{" "}
                  {p ? amountText(available) : "—"} HIVE
                </span>
              </label>
              <div className="stake-amount">
                <img src="/assets/hive-icon.svg" alt="" />
                <input
                  id="stake-amount"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) =>
                    /^\d*\.?\d{0,18}$/.test(e.target.value) &&
                    setAmount(e.target.value)
                  }
                />
                <span>HIVE</span>
                <button
                  type="button"
                  onClick={() => setAmount(formatEther(available / 2n))}
                >
                  Half
                </button>
                <button
                  type="button"
                  onClick={() => setAmount(formatEther(available))}
                >
                  Max
                </button>
              </div>
              <p className="stake-validation">
                {amount && !valid
                  ? "Enter a positive amount within your balance and the minimum stake."
                  : tab === "stake"
                    ? `Minimum position: ${amountText(p?.minStake ?? 100000000000000000n)} HIVE. Approval may require a separate wallet confirmation.`
                    : "Withdraw immediately; no lockup or withdrawal penalty."}
              </p>
              <div className="flex-stake-terms">
                <span>
                  Lockup <b>None</b>
                </span>
                <span>
                  Withdrawal fee <b>0%</b>
                </span>
              </div>
              <button
                className="stake-submit"
                disabled={
                  tx.pending ||
                  (wallet.connected && (!valid || !!account.error || !p))
                }
              >
                {!wallet.connected
                  ? "Connect wallet"
                  : tx.pending
                    ? "Confirming…"
                    : tab === "stake"
                      ? "Approve & stake"
                      : "Withdraw HIVE"}
              </button>
            </form>
          </section>
          <section className="stake-panel stake-position">
            <h2>Your position</h2>
            <div className="flex-position-main">
              <span>Staked HIVE</span>
              <strong>{p ? amountText(p.staked) : "—"}</strong>
              <small>
                {total > 0n && p
                  ? `${Number((p.staked * 1000000n) / total) / 10000}% of the pool`
                  : "No active stake"}
              </small>
            </div>
            <div className="flex-position-wallet">
              <span>Wallet balance</span>
              <b>{p ? amountText(p.wallet) : "—"} HIVE</b>
            </div>
            <div className="flex-rewards">
              <div>
                <span>Claimable rewards</span>
                <strong>
                  {p ? amountText(p.rewards, 8) : "—"} <small>HIVE</small>
                </strong>
              </div>
              <button
                disabled={tx.pending || !p?.rewards || !!account.error}
                onClick={() => void tx.claimYield()}
              >
                Claim yield
              </button>
            </div>
            <p className="stake-explanation">
              Claimed yield goes to your wallet. Staking it again is a separate
              transaction.
            </p>
          </section>
        </div>
        <aside className="stake-guide flex-stake-guide">
          <h2>Where rewards come from</h2>
          <p>
            Buybacks allocate 90% of purchased HIVE to the sink and 10% to
            existing stakers. With no stakers, all purchased tokens go to the
            sink. Supply stays fixed.
          </p>
          <p>
            Yield varies with mining activity, buybacks and your share of
            deposits. No guaranteed value or APR.
          </p>
          <Link to="/about" hash="staking">
            Read about staking
          </Link>
        </aside>
      </main>
    </div>
  );
}
