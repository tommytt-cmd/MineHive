import { useEffect } from "react";
import { useProtocolQuery } from "../hooks/useHiveQueries";
import { QueryFeedback } from "../components/QueryFeedback";
import { Leaderboard } from "../components/Leaderboard";
import { contracts } from "../lib/chain";
export function Explore() {
  const q = useProtocolQuery();
  useEffect(() => {
    document.title = "Explore · HIVE";
  }, []);
  if (q.isPending || q.isError)
    return <QueryFeedback error={q.error} retry={q.refetch} />;
  return (
    <div className="app explore-app">
      <div className="silk" aria-hidden="true" />
      <main className="explore-layout">
        <div className="explore-section-head">
          <h1>Protocol</h1>
          <span className="mock-indicator">Live testnet</span>
        </div>
        <section className="protocol-metrics">
          {q.data.metrics.map(([label, value, unit]) => (
            <div className="protocol-metric" key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
              <small>{unit}</small>
            </div>
          ))}
        </section>
        <p className="live-data-status">
          Tokens sent to the sink leave circulation; ERC-20 totalSupply stays
          constant. Supply outside the sink includes reward funding, staking and
          liquidity and is not a market-float estimate.
        </p>
        <Leaderboard />
        <section className="live-account-panel">
          <h2>Deployed contracts</h2>
          {Object.entries(contracts).map(([key, value]) => (
            <p key={key}>
              <b>{key}</b> <code className="wallet-address">{value}</code>
            </p>
          ))}
        </section>
      </main>
    </div>
  );
}
