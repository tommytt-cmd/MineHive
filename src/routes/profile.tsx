import { useProfileRoundsQuery } from "../hooks/useHiveQueries";
import { QueryFeedback } from "../components/QueryFeedback";
import { Link } from "@tanstack/react-router";
import { useWallet } from "../hooks/useWallet";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  Hexagon,
  LogOut,
  Wallet,
  X,
} from "lucide-react";

const address = "0x71C48fB1D5A30c0e0a9424D73819bE542A2F4a2F";
export function Profile() {
  const query = useProfileRoundsQuery(address);
  const rounds = query.data ?? [];
  const { connected, setConnected } = useWallet();
  const [wallet, setWallet] = useState(false),
    [copied, setCopied] = useState(false),
    [claimed, setClaimed] = useState(false),
    [notice, setNotice] = useState(""),
    [filter, setFilter] = useState<"All rounds" | "Wins">("All rounds"),
    [page, setPage] = useState(1);
  useEffect(() => {
    document.title = "Profile · HIVE";
  }, []);
  useEffect(() => {
    if (!wallet) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWallet(false);
    };
    addEventListener("keydown", escape);
    return () => removeEventListener("keydown", escape);
  }, [wallet]);
  const history = filter === "Wins" ? rounds.filter((r) => r.won) : rounds;
  const pages = Math.ceil(history.length / 6),
    rows = history.slice((page - 1) * 6, page * 6);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
    } catch {
      setNotice("Address could not be copied.");
    }
  };
  const disconnect = () => {
    setConnected(false);
    setCopied(false);
    setNotice("Demo wallet disconnected.");
  };
  if (query.isPending || query.isError)
    return <QueryFeedback error={query.error} retry={query.refetch} />;
  return (
    <div className="app profile-app">
      <div className="silk" aria-hidden="true" />

      <main className="profile-layout">
        <div className="profile-page-title">
          <h1>Your hive</h1>
          <span className="mock-indicator">
            <i />
            Demo profile
          </span>
        </div>
        <section className="profile-identity" aria-label="Wallet profile">
          <div className="profile-avatar">
            <Hexagon size={30} />
            <span>H</span>
          </div>
          <div className="profile-wallet">
            <span>
              {connected ? "Demo wallet connected" : "Preview wallet"}
            </span>
            <div>
              <h2>0x71C4…4a2F</h2>
              <button
                aria-label="Copy demo wallet address"
                title="Copy demo wallet address"
                onClick={copy}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
            <p>Sample activity · No live wallet data</p>
          </div>
          {connected ? (
            <button
              className="profile-disconnect"
              aria-label="Disconnect demo wallet"
              onClick={disconnect}
            >
              <LogOut size={16} />
            </button>
          ) : (
            <button className="profile-connect" onClick={() => setWallet(true)}>
              <Wallet size={14} />
              Connect to preview
            </button>
          )}
        </section>
        <section className="profile-summary" aria-label="Mining summary">
          {[
            ["Rounds played", String(rounds.length)],
            ["Winning rounds", String(rounds.filter((r) => r.won).length)],
            [
              "ETH received",
              rounds.reduce((sum, r) => sum + r.eth, 0).toFixed(4),
            ],
            [
              "HIVE distributed",
              rounds.reduce((sum, r) => sum + r.hive, 0).toFixed(2),
            ],
          ].map(([label, value]) => (
            <div key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </section>
        <section className="profile-rewards" aria-labelledby="rewards-title">
          <div className="profile-section-heading">
            <h2 id="rewards-title">Available rewards</h2>
            <span>Demo balances</span>
          </div>
          <div className="profile-reward-body">
            <div className="profile-reward-value">
              <span>
                <img src="/assets/eth-rhc.png" alt="" />
                ETH
              </span>
              <strong>{claimed ? "0.0000" : "0.0148"}</strong>
            </div>
            <div className="profile-reward-value">
              <span>
                <img src="/assets/hive-icon.svg" alt="" />
                HIVE
              </span>
              <strong>{claimed ? "0.00" : "6.25"}</strong>
              <small>From the existing reward allocation</small>
            </div>
            <button
              className="profile-claim"
              disabled={!connected || claimed}
              onClick={() => {
                setClaimed(true);
                setNotice("Demo claim recorded. No transaction was sent.");
              }}
            >
              {claimed ? (
                <>
                  <Check size={15} />
                  Claimed
                </>
              ) : (
                <>
                  Claim rewards
                  <ArrowRight size={15} />
                </>
              )}
            </button>
          </div>
          <p className="profile-reward-note">
            HIVE has a fixed supply. Rewards redistribute existing tokens; no
            new tokens are minted.
          </p>
        </section>
        <div className="profile-notice" role="status">
          {notice ||
            (!connected
              ? "Connect a demo wallet to try claiming. All balances and activity shown are simulated."
              : "This preview does not send transactions or move funds.")}
        </div>
        <section className="profile-history" aria-labelledby="history-title">
          <div className="profile-section-heading">
            <h2 id="history-title">Mining history</h2>
            <div
              className="profile-filters"
              role="tablist"
              aria-label="History filter"
            >
              {(["All rounds", "Wins"] as const).map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={filter === t}
                  aria-controls="profile-history-feed"
                  id={`profile-filter-${t.replace(" ", "-")}`}
                  onClick={() => {
                    setFilter(t);
                    setPage(1);
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div
            role="tabpanel"
            id="profile-history-feed"
            aria-labelledby={`profile-filter-${filter.replace(" ", "-")}`}
          >
            <div className="activity-table-scroll">
              <table className="activity-table">
                <thead>
                  <tr>
                    {[
                      "Round",
                      "Cells",
                      "Deployed",
                      "ETH received",
                      "HIVE rewards",
                      "Result",
                    ].map((h) => (
                      <th scope="col" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link
                          to="/"
                          hash="activity"
                          aria-label={`View mining activity for round ${r.id}`}
                        >
                          #{r.id}
                        </Link>
                        <small className="profile-round-time">{r.time}</small>
                      </td>
                      <td>{r.cells}</td>
                      <td>
                        {r.cost.toFixed(4)} <small>ETH</small>
                      </td>
                      <td>{r.eth.toFixed(4)}</td>
                      <td>{r.hive.toFixed(2)}</td>
                      <td>
                        <span
                          className={`profile-result ${r.won ? "profile-result-win" : ""}`}
                        >
                          {r.won ? "Won" : "Not selected"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="activity-pagination">
              <button
                disabled={page === 1}
                aria-label="Previous history page"
                onClick={() => setPage(page - 1)}
              >
                Previous
              </button>
              <span aria-live="polite">
                Page {page} <small>of {pages}</small>
              </span>
              <button
                disabled={page === pages}
                aria-label="Next history page"
                onClick={() => setPage(page + 1)}
              >
                Next
                <ArrowRight size={13} />
              </button>
            </div>
          </div>
        </section>
        <footer className="profile-footer">
          <span>HIVE · Simulation preview</span>
          <Link to="/">
            Back to mining
            <ArrowRight size={12} />
          </Link>
        </footer>
      </main>
      {wallet && (
        <div className="modal-backdrop" onClick={() => setWallet(false)}>
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Connect demo wallet"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              aria-label="Close"
              autoFocus
              onClick={() => setWallet(false)}
            >
              <X size={20} />
            </button>
            <img
              className="modal-logo"
              src="/assets/hive-logo.svg"
              alt="HIVE"
            />
            <h2>Preview your profile</h2>
            <p>
              Use a demo wallet to explore the profile and reward flow. No real
              wallet connection or transaction is requested.
            </p>
            <button
              className="wallet-option"
              onClick={() => {
                setConnected(true);
                setWallet(false);
                setNotice("Demo wallet connected. Balances are simulated.");
              }}
            >
              Use demo wallet
              <ArrowRight size={16} />
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
