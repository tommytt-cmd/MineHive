import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Menu, X } from "lucide-react";
import { pages } from "../lib/navigation";
import { useWallet } from "../hooks/useWallet";
import { shortAddress, chain } from "../lib/chain";
export function Header() {
  const [menu, setMenu] = useState(false),
    [modal, setModal] = useState(false);
  const w = useWallet();
  const href = useRouterState({ select: (s) => s.location.href });
  useEffect(() => {
    setMenu(false);
    setModal(false);
  }, [href]);
  useEffect(() => {
    if (!modal) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModal(false);
    };
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, [modal]);
  return (
    <>
      <header className="shared-header">
        <div className="header-left">
          <Link to="/" aria-label="HIVE — back to mining">
            <img className="logo" src="/assets/hive-logo.svg" alt="HIVE" />
          </Link>
          <nav aria-label="Header navigation">
            {pages.map(({ label, to }) => (
              <Link
                key={to}
                to={to}
                className="nav-item"
                activeOptions={{ exact: true }}
                activeProps={{ className: "nav-item about-nav-active" }}
              >
                {label.toUpperCase()}
              </Link>
            ))}
          </nav>
        </div>
        <div className="header-right">
          <span className="price">{chain.name}</span>
          <button className="metal connect" onClick={() => setModal(true)}>
            {w.address ? shortAddress(w.address) : "Connect"}
          </button>
          <button
            className="mobile-menu"
            aria-label="Menu"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </header>
      {menu && (
        <nav className="mobile-dropdown" aria-label="Mobile navigation">
          {pages.map((p) => (
            <Link key={p.to} to={p.to}>
              {p.label}
            </Link>
          ))}
        </nav>
      )}
      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(false)}>
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="Wallet"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              aria-label="Close"
              onClick={() => setModal(false)}
            >
              <X />
            </button>
            <h2>{w.connected ? "Your wallet" : "Connect wallet"}</h2>
            {w.address && <p className="wallet-address">{w.address}</p>}
            <p>
              Use an Ethereum-compatible browser wallet on {chain.name} (
              {chain.id}).
            </p>
            {w.error && <p role="alert">{w.error}</p>}
            {w.wrongChain && (
              <p role="alert">
                Switch to {chain.name} before sending transactions.
              </p>
            )}
            <button
              className="wallet-option"
              disabled={w.connecting}
              onClick={() => void w.connect()}
            >
              {w.connecting
                ? "Connecting…"
                : w.connected
                  ? "Switch / reconnect wallet"
                  : "Connect browser wallet"}
            </button>
            {w.connected && (
              <button
                className="wallet-option"
                onClick={() => {
                  w.disconnect();
                  setModal(false);
                }}
              >
                Disconnect this app
              </button>
            )}
          </section>
        </div>
      )}
    </>
  );
}
