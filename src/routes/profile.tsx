import { useEffect } from "react";
import { useWallet } from "../hooks/useWallet";
import {
  useAccountQuery,
  useProfileRoundsQuery,
} from "../hooks/useHiveQueries";
import { useTransactions } from "../hooks/useTransactions";
import { amountText, shortAddress } from "../lib/chain";
export function Profile() {
  const w = useWallet(),
    account = useAccountQuery(),
    q = useProfileRoundsQuery(w.address ?? ""),
    tx = useTransactions();
  useEffect(() => {
    document.title = "Profile · HIVE";
  }, []);
  const p = account.data;
  return (
    <div className="app profile-app">
      <div className="silk" aria-hidden="true" />
      <main className="profile-layout">
        <div className="profile-page-title">
          <h1>Your hive</h1>
          <span className="mock-indicator">Live testnet</span>
        </div>
        <section className="profile-identity">
          <div className="profile-wallet">
            <span>{w.address ? "Connected wallet" : "Wallet profile"}</span>
            <h2>
              {w.address
                ? shortAddress(w.address)
                : "Connect to view your position"}
            </h2>
            {w.address && <p className="wallet-address">{w.address}</p>}
          </div>
          <button
            className="profile-connect"
            onClick={() => (w.connected ? w.disconnect() : void w.connect())}
          >
            {w.connected ? "Disconnect" : "Connect wallet"}
          </button>
        </section>
        {w.error && <p role="alert">{w.error}</p>}
        {w.connected && (
          <>
            <section className="profile-summary">
              {[
                ["Wallet HIVE", p ? amountText(p.wallet) : "—"],
                ["Native balance", p ? amountText(p.native, 8) : "—"],
                ["Staked HIVE", p ? amountText(p.staked) : "—"],
                ["Auto unspent", p ? amountText(p.remaining, 8) : "—"],
              ].map(([k, v]) => (
                <div key={k}>
                  <span>{k}</span>
                  <strong>{v}</strong>
                </div>
              ))}
            </section>
            {account.error && (
              <p role="alert">
                Unable to refresh your balances.{" "}
                <button onClick={() => void account.refetch()}>Retry</button>
              </p>
            )}
            <section className="profile-rewards">
              <h2>Available mining rewards</h2>
              <div className="profile-reward-body">
                <div className="profile-reward-value">
                  <span>Native coin</span>
                  <strong>{p ? amountText(p.pendingETH, 8) : "—"}</strong>
                  <button
                    disabled={tx.pending || !p?.pendingETH || !!account.error}
                    onClick={() => void tx.claimETH()}
                  >
                    Claim native rewards
                  </button>
                </div>
                <div className="profile-reward-value">
                  <span>HIVE</span>
                  <strong>{p ? amountText(p.pendingHIVE) : "—"}</strong>
                  <button
                    disabled={tx.pending || !p?.pendingHIVE || !!account.error}
                    onClick={() => void tx.claimHIVE()}
                  >
                    Claim HIVE
                  </button>
                </div>
              </div>
              <p className="profile-reward-note">
                Mining claims checkpoint your latest settled entry. HIVE rewards
                use existing funded tokens.
              </p>
            </section>
            <section className="live-account-panel">
              <h2>AutoMiner</h2>
              <p>
                {p?.auto[2] ? "Active" : "Inactive"} ·{" "}
                {String(p?.auto[7] ?? 0n)} / {String(p?.auto[6] ?? 0n)} rounds
                executed
              </p>
              <p>
                Refund credit: {p ? amountText(p.refund, 18) : "—"} native coin
              </p>
              <div className="live-actions">
                <button
                  disabled={tx.pending || !p?.auto[2]}
                  onClick={() => void tx.stopAuto()}
                >
                  Stop & refund unspent funds
                </button>
                <button
                  disabled={tx.pending || !p?.refund}
                  onClick={() => void tx.refund()}
                >
                  Withdraw refund
                </button>
              </div>
            </section>
            <section className="profile-history">
              <h2>Recent mining entries</h2>
              <p className="live-data-status">
                History covers up to 20,000 recent blocks, ending two blocks
                behind the tip. Rewards shown are earned allocations, not
                confirmed claims.
              </p>
              {q.isPending ? (
                <p role="status">Loading on-chain history…</p>
              ) : q.error ? (
                <p role="alert">
                  History unavailable.{" "}
                  <button onClick={() => void q.refetch()}>Retry</button>
                </p>
              ) : (
                <div className="activity-table-scroll">
                  <table className="activity-table">
                    <thead>
                      <tr>
                        {[
                          "Round",
                          "Cells",
                          "Deployed",
                          "Native earned",
                          "HIVE earned",
                          "Result",
                        ].map((x) => (
                          <th key={x}>{x}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {q.data?.map((r) => (
                        <tr key={r.id}>
                          <td>#{r.id}</td>
                          <td>{r.cells}</td>
                          <td>{r.cost.toFixed(8)}</td>
                          <td>{r.eth.toFixed(8)}</td>
                          <td>{r.hive.toFixed(4)}</td>
                          <td>
                            {!r.settled
                              ? "Pending"
                              : r.won
                                ? "Won"
                                : "Not selected"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!q.data?.length && (
                    <p>No entries in the scanned block window.</p>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
